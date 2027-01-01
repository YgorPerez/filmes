package cloud.temestudo.finder

import android.content.Context
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSink
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.ContentMetadataMutations
import androidx.media3.datasource.cache.SimpleCache
import com.facebook.cache.disk.DiskCacheConfig
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.imagepipeline.cache.MemoryCacheParams
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.modules.fresco.FrescoModule
import com.facebook.react.shell.MainPackageConfig
import java.io.File
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

private val LINK_HEADERS = listOf("Referer", "Origin", "User-Agent")

/** What the resolver's [source] asks to be sent with its link; null when it asks for nothing. A key or a cookie never goes. */
internal fun linkHeaders(source: JSONObject, device: String?): Map<String, String>? {
    val path = source.optString("url").removePrefix(ORIGIN)
    if (device != null && source.optString("url") == ORIGIN + path && videoPath.matches(path)) {
        val mac = javax.crypto.Mac.getInstance("HmacSHA256")
        mac.init(javax.crypto.spec.SecretKeySpec(device.encodeToByteArray(), "HmacSHA256"))
        return mapOf(VIDEO_PROOF to android.util.Base64.encodeToString(mac.doFinal(path.encodeToByteArray()), android.util.Base64.NO_WRAP))
    }
    return source.optJSONObject("headers")?.let { asked ->
        LINK_HEADERS.mapNotNull { name -> asked.optString(name).takeIf { it.isNotBlank() }?.let { name to it } }.toMap()
    }
}

private const val VIDEO_PROOF = "X-Finder-Video"
private val videoPath = Regex("/api/video/[A-Za-z0-9_-]{43}(?:[.]m3u8)?")

/** One disk budget for torrent files and validated progressive media. */
internal object VideoCache {
    private const val MB = 1024L * 1024
    private const val FRAGMENT = 2 * MB
    private val file = Regex("http://127[.]0[.]0[.]1:[0-9]+/([a-f0-9]{40}/[0-9]+)")
    internal fun identity(url: String) = file.matchEntire(url)?.groupValues?.get(1)
    internal fun budget(available: Long, limit: Int) =
        minOf(available.coerceAtLeast(0) / 10, limit.coerceIn(0, 4096) * MB)
    private var current: SimpleCache? = null
    private var evictor: EdgesLast? = null
    @Volatile private var capacity = 0L
    /** How much of it a film may take ahead of the player (#3722): the oldest goes first, and it is the newest. */
    internal fun ahead() = capacity / 2
    private fun settings(context: Context) = context.getSharedPreferences("video-cache", Context.MODE_PRIVATE)
    private fun maximum(context: Context) = if (context.isTelevision()) 4096 else 1024
    private fun limit(context: Context) = settings(context).getInt("limit", 4096).coerceAtMost(maximum(context))
    private val probe by lazy {
        LiveSocket.http.newBuilder().callTimeout(2, java.util.concurrent.TimeUnit.SECONDS).build()
    }
    private fun digest(value: String) = android.util.Base64.encodeToString(
        java.security.MessageDigest.getInstance("SHA-256").digest(value.encodeToByteArray()), android.util.Base64.NO_WRAP)

    internal fun pageBudget(context: Context) =
        minOf(32 * MB, budget(context.cacheDir.usableSpace, limit(context)) / 10)

    private fun artworkBudget(context: Context) =
        minOf(64 * MB, budget(context.cacheDir.usableSpace, limit(context)) / 5)

    /** The TV's pictures in memory. By default Fresco has room for 32 MB there and keeps no new one once those on
     * the page fill it, as Início's posters do: the wide picture on screen was decoded again on the next step, and
     * the open card blinked dark (#4180). All of the page fits in this, and three wide pictures (1280x720) she left. */
    internal val tvPictures = MemoryCacheParams((96 * MB).toInt(), 256, (12 * MB).toInt(), Int.MAX_VALUE, Int.MAX_VALUE)

    fun images(context: Context): MainPackageConfig {
        val bytes = artworkBudget(context)
        val disk = DiskCacheConfig.newBuilder(context)
            .setMaxCacheSize(bytes)
            .setMaxCacheSizeOnLowDiskSpace(bytes / 2)
            .setMaxCacheSizeOnVeryLowDiskSpace(bytes / 4)
            .build()
        val config = FrescoModule.getDefaultConfigBuilder(BridgeReactContext(context))
            .setMainDiskCacheConfig(disk).setDiskCacheEnabled(bytes > 0)
        if (context.isTelevision()) config.setBitmapMemoryCacheParamsSupplier { tvPictures }
        return MainPackageConfig(config.build())
    }

