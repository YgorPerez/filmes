package cloud.temestudo.finder

import android.content.Context
import java.security.MessageDigest
import javax.crypto.SecretKey
import org.json.JSONObject

const val ORIGIN = BuildConfig.ORIGIN

class FinderStore(context: Context, key: ((String) -> SecretKey)? = null) {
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
        pairing = token
        proofs[person] = proof
    }

    fun bearer(token: String) = synchronized(proofs) {
        if (token == pairing) token + proofs.values.joinToString("") { ".$it" } else token
    }

    // Only the lock flags survive process death. A protected download needs
    // an online unlock each time the viewer opens that library.
    fun rememberLocks(response: JSONObject) {
        val profiles = response.getJSONArray("profiles")
        val flags = preferences.read(2)?.let(::JSONObject) ?: JSONObject()
        for (i in 0 until profiles.length()) {
            val profile = profiles.getJSONObject(i)
            val person = profile.getString("person")
            if (profile.optBoolean("locked")) flags.put(person, true) else flags.remove(person)
        }
        preferences.write(2, flags.toString())
    }

    fun locked(person: String) = synchronized(proofs) {
        person !in proofs && preferences.read(2)?.let { JSONObject(it).optBoolean(person) } == true
    }

    fun deviceToken() = preferences.read(0)

    fun beginDownload(token: String, film: Download) =
        downloads.Pending(film) { token == deviceToken() }

    fun revoke(token: String) = synchronized(DownloadStore.lock) {
        if (token == deviceToken()) {
            lockProfiles()
            preferences.write(0, null)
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
        while (entries.length() > 0) {
            if (deviceToken() != token) return
            val status = post(entries.getJSONObject(0))
            if (status !in 200..299) {
                revokeIfRejected(token, status)
                return
            }
            entries.remove(0)
            preferences.write(1, if (entries.length() == 0) null else saved.toString())
        }
    }
}
