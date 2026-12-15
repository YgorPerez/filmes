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

    fun deviceToken() = preferences.read(0)

    fun beginDownload(token: String, film: Download) =
        downloads.Pending(film) { token == deviceToken() }

    fun revoke(token: String) = synchronized(DownloadStore.lock) {
        if (token == deviceToken()) {
            check(downloads.discardInterrupted())
            downloads.saveJobs(emptyList())
            preferences.write(0, null)
        }
    }

    fun signOut() = synchronized(DownloadStore.lock) {
        downloads.clear()
        preferences.write(0, null)
    }

    fun pair(token: String) = synchronized(DownloadStore.lock) {
        check(downloads.profiles().isEmpty()) { "Sign out before replacing this pairing" }
        check(downloads.discardInterrupted())
        downloads.saveJobs(emptyList())
        preferences.write(0, token)
    }

    fun quality() = settings.read()

    // The 1085 WatchDelivery envelope. Never send one Casa's activity to another.
    // Leave even a rejected entry in place for recovery. The server deduplicates
    // an ambiguous acknowledgement by person, film and day (ADR 0014).
    @Synchronized fun drain(post: (JSONObject) -> Int) {
        val token = deviceToken() ?: return
        val saved = preferences.read(1)?.let(::JSONObject) ?: return
        val id = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        if (saved.getString("pairing") != id) return
        val entries = saved.getJSONArray("entries")
        while (entries.length() > 0) {
            if (post(entries.getJSONObject(0)) !in 200..299) return
            entries.remove(0)
            preferences.write(1, if (entries.length() == 0) null else saved.toString())
        }
    }
}
