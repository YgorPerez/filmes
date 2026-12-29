package cloud.temestudo.finder

import org.junit.Assert.*
import org.junit.Test

class FilmSpeechTest {
    private fun stretch(from: Int, to: Int, every: Int = 3) =
        SpokenStretch(from * 1000L, to * 1000L, (from until to - 1 step every).map { longArrayOf(it * 1000L, it * 1000L + 900) })

    private fun List<SpokenStretch>.places() = map { it.from / 1000 to it.to / 1000 }

    @Test fun partsStayInOrderAndEachIsCountedOnce() {
        val speech = FilmSpeech {}
        listOf(stretch(3000, 3060), stretch(0, 100), stretch(90, 130), stretch(20, 40)).forEach(speech::add)
        val heard = speech.evidence()
        assertEquals(listOf(0L to 100L, 100L to 130L, 3000L to 3060L), heard.places())
        heard.forEach { part -> assertTrue(part.spans.all { it[0] >= part.from && it[1] <= part.to }) }
    }

    @Test fun whatTheServerTakesIsNeverPassed() {
        val speech = FilmSpeech {}
        repeat(40) { speech.add(stretch(it * 200, it * 200 + 60)) }
        val heard = speech.evidence()
        assertTrue(heard.size <= 30)
        assertTrue(heard.sumOf { it.spans.size } <= 300)
        // Where the first lines were let go, nothing is known any more: it is not silence.
        assertTrue(heard.all { it.spans.isEmpty() || it.spans[0][0] - it.from < 3000 })
    }

    @Test fun aLongFilmKeepsItsLastLinesAndThePartsReadAhead() {
        val speech = FilmSpeech {}
        speech.start(0, 1000)
        repeat(1400 * 400) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
        speech.add(stretch(3000, 3060))
        val (played, ahead) = speech.evidence()
        assertEquals(20, ahead.spans.size)
        assertEquals(280, played.spans.size)
        assertEquals(played.spans[0][0], played.from)
        assertEquals(560_000L, played.to)
    }

    @Test fun aSpanStillOpenIsLeftForLater() {
        val speech = FilmSpeech {}
        speech.start(0, 1000)
        repeat(10_000) { ms -> speech.feed(if (ms > 8_000) (ms % 3 - 1) * 0.3f else 0.0001f) }
        val heard = speech.evidence().single()
        assertTrue(heard.spans.isEmpty())
        assertEquals(8_000.0, heard.to.toDouble(), 40.0)
    }
}
