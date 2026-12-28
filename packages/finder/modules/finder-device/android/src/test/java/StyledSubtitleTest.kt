package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import java.io.File
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@org.robolectric.annotation.Config(sdk = [35], application = android.app.Application::class)
class StyledSubtitleTest {
    @Test fun playbackFallsBackForRepeatedSlowDrawingOrDroppedVideoFrames() {
        val budget = StyledBudget()
        assertFalse(budget.tooHeavy(0, 1, 10))
        assertFalse(budget.tooHeavy(40, 1, 10))
        assertFalse(budget.tooHeavy(80, 2, 10))
        assertTrue(budget.tooHeavy(120, 4, 10))
        val animation = StyledBudget()
        assertFalse(animation.tooHeavy(0, 0, 45))
        assertFalse(animation.tooHeavy(50, 0, 45))
        assertFalse(animation.tooHeavy(100, 0, 2))
        assertFalse(animation.tooHeavy(150, 0, 45))
        assertFalse(animation.tooHeavy(200, 0, 45))
        assertTrue(animation.tooHeavy(250, 0, 45))
    }

    @Test fun theWebFixtureRetainsKaraokeAndTheAttachedFontButAppearanceOnlyChangesSpeech() {
        val movie = File("../../../../../frontend/e2e/styled.mkv").readBytes()
        val script = StyledFile()
        val extractor = script.extractor()
        var id = ""
        extractor.init(object : ExtractorOutput {
            override fun endTracks() = Unit
            override fun seekMap(map: SeekMap) = Unit
            override fun track(track: Int, type: Int): DiscardingTrackOutput {
                if (type == C.TRACK_TYPE_TEXT) id = track.toString()
                return DiscardingTrackOutput()
            }
        })
        val position = PositionHolder()
        do {
            val stream = movie.inputStream(position.position.toInt(), movie.size - position.position.toInt())
            val input = DefaultExtractorInput(stream::read, position.position, movie.size.toLong())
            var status: Int
            do { status = extractor.read(input, position) } while (status == Extractor.RESULT_CONTINUE)
        } while (status == Extractor.RESULT_SEEK)
        extractor.release()
        assertEquals("square.ttf", script.fonts.keys.single())
        val lines = script.tracks.getValue(id).lines
        assertEquals(2, lines.size)
        val sign = lines.single { !it.dialogue }
        assertTrue(sign.packet.contains("\\pos(80,140)\\k300"))
        assertEquals(8000L, sign.duration)
        assertTrue(sign.start in 1990L..2050L)
        assertEquals("Chegamos, enfim!", lines.single { it.dialogue }.text)
    }
}
