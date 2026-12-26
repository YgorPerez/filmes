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
    override fun endTracks() {}
    override fun seekMap(seekMap: SeekMap) {}

    /** The full English track, else the first full one with a language: a translation starts from
     * English, a sync from any. */
    fun chosen(): EmbeddedTrack? {
        val full = tracks.values.filter { track ->
            val format = track.format ?: return@filter false
            format.sampleMimeType in ReadTrack.TEXT && track.cues.isNotEmpty() &&
                format.selectionFlags and C.SELECTION_FLAG_FORCED == 0 &&
                !format.language.isNullOrBlank() && format.language != C.LANGUAGE_UNDETERMINED
        }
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

/** Holds the reading to [speed] times the speed of play: a torrent is not fetched all at once. Stands still while it [waits]. */
private class Pacer(private val speed: Double, private val cancelled: () -> Boolean, private val waits: () -> Boolean) {
    private var began = System.nanoTime()

    fun pace(timeUs: Long) {
        while (waits() && !cancelled()) {
            Thread.sleep(WAIT_MS)
            began += WAIT_MS * 1_000_000
        }
        if (cancelled()) throw IOException("cancelled")
        if (speed.isInfinite() || timeUs <= 0) return
        val aheadMs = timeUs / 1000 / speed - (System.nanoTime() - began) / 1e6
        if (aheadMs > 0) Thread.sleep(aheadMs.toLong())
    }
}

/**
 * The file's embedded text track, read from [uri] through [source]; null when it cannot say (not a
 * Matroska file, a read that failed or was [cancelled]).
 */
internal fun embeddedText(
    source: DataSource, uri: Uri, cancelled: () -> Boolean = { false }, speed: Double = SPEED,
    waits: () -> Boolean = { false },
): Embedded? {
    val pacer = Pacer(speed, cancelled, waits)
    val output = ReadTracks(pacer::pace)
    val extractor = MatroskaExtractor(
        SubtitleParser.Factory.UNSUPPORTED,
        MatroskaExtractor.FLAG_DISABLE_SEEK_FOR_CUES or MatroskaExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA
    )
    return try {
        if (!extracted(extractor, output, source, uri)) null else Embedded(output.chosen())
    } catch (_: IOException) {
        null
    } finally {
        runCatching { source.close() }
        extractor.release()
    }
}

/** Reads the whole file, following the extractor's seeks; false when it is not Matroska. */
private fun extracted(extractor: Extractor, output: ExtractorOutput, source: DataSource, uri: Uri): Boolean {
    val holder = PositionHolder()
    var position = 0L
    var first = true
    while (true) {
        val length = source.open(DataSpec.Builder().setUri(uri).setPosition(position).build())
        val input = DefaultExtractorInput(source, position, if (length == C.LENGTH_UNSET.toLong()) length else position + length)
        if (first) {
            if (!extractor.sniff(input)) return false
            input.resetPeekPosition()
            extractor.init(output)
            first = false
        }
        var result = Extractor.RESULT_CONTINUE
        while (result == Extractor.RESULT_CONTINUE) result = extractor.read(input, holder)
        source.close()
        if (result == Extractor.RESULT_END_OF_INPUT) return true
        position = holder.position
    }
}

/** Eight times the speed of play: the track of a two-hour film in a quarter of an hour. */
private const val SPEED = 8.0
private const val WAIT_MS = 200L
