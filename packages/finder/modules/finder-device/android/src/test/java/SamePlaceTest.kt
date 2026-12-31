package cloud.temestudo.finder

import org.junit.Assert.*
import org.junit.Test

class SamePlaceTest {
    private var now = 0L
    private val place = SamePlace()

    /** The seconds at which it is tried in [ms], and whether its time ended. */
    private fun waits(ms: Long, paused: Boolean = false): Pair<List<Long>, Boolean> {
        val from = now
        val tries = mutableListOf<Long>()
        while (now < from + ms && !place.over) {
            now += 500
            place.look(now, paused, 0)
            if (place.due(idle = false)) tries += (now - from) / 1000
        }
        return tries to place.over
    }
    private fun plays(film: Long) {
        place.goesOn()
        var at = 0L
        while (at <= film) {
            now += 500
            place.look(now, false, at)
            at += 500
        }
    }

    @Test fun aStopIsTriedThreeTimesInTwoMinutes() {
        place.stopped(now, broke = false, stood = 0)
        assertEquals(listOf(15L, 45L, 105L) to true, waits(200_000))
        assertEquals(120_000L, now)
    }

    @Test fun aBreakIsTriedInTwoSecondsToo() {
        place.stopped(now, broke = true, stood = 0)
        assertEquals(listOf(2L, 15L, 45L, 105L) to true, waits(200_000))
    }

    @Test fun theTimeItStoodBeforeCounts() {
        place.stopped(now, broke = false, stood = 40_000)
        assertEquals(listOf(0L, 5L, 65L) to true, waits(200_000))
        assertEquals(80_000L, now)
    }

    @Test fun aPauseDoesNotCount() {
        place.stopped(now, broke = false, stood = 0)
        waits(30_000)
        assertEquals(emptyList<Long>() to false, waits(600_000, paused = true))
        assertEquals(listOf(15L, 75L) to true, waits(200_000))
    }

    @Test fun beingReadyWithoutFilmIsNotGoingOn() {
        place.stopped(now, broke = false, stood = 0)
        waits(100_000)
        plays(0)
        place.stopped(now, broke = false, stood = 0)
        assertTrue(waits(21_000).second)
    }

    @Test fun aFilmThatWentOnHasItsTwoMinutesAgain() {
        repeat(20) {
            place.stopped(now, broke = false, stood = 0)
            assertEquals(false, waits(100_000).second)
            plays(61_000)
        }
    }

    @Test fun lessThanAMinuteOfFilmInTenOfTriesEnds() {
        var rounds = 0
        while (!place.over && rounds < 50) {
            place.stopped(now, broke = false, stood = 0)
            waits(100_000)
            if (!place.over) plays(5_000)
            rounds++
        }
        assertEquals(6, rounds)
    }
}