    @Synchronized fun clear(context: Context) {
        if (Fresco.hasBeenInitialized()) Fresco.getImagePipeline().clearCaches()
        TorrentMemory.folder(context.cacheDir).deleteRecursively()
        LastPlays.folder(context.cacheDir).deleteRecursively()
        release()
        SimpleCache.delete(File(context.cacheDir, "video"), StandaloneDatabaseProvider(context.applicationContext))
    }

    @Synchronized fun configure(context: Context, input: JSONObject): JSONObject {
        if (input.has("limit")) {
            val limit = input.getInt("limit")
            require(limit <= maximum(context) && limit in listOf(0, 512, 1024, 2048, 4096))
            settings(context).edit().putInt("limit", limit).apply()
            clear(context)
        }
        if (input.optBoolean("clear")) clear(context)
        return JSONObject().put("limit", limit(context)).put("available", budget(context.cacheDir.usableSpace, limit(context)) / MB)
    }

    /** What each torrent file is kept under, and how many corrupt pieces it had so far. */
    private val keys = java.util.concurrent.ConcurrentHashMap<String, Set<String>>()
    private val corrupt = java.util.concurrent.ConcurrentHashMap<String, Int>()

    /** The engine counts [bad] corrupt pieces in the torrent of [url]. The player may have read a new one
     * before its check (#2818), so what is kept of the file goes and is downloaded again. */
    @Synchronized fun checked(url: String, bad: Int) {
        val file = identity(url) ?: return
        if (bad <= (corrupt.put(file, bad) ?: 0)) return
        val cache = current ?: return
        for (key in keys[file].orEmpty() + file) runCatching { cache.removeResource(key) }
    }

    @Synchronized fun release() {
        current?.release()
        current = null
    }

    private fun videoBudget(app: Context): Long {
        val bytes = budget(app.cacheDir.usableSpace, limit(app)) - pageBudget(app) - artworkBudget(app)
        return if (bytes >= 8 * MB) bytes else 0
    }

    /** One cache for the whole process. Free space falls as a film is kept, so the limit falls too, but the cache
     * stays open: the film on screen reads from it, and a closed one fails its next read, a jump's (#3719). */
    @Synchronized private fun shared(app: Context, bytes: Long): SimpleCache {
        current?.let {
            if (bytes < capacity) {
                capacity = bytes
                evictor?.shrink(it, bytes)
            }
            return it
        }
        val room = EdgesLast(bytes)
        capacity = bytes
        evictor = room
        return SimpleCache(File(app.cacheDir, "video"), room, StandaloneDatabaseProvider(app)).also { current = it }
    }

    /** Whether the device still has the start of the file kept under [key]. */
    fun keeps(context: Context, key: String): Boolean {
        val app = context.applicationContext
        val bytes = videoBudget(app)
        return bytes > 0 && runCatching { shared(app, bytes).isCached(key, 0, 1) }.getOrDefault(false)
    }

    /** What the app's death loses is the part being written: Media3's own 5 MB may be 40 s of video. */
    private fun kept(cache: Cache) = CacheDataSource.Factory().setCache(cache)
        .setCacheWriteDataSinkFactory(CacheDataSink.Factory().setCache(cache).setFragmentSize(FRAGMENT))

    @Synchronized fun committed(key: String) = current?.getCachedBytes(key, 0, Long.MAX_VALUE) ?: 0L

    /** No upstream and no writer. A cache hole ends a comparison. */
    @Synchronized fun preview(key: String): DataSource.Factory? = current?.let { disk ->
        CacheDataSource.Factory().setCache(CheckedRanges(disk)).setCacheKeyFactory { key }
            .setCacheWriteDataSinkFactory(null)
    }

    internal fun checked(app: Context, bytes: Long, key: String) =
        kept(CheckedRanges(shared(app, bytes)))
            .setCacheKeyFactory { key }
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

