package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.security.MessageDigest
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * The torrent or link each title last played from and where it stopped (#2846, #2889): its next play
 * starts from the bytes the device kept, or from the link, before the server or the torrent answer. In the app's cache, for [KEPT_MS],
 * the [KEPT] newest; the app's own cache clearing and leaving the account delete them.
 */
internal class LastPlays(private val folder: File, private val now: () -> Long = System::currentTimeMillis) {
    /** [synced] is the last position the server had from this device: another one there came from elsewhere. */
    class Play(val source: JSONObject, val position: Int, val synced: Int, val delay: Long?)

    private fun source(key: String) = File(folder, "$key.json")
    private fun place(key: String) = File(folder, "$key.at")

    @Synchronized fun of(key: String): Play? {
        if (now() - source(key).lastModified() > KEPT_MS) return null
        return runCatching {
            val at = JSONObject(place(key).readText())
            Play(JSONObject(source(key).readText()), at.getInt("position"), at.getInt("synced"),
                if (at.has("delay")) at.getLong("delay") else null)
        }.getOrNull()
    }

    @Synchronized fun save(key: String, source: JSONObject) {
        write(source(key), source)
        folder.listFiles().orEmpty().filter { it.name.endsWith(".json") }.sortedByDescending { it.lastModified() }
            .drop(KEPT).forEach { forget(it.name.removeSuffix(".json")) }
    }

    /** Where the title is now. One not saved, or already forgotten, stays so. */
    @Synchronized fun moved(key: String, position: Int, synced: Int, delay: Long?) {
        if (source(key).exists())
            write(place(key), JSONObject().put("position", position).put("synced", synced).put("delay", delay))
    }

    @Synchronized fun forget(key: String) {
        source(key).delete()
        place(key).delete()
    }

    private fun write(file: File, value: JSONObject) {
        runCatching {
            folder.mkdirs()
            val written = File(folder, file.name + ".new")
            written.writeText(value.toString())
            written.setLastModified(now())
            // On Windows renameTo refuses an existing target, leaving the first
            // file in place after a voice or quality switch.
            if (!written.renameTo(file)) {
                if (android.os.Build.VERSION.SDK_INT < 26) throw IOException("rename")
                java.nio.file.Files.move(written.toPath(), file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            }
        }.onFailure { android.util.Log.w("Finder", "replay write: ${it.javaClass.simpleName}") }
    }

    companion object {
        private const val KEPT_MS = 7 * 24 * 3_600_000L
        private const val KEPT = 20
        fun folder(cache: File) = File(cache, "last-plays")

        /** Everything a source is chosen for: who watches what, on which account, with which preferences. */
        fun key(vararg parts: Any?): String = MessageDigest.getInstance("SHA-256")
            .digest(JSONArray(parts.map { it?.toString() }).toString().encodeToByteArray())
            .joinToString("") { "%02x".format(it) }
    }
}

/**
 * The address of a torrent's file while the engine is still opening it (#2846). The player opens [url];
 * what the device kept plays, and the first byte it lacks waits here for the engine's own address.
 */
internal class EngineAddress(hash: String, file: Int) : AutoCloseable {
    // Nothing listens there: only EngineUpstream reads it.
    val url = "http://127.0.0.1:1/$hash/$file"
    private val real = CompletableFuture<String>()
    /** The player asked for a byte the device lacks, and still waits for it. */
    @Volatile var waited = false
        private set

    init {
        open[url] = this
    }

    fun give(address: String) {
        real.complete(address)
    }

    fun fail(error: Throwable) {
        real.completeExceptionally(error)
    }

    private fun await(): String {
        waited = !real.isDone
        try {
            return real.get(WAIT_S, TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            throw InterruptedIOException()
        } catch (error: ExecutionException) {
            throw IOException(error.cause)
        } catch (error: java.util.concurrent.TimeoutException) {
            throw IOException(error)
        } finally {
            waited = false
        }
    }

    override fun close() {
        open.remove(url, this)
        fail(IOException("closed"))
    }

    companion object {
        private const val WAIT_S = 90L
        private val open = ConcurrentHashMap<String, EngineAddress>()
        fun of(uri: Uri): String? = open[uri.toString()]?.await()
    }
}

/** Reads a torrent's file from the engine, once it is open. The cache above sees one address throughout. */
internal class EngineUpstream(private val upstream: DataSource.Factory) : DataSource.Factory {
    override fun createDataSource(): DataSource {
        val source = upstream.createDataSource()
        return object : DataSource by source {
            private var asked: Uri? = null
            override fun open(spec: DataSpec): Long {
                val address = EngineAddress.of(spec.uri) ?: return source.open(spec)
                asked = spec.uri
                return source.open(spec.withUri(Uri.parse(address)))
            }
            override fun getUri() = asked ?: source.uri
            // Kotlin's delegation leaves out a Java interface's default methods.
            override fun getResponseHeaders() = source.responseHeaders
            override fun close() {
                asked = null
                source.close()
            }
        }
    }
}
