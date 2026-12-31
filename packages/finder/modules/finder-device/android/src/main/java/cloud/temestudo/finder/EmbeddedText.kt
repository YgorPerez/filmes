package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.SubtitleParser
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException

/**
 * The embedded text track of the file the app plays (#1945, map #1932): the server takes it as
 * the reference of a text sync and the source of a translation. Media3's own Matroska extractor
 * reads the whole file from the URL the player reads (the app's engine, for a torrent or a relayed
 * Real-Debrid link), faster than it plays and never all at once; only the track's text and timings
 * are sent. The PC service does the same with ffmpeg (`packages/pc-service/listen.go`).
 */
internal data class EmbeddedTrack(val language: String, val vtt: String)

/** What the file holds: its chosen track, or null when it has no text track with a language. */
internal data class Embedded(val track: EmbeddedTrack?)

/** A cue of a text track, in ms. */
private class Cue(val start: Long, val end: Long, val text: String)

/** One track of the file: a text track keeps its cues, any other only paces the reading. */
private class ReadTrack(private val pace: (Long) -> Unit) : TrackOutput {
    var format: Format? = null
    val cues = ArrayList<Cue>()
    private val pending = ByteArrayOutputStream()
    private val scratch = ByteArray(16 * 1024)
    private val text get() = format?.sampleMimeType in TEXT

    override fun format(format: Format) {
        this.format = format
    }

    override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
        val read = input.read(scratch, 0, minOf(length, scratch.size))
        if (read == C.RESULT_END_OF_INPUT) {
            if (allowEndOfInput) return read
            throw EOFException()
        }
        if (text) pending.write(scratch, 0, read)
        return read
    }

    override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) {
        val bytes = ByteArray(length)
        data.readBytes(bytes, 0, length)
        if (text) pending.write(bytes)
    }

    override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
        pace(timeUs)
        if (!text) return
        val bytes = pending.toByteArray()
        pending.reset()
        val end = bytes.size - offset
        if (size <= 0 || end - size < 0) return
        cue(timeUs / 1000, String(bytes, end - size, size, Charsets.UTF_8))?.let { cues += it }
    }

    /** A sample as the extractor writes it: a SubRip or SSA line whose end is the cue's length. */
    private fun cue(startMs: Long, sample: String): Cue? {
        val ssa = format?.sampleMimeType == MimeTypes.TEXT_SSA
        val match = (if (ssa) SSA else SUBRIP).find(sample) ?: return null
        val (h, m, s, f) = match.destructured
        val length = ((h.toLong() * 60 + m.toLong()) * 60 + s.toLong()) * 1000 + f.padEnd(3, '0').toLong()
        val rest = sample.substring(match.range.last + 1)
        val words = if (ssa) rest.split(',', limit = 9).getOrNull(8) ?: return null else rest
        val clean = words.replace(Regex("\\{[^}]*\\}"), "").replace("\\N", "\n").replace("\\n", "\n").trim()
        return if (clean.isEmpty() || length <= 0) null else Cue(startMs, startMs + length, clean)
    }

    companion object {
        val TEXT = setOf(MimeTypes.APPLICATION_SUBRIP, MimeTypes.TEXT_SSA)
        val SUBRIP = Regex("""-->\s*(\d+):(\d{2}):(\d{2}),(\d{3})\r?\n""")
        val SSA = Regex("""^Dialogue: [^,]*,(\d+):(\d{2}):(\d{2}):(\d{2}),""")
    }
}

private class ReadTracks(private val pace: (Long) -> Unit) : ExtractorOutput {
    val tracks = LinkedHashMap<Int, ReadTrack>()
    override fun track(id: Int, type: Int): TrackOutput = tracks.getOrPut(id) { ReadTrack(pace) }
    /** The file said what it holds, and none of it can be [chosen]: there is nothing to read on for. */
    var useless = false
        private set
    override fun endTracks() {
        useless = tracks.values.none(::serves)
    }
    override fun seekMap(seekMap: SeekMap) {}

    /** A full text track with a language. */
    private fun serves(track: ReadTrack): Boolean {
        val format = track.format ?: return false
        return format.sampleMimeType in ReadTrack.TEXT && format.selectionFlags and C.SELECTION_FLAG_FORCED == 0 &&
            !format.language.isNullOrBlank() && format.language != C.LANGUAGE_UNDETERMINED
    }

    /** The full English track, else the first full one with a language: a translation starts from
     * English, a sync from any. */
    fun chosen(): EmbeddedTrack? {
        val full = tracks.values.filter { serves(it) && it.cues.isNotEmpty() }
        val track = full.firstOrNull { language(it.format!!.language!!) == "eng" } ?: full.firstOrNull() ?: return null
        return EmbeddedTrack(track.format!!.language!!, vtt(track.cues))
    }

    private fun vtt(cues: List<Cue>) = "WEBVTT\n\n" + cues.sortedBy { it.start }.joinToString("\n\n") {
        "${stamp(it.start)} --> ${stamp(it.end)}\n${it.text}"
    } + "\n"

    private fun stamp(ms: Long) = String.format(
        java.util.Locale.ROOT, "%02d:%02d:%02d.%03d", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000
    )
}

/** The time a reading goes by, and how it waits. */
internal open class ReadingClock {
    open fun nowMs() = System.nanoTime() / 1_000_000
    open fun sleep(ms: Long) = Thread.sleep(ms)
}