    /** Probe once per resolved phone source, on the playback worker, unless the [opening] bytes
     * came with the answer (#3235). A URL alone cannot authorize a replay. A weak validator
     * cannot identify byte ranges. */
    private fun validated(context: Context, url: String, scope: String, bytes: Long, opening: OpeningBytes?): Triple<String, Long, DataSource.Factory>? {
        if (bytes <= 0) return null
        val request = Request.Builder().url(url).head().header("Accept-Encoding", "identity").build()
        if (request.url.encodedPath.endsWith(".m3u8", ignoreCase = true)) return null
        val file = opening?.file()
        if (file?.keeps == false) return null
        val tag: String
        val size: Long
        if (file?.tag != null) {
            tag = file.tag
            size = file.size
        } else probe.newCall(request).also { opening?.reads?.onCancel(it::cancel) }.execute().use { response ->
            if (response.code != 200 || response.cacheControl.noStore) return null
            tag = response.header("ETag")?.takeIf { it.matches(Regex("\"[^\"]+\"")) } ?: return null
            size = response.header("Content-Length")?.toLongOrNull()?.takeIf { it > 0 } ?: return null
        }
        val resource = request.url.newBuilder().fragment(null).apply {
            for (name in request.url.queryParameterNames) {
                if (name.lowercase() in setOf("sig", "signature", "token", "expires") ||
                    name.startsWith("x-amz-", ignoreCase = true)) removeAllQueryParameters(name)
            }
        }.build()
        val key = digest(JSONArray(listOf(scope, resource.toString(), tag, size)).toString())
        val upstream = DefaultHttpDataSource.Factory().setDefaultRequestProperties(mapOf("If-Match" to tag))
        val origin = DataSource.Factory {
            val http = if (opening == null) upstream.createDataSource() else LinkSource(LinkSource.client, opening.reads, tag)
            object : DataSource by http {
                override fun open(spec: DataSpec): Long {
                    val length = http.open(spec)
                    val actual = http.responseHeaders.entries.firstOrNull { it.key.equals("ETag", true) }
                        ?.value?.firstOrNull()
                    // A redirect may carry fresh credentials. Never store it in cache metadata.
                    if (http.uri != spec.uri || actual != null && actual != tag)
                        throw java.io.IOException("Media changed after validation")
                    return length
                }
            }
        }
        val source = checked(context, bytes, key)
            .setUpstreamDataSourceFactory(if (file?.tag == null) origin else opening.over(origin))
        return Triple(key, size, source)
    }

    /**
     * A Real-Debrid file kept under what the server calls it, [fileId] (its torrent's file), and its size
     * (#3612): the host names no version of it, and each answer has another link. With [keptUnder], from an earlier
     * play, nothing is asked of the host for the bytes the device has. [link] is read at each opening.
     */
    private fun linked(app: Context, scope: String, bytes: Long, fileId: String?, keptUnder: String?,
                       opening: OpeningBytes?, trace: PlaybackTrace?, reads: RaceCancel?, link: () -> String): Triple<String, Long, DataSource.Factory>? {
        if (bytes <= 0) return null
        val size = keptUnder?.substringBefore('/')?.toLongOrNull()
            ?: opening?.file()?.takeIf { it.keeps }?.size ?: return null
        val key = keptUnder ?: "$size/${digest(JSONArray(listOf("link", scope, fileId)).toString())}"
        val landing = Landing(opening)
        // What the device kept lasts a few seconds: the way to the rest opens meanwhile.
        if (keptUnder != null && opening == null) landing.ahead(link(), reads)
        val origin = DataSource.Factory { SizedLink(LinkSource(LinkSource.client, reads), size, link, landing) }
        val disk = CheckedRanges(shared(app, bytes))
        // A bounded read can cache the last span without telling Media3 where the file ends.
        // Otherwise reading through that span opens another range at EOF (#4977).
        try {
            disk.applyContentMetadataMutations(key, ContentMetadataMutations.setContentLength(ContentMetadataMutations(), size))
        } catch (error: Exception) {
            trace?.note("cache_metadata", error.kind())
            return null
        }
        val kept = checked(app, bytes, key).setCache(disk)
            .setCacheWriteDataSinkFactory { LateWrites(CacheDataSink(disk, FRAGMENT)) }
        return Triple(key, size, kept.setUpstreamDataSourceFactory(opening?.over(origin) ?: origin))
    }

