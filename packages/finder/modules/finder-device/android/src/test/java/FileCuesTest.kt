package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FileCuesTest {
    private var told = 0
    private val cues = FileCues { told++ }

    private fun track(id: Int, mime: String, flags: Int = 0) =
        cues.reader(id).also { it.format(Format.Builder().setSampleMimeType(mime).setSelectionFlags(flags).build()) }

    private fun FileCues.Reader.line(at: Long, sample: String) {
        sample.toByteArray().let { data(it, 0, it.size) }
        sample(at)
    }

    private fun FileCues.Reader.srt(at: Long, ms: Int) = line(at, "1\n00:00:00,000 --> 00:00:0${ms / 1000},%03d\nx".format(ms % 1000))
    private fun spans() = cues.spans().map { it.toList() }

    /** lines.mkv holds nothing but 24 lines of SubRip. */
    @Test fun aRealFileGivesItsLinesAndAJumpStartsOver() {
        val movie = javaClass.getResourceAsStream("/lines.mkv")!!.readBytes()
        val script = StyledFile { told++ }
        val extractor = script.extractor()
        extractor.init(object : ExtractorOutput {
            override fun endTracks() = Unit
            override fun seekMap(map: SeekMap) = Unit
            override fun track(track: Int, type: Int) = DiscardingTrackOutput()
        })
        val position = PositionHolder()
        do {
            val stream = movie.inputStream(position.position.toInt(), movie.size - position.position.toInt())
            val input = DefaultExtractorInput(stream::read, position.position, movie.size.toLong())
            var status: Int
            do { status = extractor.read(input, position) } while (status == Extractor.RESULT_CONTINUE)
        } while (status == Extractor.RESULT_SEEK)
        val want = List(24) { val from = 1000L + it * 4000 + it % 5 * 300; listOf(from, from + 1500 + it % 3 * 400) }
        assertEquals(want, script.cues.spans().map { it.toList() })
        assertEquals(1, told)
        extractor.seek(0, 0)
        assertTrue(script.cues.spans().isEmpty())
        extractor.release()
    }

    @Test fun imagesCountFromWhenTheyShowUntilTheyGo() {
        val images = track(1, MimeTypes.APPLICATION_PGS)
        fun screen(at: Long, objects: Int) {
            val bytes = ByteArray(40_000).also { it[0] = 0x16; it[13] = objects.toByte() }
            var from = 0
            // The extractor reads an image in pieces, and all of it reaches the player.
            val input = images.over(DataReader { buffer, offset, length ->
                minOf(length, bytes.size - from, 1000).also { bytes.copyInto(buffer, offset, from, from + it); from += it }
            })
            val into = ByteArray(bytes.size)
            var read = 0
            while (read < into.size) read += input.read(into, read, into.size - read)
            assertArrayEquals(bytes, into)
            images.sample(at)
        }
        repeat(20) {
            screen(it * 20_000L, 1)
            // One is never taken away before the next.
            if (it != 5) screen(it * 20_000L + 2000, 0)
        }
        val got = spans()
        assertEquals(20, got.size)
        assertEquals(listOf(0L, 2000L), got[0])
        assertEquals(listOf(100_000L, 110_000L), got[5])
    }

    @Test fun signsOfAStyledTrackDoNotCount() {
        val styled = track(1, MimeTypes.TEXT_SSA)
        repeat(20) {
            styled.line(it * 5000L, "0:00:00:00,0:00:02:50,$it,0,Default,,0,0,0,,Oi")
            styled.line(it * 5000L + 3000, "0:00:00:00,0:00:01:00,$it,0,Default,,0,0,0,,{\\pos(1,1)}Placa")
        }
        assertEquals(List(20) { listOf(it * 5000L, it * 5000L + 2500) }, spans())
    }

    @Test fun theWholeTrackIsChosenAndNotTheForcedOneOrAFewLines() {
        val forced = track(1, MimeTypes.APPLICATION_SUBRIP, C.SELECTION_FLAG_FORCED)
        val songs = track(2, MimeTypes.APPLICATION_SUBRIP)
        val whole = track(3, MimeTypes.APPLICATION_SUBRIP)
        repeat(25) {
            forced.srt(it * 10_000L, 9000)
            songs.srt(it * 10_000L, 1000)
        }
        repeat(19) { whole.srt(it * 10_000L, 4000) }
        assertEquals(1000L, spans().first()[1])
        whole.srt(190_000, 4000)
        assertEquals(4000L, spans().first()[1])
    }

    @Test fun linesOverEachOtherAreOneAndOnlySoManyAreKept() {
        val lines = track(1, MimeTypes.APPLICATION_SUBRIP)
        repeat(400) {
            lines.srt(it * 10_000L, 3000)
            lines.srt(it * 10_000L + 2000, 3000)
        }
        val got = spans()
        assertEquals(300, got.size)
        assertEquals(listOf(1_000_000L, 1_005_000L), got[0])
        // The reading went back without saying so.
        lines.srt(0, 1000)
        assertTrue(spans().isEmpty())
    }
}
