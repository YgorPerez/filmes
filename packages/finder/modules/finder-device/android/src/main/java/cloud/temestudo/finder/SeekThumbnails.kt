package cloud.temestudo.finder

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaDataSource
import android.media.MediaExtractor
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.util.LruCache
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.MediaExtractorCompat
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.Mp4Muxer
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.TreeMap
import java.util.concurrent.ConcurrentSkipListSet
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/** Reads frames of one file. */
internal interface FrameReader : Closeable {
    /** The frame at [atMs], [width] pixels wide, or null. */
    fun frame(atMs: Long, width: Int): Bitmap?
}

internal fun interface FrameReaders {
    /** Opens [url]; [stop] ends its reads, wherever they are. */
    fun open(url: String, stop: RaceCancel): FrameReader
}

/**
 * The bytes of [url] for [KeyFrameReaders]. With the player closed, a read ends at once instead of trying on
 * (#2709): a read after [stop], or after one that failed, is the end of the file. Never give this to the
 * platform's own retriever or extractor: MediaTek's asks again after that end, forever, and outlives the app (#3410).
 */
internal class RangeSource(
    private val url: String, http: OkHttpClient, private val stop: RaceCancel,
) : MediaDataSource() {
    /** Where the link led, when it led elsewhere. */
    private var place: HttpUrl? = null
    private val client = http.newBuilder().addInterceptor { chain ->
        chain.proceed(chain.request()).also { if (it.request.url != chain.request().url && it.code == 206) place = it.request.url }
    }.build()
    /** A replay's address stands for the engine's own, once it opened the torrent; null when it did not. */
    private val address by lazy { runCatching { EngineAddress.of(Uri.parse(url)) ?: url }.getOrNull() }
    private var length = -1L
    /** Why a read failed, unless [stop] ended it. */
    var lost: Throwable? = null
        private set
    @Volatile private var asking: Call? = null
    private val blocks = object : LinkedHashMap<Long, ByteArray>(KEPT, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<Long, ByteArray>) = size > KEPT
    }

    init {
        stop.onCancel { asking?.cancel() }
    }

    @Synchronized override fun getSize(): Long {
        if (length < 0) block(0)
        return length
    }

    @Synchronized override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
        if (size == 0) return 0
        if (length in 0..position) return -1
        val bytes = block(position / BLOCK) ?: return -1
        val from = (position % BLOCK).toInt()
        if (from >= bytes.size) return -1
        val count = minOf(size, bytes.size - from)
        bytes.copyInto(buffer, offset, from, from + count)
        return count
    }

    /**
     * The block at [index]. Each request costs Real-Debrid's host a second or more whatever its size, so a reading that
     * goes on, as a heavy key frame does, asks for [RUN] blocks at once; and never for what is past the end of the
     * file: that host promises those bytes, sends none, and the read fails (#3725).
     */
    private fun block(index: Long): ByteArray? {
        if (lost != null || stop.cancelled) return null
        blocks[index]?.let { return it }
        val start = index * BLOCK
        val wanted = BLOCK.toLong() * if (index - 1 in blocks) RUN else 1
        val count = if (length < 0) wanted else minOf(wanted, length - start)
        val bytes = runCatching {
            val (range, read) = ask(start, count) ?: return null
            length = range!!.substringAfterLast('/').toLong()
            read
        }.getOrElse {
            if (!stop.cancelled) lost = it
            return null
        }
        for (from in bytes.indices step BLOCK) {
            blocks[index + from / BLOCK] = bytes.copyOfRange(from, minOf(from + BLOCK, bytes.size))
        }
        return blocks[index] ?: ByteArray(0)
    }

    /** The bytes from [start], straight from where the link led before; from the link again once that place refuses. */
    private fun ask(start: Long, count: Long): Pair<String?, ByteArray>? {
        val link = address?.toHttpUrlOrNull() ?: return null
        val known = place ?: return read(link, start, count)
        return try {
            read(known, start, count)
        } catch (error: IOException) {
            place = null
            if (stop.cancelled) throw error
            read(link, start, count)
        }
    }

    private fun read(from: HttpUrl, start: Long, count: Long): Pair<String?, ByteArray>? {
        val request = Request.Builder().url(from).header("Range", "bytes=$start-${start + count - 1}").build()
        val call = client.newCall(request).also { asking = it }
        if (stop.cancelled) return null
        return call.readRange(count)
    }

    override fun close() = Unit

    private companion object {
        const val BLOCK = 128 * 1024
        const val RUN = 8
        const val KEPT = 16
    }
}

/**
 * Frames of a URL (the engine's for a torrent, a link) or of a downloaded file's path. Media3 finds each key frame
 * inside the app, and the device decodes it from a small file of its own that holds nothing else, so the system's
 * media process never waits on a source that can go away (#3410).
 */
