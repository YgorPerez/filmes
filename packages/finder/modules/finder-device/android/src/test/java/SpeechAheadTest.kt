package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.common.Format
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import java.io.IOException
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A film in memory that says what was asked of it. */
internal class AskedFilm(film: ByteArray, private val broken: () -> Boolean = { false }) : DataSource by ByteArrayDataSource(film) {
    private val file = ByteArrayDataSource(film)
    val opened = mutableListOf<Long>()
    var open = false
    var bytes = 0L
    override fun open(dataSpec: DataSpec): Long {
        if (broken()) throw IOException("never told")
        opened += dataSpec.position
        open = true
        return file.open(dataSpec)
    }
    override fun read(buffer: ByteArray, offset: Int, length: Int) = file.read(buffer, offset, length).also { if (it > 0) bytes += it }
    override fun close() {
        open = false
        file.close()
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SpeechAheadTest {
    private val clock = SteppedClock()
    private val made = mutableListOf<FakeSpeechDecoder>()

    private fun ahead(film: DataSource, audio: String = "2", waits: () -> Boolean = { false }, bytes: Long = SpeechAhead.MOST_BYTES,
                      ms: Long = SpeechAhead.MOST_MS, cancelled: () -> Boolean = { false }) =
        SpeechAhead(film, Uri.parse("https://download.test/film.mkv"), audio, { _: Format -> FakeSpeechDecoder().also { made += it } }, cancelled, waits, clock, bytes, ms)

    private fun SpeechAhead.all(playingMs: Long = 0) = generateSequence { next(playingMs).ifEmpty { null } }.flatten().toList()

    @Test fun partsFarApartAreHeardWhereTheyAreInTheFilm() {
        val film = AskedFilm(talkingFilm(100))
        val ahead = ahead(film)
        val parts = ahead.all()
        assertEquals(6, parts.size)
        for (part in parts) {
            assertTrue("${part.from}..${part.to}", part.to - part.from in 60_000L..95_000L)
            assertTrue(part.spans.size >= 40)
            for ((start, end) in part.spans.map { it[0] to it[1] }) {
                assertTrue("$start", start % 1400 in 480..520 || start == part.from)
                assertTrue("$end", end % 1400 in 880..940)
            }
        }
        // The middle and the ends first: together they show an error of rate.
        assertEquals(listOf(49, 84, 14), parts.take(3).map { (it.from / 60_000).toInt() })
        assertEquals("6 parts were read", ahead.over)
        assertFalse(film.open)
        assertTrue(made.single().released)
    }

    @Test fun theChosenVoiceIsTheOneHeard() {
        val heard = ahead(AskedFilm(talkingFilm(100)), audio = "3").next(0).single()
        // Track 3 says it is a minute later: 60 s is not a whole number of its 1.4 s.
        assertTrue(heard.spans.drop(1).all { (it[0] + 60_000) % 1400 in 480..520 })
    }

    @Test fun whatIsAboutToPlayIsNotRead() {
        val parts = ahead(AskedFilm(talkingFilm(100))).all(playingMs = 49 * 60_000)
        assertEquals(5, parts.size)
        assertTrue(parts.none { it.from in 40 * 60_000L..55 * 60_000L })
    }

    /** #3917: the film has the network first. */
    @Test fun nothingIsAskedOfTheFileWhileTheFilmWantsIt() {
        val film = AskedFilm(talkingFilm(100))
        var steps = 0
        val ahead = ahead(film, waits = {
            if (++steps < 50) assertTrue(film.opened.isEmpty())
            // It wants more again in the middle of a part: the connection closes, and nothing comes meanwhile.
            steps < 50 || steps in 400..450
        })
        assertEquals(1, ahead.next(0).size)
        assertTrue(steps > 450)
        assertFalse(film.open)
    }

    @Test fun itNeverReadsMoreThanItsLimitOfBytes() {
        // 2 MB for each half minute: a part is 4 to 6 MB.
        val whole = AskedFilm(talkingFilm(20, weight = 2_000_000))
        val limited = ahead(whole, bytes = 12_000_000)
        val parts = limited.all()
        assertTrue("${parts.size}", parts.size in 1..3)
        assertTrue("${whole.bytes}", whole.bytes <= 12_000_000 + 64 * 1024)
        assertEquals("its limit of bytes", limited.over)
    }

    @Test fun itGivesUpAfterItsLimitOfTime() {
        val film = AskedFilm(talkingFilm(20))
        val ahead = ahead(film, waits = { true }, ms = 60_000)
        assertTrue(ahead.all().isEmpty())
        assertEquals("its limit of time", ahead.over)
        assertTrue(film.opened.isEmpty())
        assertTrue(clock.nowMs() in 60_000L..61_000L)
    }

    @Test fun aFileItCannotJumpInSaysWhy() {
        for ((film, why) in listOf(talkingFilm(5, indexed = false) to "no index", ByteArray(4096) to "not_matroska")) {
            val source = AskedFilm(film)
            val ahead = ahead(source)
            assertTrue(ahead.all().isEmpty())
            assertEquals(why, ahead.over)
            assertFalse(source.open)
        }
        val ahead = ahead(AskedFilm(talkingFilm(5)) { true })
        assertTrue(ahead.all().isEmpty())
        assertEquals("ioexception", ahead.over)
    }

    @Test fun leftInTheMiddleItStops() {
        val film = AskedFilm(talkingFilm(100, weight = 100_000))
        val ahead = ahead(film, cancelled = { film.bytes > 60_000 })
        assertTrue(ahead.all().isEmpty())
        assertTrue("${film.bytes}", film.bytes < 200_000)
        assertFalse(film.open)
    }
}
