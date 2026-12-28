package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.SubtitleParser
import java.io.File
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The clips that `frontend/e2e/device-cases.ts` gives a device (#4669), read as the player reads them, against the rules
 * by which it leaves a file or tells of one: a clip of one frame a second was left after 10 s of play.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DeviceClipsTest {
    private class Clip(val format: Format, val lengthMs: Long, val framesMs: List<Long>, val voices: List<String?>)

    private fun read(name: String): Clip {
        val bytes = File("../../../../../frontend/e2e/$name.webm").readBytes()
        class Track(val type: Int) : TrackOutput {
            var format: Format? = null
            val times = mutableListOf<Long>()
            override fun format(format: Format) { this.format = format }
            override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int) =
                input.read(ByteArray(length), 0, length)
            override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) = data.skipBytes(length)
            override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                times += timeUs / 1000
            }
        }
        val tracks = mutableListOf<Track>()
        var lengthMs = 0L
        val extractor = MatroskaExtractor(SubtitleParser.Factory.UNSUPPORTED)
        extractor.init(object : ExtractorOutput {
            override fun track(id: Int, type: Int) = Track(type).also(tracks::add)
            override fun endTracks() = Unit
            override fun seekMap(seekMap: SeekMap) { lengthMs = seekMap.durationUs / 1000 }
        })
        val seek = PositionHolder()
        var at = 0
        fun from(position: Int): DefaultExtractorInput {
            at = position
            return DefaultExtractorInput({ buffer, offset, length ->
                if (at == bytes.size) C.RESULT_END_OF_INPUT
                else minOf(length, bytes.size - at).also { bytes.copyInto(buffer, offset, at, at + it); at += it }
            }, position.toLong(), bytes.size.toLong())
        }
        var input = from(0)
        while (true) when (extractor.read(input, seek)) {
            Extractor.RESULT_SEEK -> input = from(seek.position.toInt())
            Extractor.RESULT_END_OF_INPUT -> break
        }
        val picture = tracks.single { it.type == C.TRACK_TYPE_VIDEO }
        return Clip(picture.format!!, lengthMs, picture.times.sorted(), tracks.filter { it.type == C.TRACK_TYPE_AUDIO }.map { it.format!!.language })
    }

    /** What the rules say of [frames] over the first [seconds] of play, looked at twice a second as the player does. */
    private fun judged(frames: List<Long>, seconds: Int): Pair<Boolean, List<String>> {
        val picture = PictureWatch().apply { shown = true }
        val told = mutableListOf<String>()
        val stutter = StutterWatch { code -> { told += code } }
        var left = false
        for (at in 0L..seconds * 1000L step 500) {
            val drawn = frames.count { it <= at }
            if (picture.crawling(1_000 + at, drawn) != null) left = true
            stutter.look(1_000 + at, at, waiting = false, playing = true, drawn = drawn, late = 0)
        }
        stutter.end()
        return left to told
    }

    @Test fun theAppKeepsEveryClipToItsEndAndTellsOfNoStutter() {
        val clips = mapOf(
            "fixture-voices-1080" to listOf("pt", "en"), "fixture-voices-720" to listOf("pt", "en"),
            "fixture-voices-480" to listOf("pt", "en"), "fixture-english-480" to listOf("en")
        )
        for ((name, voices) in clips) {
            val clip = read(name)
            assertEquals(name, voices, clip.voices.map { language(it!!) })
            assertFalse(name, notAsLongAs(durationLabel(1), clip.lengthMs))
            assertEquals(name, false to emptyList<String>(), judged(clip.framesMs, 59))
            assertTrue(name, clip.framesMs.zipWithNext { a, b -> b - a }.max() < 100)
        }
    }

    /** The clips of before: the TCL left Noite de Estreia after some 11 s. */
    @Test fun aClipOfOneFrameASecondIsLeft() =
        assertEquals(true to listOf("picture_stutter"), judged(List(60) { it * 1000L }, 15))
}
