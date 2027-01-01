package cloud.temestudo.finder

import android.net.Uri
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.util.LongArray as Longs
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.mkv.EbmlProcessor
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser
import java.nio.ByteBuffer

/** Media3's own extractors, with a Matroska one that takes only a picture's place in the index for a place to begin (#5003). */
internal class PictureExtractors : ExtractorsFactory {
    private val all = DefaultExtractorsFactory()
    private var subtitles: SubtitleParser.Factory = DefaultSubtitleParserFactory()
    private var flags = 0

    @Deprecated("Media3's own name for it")
    @Suppress("DEPRECATION")
    override fun experimentalSetTextTrackTranscodingEnabled(textTrackTranscodingEnabled: Boolean): ExtractorsFactory {
        flags = if (textTrackTranscodingEnabled) 0 else MatroskaExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA
        all.experimentalSetTextTrackTranscodingEnabled(textTrackTranscodingEnabled)
        return this
    }

    override fun setSubtitleParserFactory(subtitleParserFactory: SubtitleParser.Factory): ExtractorsFactory {
        subtitles = subtitleParserFactory
        all.setSubtitleParserFactory(subtitleParserFactory)
        return this
    }

    override fun experimentalSetCodecsToParseWithinGopSampleDependencies(codecsToParseWithinGopSampleDependencies: Int): ExtractorsFactory {
        all.experimentalSetCodecsToParseWithinGopSampleDependencies(codecsToParseWithinGopSampleDependencies)
        return this
    }

    override fun createExtractors() = createExtractors(Uri.EMPTY, emptyMap())

    override fun createExtractors(uri: Uri, responseHeaders: Map<String, List<String>>): Array<Extractor> =
        all.createExtractors(uri, responseHeaders).map { if (it is MatroskaExtractor) IndexedFile(PictureIndex(subtitles, flags)) else it }.toTypedArray()
}

/**
 * A Matroska file whose index is found. mkvmerge may leave at the head of a file only the place of another head, at its
 * end, and that one says where the index is. Media3 1.8 reads the first head alone: such a file had no index, and could
 * not be jumped in (#5460). [index] has Media3 go to the next head as if to the index, and this goes back to the film.
 */
internal open class IndexedFile(private val index: PictureIndex) : ForwardingExtractor(index) {
    /** Where the film begins, once another head was gone to. */
    private var film = C.INDEX_UNSET.toLong()
    private var back = false

    override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
        index.size = input.length
        val result = super.read(input, seekPosition)
        if (film < 0 && index.heads > 0) film = input.position
        if (film < 0 || back) return result
        if (result == Extractor.RESULT_END_OF_INPUT && index.searching) index.giveUp()
        else if (result != Extractor.RESULT_SEEK || index.searching) return result
        else back = true
        // Media3 would go back to the last head.
        seekPosition.position = film
        return Extractor.RESULT_SEEK
    }
}

/**
 * mkvmerge and FFmpeg also write in a file's index where each subtitle begins, and Media3 1.8 does not read which track an
 * entry is of. A jump then began where no whole picture does: the first picture came seconds ahead, and stood while the
 * sound got there. When those subtitles begin goes to [lines] (#5460).
 *
 * What it keeps of an index is 16 bytes for each picture, and 4 for each subtitle, or up to twice that as it grows.
 */
