package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.PublicKey
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

internal fun Context.bundleUpdates(): BundleUpdates? = runCatching {
    fun asset(name: String) = assets.open(name).bufferedReader().use { it.readText() }
    val pin = Base64.decode(asset("ota.pub"), Base64.DEFAULT)
    BundleUpdates(this, asset("runtime.txt"), KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(pin)))
}.getOrNull()

internal class BundleUpdates(context: Context, private val runtime: String, private val key: PublicKey) {
    private val prefs = context.getSharedPreferences("finder_updates", 0)
    private val folder = File(context.noBackupFilesDir, "bundles")
    private val channel get() = prefs.getString("channel", null) ?: "estavel"
    var version = BuildConfig.VERSION_CODE
        private set
    private var trial: String? = null

    private fun verified(entry: JSONObject, track: String): Boolean = runCatching {
        val code = entry.getInt("code")
        val meta = entry.getJSONObject(track)
        val hash = meta.getString("sha256")
        code > BuildConfig.VERSION_CODE && meta.getString("runtime") == runtime &&
            Signature.getInstance("SHA256withRSA").run {
                initVerify(key)
                update("finder-v1:$track:$code:$runtime:$hash".toByteArray())
                verify(Base64.decode(meta.getString("signature"), Base64.DEFAULT))
            }
    }.getOrDefault(false)

    fun accepts(entry: JSONObject, track: String): Boolean {
        val code = entry.getInt("code")
        return track == channel && code > version && code > prefs.getInt("failed", 0) &&
            code >= prefs.getInt("highest", 0) && verified(entry, track)
    }

    private fun valid(file: File, entry: JSONObject, track: String): Boolean {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(32768)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) } == entry.getJSONObject(track).getString("sha256")
    }

    private fun file(entry: JSONObject) = File(folder, "${entry.getInt("code")}.bundle")

    fun prepared(entry: JSONObject, track: String): Boolean {
        val pending = prefs.getString("pending", null)?.let { JSONObject(it) } ?: return false
        return pending.getInt("code") == entry.getInt("code") && verified(pending, track) && file(pending).isFile
    }

    @Synchronized fun stage(entry: JSONObject, track: String, input: InputStream): Boolean {
        if (!accepts(entry, track)) return false
        folder.mkdirs()
        val temp = File.createTempFile("download", ".tmp", folder)
        try {
            temp.outputStream().use { out ->
                val buffer = ByteArray(32768)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > 16 * 1024 * 1024) return false
                    out.write(buffer, 0, count)
                }
                out.fd.sync()
            }
            if (!valid(temp, entry, track) || !accepts(entry, track) || !temp.renameTo(file(entry))) return false
            return prefs.edit().putString("pending", entry.toString()).putInt("highest", entry.getInt("code")).commit()
        } finally {
            temp.delete()
        }
    }

    // A trial is never the fallback until React has committed a usable screen.
    fun launch(safe: Boolean): File? {
        val track = channel
        fun read(slot: String) = prefs.getString(slot, null)?.let { JSONObject(it) }
        read("trial")?.let {
            if (!prefs.edit().putInt("failed", it.getInt("code")).remove("trial").commit()) return null
        }
        val active = read("active")
        val pending = read("pending")
        folder.listFiles()?.filter { it != active?.let(::file) && it != pending?.let(::file) }?.forEach { it.delete() }
        for (entry in listOfNotNull(pending?.takeIf { safe }, active)) {
            val path = file(entry)
            if (!verified(entry, track)) continue
            if (!path.isFile || !runCatching { valid(path, entry, track) }.getOrDefault(false)) {
                if (entry === pending) prefs.edit().remove("pending").commit()
                continue
            }
            if (entry === pending) {
                if (!prefs.edit().remove("pending").putString("trial", entry.toString()).commit()) continue
                trial = entry.toString()
            }
            version = entry.getInt("code")
            return path
        }
        return null
    }

    fun ready() {
        trial?.let {
            if (prefs.edit().putString("active", it).remove("trial").commit()) trial = null
        }
    }
}
