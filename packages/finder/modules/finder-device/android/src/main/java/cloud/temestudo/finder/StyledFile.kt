package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.ForwardingTrackOutput
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.EbmlProcessor
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.mp4.Mp4Extractor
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
    }
}

internal class StyledTrack(val header: ByteArray) {
    private val events = LinkedHashMap<String, StyledLine>()
    private var snapshot: List<StyledLine>? = null
    val lines get() = synchronized(events) { snapshot ?: events.values.toList().also { snapshot = it } }
    // MatroskaExtractor adds a zero start and a relative end before the original ASS packet.
    fun add(start: Long, sample: String) {
        val parts = sample.split(',', limit = 3)
        if (parts.size != 3) return
        // Media3's SSA timecode uses a fourth colon-separated field for centiseconds.
        val time = parts[1].split(':', '.').map { it.toLongOrNull() ?: return }
        if (time.size != 4) return
        val duration = ((time[0] * 60 + time[1]) * 60 + time[2]) * 1000 + time[3] * 10
        val packet = parts[2]
        val line = StyledLine(start, duration, packet)
        synchronized(events) {
            snapshot = null
            events[packet.substringBefore(',')] = line
            if (events.size > 4096) events.remove(events.keys.first())
        }
    }
}

/** Let Media3 keep transcoding all subtitle formats, including SSA, for instant plain fallback.
 * Only tap the pieces it would otherwise discard: the original SSA packets, the attached fonts, and when the lines of each
 * track of the file at [url] start (#5460), which [grew] is told of. */
internal class StyledFile(val url: String = "", grew: () -> Unit = {}) {
    val lines = FileLines(grew)
    val tracks = ConcurrentHashMap<String, StyledTrack>()
    val fonts = ConcurrentHashMap<String, ByteArray>()

    fun factory(): ExtractorsFactory = object : ExtractorsFactory {
        private val defaults = PictureExtractors()
        override fun createExtractors() = createExtractors(android.net.Uri.EMPTY, emptyMap())
        override fun createExtractors(uri: android.net.Uri, headers: Map<String, List<String>>): Array<Extractor> =
            defaults.createExtractors(uri, headers).map {
                when (val film = it.underlyingImplementation) {
                    is MatroskaExtractor -> extractor()
                    is Mp4Extractor -> Mp4Lines(film, lines)
                    else -> it
                }
            }.toTypedArray()
    }

    fun extractor(): Extractor = object : IndexedFile(FontExtractor(fonts, lines)) {
        private lateinit var transcoder: SubtitleTranscodingExtractorOutput
        override fun init(output: ExtractorOutput) {
            transcoder = SubtitleTranscodingExtractorOutput(output, DefaultSubtitleParserFactory())
            super.init(object : ExtractorOutput by transcoder {
                override fun track(id: Int, type: Int): TrackOutput {
                    val sink = transcoder.track(id, type)
                    if (type != C.TRACK_TYPE_TEXT) return sink
                    return object : ForwardingTrackOutput(sink) {
                        private var script: StyledTrack? = null
                        private var packet: String? = null
                        override fun format(format: Format) {
                            super.format(format)
                            if (format.sampleMimeType == MimeTypes.TEXT_SSA) {
                                val header = format.initializationData.getOrNull(1) ?: return
                                script = StyledTrack(header).also { tracks[id.toString()] = it }
                            }
                        }
                        override fun sampleData(data: ParsableByteArray, length: Int) {
                            if (script != null && length <= 65536)
                                packet = String(data.data, data.position, length, Charsets.UTF_8)
                            super.sampleData(data, length)
                        }
                        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                            packet?.let { script?.add(timeUs / 1000, it) }
                            packet = null
                            lines.read(id.toLong(), timeUs / 1000)
                            super.sampleMetadata(timeUs, flags, size, offset, cryptoData)
                        }
                    }
                }
            })
        }
        override fun seek(position: Long, timeUs: Long) {
            transcoder.resetSubtitleParsers()
            super.seek(position, timeUs)
        }
    }
}

private const val ATTACHMENTS = 0x1941_a469
private const val FILE = 0x61a7
private const val NAME = 0x466e
private const val DATA = 0x465c

private class FontExtractor(private val fonts: MutableMap<String, ByteArray>, lines: FileLines) :
    PictureIndex(DefaultSubtitleParserFactory(), FLAG_EMIT_RAW_SUBTITLE_DATA, lines) {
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
