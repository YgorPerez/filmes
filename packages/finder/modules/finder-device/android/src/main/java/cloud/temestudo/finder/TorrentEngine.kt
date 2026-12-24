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
 * ([stay]) or a torrent waits for a play ([rest], [warm]): one that waits keeps its connections and
 * what it downloaded, in memory, and shares nothing (#2802). Nothing seeds after playback.
 */
internal class TorrentEngine(
    private val server: EngineServer, client: OkHttpClient,
    private val memory: TorrentMemory? = null,
    private val later: (Long, () -> Unit) -> Unit = { ms, run -> clock.schedule(run, ms, TimeUnit.MILLISECONDS) },
) {
    // Metadata from a slow swarm takes a while; the engine bounds the create itself.
    private val http = client.newBuilder().readTimeout(90, TimeUnit.SECONDS).build()
    private val opened = mutableSetOf<String>()
    /** A torrent no player holds, connected for a play that may come. */
    private class Waiting(val played: Boolean) {
        /** Somebody shared it once. */
        var ready = played
    }
    private val waiting = LinkedHashMap<String, Waiting>()
    private var base: HttpUrl? = null
    /** The app left the screen: nothing starts to wait until it comes back (#2709). */
    @Volatile private var away = false

    /** The running engine, started for [key] (a torrent's hash, or a relay's). */
    private fun hold(key: String): HttpUrl = synchronized(this) {
        running().also {
            waiting.remove(key)
            opened += key
        }
    }

    private fun running(): HttpUrl = base ?: try {
        server.start()
    } catch (error: Exception) {
        throw EngineUnavailable(error)
    }.also { base = it }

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
        require(hash.matches(HASH))
        val waited = synchronized(this) { waiting[hash]?.ready == true }
        val root = hold(hash)
        try {
            return fileUrl(root, hash, fileOf(root, torrent, waited, onCall))
        } catch (error: Exception) {
            close(hash)
            throw if (error is EngineUnavailable) error else TorrentUnavailable(error.message ?: "create")
        }
    }

    private fun fileUrl(root: HttpUrl, hash: String, file: Int) =
        root.newBuilder().addPathSegment(hash).addPathSegment(file.toString()).build().toString()

    /** The file of [torrent] to play, once somebody shares it; [waited] when it was ready and waiting for this play. */
    private fun fileOf(root: HttpUrl, torrent: JSONObject, waited: Boolean, onCall: (okhttp3.Call) -> Unit): Int {
        val hash = torrent.getString("infoHash").lowercase()
        val index = if (torrent.isNull("fileIdx")) null else torrent.getInt("fileIdx")
        fun created() = create(root, hash, index, torrent.optJSONArray("trackers"), onCall)
        val file = created()
        // A list of files kept from an earlier play says nothing of who shares it now.
        if (memory?.of(hash) == null) return file
        // One that waited wants no byte, so the engine does not look again for the peers it lost: it starts over (#2709).
        if (waited && observe(hash, onCall)?.peers == 0) {
            synchronized(this) { discard(hash) }
            created()
        }
        awaitPeer(hash, onCall)
        return file
    }

    /** Gives the engine the list of files an earlier play kept, and tells the addresses that were sending. */
    private fun recall(root: HttpUrl, hash: String, onCall: (okhttp3.Call) -> Unit): List<String> {
        val kept = memory?.of(hash) ?: return emptyList()
        val request = Request.Builder().url(root.newBuilder().addPathSegment("create").build())
            .post(JSONObject().put("blob", kept.metaInfo).toString().toRequestBody("application/json".toMediaType())).build()
        if (!http.newCall(request).also(onCall).execute().use { it.isSuccessful }) {
            memory.forget(hash)
            return emptyList()
        }
        return kept.peers
    }

    /** Waits until somebody shares [hash]; [onCall]'s cancel or [PEER_MS] ends it. Blocks. */
    private fun awaitPeer(hash: String, onCall: (okhttp3.Call) -> Unit) {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(PEER_MS)
        while ((observe(hash, onCall) ?: throw TorrentUnavailable("closed")).peers == 0) {
            if (System.nanoTime() > deadline) throw TorrentUnavailable("no peers")
            Thread.sleep(PEER_EVERY_MS)
        }
    }

    private fun create(root: HttpUrl, hash: String, index: Int?, trackers: JSONArray?, onCall: (okhttp3.Call) -> Unit): Int {
        val sources = JSONArray()
        for (peer in recall(root, hash, onCall)) sources.put("peer:$peer")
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
     * bytes stay in the engine's cache, where the player reads them. A source that takes over from
     * another also gives the place [at] which the video stopped, a share of it (#2819). Blocks.
     */
    fun bothEnds(url: String, at: Double? = null, onCall: (okhttp3.Call) -> Unit = {}) {
        val (hash, index) = url.toHttpUrlOrNull()!!.pathSegments
        // A file that played is on its way from the player's own cache, and its torrent has somebody.
        if (memory?.of(hash)?.played?.contains(index.toInt()) == true) return
        val waiting = http.newBuilder().callTimeout(SILENT_MS, TimeUnit.MILLISECONDS).build()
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
                if (at != null) (size * at.coerceIn(0.0, 1.0)).toLong().coerceAtMost(size - 1).let { read("$it-${minOf(it + END_BYTES, size) - 1}") }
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
    fun observe(infoHash: String): TorrentObservation? = runCatching { observe(infoHash) {} }.getOrNull()

    /** Throws when [onCall] cancelled it. */
    private fun observe(infoHash: String, onCall: (okhttp3.Call) -> Unit): TorrentObservation? {
        val hash = infoHash.lowercase()
        return read(hash, "stats.json", onCall)?.let { TorrentObservation.of(it) }
    }

    private fun read(hash: String, page: String, onCall: (okhttp3.Call) -> Unit = {}): JSONObject? {
        val root = synchronized(this) { base.takeIf { hash in opened || hash in waiting } } ?: return null
        val url = root.newBuilder().addPathSegment(hash).addPathSegment(page).build()
        return http.newCall(Request.Builder().url(url).build()).also(onCall).execute().use { reply ->
            if (!reply.isSuccessful) null else reply.body!!.string().takeIf { it.startsWith("{") }?.let(::JSONObject)
        }
    }

    /** File [index] of an open torrent plays well: what its next play starts from is kept. Blocks. */
    fun remember(infoHash: String, index: Int) {
        val hash = infoHash.lowercase()
        val seen = memory?.let { runCatching { read(hash, "known.json") }.getOrNull() } ?: return
        val peers = seen.getJSONArray("peers")
        memory.save(hash, seen.getString("metaInfo"), List(peers.length()) { peers.getString(it) }, index)
    }

    /** A torrent that failed is looked for from nothing next time. */
    fun forget(infoHash: String) {
        memory?.forget(infoHash.lowercase())
    }

    /** The player let go of a torrent that played: it waits for the next play, alone, for [REST_MS]; with the
     * app off the screen, it closes. Blocks. */
    fun rest(infoHash: String) {
        val hash = infoHash.lowercase()
        synchronized(this) {
            if (away) return close(hash)
            if (!opened.remove(hash)) return
            waiting.filterValues { it.played }.keys.toList().forEach(::remove)
            await(hash, Waiting(played = true), REST_MS)
        }
    }

    /**
     * Opens [torrent] for a play that may come: its file's URL once somebody shares it, null when nobody
     * does, or with the app off the screen. One already open or waiting stays as it is. Blocks.
     */
    fun warm(torrent: JSONObject, onCall: (okhttp3.Call) -> Unit = {}): String? {
        val hash = torrent.getString("infoHash").lowercase()
        val entry = Waiting(played = false)
        var waited = false
        val root = synchronized(this) {
            if (away) return null
            waited = waiting[hash]?.ready == true
            val held = hash in opened || hash in waiting
            if (!held) await(hash, entry, WARM_MS)
            runCatching { running() }.getOrElse { waiting.remove(hash); return null }
        }
        val url = runCatching { fileUrl(root, hash, fileOf(root, torrent, waited, onCall)) }.getOrNull()
        synchronized(this) {
            // A player that took it meanwhile finds out by itself; one nobody waits for any more closes.
            val dropped = waiting[hash] !== entry && hash !in opened && hash !in waiting
            if (dropped || (url == null && waiting[hash] === entry)) { remove(hash); stopIdle() }
            else if (url != null) waiting[hash]?.ready = true
        }
        return url
    }

    /** What was opened for a play that did not come closes; [keepPlayed] spares the one that played, and
     * the hashes in [keep] stay. Blocks. */
    fun dropWaiting(keepPlayed: Boolean, keep: Set<String> = emptySet()) = synchronized(this) {
        waiting.filter { (hash, entry) -> hash !in keep && !(keepPlayed && entry.played) }.keys.toList().forEach(::remove)
        stopIdle()
    }

    /** The app is on the screen again, or left it: what waits closes, unless it came right back. */
    fun onScreen(shown: Boolean, worker: (() -> Unit) -> Unit = { it() }) {
        // Not under the lock: the engine starts under it, and the app tells this on its main thread.
        away = !shown
        if (!shown) worker { synchronized(this) { if (away) dropWaiting(keepPlayed = false) } }
    }

    private fun await(hash: String, entry: Waiting, ms: Long) {
        waiting[hash] = entry
        later(ms) { synchronized(this) { if (waiting[hash] === entry) { remove(hash); stopIdle() } } }
    }

    /** Removes the torrent, or forgets the relay or the viewing; with none left, stops the engine. */
    fun close(infoHash: String) {
        val hash = infoHash.lowercase()
        synchronized(this) {
            if (!opened.remove(hash)) return
            if (!hash.startsWith(RELAY) && !hash.startsWith(STAY)) remove(hash)
            stopIdle()
        }
    }

    // Under the lock, so a play that opens the same torrent comes after its removal.
    private fun remove(hash: String) {
        waiting.remove(hash)
        discard(hash)
    }

    private fun discard(hash: String) {
        val url = (base ?: return).newBuilder().addPathSegment(hash).addPathSegment("remove").build()
        runCatching { http.newCall(Request.Builder().url(url).build()).execute().close() }
    }

    private fun stopIdle() {
        if (opened.isNotEmpty() || waiting.isNotEmpty() || base == null) return
        base = null
        runCatching { server.stop() }
    }

    companion object {
        private val HASH = Regex("[0-9a-f]{40}")
        /** How long a torrent that played waits for the next play, and one opened for a play that may come. */
        internal const val REST_MS = 600_000L
        internal const val WARM_MS = 300_000L
        /** How long a torrent opened from what an earlier play kept has to find somebody. */
        private const val PEER_MS = 60_000L
        private const val PEER_EVERY_MS = 250L
        private val clock by lazy {
            java.util.concurrent.Executors.newSingleThreadScheduledExecutor { Thread(it, "torrents-waiting").apply { isDaemon = true } }
        }
        private const val RELAY = "relay-"
        private const val STAY = "stay-"
        private const val END_BYTES = 65_536
        /** A peer lets a new one in within some 10 seconds. */
        private const val SILENT_MS = 12_000L
        /** Waits of [SILENT_MS] for a torrent on its way: a piece of 16 MB is read only once whole. */
        private const val WAITS = 3
        @Volatile private var shared: TorrentEngine? = null

        /** The app is on the screen, or left it: nothing waits for a play while it is away. */
        fun onScreen(shown: Boolean) {
            shared?.onScreen(shown) { clock.execute(it) }
        }

        /** The process's one engine (a c-shared Go library cannot be loaded twice); none without it. */
        fun of(context: Context, client: OkHttpClient): TorrentEngine? {
            if (!TorrentEngineNative.loaded) return null
            return shared ?: synchronized(this) {
                shared ?: TorrentEngine(NativeEngineServer(context.applicationContext, client), client,
                    memory = TorrentMemory(TorrentMemory.folder(context.applicationContext.cacheDir))).also { shared = it }
            }
        }
    }
}

/** Whether fewer torrents open at once on this device, with less of them in memory. */
internal fun Context.hasLittleMemory(): Boolean {
    val activity = getSystemService(ActivityManager::class.java)
    val memory = ActivityManager.MemoryInfo().also { activity.getMemoryInfo(it) }
    return activity.isLowRamDevice || memory.totalMem < 2_500L * 1024 * 1024
}

/** The engine inside the app process, its server on a free loopback port. */
internal class NativeEngineServer(private val context: Context, client: OkHttpClient) : EngineServer {
    private val probe = client.newBuilder().connectTimeout(1, TimeUnit.SECONDS).readTimeout(2, TimeUnit.SECONDS).build()
    private val folder get() = File(context.filesDir, "torrent-engine")
    private val cache get() = File(context.cacheDir, "torrent-engine")

    /** The piece cache stays in memory and bounded: this much for the film that plays, half of it ahead of
     * the player, and twice this for every torrent together (#3245, `engine/within-memory.patch`). The disk
     * cache would grow to the whole film in play. */
    private fun memoryBudget() = (if (context.hasLittleMemory()) 32L else 64L) shl 20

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
            // The app says how long a torrent waits (#2802); the engine's own 300 s would come first.
            .put("RIVULET_TORRENT_IDLE_TIMEOUT", "900")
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
