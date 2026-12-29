package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray

/**
 * When the file's own subtitles show (#5438), taken as the player reads the film: it goes past every track anyway, so this
 * costs no network. They are timed for this very file, so a subtitle found by the title follows them. Images (PGS) serve as
 * well as text: only the times are kept, never a word. They last until the reading jumps, for what lies between is not known.
 */
internal class FileCues(private val grew: () -> Unit) {
    private val tracks = LinkedHashMap<Int, Lines>()

    /** One track, as [spans] in ms, in order and apart. */
    class Lines {
        var forced = false
        val spans = ArrayDeque<LongArray>()
        /** When an image came up that nothing took away yet. */
        var shown: Long? = null

        fun restart() {
            spans.clear()
            shown = null
        }

        /** Whether it is a line of its own. */
        fun add(start: Long, end: Long): Boolean {
            val last = spans.lastOrNull()
            if (last != null && start <= last[1]) {
                last[1] = maxOf(last[1], end)
                return false
            }
            if (end <= start) return false
            if (spans.size == MOST) spans.removeFirst()
            spans.addLast(longArrayOf(start, end))
            return true
        }
    }

    /** What was read without a jump: another one from each jump on. */
    @Volatile var reading = Any()
        private set

    /** The reading goes on from elsewhere. */
    @Synchronized fun restart() {
        tracks.values.forEach { it.restart() }
        reading = Any()
    }

    /** The whole track that says the most; empty before it has [ENOUGH] lines. */
    @Synchronized fun spans(): List<LongArray> = tracks.values.filter { !it.forced && it.spans.size >= ENOUGH }
        .maxByOrNull { track -> track.spans.sumOf { it[1] - it[0] } }?.spans?.map { it.clone() }.orEmpty()

    /** Reads the track [id], sample by sample, as the extractor writes them. */
    fun reader(id: Int) = Reader(synchronized(this) { tracks.getOrPut(id) { Lines() } })

    inner class Reader(private val lines: Lines) {
        private var mime: String? = null
        private val head = ByteArray(HEAD)
        private var size = 0

        fun format(format: Format) {
            mime = format.sampleMimeType
            synchronized(this@FileCues) { lines.forced = format.selectionFlags and C.SELECTION_FLAG_FORCED != 0 }
        }

        fun data(from: ByteArray, offset: Int, length: Int) {
            val count = minOf(length, HEAD - size)
            if (count <= 0) return
            from.copyInto(head, size, offset, offset + count)
            size += count
        }

        fun data(from: ParsableByteArray, length: Int) = data(from.data, from.position, length)

        /** [input], with what is read of it told here too. */
        fun over(input: DataReader) = DataReader { buffer, offset, length ->
            input.read(buffer, offset, length).also { if (it > 0) data(buffer, offset, it) }
        }

        /** The sample whose data came shows at [at] ms. */
        fun sample(at: Long) {
            val more = synchronized(this@FileCues) {
                // The reading went back without saying so.
                if (lines.spans.lastOrNull()?.let { at < it[0] } == true) restart()
                val added = if (mime == MimeTypes.APPLICATION_PGS) image(at) else text(at)
                added && lines.spans.size.let { it >= ENOUGH && it % 5 == 0 }
            }
            size = 0
            if (more) grew()
        }

        /** An image stays until the next one, which may be none. */
        private fun image(at: Long): Boolean {
            val since = lines.shown
            lines.shown = if (size > PGS_OBJECTS && head[0] == PGS_SCREEN && head[PGS_OBJECTS].toInt() != 0) at else null
            return since != null && lines.add(since, minOf(at, since + LONGEST_MS))
        }

        private fun text(at: Long): Boolean {
            val sample = String(head, 0, size, Charsets.UTF_8)
            if (mime == MimeTypes.TEXT_SSA) {
                val line = StyledLine.read(at, sample)?.takeIf { it.dialogue } ?: return false
                return lines.add(at, at + line.duration)
            }
            // The extractor writes each line as one that starts at zero.
            val (h, m, s, ms) = LENGTH.find(sample)?.destructured ?: return false
            return lines.add(at, at + ((h.toLong() * 60 + m.toLong()) * 60 + s.toLong()) * 1000 + ms.toLong())
        }
    }

    companion object {
        /** The fewest lines the server fits by. */
        const val ENOUGH = 20
        /** The most it takes. */
        private const val MOST = 300
        /** The start of a sample: its times, or what an image is. */
        private const val HEAD = 512
        private const val LONGEST_MS = 10_000L
        private const val PGS_SCREEN: Byte = 0x16
        /** Where a screen says how many images it shows. */
        private const val PGS_OBJECTS = 13
        private val LENGTH = Regex("""-->\s*(\d+):(\d{2}):(\d{2})[.,](\d{3})""")
    }
}
