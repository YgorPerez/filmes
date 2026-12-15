package cloud.temestudo.finder

import android.content.Context
import java.security.MessageDigest
import javax.crypto.SecretKey
import org.json.JSONObject

const val ORIGIN = BuildConfig.ORIGIN

class FinderStore(context: Context, private val now: () -> Long = System::currentTimeMillis, key: ((String) -> SecretKey)? = null) {
    private val preferences = ProtectedProfilePreferences(context, "finder_device", "finder_device_$ORIGIN", key)
    private val settings = FinderQualitySettings(context)
    private val downloads = DownloadStore(context)

    // Activities and the bridge share proofs in memory only, scoped to this pairing.
    private companion object {
        val proofs = mutableMapOf<String, String>()
        var pairing: String? = null
    }

    fun lockProfiles() = synchronized(proofs) {
        proofs.clear()
        pairing = null
    }

    fun unlock(token: String, person: String, proof: String) = synchronized(proofs) {
        check(token == deviceToken())
        if (pairing != token) lockProfiles()
        val flags = preferences.read(2)?.let(::JSONObject) ?: JSONObject()
        preferences.write(2, flags.put(person, true).toString())
        pairing = token
        proofs[person] = proof
    }

    private fun expireProofs() {
        val time = now()
        proofs.entries.removeAll { (_, proof) -> (proof.take(13).toLongOrNull() ?: 0) <= time }
    }

    fun bearer(token: String) = synchronized(proofs) {
        expireProofs()
        if (token == pairing) token + proofs.values.joinToString("") { ".$it" } else token
    }

    // A profile returned without a lock may have been opened by the supplied proof.
    // Never turn that temporary access into a persistent offline permission.
    fun rememberLocks(token: String, sent: String, response: JSONObject) = synchronized(proofs) {
        check(deviceToken() == token && bearer(token) == sent)
        val profiles = response.getJSONArray("profiles")
        val flags = JSONObject()
        for (i in 0 until profiles.length()) {
            val profile = profiles.getJSONObject(i)
            val person = profile.getString("person")
            if (profile.optBoolean("locked")) proofs.remove(person)
            flags.put(person, profile.optBoolean("locked") || person in proofs)
        }
        proofs.keys.retainAll(flags.keys().asSequence().toSet())
        preferences.write(2, flags.toString())
    }

    fun locked(person: String) = synchronized(proofs) {
        expireProofs()
        person !in proofs && preferences.read(2)?.let { JSONObject(it).optBoolean(person, true) } != false
    }

    fun deviceToken() = preferences.read(0)

    fun libraryIfUnlocked(person: String) =
        if (locked(person)) null else downloads.library(person)

    fun library(person: String) = checkNotNull(libraryIfUnlocked(person))

    fun localFile(person: String, film: String) =
        if (locked(person)) null else downloads.file(person, film)

    fun beginDownload(token: String, film: Download) =
        downloads.Pending(film) { token == deviceToken() }

    fun revoke(token: String) = synchronized(DownloadStore.lock) {
        if (token == deviceToken()) {
            lockProfiles()
            preferences.write(0, null)
            downloads.saveJobs(emptyList())
            check(downloads.discardInterrupted())
        }
    }

    fun revokeIfRejected(token: String, status: Int) {
        if (status == 401 || status == 410) revoke(token)
    }

    fun signOut() = synchronized(DownloadStore.lock) {
        lockProfiles()
        preferences.write(2, null)
        downloads.clear()
        preferences.write(0, null)
    }

    fun pair(token: String) = synchronized(DownloadStore.lock) {
        check(deviceToken() == null && downloads.profiles().isEmpty()) { "Sign out before replacing this pairing" }
        check(downloads.discardInterrupted())
        downloads.saveJobs(emptyList())
        preferences.write(0, token)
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

    // The 1085 WatchDelivery envelope. Never send one Casa's activity to another.
    // Leave even a rejected entry in place for recovery. The server deduplicates
    // an ambiguous acknowledgement by person, film and day (ADR 0014).
    @Synchronized fun drain(token: String, post: (JSONObject) -> Int) {
        val saved = preferences.read(1)?.let(::JSONObject) ?: return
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
                if (person in blocked) {
                    i++
                    continue
                }
                val single = JSONObject(entry.toString()).put("viewers", org.json.JSONArray().put(viewer))
                when (val status = post(single)) {
                    in 200..299 -> {
                        viewers.remove(i)
                        if (viewers.length() == 0) entries.remove(index)
                        preferences.write(1, if (entries.length() == 0) null else saved.toString())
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
