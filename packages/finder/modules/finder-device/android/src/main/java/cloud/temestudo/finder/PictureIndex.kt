package cloud.temestudo.finder

import android.net.Uri
import android.util.Log
import androidx.media3.common.C
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.mkv.EbmlProcessor
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser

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
        all.createExtractors(uri, responseHeaders).map { if (it is MatroskaExtractor) PictureIndex(subtitles, flags) else it }.toTypedArray()
}

/**
 * mkvmerge and FFmpeg also write in a file's index where each subtitle begins, and Media3 1.8 does not read which track an
 * entry is of. A jump then began where no whole picture does: the first picture came seconds ahead, and stood while the
 * sound got there.
 */
internal open class PictureIndex(subtitles: SubtitleParser.Factory, flags: Int) : MatroskaExtractor(subtitles, flags) {
    private class Entry(val time: Long, val track: Long, val position: Long)

    private val pictures = mutableSetOf<Long>()
    private val entries = mutableListOf<Entry>()
    private var number = 0L
    private var type = 0L
    private var time = 0L
    private var track = 0L
    private var position = C.INDEX_UNSET.toLong()

    override fun getElementType(id: Int) = if (id == CUE_TRACK) EbmlProcessor.ELEMENT_TYPE_UNSIGNED_INT else super.getElementType(id)

    override fun startMasterElement(id: Int, contentPosition: Long, contentSize: Long) {
        when (id) {
            CUES -> entries.clear()
            CUE_POSITIONS -> {
                track = 0
                position = C.INDEX_UNSET.toLong()
            }
        }
        super.startMasterElement(id, contentPosition, contentSize)
    }

    override fun integerElement(id: Int, value: Long) {
        when (id) {
            TRACK_NUMBER -> number = value
            TRACK_TYPE -> type = value
            CUE_TRACK -> track = value
            // Media3 gets the ones to keep as the index ends.
            CUE_TIME -> return Unit.also { time = value }
            CUE_CLUSTER -> return Unit.also { position = value }
        }
        if (id != CUE_TRACK) super.integerElement(id, value)
    }

    override fun endMasterElement(id: Int) {
        when (id) {
            TRACK_ENTRY -> if (type == VIDEO) pictures += number
            CUE_POSITIONS -> if (position >= 0) entries += Entry(time, track, position)
            CUES -> give()
        }
        super.endMasterElement(id)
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
        val kept = entries.filter { Measure.old || it.track in pictures }.ifEmpty { entries }.distinctBy { it.time }
        if (kept.size < entries.size) Log.i("FinderIndex", "${kept.size} places to begin, ${entries.size - kept.size} left out")
        Measure.say("index pictures=${entries.count { it.track in pictures }} others=${entries.count { it.track !in pictures }} kept=${kept.size}")
        for (entry in kept) {
            super.startMasterElement(CUE_POINT, 0, 0)
            super.integerElement(CUE_TIME, entry.time)
            super.integerElement(CUE_CLUSTER, entry.position)
            super.endMasterElement(CUE_POINT)
        }
        entries.clear()
    }

    /** Matroska's own numbers, which Media3 keeps to itself. */
    private companion object {
        const val TRACK_ENTRY = 0xAE
        const val TRACK_NUMBER = 0xD7
        const val TRACK_TYPE = 0x83
        const val VIDEO = 1L
        const val CUES = 0x1C53_BB6B
        const val CUE_POINT = 0xBB
        const val CUE_TIME = 0xB3
        const val CUE_POSITIONS = 0xB7
        const val CUE_TRACK = 0xF7
        const val CUE_CLUSTER = 0xF1
    }
}
