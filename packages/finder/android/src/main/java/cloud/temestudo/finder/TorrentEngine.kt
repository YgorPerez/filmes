package cloud.temestudo.finder

import android.app.ActivityManager
import android.content.Context
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/** rivulet-engine's C ABI, through `engine/engine_jni.c`. Absent from a `-PfinderNoEngine` build. */
internal object TorrentEngineNative {
    val loaded: Boolean = runCatching {
        System.loadLibrary("rivulet-engine")
        System.loadLibrary("engine-jni")
    }.isSuccess

    /** Runs the server until [stop]: 0 after a stop, 1 on an error, 2 when one already runs. */
    @JvmStatic external fun start(logPath: String, settings: String): Int
    @JvmStatic external fun stop(): Int
}

/** The engine's HTTP server, on the loopback. */
internal interface EngineServer {
    /** Starts it and waits until it answers; its base URL, ending in `/`. */
    fun start(): HttpUrl
    fun stop()
}

/** The engine could not run on this device: trying another torrent will not help. */
internal class EngineUnavailable(cause: Throwable? = null) : IOException("Torrent engine unavailable", cause)

/** This torrent gave no metadata or no file: another one may play. */
internal open class TorrentUnavailable(message: String) : IOException(message)

/** Somebody shares the torrent and sent nothing yet: a later try may play it (#2794). */
internal class TorrentQuiet : TorrentUnavailable("no bytes")

/**
 * The torrents this device plays without debrid (#1937). Media3 reads
 * `http://127.0.0.1:<port>/<infoHash>/<fileIdx>` from the engine, which downloads the pieces
 * the player asks for and uploads to the swarm while the torrent is open, as Stremio's server
 * does. Closing the last open torrent stops the engine, unless a player on screen keeps it up
 * ([stay]): nothing seeds after playback, and its piece cache, in memory, goes with it.
 */
