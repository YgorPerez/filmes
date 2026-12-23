package cloud.temestudo.finder

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaDataSource
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.util.LruCache
import java.io.Closeable
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentSkipListSet
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/** Reads frames of one file. */
internal interface FrameReader : Closeable {
    /** The frame at [atMs], [width] pixels wide, or null. */
    fun frame(atMs: Long, width: Int): Bitmap?
}

internal fun interface FrameReaders {
    /** Opens [url]; once [stopped], its reads end, wherever they are. */
    fun open(url: String, stopped: () -> Boolean): FrameReader
}

/**
 * The bytes of [url] for the device's retriever. Reading a URL itself, the retriever cannot be interrupted: with
 * the player closed and the engine or the network gone, it went on trying, and Android, which cannot freeze an app
 * in the middle of a call, killed it some 15 seconds after Home (#2709). Here a read after [stopped], or after one
 * that failed, is the end of the file.
 */
internal class RangeSource(
    private val url: String, private val http: OkHttpClient, private val stopped: () -> Boolean,
) : MediaDataSource() {
    /** A replay's address stands for the engine's own, once it opened the torrent; null when it did not. */
    private val address by lazy { runCatching { EngineAddress.of(Uri.parse(url)) ?: url }.getOrNull() }
    private var length = -1L
    private var failed = false
    private val blocks = object : LinkedHashMap<Long, ByteArray>(KEPT, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<Long, ByteArray>) = size > KEPT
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

    private fun block(index: Long): ByteArray? {
        if (failed || stopped()) return null
        blocks[index]?.let { return it }
        val start = index * BLOCK
        val request = Request.Builder().url(address ?: return null).header("Range", "bytes=$start-${start + BLOCK - 1}").build()
        val bytes = runCatching {
            http.newCall(request).execute().use {
                check(it.code == 206)
                length = it.header("Content-Range")!!.substringAfterLast('/').toLong()
                it.body!!.bytes()
            }
        }.getOrNull()
        if (bytes == null) failed = true else blocks[index] = bytes
        return bytes
    }

    override fun close() = Unit

    private companion object {
        const val BLOCK = 128 * 1024
        const val KEPT = 16
    }
}

/** The device's own retriever: a URL (the engine's for a torrent, a link) or a downloaded file's path. */
internal object RetrieverReaders : FrameReaders {
    // A torrent with few peers takes its time over a piece.
    private val http by lazy { LiveSocket.http.newBuilder().followRedirects(true).readTimeout(60, TimeUnit.SECONDS).build() }

    override fun open(url: String, stopped: () -> Boolean): FrameReader {
        val retriever = MediaMetadataRetriever()
        try {
            if (url.startsWith("/")) retriever.setDataSource(url)
            else retriever.setDataSource(RangeSource(url, http, stopped))
        } catch (error: RuntimeException) {
            retriever.release()
            throw error
        }
        return object : FrameReader {
            override fun frame(atMs: Long, width: Int): Bitmap? {
                val us = atMs * 1000
                val sync = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
                if (Build.VERSION.SDK_INT >= 27) return retriever.getScaledFrameAtTime(us, sync, width, width * 9 / 16)
                val full = retriever.getFrameAtTime(us, sync) ?: return null
                return Bitmap.createScaledBitmap(full, width, full.height * width / full.width.coerceAtLeast(1), true)
            }

            override fun close() = retriever.release()
        }
    }
}

/**
 * The seek-bar thumbnails of the title on screen (#1948), the same as the PC service's: a frame
 * every 10 s or more (about 120 a film), taken in the middle of the span it stands for, the
 * coarse ones first, so a scrub early on finds a frame not far before the point. They are read on
 * this device from what plays: the engine's URL for a torrent, a downloaded file, or a link, which
 * this device reads directly until #1942's shared seam routes links through the engine. Frames
 * stay on disk per file, so the next viewing of that file has them at once.
 */
internal class SeekThumbnails(
    private val folder: File,
    private val readers: FrameReaders,
    private val worker: Executor,
    private val keep: Int = 20,
) {
    private val generation = AtomicInteger()
    private val ready = ConcurrentSkipListSet<Int>()
    @Volatile private var current: Plan? = null
    private val decoded = LruCache<String, Bitmap>(8)

    private class Plan(val dir: File, val intervalMs: Long, val count: Int)

    /** Starts the frames of the file named [identity], read from [url]; stops any other. */
    fun start(identity: String, url: String, durationMs: Long) {
        if (durationMs <= 0) return
        val run = generation.incrementAndGet()
        val intervalMs = maxOf(MIN_INTERVAL_MS, ceilDiv(durationMs, FRAMES))
        val count = maxOf(1, (durationMs / intervalMs).toInt())
        val dir = File(folder, key(identity, durationMs / 1000))
        val plan = Plan(dir, intervalMs, count)
        ready.clear()
        decoded.evictAll()
        current = plan
        dir.mkdirs()
        dir.setLastModified(System.currentTimeMillis())
        evict(dir)
        (0 until count).filterTo(ready) { File(dir, "$it.jpg").isFile }
        if (ready.size == count) return
        worker.execute { read(run, plan, url) }
    }

    /** Stops reading; the frames on disk stay for the next viewing. */
    fun stop() {
        generation.incrementAndGet()
        current = null
        ready.clear()
        decoded.evictAll()
    }

    /** The frame at or before [positionMs], once read. */
    fun frameAt(positionMs: Long): Bitmap? {
        val plan = current ?: return null
        val index = ready.floor((positionMs / plan.intervalMs).toInt()) ?: return null
        val file = File(plan.dir, "$index.jpg")
        return decoded.get(file.path) ?: BitmapFactory.decodeFile(file.path)?.also { decoded.put(file.path, it) }
    }

    private fun read(run: Int, plan: Plan, url: String) {
        if (run != generation.get()) return
        val reader = runCatching { readers.open(url) { run != generation.get() } }.getOrNull() ?: return
        reader.use {
            var failures = 0
            for (index in coarseFirst(plan.count)) {
                if (run != generation.get() || failures >= FAILURES) return
                val file = File(plan.dir, "$index.jpg")
                if (file.isFile) continue
                val saved = runCatching {
                    val frame = reader.frame(index * plan.intervalMs + plan.intervalMs / 2, WIDTH)
                    frame != null && save(frame, file)
                }.getOrDefault(false)
                failures = if (saved) 0 else failures + 1
                if (saved && run == generation.get()) ready += index
            }
        }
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
        private const val FAILURES = 3
        private const val WIDTH = 320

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
