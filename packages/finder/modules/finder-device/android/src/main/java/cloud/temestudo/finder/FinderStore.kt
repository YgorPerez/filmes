package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.content.Context
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import org.json.JSONObject

const val ORIGIN = BuildConfig.ORIGIN

// The bridge and each player have separate stores and disk queues.
private val pendingCodes = mutableMapOf<String, Any>()

/** A personal sign-out leaves the Casa paired, so queued writes still have a valid grant. */
internal fun forgetPlaybackCodes(records: DeviceRecords) = synchronized(DownloadStore.lock) {
    pendingCodes.clear()
    records.write(DeviceRecord.PLAYBACK_CODES, null)
}

class FinderStore internal constructor(
    context: Context, private val now: () -> Long = System::currentTimeMillis, private val tvKeys: TvKeys,
    key: ((String) -> SecretKey)? = null,
) {
    constructor(context: Context, now: () -> Long = System::currentTimeMillis, key: ((String) -> SecretKey)? = null) :
        this(context, now, AndroidTvKeys, key)

    private val preferences = DeviceRecords(context, key)
    /** The Relatórios de falha that wait to leave (#2935). */
    internal val waiting = WaitingFailures(preferences)
    private val guard = AccountGuard(preferences)
    private val settings = FinderQualitySettings(context)
    private val downloads = DownloadStore(context)
    private val forgetVolumes = { TitleVolume.forget(context) }
    /** The quality she picked for each title (#3653). */
    internal val qualities = KeptQualities(context)
    internal val setAside = SetAsideFiles(context)
    internal val undone = UndoneSubtitles(context)
    internal val speeds = NetworkSpeeds(context)
    /** The playback starts that wait for the server (#6262). They go with the login. */
    internal val starts = StartOutbox(context)
    private var activeViewer: String? = null
    /** Who the screens are in, once it opened: reading the profiles again locks them all, and she is still in hers.
     * It ends with the [proof] of the PIN that opened it or, opened with none, with the profile having no PIN. The proof
     * stays in memory and goes to the site only to ask whether it still opens the profile ([provenInUse]). */
    private class InUse(val person: String, val proof: String?)
    private var inUse: InUse? = null
    private var household: String? = null

    // Activities and the bridge share proofs in memory only, scoped to this pairing.
    private companion object {
        /** Ends a last file she chose by hand (#2705). */
        private const val PICKED = "+"
        /** After [PICKED]. */
        private const val BY_HAND = "!"
        /** Before a title: the voice she picked in it. An older app reads a last file with nothing else beside it. */
        private const val VOICE = "voice:"
        private const val SHOW_TORRENT = "torrent:"
        const val LAST_FILES_KEPT = 200
        val proofs = mutableMapOf<String, String>()
        var pairing: String? = null
        var localProfile: String? = null
        val operations = mutableSetOf<OnlineOperation>()
    }

    /** What the app does once the site took this device out of its Casa (#3373), whichever request heard it. */
    object Refused { @Volatile var listener: (() -> Unit)? = null }

    fun lockProfiles() = synchronized(DownloadStore.lock) {
        activeViewer = null
        localProfile = null
        proofs.clear()
        pairing = null
    }

    private fun verifier(pin: String): JSONObject {
        require(pin.matches(Regex("[0-9]{4}")))
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        return JSONObject().put("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
            .put("hash", Base64.encodeToString(derive(pin, salt), Base64.NO_WRAP))
    }

    fun unlock(token: String, person: String, proof: String, pin: String? = null) {
        val verifier = pin?.let(::verifier)
        synchronized(DownloadStore.lock) {
            check(token == deviceToken() && member(person))
            if (pairing != token) lockProfiles()
            val flags = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject) ?: JSONObject()
            preferences.write(DeviceRecord.LOCKS, flags.put(person, verifier ?: true).toString())
            pairing = token
            proofs[person] = proof
        }
    }

    // PBKDF2WithHmacSHA1 is available on minSdk 24. The verifier itself is Keystore protected.
    private fun derive(pin: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(pin.toCharArray(), salt, 120000, 160)
        return try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1").generateSecret(spec).encoded }
        finally { spec.clearPassword() }
    }

    // A recovery credential confirms a PIN even after removal. It is never a device grant.
    fun enrollmentToken(person: String): String? = synchronized(DownloadStore.lock) {
        val flags = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject)
        if (person !in downloads.profiles()) return null
        when (val flag = flags?.opt(person)) {
            is String -> flag
            true, null -> deviceToken()?.takeIf { member(person) }
            else -> null
        }
    }

    fun enrollLocal(token: String, person: String, pin: String): Boolean {
        val verifier = verifier(pin)
        synchronized(DownloadStore.lock) {
            if (enrollmentToken(person) != token) return false
            val flags = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject) ?: JSONObject()
            preferences.write(DeviceRecord.LOCKS, flags.put(person, verifier).toString())
            localProfile = person
            return true
        }
    }

    fun unlockLocal(person: String, pin: String): Boolean = synchronized(DownloadStore.lock) {
        localProfile = null
        val flags = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject) ?: return false
        val verifier = flags.optJSONObject(person) ?: return false
        if (verifier.optLong("until") > now() || !pin.matches(Regex("[0-9]{4}"))) return false
        val expected = Base64.decode(verifier.getString("hash"), Base64.NO_WRAP)
        val actual = derive(pin, Base64.decode(verifier.getString("salt"), Base64.NO_WRAP))
        val ok = MessageDigest.isEqual(expected, actual)
        val failures = if (ok) 0 else verifier.optInt("failures") + 1
        verifier.put("failures", failures % 5).put("until", if (failures == 5) now() + 60000 else 0L)
        preferences.write(DeviceRecord.LOCKS, flags.toString())
        if (ok) localProfile = person
        ok
    }

    private fun ends(proof: String) = proof.take(13).toLongOrNull() ?: 0

    private fun expireProofs() {
        val time = now()
        proofs.entries.removeAll { (_, proof) -> ends(proof) <= time }
    }

    fun bearer(token: String) = synchronized(DownloadStore.lock) {
        expireProofs()
        if (token == pairing) token + proofs.values.joinToString("") { ".$it" } else token
    }

    // A profile returned without a lock may have been opened by the supplied proof.
    // Never turn that temporary access into a persistent offline permission.
    fun rememberLocks(token: String, sent: String, response: JSONObject) = synchronized(DownloadStore.lock) {
        check(deviceToken() == token && bearer(token) == sent)
        household = response.optString("household").takeIf { it.isNotEmpty() }
        val departure = response.remove("departure") as? String
        val deliveries = JSONObject().put("exit", departure).put("household", household)
        val profiles = response.getJSONArray("profiles")
        val members = JSONObject()
        val playback = preferences.read(DeviceRecord.PLAYBACK)?.let(::JSONObject) ?: JSONObject()
        val flags = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject) ?: JSONObject()
        for (i in 0 until profiles.length()) {
            val profile = profiles.getJSONObject(i)
            val person = profile.getString("person")
            (profile.remove("delivery") as? String)?.let {
                deliveries.put("author:$person", JSONObject().put("grant", it).put("membership", profile.optString("membership")))
            }
            members.put(person, profile.optString("membership"))
            profile.optJSONObject("playbackProfile")?.let { fresh ->
                val before = playback.optJSONObject(person)
                if (before != null && SubtitleAppearance.of(before) != SubtitleAppearance.of(fresh)) {
                    val local = preferences.read(DeviceRecord.LOCAL_APPEARANCE)?.let(::JSONObject)
                    if (local?.remove(person) != null) preferences.write(DeviceRecord.LOCAL_APPEARANCE, local.toString())
                }
                playback.put(person, fresh)
            }
            val key = profile.opt("recovery") as? String
            // The Casa refused the proof it opened with: the PIN changed.
            if (profile.optBoolean("locked") && proofs.remove(person) != null) leave { it == person }
            if (!profile.optBoolean("locked") && person !in proofs) flags.put(person, false)
            else if (flags.optJSONObject(person) == null) {
                flags.put(person, key?.takeIf { it.startsWith("local.") } ?: true)
            }
        }
        proofs.keys.removeAll { !members.has(it) }
        leave { !members.has(it) }
        preferences.write(DeviceRecord.PLAYBACK, playback.toString())
        guard.changePeople(members)
        preferences.write(DeviceRecord.MEMBERS, members.toString())
        preferences.write(DeviceRecord.DELIVERY_ACCESS, if (departure == null) null else deliveries.toString())
        stopRevoked()
        val jobs = downloads.jobs()
        if (jobs.removeAll { !members.has(it.getString("person")) }) downloads.saveJobs(jobs)
        preferences.write(DeviceRecord.LOCKS, flags.toString())
    }

    /** She can lose the connection before the next roster reaches her Downloads. */
    internal fun rememberSpoilers(token: String, result: JSONObject) = synchronized(DownloadStore.lock) {
        if (deviceToken() != token || !result.optBoolean("saved")) return@synchronized
        val person = result.opt("person") as? String ?: return@synchronized
        val profile = result.optJSONObject("playback") ?: return@synchronized
        val playback = preferences.read(DeviceRecord.PLAYBACK)?.let(::JSONObject) ?: JSONObject()
        val saved = playback.optJSONObject(person) ?: profile
        saved.put("hideSpoilers", profile.optBoolean("hideSpoilers"))
        preferences.write(DeviceRecord.PLAYBACK, playback.put(person, saved).toString())
    }

    private fun playback(person: String) = preferences.read(DeviceRecord.PLAYBACK)?.let(::JSONObject)?.opt(person)
    fun autoplay(person: String) = when (val value = playback(person)) {
        is Boolean -> value
        is JSONObject -> value.optBoolean("autoplay", true)
        else -> true
    }

    internal fun appearance(person: String): SubtitleAppearance? = synchronized(DownloadStore.lock) {
        preferences.read(DeviceRecord.LOCAL_APPEARANCE)?.let(::JSONObject)?.optJSONObject(person)?.let { SubtitleAppearance.of(it) }
    }

    internal fun saveAppearance(person: String, look: SubtitleAppearance) = synchronized(DownloadStore.lock) {
        if (!member(person) || deviceToken() == null) return@synchronized
        val all = preferences.read(DeviceRecord.LOCAL_APPEARANCE)?.let(::JSONObject) ?: JSONObject()
        preferences.write(DeviceRecord.LOCAL_APPEARANCE, all.put(person, look.fields()).toString())
    }

    /** The file a title last played from for her (#2607): a reopened play goes straight to it. */
    fun lastFile(person: String, title: String): LastFile? {
        // A play asks for each file of its list, twice a second (#6253).
        val sealed = preferences.sealed(DeviceRecord.LAST_FILES) ?: return null
        lastRead?.takeIf { it.sealed == sealed && it.person == person && it.title == title }?.let { return it.file }
        return synchronized(DownloadStore.lock) { openLastFile(person, title) }.also { lastRead = LastRead(sealed, person, title, it) }
    }

    /** The last answer of [lastFile], good while the record on the disk is the same [sealed] text, whoever writes it. */
    private class LastRead(val sealed: String, val person: String, val title: String, val file: LastFile?)
    @Volatile private var lastRead: LastRead? = null

    private fun openLastFile(person: String, title: String): LastFile? {
        val hers = preferences.read(DeviceRecord.LAST_FILES)?.let(::JSONObject)?.optJSONObject(person)
        val saved = hers?.optString(title).orEmpty()
        val picked = saved.removeSuffix(BY_HAND)
        return picked.removeSuffix(PICKED).takeIf { it.matches(Regex("[a-f0-9]{64}")) }
            ?.let { LastFile(it, picked.endsWith(PICKED), saved.endsWith(BY_HAND), hers?.optString(VOICE + title)?.ifEmpty { null }) }
    }

    /**
     * A title's last file, and whether she chose it, or its language, by hand (#2705). [byHand]: she chose the file itself,
     * which one kept by an older version does not say (#4323). [voice]: the language she picked in Voz, which the title
     * starts in again (#6156).
     */
    data class LastFile(val file: String, val picked: Boolean, val byHand: Boolean = false, val voice: String? = null) {
        fun playedIn(code: String?) = code != null && voice != null && language(voice) == language(code)
    }

    fun saveLastFile(person: String, title: String, file: String, picked: Boolean, byHand: Boolean = false, voice: String? = null) =
        keepLast(person, title to file + (if (picked || byHand) PICKED else "") + (if (byHand) BY_HAND else ""), VOICE + title to voice)

    /** The next play of [title] starts from nothing of the last one. */
    fun forgetLastFile(person: String, title: String) = synchronized(DownloadStore.lock) {
        val all = preferences.read(DeviceRecord.LAST_FILES)?.let(::JSONObject) ?: return@synchronized
        val hers = all.optJSONObject(person) ?: return@synchronized
        // Both leave, whichever is there.
        if (listOfNotNull(hers.remove(title), hers.remove(VOICE + title)).isNotEmpty()) preferences.write(DeviceRecord.LAST_FILES, all.toString())
    }

    private fun keepLast(person: String, vararg values: Pair<String, String?>) = synchronized(DownloadStore.lock) {
        if (!member(person) || deviceToken() == null) return@synchronized
        val all = preferences.read(DeviceRecord.LAST_FILES)?.let(::JSONObject) ?: JSONObject()
        val hers = all.optJSONObject(person) ?: JSONObject()
        // The newest last: the oldest titles leave first.
        for ((title, value) in values) {
            hers.remove(title)
            hers.put(title, value)
        }
        // A voice is of its title: it takes no place, and leaves with it.
        val titles = hers.keys().asSequence().filterNot { it.startsWith(VOICE) }.toList()
        for (title in titles.dropLast(LAST_FILES_KEPT)) {
            hers.remove(title)
            hers.remove(VOICE + title)
        }
        preferences.write(DeviceRecord.LAST_FILES, all.put(person, hers).toString())
    }

    /** The torrent [show] last played from for her (#2802): often a whole season, so its next Episode starts there. */
    fun showTorrent(person: String, show: String): String? = synchronized(DownloadStore.lock) {
        preferences.read(DeviceRecord.LAST_FILES)?.let(::JSONObject)?.optJSONObject(person)?.optString(SHOW_TORRENT + show)
            ?.takeIf { it.matches(Regex("[a-f0-9]{40}")) }
    }

    fun saveShowTorrent(person: String, show: String, hash: String) = keepLast(person, SHOW_TORRENT + show to hash)

    fun localPlan(person: String) = if (locked(person)) null
        else (playback(person) as? JSONObject)?.let(FinderPlaybackPlan::of)

    fun locked(person: String) = synchronized(DownloadStore.lock) {
        expireProofs()
        person != localProfile && person !in proofs && preferences.read(DeviceRecord.LOCKS)?.let { JSONObject(it).optBoolean(person, true) } != false
    }

    /** As the app opens: what passed its seven days leaves the disk, with no page to read it. */
    internal fun expireCodes() { synchronized(DownloadStore.lock) { playbackCodes() } }

    private fun playbackCodes(): JSONObject {
        val saved = preferences.read(DeviceRecord.PLAYBACK_CODES) ?: return JSONObject()
        val codes = JSONObject(saved)
        val expired = codes.keys().asSequence().filter { codes.getJSONObject(it).getLong("expires") <= now() }.toList()
        if (expired.isNotEmpty()) {
            expired.forEach { codes.remove(it) }
            preferences.write(DeviceRecord.PLAYBACK_CODES, codes.takeIf { it.length() > 0 }?.toString())
        }
        return codes
    }

    /** Reserve the write at intent time, before either worker gets to run. */
    private fun pendingCode(person: String, code: String, allowed: () -> Boolean): () -> Unit {
        val ticket = Any()
        synchronized(DownloadStore.lock) { pendingCodes[person] = ticket }
        val expires = now() + 7 * 86400000L
        return {
            synchronized(DownloadStore.lock) {
                if (pendingCodes.remove(person, ticket) && allowed() && now() < expires) {
                    val entry = JSONObject().put("code", code).put("expires", expires)
                    preferences.write(DeviceRecord.PLAYBACK_CODES, playbackCodes().put(person, entry).toString())
                }
            }
        }
    }

    internal fun playCode(token: String, person: String, code: String) =
        pendingCode(person, code) { token == deviceToken() && member(person) }

    internal fun refusedCode(code: String): () -> Unit = synchronized(DownloadStore.lock) {
        val person = inUse?.person?.takeIf { using(it) } ?: return@synchronized {}
        val token = deviceToken() ?: return@synchronized {}
        playCode(token, person, code)
    }

    internal fun latestCode(person: String) = synchronized(DownloadStore.lock) {
        if (using(person)) playbackCodes().optJSONObject(person) ?: JSONObject() else JSONObject()
    }

    fun deviceToken() = preferences.read(DeviceRecord.GRANT)

    /** Offline, a saved position of zero means she saw this copy to the end. */
    internal fun visibleDownload(film: Download, saved: Boolean = false): Download {
        if (film.show == null || (playback(film.person) as? JSONObject)?.optBoolean("hideSpoilers") != true) return film
        if (saved && downloads.place(film.person, film.id) == 0) return film
        val code = "T${film.season}E${film.number}"
        val series = film.title.substringBefore(" · $code", "")
        return film.copy(title = if (series.isBlank()) code else "$series · $code")
    }

    fun libraryIfUnlocked(person: String) =
        if (locked(person)) null else downloads.library(person).map { film ->
            visibleDownload(film, saved = true)
        }

    fun library(person: String) = checkNotNull(libraryIfUnlocked(person))

    fun localFile(person: String, film: String) =
        if (locked(person)) null else downloads.file(person, film)

    fun localPlace(person: String, film: String) =
        if (locked(person)) null else downloads.place(person, film)

    fun keepPlace(film: Download, ms: Int) = downloads.savePlace(film.person, film.id, ms)

    // Before the first roster (including upgrades), the server still checks every request.
    fun member(person: String) = preferences.read(DeviceRecord.MEMBERS)?.let { JSONObject(it).has(person) } ?: true

    fun authorized(token: String, body: JSONObject?): Boolean {
        if (token != deviceToken()) return false
        if (body == null) return true
        val members = preferences.read(DeviceRecord.MEMBERS)?.let(::JSONObject) ?: return true
        if (body.has("person") && !members.has(body.getString("person"))) return false
        body.optJSONArray("attendees")?.let { attendees ->
            for (i in 0 until attendees.length()) if (!members.has(attendees.getString(i))) return false
        }
        body.optJSONArray("viewers")?.let { viewers ->
            for (i in 0 until viewers.length()) if (!members.has(viewers.getJSONObject(i).getString("person"))) return false
        }
        return true
    }

    /** Whether what is hers may open here by the Casa: she is of it, with no PIN or with the one just given. */
    fun opens(person: String) = synchronized(DownloadStore.lock) {
        deviceToken() != null && member(person) && !locked(person)
    }

    private class OnlineOperation(val allowed: () -> Boolean, val cancel: () -> Unit)

    fun monitor(token: String, body: JSONObject, cancel: () -> Unit): AutoCloseable? = synchronized(DownloadStore.lock) {
        if (!authorized(token, body)) return null
        val operation = OnlineOperation({ authorized(token, body) }, cancel)
        operations.add(operation)
        AutoCloseable { synchronized(DownloadStore.lock) { operations.remove(operation) } }
    }

    private fun stopRevoked() {
        for (operation in operations.toList()) {
            if (!operation.allowed() && operations.remove(operation)) operation.cancel()
        }
    }

    /** The TVs set up for the remote of the whole TV (#3145), kept for as long as the phone is in this Casa. */
    internal val wholeTvs = object : TvSetups {
        override fun read() = synchronized(DownloadStore.lock) {
            preferences.read(DeviceRecord.WHOLE_TVS)?.let(::JSONObject) ?: JSONObject()
        }
        override fun write(setups: JSONObject) = synchronized(DownloadStore.lock) {
            (deviceToken() != null).also { if (it) preferences.write(DeviceRecord.WHOLE_TVS, setups.toString()) }
        }
        override fun watch(left: () -> Unit) = deviceToken()?.let { monitor(it, JSONObject(), left) }
    }

    /** Without its record a key opens nothing, so one the Keystore fails to erase stops no sign-out. */
    private fun forgetWholeTvs() {
        preferences.write(DeviceRecord.WHOLE_TVS, null)
        runCatching { tvKeys.clear() }
    }

    fun beginDownload(token: String, film: Download) =
        downloads.Pending(film) { token == deviceToken() && member(film.person) }

    /** Whether [token] was this device's until now: of the requests refused at once, only the first says so. */
    fun revoke(token: String): Boolean = synchronized(DownloadStore.lock) {
        val current = token == deviceToken()
        if (current) {
            guard.leaveCasa()
            inUse = null
            proofs.clear()
            pairing = null
            preferences.write(DeviceRecord.PLAYBACK_EVENTS, null)
            preferences.write(DeviceRecord.LOCAL_APPEARANCE, null)
            preferences.write(DeviceRecord.LAST_FILES, null)
            forgetPlaybackCodes(preferences)
            starts.take()
            qualities.forget()
            setAside.forget()
            undone.forget()
            speeds.forget()
            forgetWholeTvs()
            preferences.write(DeviceRecord.GRANT, null)
            stopRevoked()
            downloads.saveJobs(emptyList())
            check(downloads.discardInterrupted())
        }
        current
    }

    fun revokeIfRejected(token: String, status: Int) {
        if (status != 401 && status != 410) return
        if (revoke(token)) Refused.listener?.invoke()
    }

    /** Leaves the Casa. The Entrada pessoal (#2102) is her own and stays: "Sair da sua Conta" ends it. With a PIN on
     * her profile, it waits for the browser's confirmation first (AccountGuard). */
    fun signOut() = synchronized(DownloadStore.lock) {
        pendingCodes.clear()
        starts.take()
        lockProfiles()
        inUse = null
        if (deviceToken() != null) guard.leaveCasa()
        val personal = runCatching { preferences.read(DeviceRecord.PERSONAL) }.getOrNull()
        preferences.clear()
        personal?.let { preferences.write(DeviceRecord.PERSONAL, it) }
        forgetWholeTvs()
        stopRevoked()
        forgetVolumes()
        qualities.forget()
        setAside.forget()
        undone.forget()
        speeds.forget()
        downloads.clear()
    }

    /** The Casa this device is in, as its last list of profiles said, in an earlier launch too; null before one. */
    fun casa(): String? = household
        ?: preferences.read(DeviceRecord.DELIVERY_ACCESS)?.let { JSONObject(it).optString("household").ifEmpty { null } }

    /** Whether a Casa may take this phone: in none, and with no Downloads of another. */
    fun canPair() = synchronized(DownloadStore.lock) { deviceToken() == null && downloads.profiles().isEmpty() }

    fun pair(token: String) = synchronized(DownloadStore.lock) {
        check(canPair()) { "Sign out before replacing this pairing" }
        check(downloads.discardInterrupted())
        downloads.saveJobs(emptyList())
        // A version before #6272 left them here after she signed out.
        starts.clear()
        lockProfiles()
        inUse = null
        guard.joinCasa()
        // A sign-in the browser has not brought back was asked for with no Casa around it.
        preferences.write(DeviceRecord.RETURN, null)
        preferences.write(DeviceRecord.LOCKS, null)
        preferences.write(DeviceRecord.PLAYBACK_EVENTS, null)
        preferences.write(DeviceRecord.LOCAL_APPEARANCE, null)
        preferences.write(DeviceRecord.MEMBERS, null)
        preferences.write(DeviceRecord.PLAYBACK, null)
        preferences.write(DeviceRecord.DELIVERY_ACCESS, null)
        household = null
        preferences.write(DeviceRecord.GRANT, token)
    }

    fun logout(post: (String) -> Unit) {
        val token = synchronized(DownloadStore.lock) {
            try { deviceToken() } finally { signOut() }
        }
        if (token != null) try { post(token) } catch (_: java.io.IOException) {
            // Offline sign-out still removes the local credential.
        }
    }

    fun acceptGrant(response: JSONObject): String {
        pair(response.getString("deviceToken"))
        return "{}"
    }

    fun quality() = settings.read()

    /** Keeps a resolution the settings offer; anything else is ignored. */
    fun saveMaxResolution(value: Int) {
        if (value in MAX_RESOLUTIONS) settings.write(settings.read().copy(maxResolution = value))
    }

    private fun membership(person: String): String? {
        val roster = preferences.read(DeviceRecord.MEMBERS)?.let(::JSONObject) ?: return null
        if (!roster.has(person)) return null
        return roster.opt(person) as? String ?: ""
    }

    // A manual Já vi is separate from player checkpoints and cached pages.
    // Never store the pairing secret with a pending edit.
    private fun viewings() = preferences.read(DeviceRecord.VIEWING_EDITS)?.let(::JSONObject) ?: JSONObject()

    fun saveViewing(token: String, body: JSONObject): Set<String> = synchronized(DownloadStore.lock) {
        check(deviceToken() == token)
        val casa = requireNotNull(household)
        val viewers = body.getJSONArray("viewers")
        val film = body.getString("film")
        val at = now()
        val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).format(java.util.Date(at))
        val rows = viewings()
        val ids = mutableSetOf<String>()
        for (i in 0 until viewers.length()) {
            val viewer = viewers.getJSONObject(i)
            val person = viewer.getString("person")
            check(!locked(person))
            val revision = requireNotNull(membership(person))
            val id = java.util.UUID.randomUUID().toString()
            ids.add(id)
            rows.put(id, JSONObject().put("person", person).put("household", casa)
                .put("title", body.opt("title")).put("film", film).put("rating", viewer.opt("rating")).put("id", id)
                .put("at", at).put("day", day).put("membership", revision)
                .put("completed", true).put("position", 0).put("manual", true))
        }
        check(ids.isNotEmpty())
        preferences.write(DeviceRecord.VIEWING_EDITS, rows.toString())
        ids
    }

    fun pendingViewing(ids: Set<String>): Boolean = synchronized(DownloadStore.lock) {
        val rows = viewings()
        ids.any { rows.has(it) }
    }

    private fun eligible(row: JSONObject, person: String) =
        person == row.getString("person") && household == row.getString("household") &&
            membership(person) == row.getString("membership") && !locked(person)

    private fun removeViewings(ids: List<String>) = synchronized(DownloadStore.lock) {
        val rows = viewings()
        ids.forEach { rows.remove(it) }
        writeViewings(rows)
    }

    fun selectViewers(choice: JSONObject) = synchronized(DownloadStore.lock) {
        val people = choice.getJSONArray("people")
        activeViewer = choice.optString("chooser").takeIf { person ->
            household == choice.optString("household") && member(person) && !locked(person) &&
                (0 until people.length()).any { people.getString(it) == person }
        }
        inUse = activeViewer?.let { InUse(it, proofs[it]) }
    }

    private fun leave(gone: (String) -> Boolean) {
        if (inUse?.let { gone(it.person) } == true) inUse = null
    }

    /** Whether the screens are in the profile of [person], which opened with its PIN when it has one. */
    fun using(person: String) = synchronized(DownloadStore.lock) {
        val current = inUse?.takeIf { it.person == person }
        if (current == null || deviceToken() == null || !member(person)) return@synchronized false
        // Opened with no PIN, it ends when the phone reads that she has one now.
        if (current.proof != null) ends(current.proof) > now() else noPin(person)
    }

    /** Asks the site, by [opens], whether what opened the profile in use still opens it: her PIN may have changed since.
     * Any other answer, or none, ends the profile in use. */
    fun provenInUse(person: String, opens: (token: String, bearer: String) -> Boolean): Boolean {
        val (token, current) = synchronized(DownloadStore.lock) {
            if (!using(person)) return false
            requireNotNull(deviceToken()) to requireNotNull(inUse)
        }
        val open = runCatching { opens(token, token + current.proof?.let { ".$it" }.orEmpty()) }.getOrDefault(false)
        return synchronized(DownloadStore.lock) {
            if (!open && inUse === current) inUse = null
            open && inUse === current && using(person)
        }
    }

    private fun noPin(person: String) = preferences.read(DeviceRecord.LOCKS)?.let { JSONObject(it).opt(person) } == false

    /** Which Conta's sign-in this phone has. */
    fun signIn() = guard.client()

    fun active(person: String) = synchronized(DownloadStore.lock) {
        deviceToken() != null && activeViewer == person && !locked(person)
    }

    /** The exit decision belongs to a single unlocked author in this Casa. */
    fun exitViewings(person: String, discard: Boolean = false): Boolean = synchronized(DownloadStore.lock) {
        if (!active(person)) return@synchronized false
        val rows = viewings()
        val ids = rows.keys().asSequence().filter { eligible(rows.getJSONObject(it), person) }.toList()
        if (discard && ids.isNotEmpty()) removeViewings(ids)
        !discard && ids.isNotEmpty()
    }

    private fun allowed(token: String, row: JSONObject): Boolean {
        return deviceToken() == token && eligible(row, row.getString("person"))
    }

    private fun writeViewings(rows: JSONObject) =
        preferences.write(DeviceRecord.VIEWING_EDITS, rows.takeIf { it.length() > 0 }?.toString())

    // Compare the displayed conflict again before resolving. Never act on
    // a different profile's row, even if a stale screen retained its ID.
    fun viewingChoices(token: String, input: JSONObject): JSONObject = synchronized(DownloadStore.lock) {
        val person = input.getString("person")
        val choices = org.json.JSONArray()
        if (!active(person)) return@synchronized JSONObject().put("choices", choices)
        val rows = viewings()
        for (id in rows.keys().asSequence().toList()) {
            val row = rows.getJSONObject(id)
            if (row.getString("person") != person || !row.has("conflict") || !allowed(token, row)) continue
            val current = row.getInt("conflict")
            if (input.optString("id") == id && input.optInt("current", -1) == current) {
                if (input.getBoolean("mine")) {
                    row.remove("conflict")
                    row.put("expectedRating", current)
                } else rows.remove(id)
                writeViewings(rows)
                continue
            }
            choices.put(JSONObject().put("id", id).put("day", row.getString("day"))
                .put("title", row.optString("title", row.getString("film")))
                .put("mine", row.getInt("rating")).put("current", current))
        }
        JSONObject().put("choices", choices)
    }

    fun sendViewings(token: String, person: String? = null, post: (JSONObject) -> Pair<Int, String>) {
        val batch = synchronized(DownloadStore.lock) { viewings() }
        for (id in batch.keys()) {
            val row = batch.getJSONObject(id)
            if (row.has("conflict") || (person != null && row.getString("person") != person)) continue
            val current = synchronized(DownloadStore.lock) {
                allowed(token, row) && viewings().optJSONObject(id)?.toString() == row.toString()
            }
            if (!current) continue
            val (status, json) = post(row)
            recordDelivery(row, status, json, token)
        }
    }

    private fun recordDelivery(row: JSONObject, status: Int, json: String, token: String? = null) {
        if (status !in 200..299 && status != 409) return
        val reply = JSONObject(json)
        val id = row.getString("id")
        synchronized(DownloadStore.lock) {
            val rows = viewings()
            val pending = rows.optJSONObject(id) ?: return@synchronized
            if (token != null && !allowed(token, pending)) return@synchronized
            if (pending.toString() != row.toString()) return@synchronized
            if (reply.has("conflict")) pending.put("conflict", reply.getInt("conflict"))
            else if (reply.optBoolean("saved")) rows.remove(id)
            writeViewings(rows)
        }
    }

    fun hasDeliveryAccess() = preferences.read(DeviceRecord.DELIVERY_ACCESS) != null

    private fun departures() = preferences.read(DeviceRecord.DEPARTURES)?.let(::JSONObject) ?: JSONObject()

    // Only receipt IDs and server-scoped capabilities survive local sign-out.
    fun disconnect() = synchronized(DownloadStore.lock) {
        try {
            val grants = preferences.read(DeviceRecord.DELIVERY_ACCESS)?.let(::JSONObject)
            if (deviceToken() != null && grants != null) {
                val exit = grants.getString("exit")
                val jobs = departures()
                val batch = JSONObject()
                val rows = viewings()
                for (id in rows.keys()) {
                    val row = rows.getJSONObject(id)
                    val author = row.getString("person")
                    val access = grants.optJSONObject("author:$author") ?: continue
                    if (!row.has("conflict") && row.getString("household") == grants.getString("household") &&
                        row.getString("membership") == access.getString("membership")) batch.put(id, access.getString("grant"))
                }
                preferences.write(DeviceRecord.DEPARTURES, jobs.put(exit, batch).toString())
            }
        } finally {
            signOut()
        }
    }

    fun finishDepartures(post: (String, JSONObject?) -> Pair<Int, String>) {
        val jobs = synchronized(DownloadStore.lock) { departures() }
        for (exit in jobs.keys()) {
            val batch = jobs.getJSONObject(exit)
            var retry = false
            for (id in batch.keys()) {
                val row = synchronized(DownloadStore.lock) { viewings().optJSONObject(id) } ?: continue
                if (row.has("conflict")) continue
                val (status, data) = post(batch.getString(id), row)
                if (status == 401 || status == 410) break
                if (status >= 500 || status == 429 || status == 408) retry = true
                else recordDelivery(row, status, data)
            }
            if (retry) continue
            val status = post(exit, null).first
            if (status in 200..299 || status == 401 || status == 410) synchronized(DownloadStore.lock) {
                val current = departures()
                current.remove(exit)
                preferences.write(DeviceRecord.DEPARTURES, current.takeIf { it.length() > 0 }?.toString())
            }
        }
    }

    fun hasDepartures() = preferences.read(DeviceRecord.DEPARTURES) != null
    fun hasEvents() = hasDepartures() || preferences.read(DeviceRecord.PLAYBACK_EVENTS) != null || preferences.read(DeviceRecord.VIEWING_EDITS) != null
    fun pendingSync() = preferences.read(DeviceRecord.PERSONAL_EDITS) != null || hasEvents() || preferences.read(DeviceRecord.OLD_DELIVERIES) != null

    private fun events() = preferences.read(DeviceRecord.PLAYBACK_EVENTS)?.let(::JSONObject) ?: JSONObject()

    fun record(item: Download, position: Int, completed: Boolean = false, rating: Int? = null,
               at: Long = now()) = synchronized(DownloadStore.lock) {
        val person = item.person
        val revision = membership(person) ?: return@synchronized
        if (deviceToken() == null || locked(person)) return@synchronized
        val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).format(java.util.Date(at))
        val id = java.util.UUID.randomUUID().toString()
        val entry = JSONObject().put("id", id).put("person", person).put("membership", revision)
            .put("film", item.show ?: item.id).put("position", position).put("completed", completed)
            .put("at", at).put("day", day).put("rating", rating)
        if (item.show != null) entry.put("episodeId", item.id).put("season", item.season).put("episode", item.number)
        preferences.write(DeviceRecord.PLAYBACK_EVENTS, events().put(id, entry).toString())
    }

    /** Whether the server still lacks what was [record]ed of [item]. */
    fun unsent(item: Download) = synchronized(DownloadStore.lock) {
        val events = events()
        events.keys().asSequence().map(events::getJSONObject).any {
            it.getString("person") == item.person && it.optString("episodeId").ifEmpty { it.getString("film") } == item.id
        }
    }

    // Acknowledge only the submitted event. The player may append while the request is in flight.
    fun sync(token: String, post: (JSONObject) -> Int) {
        val batch = synchronized(DownloadStore.lock) { events() }
        val blocked = mutableSetOf<String>()
        for (id in batch.keys()) {
            val entry = batch.getJSONObject(id)
            val person = entry.getString("person")
            val current = synchronized(DownloadStore.lock) {
                if (deviceToken() != token) return
                expireProofs()
                val protected = preferences.read(DeviceRecord.LOCKS)?.let(::JSONObject)?.optBoolean(person, true) != false
                if (protected && person !in proofs) blocked.add(person)
                membership(person) == entry.getString("membership")
            }
            if (current) {
                if (person in blocked) continue
                when (post(entry)) {
                    in 200..299, 400 -> Unit
                    403 -> { blocked.add(person); continue }
                    else -> return
                }
            }
            synchronized(DownloadStore.lock) {
                if (deviceToken() != token) return
                val pending = events()
                pending.remove(id)
                preferences.write(DeviceRecord.PLAYBACK_EVENTS, pending.takeIf { it.length() > 0 }?.toString())
            }
        }
    }

    // The 1085 WatchDelivery envelope. Never send one Casa's activity to another.
    // Leave even a rejected entry in place for recovery. The server deduplicates
    // an ambiguous acknowledgement by person, film and day (ADR 0014).
    @Synchronized fun drain(token: String, post: (JSONObject) -> Int) {
        val saved = preferences.read(DeviceRecord.OLD_DELIVERIES)?.let(::JSONObject) ?: return
        val id = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        if (saved.getString("pairing") != id) return
        val entries = saved.getJSONArray("entries")
        val blocked = mutableSetOf<String>()
        var index = 0
        while (index < entries.length()) {
            val entry = entries.getJSONObject(index)
            val viewers = entry.getJSONArray("viewers")
            require(viewers.length() > 0)
            var i = 0
            while (i < viewers.length()) {
                if (deviceToken() != token) return
                val viewer = viewers.getJSONObject(i)
                val person = viewer.getString("person")
                if (person in blocked || !member(person)) {
                    i++
                    continue
                }
                val single = JSONObject(entry.toString()).put("viewers", org.json.JSONArray().put(viewer))
                when (val status = post(single)) {
                    in 200..299 -> {
                        viewers.remove(i)
                        if (viewers.length() == 0) entries.remove(index)
                        synchronized(DownloadStore.lock) {
                            if (deviceToken() != token) return
                            preferences.write(DeviceRecord.OLD_DELIVERIES, if (entries.length() == 0) null else saved.toString())
                        }
                    }
                    400, 403 -> {
                        blocked.add(person)
                        i++
                    }
                    else -> {
                        revokeIfRejected(token, status)
                        return
                    }
                }
            }
            if (viewers.length() > 0) index++
        }
    }
}