internal class TorrentEngine(
    private val server: EngineServer, client: OkHttpClient, private val silentMs: Long = SILENT_MS,
) {
    // Metadata from a slow swarm takes a while; the engine bounds the create itself.
    private val http = client.newBuilder().readTimeout(90, TimeUnit.SECONDS).build()
    private val opened = mutableSetOf<String>()
    private var base: HttpUrl? = null

    /** The running engine, started for [key] (a torrent's hash, or a relay's). */
    private fun hold(key: String): HttpUrl = synchronized(this) {
        val running = base ?: try {
            server.start()
        } catch (error: Exception) {
            throw EngineUnavailable(error)
        }.also { base = it }
        opened += key
        running
    }

    /**
     * Starts the engine and keeps it up with nothing open, until [close] of the key given: it finds the
     * peers of a torrent sooner when it already knows the DHT, which a restart forgets (#2794). Blocks.
     */
    fun stay(viewing: Int): String = (STAY + viewing).also(::hold)

    /**
     * Opens an HTTPS file (a Real-Debrid link) through the engine's `/proxy/stream`, so the app
     * reads its bytes the same way it reads a torrent's (#1942: the subtitles' hash; the later
     * fingerprints and syncing). Gives the URL the player reads and the key [close] takes. Blocks.
     */
    fun relay(link: String): Pair<String, String> {
        require(link.toHttpUrlOrNull() != null)
        val key = RELAY + Integer.toHexString(link.hashCode()) + "-" + link.length
        val root = hold(key)
        val url = root.newBuilder().addPathSegments("proxy/stream").addQueryParameter("d", link).build()
        return url.toString() to key
    }

    /** Opens the torrent the server chose and gives the URL the player reads. Blocks. */
    fun open(torrent: JSONObject, onCall: (okhttp3.Call) -> Unit = {}): String {
        val hash = torrent.getString("infoHash").lowercase()
        require(hash.matches(Regex("[0-9a-f]{40}")))
        val index = if (torrent.isNull("fileIdx")) null else torrent.getInt("fileIdx")
        val root = hold(hash)
        try {
            val file = create(root, hash, index, torrent.optJSONArray("trackers"), onCall)
            return root.newBuilder().addPathSegment(hash).addPathSegment(file.toString()).build().toString()
        } catch (error: Exception) {
            close(hash)
            throw if (error is EngineUnavailable) error else TorrentUnavailable(error.message ?: "create")
        }
    }

    private fun create(root: HttpUrl, hash: String, index: Int?, trackers: JSONArray?, onCall: (okhttp3.Call) -> Unit): Int {
        val sources = JSONArray()
        for (i in 0 until (trackers?.length() ?: 0)) sources.put("tracker:" + trackers!!.getString(i))
        sources.put("dht:$hash")
        val body = JSONObject()
            .put("torrent", JSONObject().put("infoHash", hash))
            .put("peerSearch", JSONObject().put("sources", sources).put("min", 40).put("max", 150))
            .put("guessFileIdx", index == null)
        val request = Request.Builder().url(root.newBuilder().addPathSegment(hash).addPathSegment("create").build())
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        http.newCall(request).also(onCall).execute().use { reply ->
            if (!reply.isSuccessful) throw TorrentUnavailable("create ${reply.code}")
            val stats = JSONObject(reply.body!!.string())
            val files = stats.optJSONArray("files")?.length() ?: 0
            val file = index ?: stats.optInt("guessedFileIdx", -1)
            if (file !in 0 until files) throw TorrentUnavailable("no file $file of $files")
            return file
        }
    }

    /**
     * Waits for both ends of [url], an open torrent's file: a peer that gave the metadata may send
     * nothing more, and the player reads the index at the end before it shows anything (#2780). One
     * still sending nothing after [SILENT_MS] is given up; one on its way has [WAITS] times that. The
     * bytes stay in the engine's cache, where the player reads them. Blocks.
     */
    fun bothEnds(url: String, onCall: (okhttp3.Call) -> Unit = {}) {
        val hash = url.toHttpUrlOrNull()!!.pathSegments.first()
        val waiting = http.newBuilder().callTimeout(silentMs, TimeUnit.MILLISECONDS).build()
        /** Reads the start of [range]; the file's length, or null when the engine does not say. */
        fun read(range: String): Long? {
            val request = Request.Builder().url(url).header("Range", "bytes=$range").build()
            return waiting.newCall(request).also(onCall).execute().use { reply ->
                if (!reply.isSuccessful || !reply.body!!.source().request(1)) throw TorrentUnavailable("bytes ${reply.code}")
                reply.header("Content-Range")?.substringAfterLast('/')?.toLongOrNull()
            }
        }
        var length: Long? = null
        for (wait in 1..WAITS) {
            try {
                val size = length ?: read("0-${END_BYTES - 1}")?.also { length = it } ?: return
                if (size > END_BYTES) read("${size - END_BYTES}-${size - 1}")
                return
            } catch (error: java.io.InterruptedIOException) {
                val seen = observe(hash)
                if (wait < WAITS && seen != null && seen.throughput > 0) continue
                throw if (seen != null && seen.peers > 0) TorrentQuiet() else TorrentUnavailable("no bytes")
            } catch (error: IOException) {
                throw if (error is TorrentUnavailable) error else TorrentUnavailable(error.message ?: "bytes")
            }
        }
    }

    /** What the engine sees of an open torrent: its peers and the bytes a second they send. Blocks. */
    fun observe(infoHash: String): TorrentObservation? {
        val hash = infoHash.lowercase()
        val root = synchronized(this) { base.takeIf { hash in opened } } ?: return null
        val url = root.newBuilder().addPathSegment(hash).addPathSegment("stats.json").build()
        return runCatching {
            http.newCall(Request.Builder().url(url).build()).execute().use { reply ->
                if (!reply.isSuccessful) null else TorrentObservation.of(JSONObject(reply.body!!.string()))
            }
        }.getOrNull()
    }

    /** Removes the torrent, or forgets the relay or the viewing; with none left, stops the engine. */
    fun close(infoHash: String) {
        val hash = infoHash.lowercase()
        val root = synchronized(this) {
            if (!opened.remove(hash)) return
            base
        } ?: return
        if (!hash.startsWith(RELAY) && !hash.startsWith(STAY)) runCatching {
            val url = root.newBuilder().addPathSegment(hash).addPathSegment("remove").build()
            http.newCall(Request.Builder().url(url).build()).execute().close()
        }
        synchronized(this) {
            if (opened.isEmpty() && base != null) {
                base = null
                runCatching { server.stop() }
            }
        }
    }

    companion object {
        private const val RELAY = "relay-"
        private const val STAY = "stay-"
        private const val END_BYTES = 65_536
        /** A peer lets a new one in within some 10 seconds. */
        private const val SILENT_MS = 12_000L
        /** Waits of [SILENT_MS] for a torrent on its way: a piece of 16 MB is read only once whole. */
        private const val WAITS = 3
        @Volatile private var shared: TorrentEngine? = null

        /** The process's one engine (a c-shared Go library cannot be loaded twice); none without it. */
        fun of(context: Context, client: OkHttpClient): TorrentEngine? {
            if (!TorrentEngineNative.loaded) return null
            return shared ?: synchronized(this) {
                shared ?: TorrentEngine(NativeEngineServer(context.applicationContext, client), client).also { shared = it }
            }
        }
    }
}

