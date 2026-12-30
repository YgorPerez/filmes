package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.ForwardingTrackOutput
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.EbmlProcessor
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleTranscodingExtractorOutput
import java.util.concurrent.ConcurrentHashMap

/** The same distinction as styled-subtitles.tsx. Keep authored effects out of the dialogue controls. */
internal data class StyledLine(val start: Long, val duration: Long, val packet: String) {
    private val fields = packet.split(',', limit = 9)
    private val body = fields.getOrNull(8).orEmpty()
    val dialogue = speech.containsMatchIn(fields.getOrNull(2).orEmpty()) && !effects.containsMatchIn(body)
    val text = body.replace(tags, "").replace(breaks, " ")

    companion object {
        private val speech = Regex("""^(default|main|dialog(ue)?|normal|fala)($|[\s_-])""", RegexOption.IGNORE_CASE)
        private val effects = Regex("""\\(pos|move|org|[Kk]|an|p\d|t\(|clip|fad|[1-4]?c&)""")
        private val tags = Regex("""\{[^}]*\}""")
        private val breaks = Regex("""\\[Nnh]""")

        // MatroskaExtractor adds a zero start and a relative end before the original ASS packet.
        fun read(start: Long, sample: String): StyledLine? {
            val parts = sample.split(',', limit = 3)
            if (parts.size != 3) return null
            // Media3's SSA timecode uses a fourth colon-separated field for centiseconds.
            val time = parts[1].split(':', '.').map { it.toLongOrNull() ?: return null }
            if (time.size != 4) return null
            return StyledLine(start, ((time[0] * 60 + time[1]) * 60 + time[2]) * 1000 + time[3] * 10, parts[2])
        }
    }
}

internal class StyledTrack(val header: ByteArray) {
    private val events = LinkedHashMap<String, StyledLine>()
    private var snapshot: List<StyledLine>? = null
    val lines get() = synchronized(events) { snapshot ?: events.values.toList().also { snapshot = it } }
    fun add(start: Long, sample: String) {
        val line = StyledLine.read(start, sample) ?: return
        synchronized(events) {
            snapshot = null
            events[line.packet.substringBefore(',')] = line
            if (events.size > 4096) events.remove(events.keys.first())
        }
    }
}

/** Let Media3 keep transcoding all subtitle formats, including SSA, for instant plain fallback.
 * Only tap the pieces it would otherwise discard, the original SSA packets, attached fonts and when each track shows. */
internal class StyledFile(grew: () -> Unit = {}) {
    val cues = FileCues(grew)
    val tracks = ConcurrentHashMap<String, StyledTrack>()
    val fonts = ConcurrentHashMap<String, ByteArray>()

    fun factory(): ExtractorsFactory = object : ExtractorsFactory {
        private val defaults = PictureExtractors()
        override fun createExtractors() = createExtractors(android.net.Uri.EMPTY, emptyMap())
        override fun createExtractors(uri: android.net.Uri, headers: Map<String, List<String>>): Array<Extractor> =
            defaults.createExtractors(uri, headers).map { if (it is MatroskaExtractor) extractor() else it }.toTypedArray()
    }

    fun extractor(): Extractor = object : ForwardingExtractor(FontExtractor(fonts)) {
        private lateinit var transcoder: SubtitleTranscodingExtractorOutput
        override fun init(output: ExtractorOutput) {
            cues.restart()
            transcoder = SubtitleTranscodingExtractorOutput(output, DefaultSubtitleParserFactory())
            super.init(object : ExtractorOutput by transcoder {
                override fun track(id: Int, type: Int): TrackOutput {
                    val sink = transcoder.track(id, type)
                    if (type != C.TRACK_TYPE_TEXT) return sink
                    return object : ForwardingTrackOutput(sink) {
                        private var script: StyledTrack? = null
                        private var packet: String? = null
                        private val shown = cues.reader(id)
                        override fun format(format: Format) {
                            super.format(format)
                            shown.format(format)
                            if (format.sampleMimeType == MimeTypes.TEXT_SSA) {
                                val header = format.initializationData.getOrNull(1) ?: return
                                script = StyledTrack(header).also { tracks[id.toString()] = it }
                            }
                        }
                        override fun sampleData(data: ParsableByteArray, length: Int) {
                            if (script != null && length <= 65536)
                                packet = String(data.data, data.position, length, Charsets.UTF_8)
                            shown.data(data, length)
                            super.sampleData(data, length)
                        }
                        override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean) =
                            super.sampleData(shown.over(input), length, allowEndOfInput)
                        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                            packet?.let { script?.add(timeUs / 1000, it) }
                            packet = null
                            shown.sample(timeUs / 1000)
                            super.sampleMetadata(timeUs, flags, size, offset, cryptoData)
                        }
                    }
                }
            })
        }
        override fun seek(position: Long, timeUs: Long) {
            transcoder.resetSubtitleParsers()
            cues.restart()
            super.seek(position, timeUs)
        }
    }
}

private const val ATTACHMENTS = 0x1941_a469
private const val FILE = 0x61a7
private const val NAME = 0x466e
private const val DATA = 0x465c

private class FontExtractor(private val fonts: MutableMap<String, ByteArray>) :
    PictureIndex(DefaultSubtitleParserFactory(), FLAG_EMIT_RAW_SUBTITLE_DATA) {
    private var name = ""
    private var remaining = 16 * 1024 * 1024
    override fun getElementType(id: Int) = when (id) {
        ATTACHMENTS, FILE -> EbmlProcessor.ELEMENT_TYPE_MASTER
        NAME -> EbmlProcessor.ELEMENT_TYPE_STRING
        DATA -> EbmlProcessor.ELEMENT_TYPE_BINARY
        else -> super.getElementType(id)
    }
    override fun isLevel1Element(id: Int) = id == ATTACHMENTS || super.isLevel1Element(id)
    override fun startMasterElement(id: Int, contentPosition: Long, contentSize: Long) {
        when (id) {
            FILE -> name = ""
            ATTACHMENTS -> Unit
            else -> super.startMasterElement(id, contentPosition, contentSize)
        }
    }
    override fun stringElement(id: Int, value: String) {
        if (id == NAME) name = value else super.stringElement(id, value)
    }
    override fun binaryElement(id: Int, contentSize: Int, input: ExtractorInput) {
        if (id != DATA) return super.binaryElement(id, contentSize, input)
        if (contentSize !in 1..remaining || name.substringAfterLast('.').lowercase() !in setOf("ttf", "otf", "ttc")) {
            input.skipFully(contentSize)
            return
        }
        remaining -= contentSize
        fonts[name] = ByteArray(contentSize).also { input.readFully(it, 0, contentSize) }
    }
}
