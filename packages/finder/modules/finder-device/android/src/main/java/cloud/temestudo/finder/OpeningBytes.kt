package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import java.io.IOException
import java.io.InterruptedIOException
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/**
 * The bytes that open a file behind a link (#3235): its start and its end, asked for side by side as soon
 * as the link is known. The subtitles' hash and the player's parsers read both ends, one after the other,
 * and each read was a new connection to Real-Debrid. What is not here, or did not come, is read as before.
 */
internal class OpeningBytes(private val client: OkHttpClient, private val link: String) {
    /** What the server says of the file; [tag] only when it is strong and [link] answered by itself. */
    class File(val size: Long, val tag: String?, val keeps: Boolean)

    private val lock = Object()
    private var file: File? = null
    private val head = Part()
    private val edge = Part()
    /** Most of the end: asked for once the size is known, so the hash does not wait for it. */
    private val index = Part()

    init {
        ask(head, "bytes=0-${HEAD - 1}")
        ask(edge, "bytes=-$EDGE")
    }

    /** A run of the file from [from] on; the bytes up to [filled] are here, and [over] says no more come. */
    private class Part {
        var from = -1L
        var bytes = ByteArray(0)
        var filled = 0
        var over = false
    }

    private fun ask(part: Part, range: String) {
        client.newCall(Request.Builder().url(link).header("Range", range).header("Accept-Encoding", "identity").build())
            .enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = end(part)
                override fun onResponse(call: Call, response: Response) =
                    try { response.use { fill(part, it) } } catch (_: IOException) {} finally { end(part) }
            })
    }

    private fun end(part: Part) = synchronized(lock) {
        part.over = true
        // Without the size, the rest of the end is never asked for.
        if (file == null && head.over && edge.over) index.over = true
        lock.notifyAll()
    }

    private fun fill(part: Part, response: Response) {
        val (from, to, size) = RANGE.matchEntire(response.header("Content-Range").orEmpty())
            ?.destructured?.toList()?.map { it.toLong() } ?: return
        if (response.code != 206 || to >= size || to - from >= HEAD) return
        val first = synchronized(lock) {
            val known = file
            if (known != null && known.size != size) return
            part.bytes = ByteArray((to - from + 1).toInt())
            part.from = from
            if (known == null) file = File(size,
                response.header("ETag")?.takeIf { it.matches(STRONG) && response.request.url == link.toHttpUrl() },
                !response.cacheControl.noStore)
            lock.notifyAll()
            known == null
        }
        if (first) {
            val start = maxOf(HEAD, size - END)
            if (start < size - EDGE) ask(index, "bytes=$start-${size - EDGE - 1}") else end(index)
        }
        val body = response.body!!.byteStream()
        while (true) {
            // Only this thread writes, past what the readers may see.
            val read = body.read(part.bytes, part.filled, part.bytes.size - part.filled)
            if (read <= 0) return
            synchronized(lock) {
                part.filled += read
                lock.notifyAll()
            }
        }
    }

    private fun await(until: () -> Boolean) {
        try {
            while (!until()) lock.wait()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw InterruptedIOException()
        }
    }

    /** Blocks until the server says what the file is; null when it does not. */
    fun file(): File? = synchronized(lock) {
        await { file != null || head.over && edge.over }
        file
    }

    /** Bytes from [position] on, as a read: 0 when they are not here and will not be. */
    private fun read(position: Long, buffer: ByteArray, offset: Int, length: Int): Int = synchronized(lock) {
        val size = file()?.size ?: return 0
        val part = when {
            position < HEAD -> head
            position >= size - EDGE -> edge
            position >= size - END -> index
            else -> return 0
        }
        fun here() = if (part.from < 0) 0 else part.from + part.filled - position
        await { here() > 0 || part.over }
        val count = minOf(here(), length.toLong()).toInt()
        if (count <= 0) return 0
        System.arraycopy(part.bytes, (position - part.from).toInt(), buffer, offset, count)
        count
    }

    /** Reads the file with these bytes first, and the rest from [upstream], opened only when it is needed. */
    fun over(upstream: DataSource.Factory) = DataSource.Factory { Reader(upstream.createDataSource()) }

    private inner class Reader(private val upstream: DataSource) : DataSource {
        private var spec: DataSpec? = null
        private var position = 0L
        private var end = 0L
        private var reading = false

        override fun addTransferListener(listener: TransferListener) = upstream.addTransferListener(listener)

        override fun open(spec: DataSpec): Long {
            this.spec = spec
            position = spec.position
            val size = file()?.size
            reading = size == null || position >= size
            if (reading) return upstream.open(spec)
            val left = size!! - position
            val length = if (spec.length == C.LENGTH_UNSET.toLong()) left else minOf(spec.length, left)
            end = position + length
            // Far from both ends it opens now, for its errors to come from the opening.
            if (position >= HEAD && position < size - END) rest()
            return length
        }

        private fun rest() {
            reading = true
            val asked = checkNotNull(spec)
            upstream.open(asked.subrange(position - asked.position))
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            if (!reading) {
                if (position == end) return C.RESULT_END_OF_INPUT
                val read = this@OpeningBytes.read(position, buffer, offset, minOf(length.toLong(), end - position).toInt())
                position += read
                if (read > 0) return read
                rest()
            }
            return upstream.read(buffer, offset, length)
        }

        override fun getUri(): Uri? = if (reading) upstream.uri else spec?.uri
        override fun getResponseHeaders(): Map<String, List<String>> = if (reading) upstream.responseHeaders else emptyMap()

        override fun close() {
            spec = null
            if (reading) upstream.close()
            reading = false
        }
    }

    private companion object {
        /** About two seconds of a 1080p film, and where most files say where their index is. */
        const val HEAD = 2L * 1024 * 1024
        /** What the subtitles' hash reads of the end. */
        const val EDGE = 64L * 1024
        /** Where a Matroska file's index, or an MP4's that was not moved to the start, usually is. */
        const val END = 1024L * 1024
        val RANGE = Regex("bytes (\\d+)-(\\d+)/(\\d+)")
        val STRONG = Regex("\"[^\"]+\"")
    }
}
