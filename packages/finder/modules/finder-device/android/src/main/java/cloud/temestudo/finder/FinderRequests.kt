package cloud.temestudo.finder

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * The resolver's error, or [PlaybackRecovery.httpFailure] of an answer without one, its HTTP status (#2147) and, for
 * `no_source`, how many sources it tried (#2092).
 */
/** [asks]: the question before another language plays (#3940), which comes with the refusal; [look]: what it says of the
 * file that the debrid downloads (#4669). [notAired]: what the server says of an Episódio that has not aired (#4920). */
internal class PlaybackFailure(val reason: String, val tried: Int = 0, val status: Int = 0, val parsed: Boolean = false,
    val failures: JSONObject? = null, val asks: JSONObject? = null, val look: Preparing? = null, val notAired: JSONObject? = null,
    /** The files of the title, when only gravações de cinema are left (#4331). */
    val recordings: org.json.JSONArray? = null) :
    IllegalStateException("Playback unavailable: $reason, HTTP $status")

/** The site did not take a profile's PIN. `wait`: the seconds until another PIN, null when it was only wrong. */
internal class PinRefused(val wait: Int?) : IllegalStateException("PIN refused")

/** What the site's answer to a PIN refuses (#3675), or null when it does not say. A 403 with no body is this device's
 * own: the profile left it. */
internal fun pinRefused(status: Int, data: String): PinRefused? = when {
    status == 429 -> PinRefused(runCatching { JSONObject(data).getInt("wait") }.getOrDefault(60))
    status == 403 && data.isNotEmpty() -> PinRefused(null)
    else -> null
}

/** `PROFILE_MENU.errors.pin`, and the words of pin-wait.ts, rounded up. */
internal fun pinRefusalWords(refused: PinRefused) = refused.wait?.let(::pinWaitWords) ?: "Confira o PIN e tente de novo."

private fun pinWaitWords(seconds: Int): String {
    val minutes = (seconds + 59) / 60
    val hours = (minutes + 59) / 60
    val wait = if (minutes < 60) "$minutes minuto${if (minutes == 1) "" else "s"}" else "$hours hora${if (hours == 1) "" else "s"}"
    return "Muitas tentativas. Tente de novo em $wait."
}

/** The longest the starts left by a login are tried for. */
private const val LEFT_MS = 3_000L

/** The link of a Download answered with no file (#2935). */
internal const val FILE_REFUSED = "file_refused"

internal class FinderRequests(private val client: OkHttpClient, private val store: FinderStore, private val phone: Boolean = false, private val importFile: ImportFile = ImportFile(), private val grant: CastGrant? = null) {
    private val browsing by lazy {
        client.newBuilder().callTimeout(10, java.util.concurrent.TimeUnit.SECONDS).build()
    }

    // A cold recommendation query can outlast OkHttp's default ten-second read.
    private val recommendations by lazy {
        client.newBuilder().readTimeout(60, java.util.concurrent.TimeUnit.SECONDS).build()
    }

    /** The resolver waits as long as the web does (#2171). */
    private val resolver by lazy {
        client.newBuilder().readTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
            .callTimeout(PlaybackRecovery.RESOLVER_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS).build()
    }

    private val brief by lazy {
        client.newBuilder().callTimeout(5, java.util.concurrent.TimeUnit.SECONDS).build()
    }

    // Pages are read beside each other (DeviceCalls), and none touches this:
    // only what runs alone does. A pending approval never goes into
    // preferences, the JS bridge, profile unlocks or the live socket.
    private var proof: String? = null
    private var recovery: String? = null

    // The profile the pending approval edits, and the Conta's sign-in this phone had when the page asked for it.
    private var editing: String? = null
    private var signIn: String? = null

    /**
     * Her Conta approves the page that edits her profile. The Conta alone does not say who has the phone: it approves
     * when [person], the profile the screens are in, is the one being edited, or when the browser confirmed her Conta
     * after that page opened. The site says whether the PIN that opened the profile in use is still hers. Null when
     * neither is so: she confirms in the browser, or uses the code.
     */
    fun approveSelf(account: PersonalAccount, device: String, person: String?): Int? {
        val current = proof ?: return 403
        val hers = person != null && person == editing && proven(person)
        if (!hers && store.signIn() == signIn) return null
        return account.act("autorizar-perfil", JSONObject().put("device", device).put("proof", current).toString()).first
    }

    /**
     * A page of the site signed in as her, or null for the plain one, where she signs in. A QR's page approves a TV or
     * a change to a profile, and Ler QR (#3038) is there for every profile: in a Casa, it opens as her only when
     * [person], the profile the screens are in, is hers and the site says that what opened it still does. A page with no
     * profile open names nobody.
     */
    fun siteLink(account: PersonalAccount, path: String, person: String? = null): String? {
        val asks = isQrPath(path) && store.deviceToken() != null
        val hers = !asks || person != null && person == account.person() && proven(person)
        return if (hers) account.siteLink(path) else null
    }

    /**
     * Entrar na Casa of the Casa this phone is in (#3206): the password and the Link da Casa, with her own Conta's
     * token. The Conta alone does not say who has the phone: only when [person], the profile the screens are in, is
     * hers and the site says that what opened it still does.
     */
    fun householdShare(account: PersonalAccount, act: String, casa: String, person: String?): Pair<Int, String> {
        if (person == null || person != account.person() || !proven(person)) return 403 to ""
        return account.act("casa", JSONObject().put("acao", act).put("casa", casa).toString())
    }

    /** Whether the screens are in the profile of [person] and the site, asked now, says it still opens. */
    private fun proven(person: String) = store.provenInUse(person) { token, bearer -> opens(token, bearer, person) }

    private fun opens(token: String, bearer: String, person: String): Boolean {
        val (status, data) = send("perfis", token, bearer, null, within = brief)
        if (status !in 200..299) return false
        val profiles = JSONObject(data).getJSONArray("profiles")
        return (0 until profiles.length()).map(profiles::getJSONObject)
            .any { it.getString("person") == person && !it.optBoolean("locked") }
    }

    private val routes = PersonalRoutes(client, importFile)

    /** What is hers, in the profile of [person] that this phone has open (#3680): the Casa's bearer with the proofs of
     * the PINs, and whose profile it is. No Conta's token takes part. With [body], an action; else a read. */
    fun personal(person: String, path: String, query: Map<String, String>, body: String?): Pair<Int, String> {
        if (body == null) routes.checkRead(path, query) else routes.checkAct(path, signed = false)
        val token = store.deviceToken() ?: return 401 to ""
        if (!store.opens(person)) return 403 to ""
        val caller = PersonalRoutes.Caller(store.bearer(token), person)
        val answer = if (body == null) routes.get(path, query, caller) else routes.post(path, body, caller)
        if (answer.first == 401) {
            // Only the Casa's own route ends the access: a site from before #3680 does not know this bearer here.
            confirmAccess(token)
            return (if (store.deviceToken() == token) 503 else 401) to ""
        }
        // Left the Casa, or locked again, while it was on its way.
        return if (store.deviceToken() == token && store.opens(person)) answer else 403 to ""
    }

    private fun administer(token: String, body: JSONObject): Pair<Int, String> {
        val action = body.getString("action")
        if (action == "start") {
            proof = null
            editing = body.optString("personal").ifEmpty { null }
            signIn = store.signIn()
        }
        if (action != "files") recovery = null
        body.put("proof", proof)
        if (action == "exit") proof = null
        // What the site gives only with her own profile open here, by its PIN.
        val transfer = action in setOf("compartilhar", "files", "exportar", "backup", "preview", "restore", "cancel",
            "servico-lista", "servico-codigo", "servico-espera")
        val bearer = if (transfer) store.bearer(token) else token
        val checking = action == "files" && body.optString("step") == "status"
        if (action == "files" && !checking) {
            val bytes = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }
            recovery = bytes.joinToString("") { "%02x".format(it) }
            body.put("next", recovery)
        }
        val first = send("administrar", token, bearer, body.toString())
        // Only retry a read. A command may have committed before its reply was lost.
        val (status, data) = if (checking && first.first == 403 && recovery != null)
            send("administrar", token, bearer, body.put("proof", recovery).toString()) else first
        if (status !in 200..299) return status to ""
        val result = JSONObject(data)
        val next = result.remove("proof")
        recovery = null
        if (result.optBoolean("signedOut")) {
            proof = null
            store.revoke(token)
            return status to result.toString()
        }
        if (action == "playback") store.rememberSpoilers(token, result)
        if (action != "exit") proof = next as? String
        return status to result.toString()
    }

    // Only the receiver activity owns this proof. Never unlock the profile in the shared store.
    @Volatile var castProof: String? = null

    fun castRoster(token: String): JSONObject {
        val (status, data) = send("perfis", token, token, null)
        check(status == 200)
        return JSONObject(data)
    }

    fun castPin(token: String, person: String, pin: String): String {
        val body = JSONObject().put("person", person).put("pin", pin)
        val (status, data) = send("desbloquear", token, token, body.toString())
        pinRefused(status, data)?.let { throw it }
        check(status == 200)
        return JSONObject(data).getString("unlock")
    }

    fun castTitle(token: String, body: JSONObject, proof: String?): JSONObject {
        val (status, data) = send("transmitir", token, bearer(token, proof), body.toString())
        check(status == 200)
        val titles = org.json.JSONArray(data)
        return (0 until titles.length()).map { titles.getJSONObject(it) }.first {
            it.getString("film") == body.getString("film") &&
                it.optJSONObject("item")?.getString("episode") == (body.opt("episodeId") as? String)
        }
    }

    /** Relatórios de falha (#2930), with the Casa's token of [token] as [reporter] gives it. */
    val failures by lazy { FailureReports(client, store.waiting) }

    fun reporter(token: String) = bearer(token, castProof)

    /** Whose login says who she is: in a Casa, the Casa's of [token], which names no one by itself; with no Casa,
     * her own Conta's. A guest's report has neither, whoever this device belongs to. */
    fun reporter(guest: Boolean, token: String?, account: PersonalAccount): String? {
        if (guest) return null
        return token?.let(::reporter) ?: runCatching { account.reporter() }.getOrNull()
    }

    private fun bearer(token: String, proof: String?) = store.bearer(token) + (proof?.let { ".$it" } ?: "")

    fun request(action: String, token: String, body: String? = null, trace: PlaybackTrace.Attempt? = null, cancel: RaceCancel? = null): Pair<Int, String> {
        if (grant != null) return grant.ask(action, JSONObject(body ?: "{}")).also { trace?.received(it.first, null) }
        if (action == "administrar") return administer(token, JSONObject(requireNotNull(body)))
        if (action == "perfis") {
            proof = null
            recovery = null
            store.lockProfiles()
        }
        val bearer = bearer(token, castProof)
        val response = send(action, token, bearer, body, trace, cancel = cancel)
        val (status, data) = response
        if (status !in 200..299) return response
        if (action == "perfis") {
            val roster = JSONObject(data)
            store.rememberLocks(token, bearer, roster)
            runCatching { sync(token) }
            if (store.deviceToken() != token) return 401 to ""
            val profiles = roster.getJSONArray("profiles")
            for (i in 0 until profiles.length()) profiles.getJSONObject(i).remove("recovery")
            return status to roster.toString()
        }
        if (action == "meu-perfil" && body != null && JSONObject(body).optString("action") == "playback")
            store.rememberSpoilers(token, JSONObject(data))
        if (action != "desbloquear") return response
        val input = JSONObject(requireNotNull(body))
        store.unlock(token, input.getString("person"), JSONObject(data).getString("unlock"), input.getString("pin"))
        if (store.hasEvents() || store.hasDeliveryAccess()) {
            refreshDownloads()
            if (store.deviceToken() != token) return 401 to ""
        }
        runCatching { drain(token) }
        return status to "{}"
    }

    /** Whether [pin] opened her Downloads. The site's refusal is a [PinRefused]; false when nothing says why. */
    fun unlockDownloads(person: String, pin: String): Boolean {
        val token = store.enrollmentToken(person) ?: return store.unlockLocal(person, pin)
        if (!pin.matches(Regex("[0-9]{4}"))) return false
        val body = JSONObject().put("person", person).put("pin", pin)
        if (token.startsWith("local.") && token.count { it == '.' } == 2) {
            val request = Request.Builder().url("$ORIGIN/api/tv/desbloquear")
                .header("Authorization", "Bearer $token")
                .post(body.toString().toRequestBody("application/json".toMediaType())).build()
            client.newCall(request).execute().use {
                if (it.code == 429) throw checkNotNull(pinRefused(it.code, it.body?.string().orEmpty()))
                if (!it.isSuccessful || !JSONObject(it.body!!.string()).optBoolean("confirmed")) return false
            }
        } else {
            val (status, data) = send("desbloquear", token, store.bearer(token), body.toString())
            pinRefused(status, data)?.let { throw it }
            if (status !in 200..299 || (JSONObject(data).opt("unlock") as? String).isNullOrBlank()) return false
        }
        return store.enrollLocal(token, person, pin)
    }

    /** Asks the site with [token] whether this device is still in its Casa. Its refusal ends the access, as in any other
     * request; no answer, or an error of the site, changes nothing. */
    fun confirmAccess(token: String) {
        try {
            send("perfis", token, store.bearer(token), null, within = brief)
        } catch (_: java.io.IOException) {
            // The live connection comes back by itself, and is refused again if it has to be.
        }
    }

    fun refreshDownloads() {
        runCatching { finishDepartures() }
        val token = store.deviceToken() ?: return
        val bearer = store.bearer(token)
        val (status, data) = try {
            // Her files are here: a silent server never holds them for long (#3170).
            send("perfis", token, bearer, null, within = brief)
        } catch (_: java.io.IOException) {
            return
        }
        if (status in 200..299) {
            store.rememberLocks(token, bearer, JSONObject(data))
            runCatching { sync(token) }
        }
    }

    private fun send(action: String, token: String, bearer: String, body: String?, trace: PlaybackTrace.Attempt? = null, within: OkHttpClient? = null,
        cancel: RaceCancel? = null): Pair<Int, String> {
        // Membership edits use the live Casa roster. Finder
        // validates additions and removals under the current approval.
        val input = body?.let(::JSONObject)?.takeUnless {
            action == "administrar" && it.optString("action") in setOf("por", "tirar")
        }
        if (action != "sair" && !store.authorized(token, input)) return 403 to ""
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action").header("Authorization", "Bearer $bearer")
        if (action == "perfis") builder.header("X-Finder-Delivery", "1")
        val upload = when {
            action == "importar" -> importFile.upload(requireNotNull(input))
            action == "administrar" && input?.optString("action") in setOf("preview", "files") && input != null -> importFile.upload(input)
            else -> null
        }
        if (action != "perfis") builder.post(upload ?: (body ?: "{}").toRequestBody("application/json".toMediaType()))
        val transport = within ?: when (action) {
            "resolver", "conferir" -> resolver
            "prateleiras", "perfil-fundo", "sessao", "importar", "administrar" -> recommendations
            "legendas" -> brief
            "explorar", "buscar", "titulo" -> if (phone) browsing else client
            else -> client
        }
        if (transport === resolver) builder.tag(this)
        val call = transport.newCall(builder.build())
        // A call that is cancelled before it begins asks for nothing.
        cancel?.onCancel(call::cancel)
        return call.execute().use {
            trace?.received(it.code, it.header("Finder-Resolver"), it.header("Finder-Discovery"))
            store.revokeIfRejected(token, it.code)
            val readable = it.isSuccessful || (action == "posicao" && it.code == 400) || (it.code == 409 && action == "sincronizar") ||
                (it.code in setOf(403, 429) && action == "desbloquear") ||
                // Why a Continuar no app is refused (#2571): the right profile can still take it.
                (it.code in setOf(403, 404, 409) && action == "retomar")
            if (readable && action != "sair" && !store.authorized(token, input)) return 403 to ""
            if (action == "resolver" && !it.isSuccessful) {
                val header = it.header("X-Finder-Error")
                val raw = try { it.body?.string().orEmpty() } catch (_: java.io.IOException) { "" }
                val answer = runCatching { JSONObject(raw) }.getOrNull()
                val reason = answer?.opt("error") as? String
                val error = if (reason != null && (PlaybackRecovery.kind(reason) != "unknown" || reason == "torrent_only"))
                    reason
                else PlaybackRecovery.unnamedFailure(it.code, header)
                throw PlaybackFailure(error, answer?.optInt("tried") ?: 0, it.code, answer != null,
                    answer?.optJSONObject("failures"), answer?.optJSONObject("asks"), lookOf(answer), answer?.optJSONObject("notAired"),
                    answer?.takeIf { it.optBoolean("cameraOnly") }?.optJSONArray("sourceDetails"))
            }
            it.code to if (readable) it.body?.string().orEmpty() else ""
        }
    }

    fun cancelResolution() {
        val dispatcher = resolver.dispatcher
        for (call in dispatcher.runningCalls() + dispatcher.queuedCalls()) {
            if (call.request().tag() === this) call.cancel()
        }
    }

    fun resolve(token: String, body: JSONObject, trace: PlaybackTrace.Attempt? = null, cancel: RaceCancel? = null) =
        post("resolver", token, body, trace, cancel)

    /** Has the server look at the files a play of [body] would try (#5015), until it is done or [cancel]. */
    fun lookAhead(token: String, body: JSONObject, cancel: RaceCancel) =
        send("conferir", token, bearer(token, castProof), body.toString(), cancel = cancel).first in 200..299

    fun position(token: String, body: JSONObject) = post("posicao", token, body)

    private val privateSubtitle = Regex(Regex.escape(ORIGIN) + "/api/legendas/i-[a-f0-9]{32}[.]vtt")
    private val sidecars by lazy { brief.newBuilder().followRedirects(false).build() }

    /** The private file needs the same pairing and PIN proofs as its listing.
     * Keep those off public files, redirects and persisted subtitle addresses. */
    fun webVtt(url: String, cancel: RaceCancel): ByteArray {
        val request = Request.Builder().url(url)
        if (privateSubtitle.matches(url)) {
            val token = store.deviceToken() ?: throw Refusal(401)
            request.header("Authorization", "Bearer " + bearer(token, castProof))
        }
        return sidecars.newCall(request.build()).also { cancel.onCancel(it::cancel) }.execute().use {
            if (!it.isSuccessful) throw Refusal(it.code)
            val source = it.body!!.source()
            require(!source.request(8L * 1024 * 1024 + 1))
            source.readByteArray()
        }
    }

    fun subtitles(token: String, body: JSONObject, cancel: RaceCancel? = null) =
        post("legendas", token, JSONObject(body.toString()).put("privateSubtitles", true), cancel = cancel)

    private fun post(action: String, token: String, body: JSONObject, trace: PlaybackTrace.Attempt? = null, cancel: RaceCancel? = null): JSONObject {
        val (status, source) = request(action, token, body.toString(), trace, cancel)
        if (action == "resolver" && status !in 200..299)
            throw PlaybackFailure(PlaybackRecovery.httpFailure(status), status = status)
        if (action == "posicao" && status == 400) {
            val reason = runCatching { JSONObject(source).optString("reason") }.getOrNull()
            throw Refusal(status, reason?.takeIf { it in setOf("invalid_target", "invalid_viewers",
                "invalid_checkpoint", "invalid_revisions", "invalid_progress", "stale_revisions", "invalid_selection") })
        }
        if (status !in 200..299) throw Refusal(status)
        return JSONObject(source)
    }

    fun save(action: String, token: String, body: JSONObject) =
        request(action, token, body.toString()).first in 200..299

    fun saveViewing(token: String, body: JSONObject): Boolean {
        val ids = store.saveViewing(token, body)
        try { sendViewings(token) } catch (_: java.io.IOException) { /* Retain the original IDs. */ }
        return !store.pendingViewing(ids)
    }

    fun exitEdits(person: String, op: String): Boolean {
        require(op in setOf("pending", "sync", "discard"))
        if (!store.active(person)) return false
        if (op == "sync") {
            val token = requireNotNull(store.deviceToken())
            store.sendViewings(token, person) { entry ->
                request("sincronizar", token, entry.toString())
            }
        }
        return store.exitViewings(person, op == "discard")
    }

    /** Takes the playback starts that wait off this device, as she signs out. What it gives tries each once, by the
     * access they were played with, for [LEFT_MS] in all. Nothing waits for it, and the next login never sends them. */
    fun leaveStarts(): () -> Unit {
        val token = store.deviceToken()
        val left = store.starts.take()
        return tell@{
            if (token == null) return@tell
            val until = System.nanoTime() + LEFT_MS * 1_000_000
            for (report in left) {
                val room = (until - System.nanoTime()) / 1_000_000
                if (room <= 0) return@tell startNotTold("timeout")
                val request = Request.Builder().url("$ORIGIN/api/tv/desfecho").header("Authorization", "Bearer $token")
                    .post(JSONObject().put("start", report).toString().toRequestBody("application/json".toMediaType())).build()
                try {
                    val status = client.newBuilder().callTimeout(room, java.util.concurrent.TimeUnit.MILLISECONDS).build()
                        .newCall(request).execute().use { it.code }
                    if (status !in 200..299) startNotTold("HTTP $status")
                } catch (error: java.io.IOException) {
                    // With no network for one there is none for the others.
                    return@tell startNotTold(error.kind())
                }
            }
        }
    }

    fun disconnect(): () -> Unit {
        val legacy = store.deviceToken()?.takeUnless { store.hasDeliveryAccess() }
        val starts = leaveStarts()
        store.disconnect()
        return {
            // Before the site ends the access.
            starts()
            if (legacy != null) request("sair", legacy)
            finishDepartures()
        }
    }

    @Synchronized fun finishDepartures() = store.finishDepartures { bearer, row ->
        val action = if (row == null) "sair" else "sincronizar"
        val request = Request.Builder().url("$ORIGIN/api/tv/$action")
            .header("Authorization", "Bearer $bearer")
            .post((row ?: JSONObject()).toString().toRequestBody("application/json".toMediaType())).build()
        client.newCall(request).execute().use { it.code to (it.body?.string() ?: "{}") }
    }

    fun sendViewings(token: String) {
        store.sendViewings(token) { entry -> request("sincronizar", token, entry.toString()) }
    }

    private fun sync(token: String) {
        sendViewings(token)
        store.sync(token) { entry -> request("sincronizar", token, entry.toString()).first }
    }

    fun drain(token: String) {
        store.drain(token) { entry -> request("assistida", token, entry.toString()).first }
    }

    fun transfer(token: String, household: String, film: Download, pending: DownloadStore.Pending,
                 connected: (Long, String) -> Unit = { _, _ -> }, chose: (JSONObject) -> Unit = {}, progress: (Long) -> Unit) {
        val body = JSONObject().put("film", film.show ?: film.id).put("household", household)
            .put("attendees", org.json.JSONArray().put(film.person))
        if (film.show != null) body.put("season", film.season).put("episode", film.number)
        if (film.quality != 0) body.put("quality", film.quality)
        val source = resolve(token, body)
        chose(source)
        val url = source.getString("url")
        val request = Request.Builder().url(url).build()
        val call = client.newCall(request)
        checkNotNull(store.monitor(token, body, call::cancel)).use {
            call.execute().use {
                if (it.code != 200) throw PlaybackFailure(FILE_REFUSED, status = it.code)
                val media = requireNotNull(it.body)
                val length = media.contentLength()
                if (length > 0) connected(length, if (source.has("file")) "debrid" else "direct")
                pending.copy(media.byteStream(), length) { size -> progress(size * 100 / length) }
            }
        }
    }
}
