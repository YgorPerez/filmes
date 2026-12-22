package cloud.temestudo.finder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The search for the wanted language beside the video (#2704), in the web's timeline (language-search.test.ts). */
class LanguageSearchTest {
    private class Play(automatic: Boolean) : RaceTimers {
        private data class Due(val at: Long, val run: () -> Unit)
        private val due = mutableListOf<Due>()
        private var now = 0L
        val shown = mutableListOf<LanguageSearch.Offer?>()
        val closed = mutableListOf<String>()
        val rounds = mutableListOf<Pair<RaceCancel, (String?) -> Unit>>()
        val search = LanguageSearch<String>(automatic, { cancel, done -> rounds += cancel to done }, { shown += it }, { closed += it }, this)

        init { search.start() }

        override fun schedule(ms: Long, run: () -> Unit): Any = Due(now + ms, run).also { due += it }
        override fun cancel(handle: Any) { due.remove(handle) }
        fun advance(to: Long) {
            now = to
            for (next in due.filter { it.at <= now }) if (due.remove(next)) next.run()
        }
        fun answer(found: String?) = rounds.last().second(found)
    }

    @Test fun onWifiThreeRoundsRunInFifteenMinutesAndThenNoMore() {
        val play = Play(true)
        LanguageSearch.ROUNDS_MS.forEachIndexed { i, at ->
            play.advance(at - 1)
            assertEquals(i, play.rounds.size)
            play.advance(at)
            assertEquals(i + 1, play.rounds.size)
            play.answer(null)
        }
        play.advance(3_600_000)
        assertEquals(3, play.rounds.size)
        assertEquals(15 * 60_000L, LanguageSearch.ROUNDS_MS.last())
        assertTrue(play.shown.isEmpty())
    }

    @Test fun aFileThatOpenedIsOfferedAndTakingItClosesNothing() {
        val play = Play(true)
        assertNull(play.search.take())
        play.advance(LanguageSearch.ROUNDS_MS[0])
        play.answer("german")
        assertEquals(listOf(LanguageSearch.Offer.READY), play.shown)
        assertEquals("german", play.search.take())
        play.search.stop()
        assertTrue(play.closed.isEmpty())
        assertNull(play.shown.last())
    }

    @Test fun leavingClosesTheFileOnOfferAndALateOne() {
        val offered = Play(true)
        offered.advance(LanguageSearch.ROUNDS_MS[0])
        offered.answer("german")
        offered.search.stop()
        assertEquals(listOf("german"), offered.closed)
        val late = Play(true)
        late.advance(LanguageSearch.ROUNDS_MS[0])
        late.search.stop()
        assertTrue(late.rounds.single().first.cancelled)
        late.answer("late")
        assertEquals(listOf("late"), late.closed)
    }

    @Test fun offWifiOneRoundRunsOnceSheAsks() {
        val play = Play(false)
        play.search.ask()
        play.search.ask()
        assertEquals(1, play.rounds.size)
        play.answer(null)
        assertEquals(listOf(LanguageSearch.Offer.ASK, LanguageSearch.Offer.SEARCHING, LanguageSearch.Offer.NONE), play.shown)
        play.advance(3_600_000)
        assertNull(play.shown.last())
        assertEquals(1, play.rounds.size)
    }
}