/** The engine inside the app process, its server on a free loopback port. */
internal class NativeEngineServer(private val context: Context, client: OkHttpClient) : EngineServer {
    private val probe = client.newBuilder().connectTimeout(1, TimeUnit.SECONDS).readTimeout(2, TimeUnit.SECONDS).build()
    private val folder get() = File(context.filesDir, "torrent-engine")
    private val cache get() = File(context.cacheDir, "torrent-engine")

    /** The piece cache stays in memory and bounded: a read-ahead window of half the budget per stream,
     * plus the file's head and tail. The disk cache would grow to the whole film in play. */
    private fun memoryBudget(): Long {
        val activity = context.getSystemService(ActivityManager::class.java)
        val memory = ActivityManager.MemoryInfo().also { activity.getMemoryInfo(it) }
        val small = activity.isLowRamDevice || memory.totalMem < 2_500L * 1024 * 1024
        return (if (small) 32L else 64L) shl 20
    }

    override fun start(): HttpUrl {
        val loopback = InetAddress.getByName("127.0.0.1")
        val port = ServerSocket(0, 1, loopback).use { it.localPort }
        folder.mkdirs()
        cache.deleteRecursively()
        val log = File(folder, "engine.log").apply { delete() }
        val settings = JSONObject()
            .put("APP_PATH", folder.path)
            .put("RIVULET_CACHE_ROOT", cache.path)
            .put("BIND_ADDRESS", "127.0.0.1")
            .put("HTTP_PORT", port.toString())
            .put("HTTPS_PORT", "0")
            .put("RIVULET_MEMORY_CACHE_SIZE", memoryBudget().toString())
            .put("RIVULET_LOG_LEVEL", "warn")
            .toString()
        val exit = AtomicReference<Int?>(null)
        // A large stack: the default overflowed with armeabi-v7a in the prototype (#1936).
        Thread(null, { exit.set(TorrentEngineNative.start(log.path, settings)) }, "torrent-engine", 32L shl 20).start()
        val base = "http://127.0.0.1:$port/".toHttpUrl()
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15)
        while (System.nanoTime() < deadline) {
            exit.get()?.let { throw IOException("engine exited with $it") }
            val up = runCatching {
                probe.newCall(Request.Builder().url(base.resolve("settings")!!).build()).execute().use { it.isSuccessful }
            }.getOrDefault(false)
            if (up) return base
            Thread.sleep(100)
        }
        stop()
        throw IOException("engine did not answer")
    }

    override fun stop() {
        TorrentEngineNative.stop()
        cache.deleteRecursively()
    }
}