internal class KeyFrameReaders(private val decode: (File, Int) -> Bitmap? = ::decodeFrame) : FrameReaders {
    override fun open(url: String, stop: RaceCancel): FrameReader {
        val source = if (url.startsWith("/")) null else RangeSource(url, http, stop)
        val local = BufferedReads(FileDataSource.Factory())
        val extractor = MediaExtractorCompat(DefaultExtractorsFactory(), local)
        try {
            if (source == null) extractor.setDataSource(Uri.fromFile(File(url)), 0)
            else extractor.setDataSource(source)
            val video = extractor.selectVideo() ?: throw IOException("no video")
            return object : FrameReader {
                /** What the frames are said to be: smaller than they are once the device took one only that way. */
                private var said = video
                override fun frame(atMs: Long, width: Int): Bitmap? {
                    val sample = extractor.keyFrame(atMs * 1000)
                    // A source that was lost looks like the end of the file.
                    source?.lost?.let { throw it }
                    if (sample == null || stop.cancelled) return null
                    decoded(sample, said, width)?.let { return it }
                    val smaller = said.withinFullHd()
                    if (smaller == said || stop.cancelled) return null
                    return decoded(sample, smaller, width)?.also { said = smaller }
                }

                private fun decoded(sample: ByteBuffer, format: Format, width: Int): Bitmap? {
                    val file = File.createTempFile("key-frame", ".mp4")
                    try {
                        file.writeFrame(sample, format)
                        return decode(file, width)
                    } finally {
                        file.delete()
                    }
                }

                override fun close() = extractor.release()
            }
        } catch (error: Exception) {
            extractor.release()
            throw source?.lost ?: error
        }
    }

    private companion object {
        // A torrent with few peers takes its time over a piece.
        val http by lazy { LiveSocket.http.newBuilder().followRedirects(true).readTimeout(60, TimeUnit.SECONDS).build() }
    }
}

/** Selects the video track and gives its format; Dolby Vision's plain HEVC or AVC side when it has one. */
private fun MediaExtractorCompat.selectVideo(): Format? {
    val videos = (0 until trackCount).map { it to MediaFormatUtil.createFormatFromMediaFormat(getTrackFormat(it)) }
        .filter { (_, format) -> MimeTypes.isVideo(format.sampleMimeType) }
    val (index, format) = videos.firstOrNull { it.second.sampleMimeType != MimeTypes.VIDEO_DOLBY_VISION }
        ?: videos.firstOrNull() ?: return null
    selectTrack(index)
    return format
}

/** The key frame closest to [atUs]; null when the source ends before one. */
private fun MediaExtractorCompat.keyFrame(atUs: Long): ByteBuffer? {
    seekTo(atUs, MediaExtractorCompat.SEEK_TO_CLOSEST_SYNC)
    // A seek in a transport stream lands between key frames.
    while (sampleTime >= 0 && sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC == 0) if (!advance()) return null
    val size = sampleSize.toInt()
    if (size <= 0) return null
    return ByteBuffer.allocateDirect(size).takeIf { readSampleData(it, 0) == size }
}

/** Writes [sample], a key frame, alone into this file. */
private fun File.writeFrame(sample: ByteBuffer, format: Format) {
    val bytes = sample.duplicate().apply { clear() }
    Mp4Muxer.Builder(FileOutputStream(this)).build().use { muxer ->
        val track = muxer.addTrack(format)
        muxer.writeSampleData(track, bytes, BufferInfo(0, bytes.remaining(), C.BUFFER_FLAG_KEY_FRAME))
        muxer.writeSampleData(track, ByteBuffer.allocateDirect(0), BufferInfo(FRAME_US, 0, C.BUFFER_FLAG_END_OF_STREAM))
    }
}

/**
 * The same video said to fit in 1920x1080. A MediaTek TV refuses a second decoder above that while a film is on
 * screen, going by the size the file declares: said to be smaller, a 4K frame comes out whole (#3719).
 */
private fun Format.withinFullHd(): Format {
    val scale = minOf(1920f / width, 1080f / height)
    if (width <= 0 || height <= 0 || scale >= 1) return this
    fun even(size: Int) = (size * scale).toInt().coerceAtLeast(2) / 2 * 2
    return buildUpon().setWidth(even(width)).setHeight(even(height)).build()
}

private const val FRAME_US = 40_000L

/** The only frame of [file], [width] pixels wide. */
private fun decodeFrame(file: File, width: Int): Bitmap? {
    val retriever = MediaMetadataRetriever()
    try {
        retriever.setDataSource(file.path)
        val sync = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
        if (Build.VERSION.SDK_INT >= 27) return retriever.getScaledFrameAtTime(0, sync, width, width * 9 / 16)
        val full = retriever.getFrameAtTime(0, sync) ?: return null
        return Bitmap.createScaledBitmap(full, width, full.height * width / full.width.coerceAtLeast(1), true)
    } finally {
        retriever.release()
    }
}

