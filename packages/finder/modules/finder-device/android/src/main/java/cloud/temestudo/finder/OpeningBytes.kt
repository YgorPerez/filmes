package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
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
 * The bytes that open a file behind a link (#3235): its start, asked for as soon as the link is known, and its
 * end, at once when the server said the file's [bytes] (#3640), else as soon as the first answer does. The subtitles' hash and the player's parsers read
 * both ends, one after the other, and each read was a new connection to Real-Debrid. What is not here, or did
 * not come, is read as before.
 *
 * Real-Debrid's host reads only where a range starts (#3626): it goes on to the end of the file, and answers the
 * last bytes, asked for by their count, from the first one. So each part is asked for by its first byte, and its
 * answer is closed once the part is whole.
 */
internal class OpeningBytes(private val client: OkHttpClient, internal val link: String, private val bytes: Long? = null,
                            /** Every read of the file, past these bytes too: once cancelled, none reaches the host (#5852). */
                            val reads: RaceCancel = RaceCancel(),
                            /** The film reads first: what is on its way waits at the host (#5304). */
                            private val waits: () -> Boolean = { false }) {
    @Volatile private var cancelled = false
    /** What the server says of the file; [tag] only when it is strong and [link] answered by itself. */
    class File(val size: Long, val tag: String?, val keeps: Boolean)

    /** Where [link] led, for the reads that follow to go straight there. */
    @Volatile var landed: String? = null
        private set
    private val lock = Object()
    private var file: File? = null
    /** The host has no such file, so no read of it is asked for (#3916). */
    private var gone: Int? = null
    private val head = Part()
    private val edge = Part()
    /** Most of the end: asked for once the size is known, so the hash does not wait for it. */
    private val index = Part()

    private val calls = mutableListOf<Call>()

    /** Nobody opens the file any more: nothing of it is left on its way, nor in memory. */
    fun cancel() {
        synchronized(calls) {
            cancelled = true
            calls.toList()
        }.forEach(Call::cancel)
        synchronized(lock) {
            for (part in listOf(head, edge, index)) {
                part.filled = 0
                part.bytes = ByteArray(0)
            }
        }
    }

    /** How much of the start is here. */
    val came get() = synchronized(lock) { head.filled }

    init {
        reads.onCancel { synchronized(lock) { lock.notifyAll() } }
        ask(head, 0, HEAD)
        bytes?.takeIf { it > 0 }?.let(::askEnd)
    }

    private fun askEnd(size: Long) {
        val last = maxOf(0, size - EDGE)
        ask(edge, last, size - last)
        val rest = maxOf(HEAD, size - endOf(size))
        if (rest < last) ask(index, rest, last - rest) else end(index)
    }

    /** A run of the file from [from] on; the bytes up to [filled] are here, and [over] says no more come. */
    private class Part {
        var from = -1L
        var bytes = ByteArray(0)
        var filled = 0
        var over = false
    }

    private fun ask(part: Part, start: Long, count: Long) {
        if (reads.cancelled) return
        val call = client.newCall(Request.Builder().url(link).header("Range", "bytes=$start-${start + count - 1}")
            .header("Accept-Encoding", "identity").build())
        val cancel = call::cancel
        reads.onCancel(cancel)
        if (reads.cancelled) return
        // One asked for too late fails at once.
        synchronized(calls) { if (cancelled) call.cancel() else calls += call }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                reads.forget(cancel)
                LinkSource.say("opening, ${e.javaClass.simpleName},", start, 0)
                end(part)
            }
            override fun onResponse(call: Call, response: Response) {
                try {
                    if (!reads.cancelled) fill(part, start, count, response)
                } catch (error: IOException) {
                    LinkSource.say("opening, ${error.javaClass.simpleName},", start, 0)
                } finally {
                    reads.forget(cancel)
                    end(part)
                    // Closing alone would first read some of what goes on past the part.
                    call.cancel()
                    response.close()
                }
            }
        })
    }

    private fun end(part: Part) = synchronized(lock) {
        part.over = true
        // Without the size, the end is never asked for.
        if (file == null && head.over && bytes == null) {
            edge.over = true
            index.over = true
        }
        lock.notifyAll()
    }

    private fun fill(part: Part, start: Long, count: Long, response: Response) {
        LinkSource.say("opening, ${response.code}${if (response.priorResponse != null) " after a redirect" else ""},",
            start, response.receivedResponseAtMillis - response.sentRequestAtMillis)
        if (response.code == 404 || response.code == 410) synchronized(lock) { gone = response.code }
        val (from, to, size) = RANGE.matchEntire(response.header("Content-Range").orEmpty())
            ?.destructured?.toList()?.map { it.toLong() } ?: return
        if (response.code != 206 || from != start || to >= size) return
        val first = synchronized(lock) {
            val known = file
            if (known != null && known.size != size) return
            if (cancelled) return
            part.bytes = ByteArray(minOf(count, to - from + 1).toInt())
            part.from = from
            if (known == null) file = File(size,
                response.header("ETag")?.takeIf { it.matches(STRONG) && response.request.url == link.toHttpUrl() },
                !response.cacheControl.noStore)
            landed = response.request.url.toString()
            lock.notifyAll()
            known == null
        }
        if (first && bytes == null) askEnd(size)
        val body = response.body!!.byteStream()
        val bytes = part.bytes
        while (true) {
            // Only this thread writes, past what the readers may see. Nothing is read of what follows the part.
            while (!cancelled && !reads.cancelled && waits()) Thread.sleep(WAIT_MS)
            val filled = part.filled
            val read = if (cancelled || reads.cancelled || filled == bytes.size) 0 else body.read(bytes, filled, bytes.size - filled)
            if (read <= 0) return
            synchronized(lock) {
                if (cancelled) return
                part.filled += read
                lock.notifyAll()
            }
        }
    }

    private fun await(until: () -> Boolean) {
        try {
            while (!until() && !reads.cancelled) lock.wait()
            reads.checkActive()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw InterruptedIOException()
        }
    }

    /** Blocks until the server says what the file is; null when it does not. */
    fun file(): File? = synchronized(lock) {
        await { file != null || head.over && (bytes == null || edge.over && index.over) }
        file
    }

    /** Bytes from [position] on, as a read: 0 when they are not here and will not be. */
    private fun read(position: Long, buffer: ByteArray, offset: Int, length: Int): Int = synchronized(lock) {
        val size = file()?.size ?: return 0
        val part = when {
            position < HEAD -> head
            position >= size - EDGE -> edge
            position >= size - endOf(size) -> index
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
            if (size == null) synchronized(lock) { gone }?.let {
                throw InvalidResponseCodeException(it, null, null, emptyMap(), spec, ByteArray(0))
            }
            reading = size == null || position >= size
            reads.checkActive()
            if (reading) return upstream.open(spec)
            val left = size!! - position
            val length = if (spec.length == C.LENGTH_UNSET.toLong()) left else minOf(spec.length, left)
            end = position + length
            // Far from both ends it opens now, for its errors to come from the opening.
            if (position >= HEAD && position < size - endOf(size)) rest()
            return length
        }

        private fun rest() {
            reads.checkActive()
            reading = true
            val asked = checkNotNull(spec)
            upstream.open(asked.subrange(position - asked.position))
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            reads.checkActive()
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
        const val WAIT_MS = 100L
        /** What the subtitles' hash reads of the end. */
        const val EDGE = 64L * 1024
        /** Where a Matroska file's index, or an MP4's that was not moved to the start, usually is. */
        const val END = 1024L * 1024
        /** A long film in 4K has a longer index: in one of 82 GB it began before the last 1 MB (#3687). */
        fun endOf(size: Long) = (size / 20_000).coerceIn(END, 4 * END)
        val RANGE = Regex("bytes (\\d+)-(\\d+)/(\\d+)")
        val STRONG = Regex("\"[^\"]+\"")
    }
}