    /** Where a link led: Real-Debrid sends a device to a host near it, and each read asked the far one first. */
    private class Landing(private val opening: OpeningBytes?) {
        @Volatile private var last: Pair<String, String>? = null
        fun of(link: String) = last?.takeIf { it.first == link }?.second ?: opening?.landed?.takeIf { opening.link == link && !dropped }
        @Volatile private var dropped = false
        fun forget() {
            dropped = true
            last = null
        }
        fun learn(link: String, address: String) {
            last = link to address
        }
        /** Finds where [link] leads and leaves the connection open: one byte. */
        fun ahead(link: String, reads: RaceCancel?) = LinkSource.client.newCall(Request.Builder().url(link)
            .header("Range", "bytes=0-0").header("Accept-Encoding", "identity").build()).also { reads?.onCancel(it::cancel) }.enqueue(object : okhttp3.Callback {
                override fun onFailure(call: okhttp3.Call, e: java.io.IOException) = Unit
                override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) = response.use {
                    if (it.code != 206) return@use
                    learn(link, it.request.url.toString())
                    // Read to its end, the connection serves the next read.
                    if (it.body?.contentLength() == 1L) runCatching { it.body?.bytes() }
                }
            })
    }

    /** Reads the file behind [link] as long as it has [size] bytes; the cache never learns where it redirected. */
    private class SizedLink(private val http: DataSource, private val size: Long, private val link: () -> String,
                            private val landing: Landing) : DataSource by http {
        private var asked: android.net.Uri? = null
        override fun open(spec: DataSpec): Long {
            asked = spec.uri
            val from = link()
            fun at(address: String) = http.open(spec.buildUpon().setUri(address).build())
            val known = landing.of(from)
            val length = if (known == null) at(from) else try {
                at(known)
            } catch (_: androidx.media3.datasource.HttpDataSource.HttpDataSourceException) {
                // That address may not last as long as the link.
                landing.forget()
                at(from)
            }
            http.uri?.let { landing.learn(from, it.toString()) }
            fun header(name: String) = http.responseHeaders.entries.firstOrNull { it.key.equals(name, true) }?.value?.firstOrNull()
            val total = (header("Content-Range")?.substringAfterLast('/') ?: header("Content-Length"))?.toLongOrNull()
            if (total != null && total != size) throw java.io.IOException("Another file behind the link")
            return length
        }
        override fun getUri() = asked
        override fun getResponseHeaders() = http.responseHeaders
    }

    /** [key] is what a file is kept under: a torrent's from the start, a link's once the player reads it. */
    class Phone(private val factory: DataSource.Factory, @Volatile var key: String? = null, val length: () -> Long?) : DataSource.Factory by factory {
        /** A validated HTTP range can be compared without authorizing a later replay. */
        @Volatile internal var validatedKey: String? = null
        internal val previewKey get() = key ?: validatedKey
        /** The link that brings what the device lacks: the server's newest one takes the place of an older. */
        @Volatile var link: String? = null
        /** What the cache did for the player, as a Relatório de falha says it (#2930): `idle` until the player reads,
         * and null for a file that never goes through it. */
        @Volatile var did: String? = "idle"
        /** The first bytes that were asked for with the link. */
        @Volatile var opening: OpeningBytes? = null
    }

    fun phone(context: Context, url: String, scope: String, bytes: Long = videoBudget(context),
               link: String = url, torrent: Boolean = false, keptUnder: String? = null, opening: OpeningBytes? = null, fileId: String? = null,
               trace: PlaybackTrace? = null, reads: RaceCancel? = opening?.reads): Phone {
        val app = context.applicationContext
        val file = if (torrent) identity(url) else null
        val kept = keptUnder ?: file?.let { digest(JSONArray(listOf("torrent", scope, it)).toString()) }
        lateinit var phone: Phone
        // Only the main file may hit this cache. Subtitles, segments and unsupported
        // sources follow the original route, including the local relay when present.
        val cached by lazy {
            runCatching {
                if (!torrent && (fileId != null || keptUnder != null))
                    return@runCatching linked(app, scope, bytes, fileId, keptUnder, opening, trace, reads) { phone.link ?: link }
                        ?.let { (key, size, source) -> phone.key = key; size to source }
                if (!torrent) return@runCatching validated(app, link, scope, bytes, opening)
                    ?.let { (key, size, source) -> phone.validatedKey = key; size to source }
                if (bytes <= 0) return@runCatching null
                // The engine hands a piece over as it arrives and says when one was corrupt ([checked]).
                // Only the port changes on restart. Check the persisted bytes again on every hit.
                if (file == null || kept == null) return@runCatching null
                keys.merge(file, setOf(kept)) { a, b -> a + b }
                // Cancel the individual socket even while a subtitle hash is blocked in readToEnd.
                // The reader thread still closes the cache span and the shared cache stays open.
                val upstream = if (reads == null) DefaultHttpDataSource.Factory()
                    else DataSource.Factory { LinkSource(LinkSource.client, reads) }
                0L to checked(app, bytes, kept).setUpstreamDataSourceFactory(EngineUpstream(upstream))
            }.getOrNull()
        }
        val other = DefaultDataSource.Factory(app)
        val plain = opening?.over(DataSource.Factory { LinkSource(LinkSource.client, reads) }) ?: other
        val factory = DataSource.Factory {
            object : DataSource {
                private val listeners = mutableListOf<TransferListener>()
                private var active: DataSource? = null
                override fun addTransferListener(listener: TransferListener) {
                    listeners.add(listener)
                    active?.addTransferListener(listener)
                }
                override fun open(spec: DataSpec): Long {
                    reads?.checkActive()
                    val main = spec.uri.toString() == url || spec.uri.toString() == link
                    val began = android.os.SystemClock.elapsedRealtime()
                    val video = if (main) cached?.second.also { if (phone.did != null) phone.did = if (it == null) "none" else "answered" } else null
                    val source = (video ?: if (main) plain else other).createDataSource()
                    active = source
                    listeners.forEach(source::addTransferListener)
                    return source.open(if (video == null) spec else spec.buildUpon()
                        .setUri(if (torrent) url else link).setFlags(spec.flags or DataSpec.FLAG_ALLOW_CACHE_FRAGMENTATION).build())
                        .also {
                            if (main) LinkSource.say("player, ${if (keptUnder != null) "kept" else if (video != null) "keeping" else "not kept"},",
                                spec.position, android.os.SystemClock.elapsedRealtime() - began)
                        }
                }
                override fun read(buffer: ByteArray, offset: Int, length: Int) =
                    checkNotNull(active).read(buffer, offset, length)
                override fun getUri() = active?.uri
                override fun getResponseHeaders() = active?.responseHeaders.orEmpty()
                override fun close() {
                    active?.close()
                    active = null
                }
            }
        }
        phone = Phone(BufferedReads(factory), kept) {
            reads?.checkActive()
            cached?.first?.let { size ->
                if (size > 0) size else probe.newCall(Request.Builder().url(url).head().build()).also { reads?.onCancel(it::cancel) }.execute().use {
                    if (it.isSuccessful) it.header("Content-Length")?.toLongOrNull()?.takeIf { n -> n > 0 } else null
                }
            } ?: opening?.file()?.size
        }
        phone.opening = opening
        return phone
    }

    /** The file behind [link], read at [url] and not kept: as before, but with its [opening] bytes (#3235). */
    fun opened(context: Context, url: String, link: String, opening: OpeningBytes): Phone =
        phone(context, url, "", 0, link, opening = opening).also { it.did = null }

    /** A link that asks for [headers] (#3602): every request to its site carries them, a list's pieces included,
     * and the ones to the Finder (subtitles) none. Read as it comes: nothing of it is kept. */
    fun linked(context: Context, headers: Map<String, String>): Phone {
        val finder = android.net.Uri.parse(ORIGIN).host
        val files = DefaultDataSource.Factory(context.applicationContext, DefaultHttpDataSource.Factory())
        val sending = ResolvingDataSource.Factory(files) { spec ->
            when {
                VIDEO_PROOF in headers -> if (spec.uri.toString().startsWith("$ORIGIN/api/video/"))
                    spec.withAdditionalHeaders(headers) else spec
                spec.uri.host in listOf(finder, "127.0.0.1") -> spec
                else -> spec.withAdditionalHeaders(headers)
            }
        }
        return Phone(BufferedReads(sending)) { null }.also { it.did = null }
    }

    fun factory(context: Context, url: String): DataSource.Factory? {
        val key = identity(url) ?: return null
        val app = context.applicationContext
        val bytes = videoBudget(app)
        if (bytes == 0L) return null
        val cached = kept(shared(app, bytes))
            .setUpstreamDataSourceFactory(EngineUpstream(DefaultDataSource.Factory(app)))
            .setCacheKeyFactory { spec -> if (spec.uri.toString() == url) key else digest(spec.uri.toString()) }
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        return BufferedReads(cached)
    }
}