internal open class PictureIndex(subtitles: SubtitleParser.Factory, flags: Int, private val lines: FileLines? = null) :
    MatroskaExtractor(subtitles, flags) {
    private val pictures = mutableSetOf<Long>()
    private var number = 0L
    private var type = 0L
    private var forced = false
    private var name = ""
    private var codec = ""

    /** How long the file is, or -1. */
    var size = -1L
    /** How many heads after the first were gone to. */
    var heads = 0
        private set
    /** Media3 was told nothing of the index yet. */
    var searching = true
        private set
    private var segment = 0L
    private var named = 0
    private var place = 0L
    /** A head said where the index is, or, in [head], where the next one is. */
    private var indexed = false
    private var head = 0L

    private var scale = MS
    private var duration = 0.0
    /** The places to begin: the pictures', or everything's while no picture's came. */
    private var times = Longs()
    private var positions = Longs()
    private var pictured = false
    private var starts = HashMap<Long, Starts>()
    private var read = 0
    private var latest = 0L
    private var time = 0L
    private var track = 0L
    private var position = C.INDEX_UNSET.toLong()

    override fun getElementType(id: Int) = if (id == CUE_TRACK) EbmlProcessor.ELEMENT_TYPE_UNSIGNED_INT else super.getElementType(id)

    override fun startMasterElement(id: Int, contentPosition: Long, contentSize: Long) {
        when (id) {
            TRACK_ENTRY -> {
                type = 0
                forced = false
                name = ""
                codec = ""
            }
            SEGMENT -> segment = contentPosition
            CLUSTER -> if (searching && !indexed) {
                if (heads > 0) giveUp() else if (leads()) follow()
            }
            CUES -> clear()
            CUE_POSITIONS -> {
                track = 0
                position = C.INDEX_UNSET.toLong()
            }
        }
        super.startMasterElement(id, contentPosition, contentSize)
    }

    override fun integerElement(id: Int, value: Long) {
        when (id) {
            SEEK_POSITION -> place = value
            TIMESTAMP_SCALE -> scale = value
            TRACK_NUMBER -> number = value
            TRACK_TYPE -> type = value
            TRACK_FORCED -> forced = value == 1L
            CUE_TRACK -> track = value
            // Media3 gets the ones to keep as the index ends.
            CUE_TIME -> return Unit.also { time = value }
            CUE_CLUSTER -> return Unit.also { position = value }
        }
        if (id != CUE_TRACK) super.integerElement(id, value)
    }

    override fun floatElement(id: Int, value: Double) {
        if (id == DURATION) duration = value
        super.floatElement(id, value)
    }

    override fun stringElement(id: Int, value: String) {
        when (id) {
            TRACK_NAME -> name = value
            TRACK_CODEC -> codec = value
        }
        super.stringElement(id, value)
    }

    override fun binaryElement(id: Int, contentSize: Int, input: ExtractorInput) {
        if (id == SEEK_ID && contentSize <= 4) {
            val name = ByteArray(contentSize)
            input.peekFully(name, 0, contentSize)
            input.resetPeekPosition()
            named = name.fold(0) { all, byte -> (all shl 8) or (byte.toInt() and 0xFF) }
        }
        super.binaryElement(id, contentSize, input)
    }

    /** There is another head to go to. */
    private fun leads() = head > 0 && heads < MOST_HEADS && (size < 0 || segment + head < size)

    /** To Media3, the next head is the index. */
    private fun follow() {
        super.startMasterElement(SEEK, 0, 0)
        super.binaryElement(SEEK_ID, 4, DefaultExtractorInput(ByteBuffer.allocate(4).putInt(CUES).array().inputStream()::read, 0, 4))
        super.integerElement(SEEK_POSITION, head)
        super.endMasterElement(SEEK)
        head = 0
        heads++
    }

    /** There is no index: the film plays with no jumps. */
    fun giveUp() {
        searching = false
        super.endMasterElement(CUES)
    }

    /** One of the heads after the first ended. Media3 goes where it was told as a cluster begins, and none does here. */
    private fun headEnded() {
        if (!indexed && !leads()) return giveUp()
        if (!indexed) follow()
        super.startMasterElement(CLUSTER, 0, 0)
    }

    override fun endMasterElement(id: Int) {
        when (id) {
            SEEK -> if (named == CUES) indexed = true else if (named == SEEK_HEAD) head = place
            SEEK_HEAD -> if (heads > 0 && searching) headEnded()
            TRACK_ENTRY -> {
                if (type == VIDEO) pictures += number
                if (type == SUBTITLE) lines?.track(number, FileLines.Track(codec, forced, name))
            }
            TRACKS -> lines?.sort()
            CUE_POSITIONS -> if (position >= 0) entry()
            CUES -> {
                give()
                searching = false
            }
        }
        super.endMasterElement(id)
    }

    private fun entry() {
        read++
        latest = maxOf(latest, time)
        val picture = track in pictures
        if (picture && !pictured) {
            pictured = true
            times = Longs()
            positions = Longs()
        }
        if (picture == pictured && (times.size() == 0 || times.get(times.size() - 1) != time)) {
            times.add(time)
            positions.add(position)
        }
        if (!picture && lines != null) starts.getOrPut(track) { Starts() }.add(ms(time.toDouble()))
    }

    private fun ms(time: Double) = (time * scale / MS).toLong()

    private fun clear() {
        times = Longs()
        positions = Longs()
        pictured = false
        starts = HashMap()
        read = 0
        latest = 0
    }

    /**
     * A 4K disc's Dolby Vision (profile 7) is an HDR10 picture with a second layer in the same track. Media3 1.8 gives it
     * to a Dolby Vision decoder of that profile alone, which few devices have, and the file was refused with no decoder for
     * its picture (failure 116). An empty record names no profile, and the track stays the HDR10 picture any HEVC decoder reads.
     */
    override fun handleBlockAddIDExtraData(track: Track, input: ExtractorInput, contentSize: Int) {
        super.handleBlockAddIDExtraData(track, input, contentSize)
        val said = track.dolbyVisionConfigBytes ?: return
        if (isTwoLayered(said) && !decodesTwoLayers()) said.fill(0)
    }

    /** An index with no picture in it, as one that comes before the tracks are known, stays as Media3 reads it. */
    private fun give() {
        val kept = times.size()
        if (kept < read) Log.i("FinderIndex", "$kept places to begin, ${read - kept} left out")
        for (at in 0 until kept) {
            super.startMasterElement(CUE_POINT, 0, 0)
            super.integerElement(CUE_TIME, times.get(at))
            super.integerElement(CUE_CLUSTER, positions.get(at))
            super.endMasterElement(CUE_POINT)
        }
        lines?.index(starts, ms(maxOf(duration, latest.toDouble())))
        clear()
    }

    /** Matroska's own numbers, which Media3 keeps to itself. */
    private companion object {
        const val MOST_HEADS = 3
        const val SEGMENT = 0x1853_8067
        const val CLUSTER = 0x1F43_B675
        const val SEEK_HEAD = 0x114D_9B74
        const val SEEK = 0x4DBB
        const val SEEK_ID = 0x53AB
        const val SEEK_POSITION = 0x53AC
        const val MS = 1_000_000L
        const val TIMESTAMP_SCALE = 0x2A_D7B1
        const val DURATION = 0x4489
        const val TRACKS = 0x1654_AE6B
        const val TRACK_ENTRY = 0xAE
        const val TRACK_NUMBER = 0xD7
        const val TRACK_TYPE = 0x83
        const val TRACK_FORCED = 0x55AA
        const val TRACK_NAME = 0x536E
        const val TRACK_CODEC = 0x86
        const val VIDEO = 1L
        const val SUBTITLE = 17L
        const val CUES = 0x1C53_BB6B
        const val CUE_POINT = 0xBB
        const val CUE_TIME = 0xB3
        const val CUE_POSITIONS = 0xB7
        const val CUE_TRACK = 0xF7
        const val CUE_CLUSTER = 0xF1
    }
}
