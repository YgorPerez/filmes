package cloud.temestudo.finder

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.ForwardingTrackOutput
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mp4.Mp4Extractor
import androidx.media3.extractor.mp4.TrackSampleTable

/**
 * An MP4 has in its header when every sample starts, and [film] holds it all from the opening on. When the lines of its
 * subtitles do goes from there to [lines] (#5473): nothing more is read, and only those times are copied.
 */
internal class Mp4Lines(private val film: Mp4Extractor, private val lines: FileLines) : ForwardingExtractor(film) {
    /** The subtitle tracks, by their place in the file, and the size up to which a sample of each only clears the screen. */
    private val clears = HashMap<Int, Int>()

    override fun init(output: ExtractorOutput) = super.init(object : ExtractorOutput by output {
        override fun track(id: Int, type: Int): TrackOutput {
            val sink = output.track(id, type)
            if (type != C.TRACK_TYPE_TEXT) return sink
            return object : ForwardingTrackOutput(sink) {
                override fun format(format: Format) {
                    super.format(format)
                    // Media3 turns the lines into cues, and leaves here what they were.
                    CLEARS[if (format.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES) format.codecs else format.sampleMimeType]
                        ?.let { clears[id] = it }
                }
            }
        }

        override fun seekMap(seekMap: SeekMap) {
            output.seekMap(seekMap)
            tell()
        }
    })

    private fun tell() {
        if (clears.isEmpty()) return
        val starts = try {
            clears.mapValues { (track, clear) -> startsOf(table(track), clear) }
        } catch (error: ReflectiveOperationException) {
            // Another Media3 names them otherwise. The film plays, and the speech is the reference.
            Log.w(SUBTITLE_LOG, "no lines of the MP4, ${error.javaClass.simpleName}")
            return
        }
        // The header flags no track as forced, and Media3 does not keep the name of one.
        for (track in starts.keys) lines.track(track.toLong(), FileLines.Track(codec = "", forced = false, name = ""))
        lines.index(starts.mapKeys { it.key.toLong() }, film.durationUs / 1000)
    }

    private fun startsOf(table: TrackSampleTable, clear: Int) = Starts().apply {
        for (at in 0 until table.sampleCount) if (table.sizes[at] > clear) add(table.timestampsUs[at] / 1000)
    }

    /** Media3 1.8 gives out the times of a track (`getSampleTimestampsUs`), but not the sizes beside them. */
    private fun table(track: Int): TrackSampleTable {
        val one = (Mp4Extractor::class.java.getDeclaredField("tracks").apply { isAccessible = true }.get(film) as Array<*>)[track]!!
        return one.javaClass.getDeclaredField("sampleTable").apply { isAccessible = true }.get(one) as TrackSampleTable
    }

    private companion object {
        /** An empty text is its length alone, and an empty WebVTT one box. A sample of TTML or of CEA-608 is not one line. */
        val CLEARS = mapOf(MimeTypes.APPLICATION_TX3G to 2, MimeTypes.APPLICATION_MP4VTT to 8)
    }
}