/** Holds the reading to [speed] times the speed of play: a torrent is not fetched all at once. */
internal class Pacer(
    private val speed: Double, private val clock: ReadingClock,
    private val cancelled: () -> Boolean, private val waits: () -> Boolean,
) {
    private var beganMs = clock.nowMs()

    fun pace(timeUs: Long) {
        if (cancelled()) throw IOException("cancelled")
        if (speed.isInfinite() || timeUs <= 0) return
        val aheadMs = timeUs / 1000 / speed - (clock.nowMs() - beganMs)
        if (aheadMs > 0) clock.sleep(aheadMs.toLong())
    }

    /** Stands still while the reading [waits], and for [atLeastMs]. The time does not count for the pace. Past
     * [KEPT_MS], [onLongWait] is called at each step. */
    fun giveWay(atLeastMs: Long, onLongWait: () -> Unit) {
        val fromMs = clock.nowMs()
        fun waitedMs() = clock.nowMs() - fromMs
        while (!cancelled() && (waitedMs() < atLeastMs || waits())) {
            if (waitedMs() >= KEPT_MS) onLongWait()
            clock.sleep(STEP_MS)
        }
        beganMs += waitedMs()
        if (cancelled()) throw IOException("cancelled")
    }
}

/**
 * The file as the extractor reads it: each read first gives way to the film (#3917). The film may want more for an
 * instant many times a second, so a short wait keeps the connection. A long one closes it, and the next read opens
 * the file at the byte where it stopped.
 */
internal class YieldingReader(private val source: DataSource, private val uri: Uri, private val pacer: Pacer) : DataReader {
    private var position = 0L
    /** How many bytes it read. */
    var count = 0L
        private set
    private var end = C.LENGTH_UNSET.toLong()
    private var connected = false
    /** Where the source last failed. */
    private var failedAt = -1L

    /** Opens the file at [at], and gives where it ends, if the source says. */
    fun open(at: Long): Long {
        close()
        position = at
        val length = retried(::connect)
        end = if (length == C.LENGTH_UNSET.toLong()) length else at + length
        return end
    }

    private fun connect(): Long {
        connected = true
        return source.open(DataSpec.Builder().setUri(uri).setPosition(position).build())
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        // A source asked for what comes after the last byte refuses.
        if (position == end) return C.RESULT_END_OF_INPUT
        return retried {
            if (!connected) connect()
            val read = source.read(buffer, offset, length)
            if (read > 0) {
                position += read
                count += read
            }
            read
        }
    }

    /** What [step] gets of the source, once the film gives it the network. */
    private inline fun <T> retried(step: () -> T): T {
        var atLeastMs = 0L
        while (true) {
            pacer.giveWay(atLeastMs, ::close)
            try {
                return step()
            } catch (error: IOException) {
                // Leaving Wi-Fi breaks the connection before the device says so: it is tried once more, and a second
                // failure there ends the reading. The first says nothing the second would not.
                close()
                if (failedAt == position) throw error
                failedAt = position
                atLeastMs = RETRY_MS
            }
        }
    }

    fun close() {
        if (!connected) return
        connected = false
        // Nothing more is read from it: how it closed changes nothing.
        runCatching { source.close() }
    }
}

/**
 * The file's embedded text track, read from [uri] through [source]; null when it cannot say (not a
 * Matroska file, or the reading was [cancelled]). While it [waits] it asks nothing of [source].
 * Throws what ended a reading that failed.
 */
internal fun embeddedText(
    source: DataSource, uri: Uri, cancelled: () -> Boolean = { false }, speed: Double = SPEED,
    clock: ReadingClock = ReadingClock(), waits: () -> Boolean = { false },
): Embedded? {
    val pacer = Pacer(speed, clock, cancelled, waits)
    val reader = YieldingReader(source, uri, pacer)
    val output = ReadTracks(pacer::pace)
    val extractor = MatroskaExtractor(
        SubtitleParser.Factory.UNSUPPORTED,
        MatroskaExtractor.FLAG_DISABLE_SEEK_FOR_CUES or MatroskaExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA
    )
    return try {
        if (!extracted(extractor, output, reader)) null else Embedded(output.chosen())
    } catch (error: IOException) {
        // She left the film: no failure.
        if (!cancelled()) throw error
        null
    } finally {
        reader.close()
        extractor.release()
    }
}

/** Reads the whole file, following the extractor's seeks, or only its start when it has no text that serves; false when
 * it is not Matroska. */
private fun extracted(extractor: Extractor, output: ReadTracks, reader: YieldingReader): Boolean {
    val holder = PositionHolder()
    var position = 0L
    var first = true
    while (true) {
        val input = DefaultExtractorInput(reader, position, reader.open(position))
        if (first) {
            if (!extractor.sniff(input)) return false
            input.resetPeekPosition()
            extractor.init(output)
            first = false
        }
        var result = Extractor.RESULT_CONTINUE
        while (result == Extractor.RESULT_CONTINUE && !output.useless) result = extractor.read(input, holder)
        if (result == Extractor.RESULT_END_OF_INPUT || output.useless) return true
        position = holder.position
    }
}

/** Eight times the speed of play: the track of a two-hour film in a quarter of an hour. */
private const val SPEED = 8.0
/** How often a reading that waits asks whether it still has to. */
private const val STEP_MS = 200L
/** A wait shorter than this keeps its connection. */
private const val KEPT_MS = 1_000L
/** The wait before the source is tried again after a failure: more than [WifiCheck] keeps an answer. */
private const val RETRY_MS = 2_000L