/**
 * The seek-bar thumbnails of the title on screen (#1948), the same as the PC service's: a frame
 * every 10 s or more (about 120 a film), taken in the middle of the span it stands for, the
 * coarse ones first, so a scrub early on finds a frame not far before the point. They are read on
 * this device from what plays: the engine's URL for a torrent, a downloaded file, or a link, which
 * this device reads directly until #1942's shared seam routes links through the engine. Frames
 * stay on disk per file, so the next viewing of that file has them at once. The film has the network
 * first: [pace] says when it can spare it (#3723).
 */
internal class SeekThumbnails(
    private val folder: File,
    private val readers: FrameReaders,
    private val worker: Executor,
    private val keep: Int = 20,
    /** Told why a frame could not be read, null when the file has none there: once until one is. */
    private val failed: (Throwable?) -> Unit = {},
) {
    @Volatile private var current: Plan? = null
    private var title: String? = null
    /** The frames of the files [title] played before this one: in each place, the latest file's (#3724). */
    private val earlier = TreeMap<Int, Earlier>()
    @Volatile private var reading: Reading? = null
    @Volatile private var spare = false
    @Volatile private var nowMs = 0L
    private val decoded = LruCache<String, Bitmap>(8)

    private class Plan(val dir: File, val durationMs: Long, val intervalMs: Long, val count: Int) {
        val ready = ConcurrentSkipListSet<Int>()
        fun file(index: Int) = File(dir, "$index.jpg")
    }

    private class Earlier(val file: File, val durationMs: Long)

    /** The frames of [plan] still to read, the next one first. */
    private class Reading(val plan: Plan, val url: String, val left: ArrayDeque<Int>) {
        val queued = AtomicBoolean()
        /** Ends the read it is in. */
        @Volatile var stop = RaceCancel()
        /** After a read that failed; [OVER] once there is nothing more to read. */
        @Volatile var restsUntilMs = 0L
        // Only the worker touches these.
        var reader: FrameReader? = null
        var failures = 0

        fun close() {
            reader?.close()
            reader = null
        }

        /** What [stop] ended opens again on the next read. */
        fun again() {
            close()
            stop = RaceCancel()
        }
    }

    /**
     * The file named [identity] is on screen, its frames to be read from [url] as [pace] allows; stops any other.
     * Until they come, it shows those of [title]'s earlier files, if it lasts as long as they do: another duration is another cut.
     */
    fun start(title: String, identity: String, url: String, durationMs: Long) {
        if (durationMs <= 0) return
        stop()
        if (title != this.title) earlier.clear()
        this.title = title
        earlier.values.removeAll { abs(it.durationMs - durationMs) > SAME_CUT_MS }
        val intervalMs = maxOf(MIN_INTERVAL_MS, ceilDiv(durationMs, FRAMES))
        val count = maxOf(1, (durationMs / intervalMs).toInt())
        val dir = File(folder, key(identity, durationMs / 1000))
        val plan = Plan(dir, durationMs, intervalMs, count)
        current = plan
        dir.mkdirs()
        dir.setLastModified(System.currentTimeMillis())
        evict(dir)
        (0 until count).filterTo(plan.ready) { plan.file(it).isFile }
        val left = coarseFirst(count).filterNotTo(ArrayDeque()) { it in plan.ready }
        if (left.isNotEmpty()) reading = Reading(plan, url, left)
    }

    /** Says often whether the film can [spare] the network: frames are read while it can, and wait while it cannot. */
    fun pace(spare: Boolean, nowMs: Long) {
        this.spare = spare
        this.nowMs = nowMs
        val run = reading ?: return
        if (!spare || nowMs < run.restsUntilMs || !run.queued.compareAndSet(false, true)) return
        worker.execute {
            try {
                read(run)
            } finally {
                run.queued.set(false)
            }
        }
    }

    /** She went to another place, and the film needs the whole network: the frame being read is left for later. */
    fun jumped() {
        spare = false
        reading?.let { if (it.queued.get()) it.stop.cancel() }
    }

    /** Stops reading; the frames on disk stay for the next viewing, and for the title's next file. */
    fun stop() {
        current?.let { plan -> plan.ready.forEach { earlier[it] = Earlier(plan.file(it), plan.durationMs) } }
        reading?.let { run ->
            reading = null
            run.stop.cancel()
            worker.execute(run::close)
        }
        spare = false
        current = null
        decoded.evictAll()
    }

    /** The phone shows only the landing frame. */
    fun frameAt(positionMs: Long): Bitmap? = stripAt(positionMs, 0).single()

    /** The nearest saved places on either side of the landing frame, leaving missing places empty at the ends. */
    fun stripAt(positionMs: Long, radius: Int = 2): List<Bitmap?> {
        val frames = MutableList<Bitmap?>(2 * radius + 1) { null }
        val plan = current ?: return frames
        // The last place runs to the end: an earlier file may have one more.
        val place = (positionMs / plan.intervalMs).toInt().coerceAtMost(plan.count - 1)
        fun before(index: Int) = listOfNotNull(plan.ready.floor(index), earlier.floorKey(index)).maxOrNull()
        fun after(index: Int) = listOfNotNull(plan.ready.higher(index), earlier.higherKey(index))
            .minOrNull()?.takeIf { it < plan.count }
        fun frame(index: Int): Bitmap? {
            val file = if (index in plan.ready) plan.file(index) else earlier[index]?.file ?: return null
            return decoded.get(file.path) ?: BitmapFactory.decodeFile(file.path)?.also { decoded.put(file.path, it) }
        }
        val landing = before(place) ?: return frames
        frames[radius] = frame(landing)
        var left: Int? = landing
        var right: Int? = landing
        for (step in 1..radius) {
            left = left?.let { before(it - 1) }
            right = right?.let { after(it) }
            frames[radius - step] = left?.let(::frame)
            frames[radius + step] = right?.let(::frame)
        }
        return frames
    }

    private fun read(run: Reading) {
        while (reading === run && spare) {
            val index = run.left.first()
            val file = run.plan.file(index)
            val saved = runCatching {
                val reader = run.reader ?: readers.open(run.url, run.stop).also { run.reader = it }
                val frame = reader.frame(index * run.plan.intervalMs + run.plan.intervalMs / 2, WIDTH)
                frame != null && save(frame, file)
            }
            if (reading !== run) return run.close()
            if (saved.getOrNull() != true) {
                if (run.stop.cancelled) return run.again()
                if (run.failures == 0) failed(saved.exceptionOrNull())
                return rest(run)
            }
            run.plan.ready += index
            run.failures = 0
            run.left.removeFirst()
            if (run.left.isEmpty()) {
                run.restsUntilMs = OVER
                return run.close()
            }
            if (run.stop.cancelled) return run.again()
        }
    }

    /** A slow source fails a read now and then: the file is opened again later, and the frame that failed goes last. */
    private fun rest(run: Reading) {
        if (run.reader != null) run.left.addLast(run.left.removeFirst())
        run.close()
        run.failures++
        run.restsUntilMs = if (run.failures >= FAILURES) OVER
            else nowMs + minOf(REST_MS shl (run.failures - 1), LONGEST_REST_MS)
    }

    /** Writes beside [file] first, so a frame on disk is whole. */
    private fun save(frame: Bitmap, file: File): Boolean {
        val part = File(file.path + ".part")
        val written = part.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, 70, it) }
        return written && part.renameTo(file)
    }

    /** Keeps the newest [keep] files' frames. */
    private fun evict(current: File) {
        val others = folder.listFiles { file -> file.isDirectory && file != current }.orEmpty()
        others.sortedByDescending { it.lastModified() }.drop(maxOf(0, keep - 1)).forEach { it.deleteRecursively() }
    }

    companion object {
        private const val MIN_INTERVAL_MS = 10_000L
        private const val FRAMES = 120L
        /** Failed reads in a row that end it, some 12 minutes in: this device cannot read the file. */
        private const val FAILURES = 10
        private const val REST_MS = 10_000L
        private const val LONGEST_REST_MS = 120_000L
        private const val OVER = Long.MAX_VALUE
        private const val WIDTH = 320
        /** Durations this close are the same cut. */
        private const val SAME_CUT_MS = 2_000L

        private fun ceilDiv(a: Long, b: Long) = (a + b - 1) / b

        private fun key(identity: String, seconds: Long): String {
            val digest = MessageDigest.getInstance("SHA-256").digest("$identity|$seconds".toByteArray())
            return digest.take(16).joinToString("") { "%02x".format(it) }
        }

        /** 0, the middle, the quarters, and so on. */
        fun coarseFirst(count: Int): List<Int> {
            var step = 1
            while (step < count) step *= 2
            val seen = BooleanArray(count)
            val order = ArrayList<Int>(count)
            while (step >= 1) {
                for (i in 0 until count step step) if (!seen[i]) {
                    seen[i] = true
                    order += i
                }
                step /= 2
            }
            return order
        }
    }
}

/** The same file each time it plays: a torrent's file, a link's path (Real-Debrid serves one file from many
 * hosts, with a token), or a downloaded file's path. */
internal fun thumbnailIdentity(infoHash: String?, url: String): String {
    val http = url.toHttpUrlOrNull()
    return when {
        infoHash != null && http != null -> "torrent:$infoHash/${http.pathSegments.last()}"
        http != null -> "link:" + http.encodedPath
        else -> "file:$url"
    }
}
