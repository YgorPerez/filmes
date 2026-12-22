package cloud.temestudo.finder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** The timelines of packages/finder/source-race.test.ts, replayed on a clock that moves only when the test says. */
class SourceRaceTest {
    private class Clock : RaceTimers {
        var now = 0L
        private var id = 0
        private val due = mutableMapOf<Int, Pair<Long, () -> Unit>>()
        override fun schedule(ms: Long, run: () -> Unit): Any = (++id).also { due[it] = (now + ms) to run }
        override fun cancel(handle: Any) {
            due.remove(handle as Int)
        }
        fun advance(ms: Long) {
            val until = now + ms
            while (true) {
                val next = due.entries.minByOrNull { it.value.first } ?: break
                if (next.value.first > until) break
                due.remove(next.key)
                now = next.value.first
                next.value.second()
            }
            now = until
        }
    }

    private data class Candidate(val name: String, val language: String)
    private fun de(name: String) = Candidate(name, "de")

    /** Candidates whose preparation the test answers by hand. */
    private class Preparing(val candidates: List<Candidate>) {
        val started = mutableListOf<String>()
        val aborted = mutableListOf<String>()
        private val answers = mutableMapOf<String, (Result<String>) -> Unit>()
        val prepare = { c: Candidate, cancel: RaceCancel, done: (Result<String>) -> Unit ->
            started += c.name
            cancel.onCancel { aborted += c.name }
            answers[c.name] = done
        }
        fun ready(name: String) = answers.getValue(name)(Result.success("url:$name"))
        fun fail(name: String, error: Throwable = Exception("dead")) = answers.getValue(name)(Result.failure(error))
    }

    private class Play(val clock: Clock) {
        var winner: String? = null
        var at: Long? = null
        var error: Throwable? = null
        val finished = { result: Result<Pair<Candidate, String>> ->
            result.fold({ winner = it.second }, { error = it })
            at = clock.now
        }
    }

    private fun race(
        sources: Preparing,
        clock: Clock,
        fatal: (Throwable) -> Boolean = { false },
        failed: (Candidate, Throwable) -> Unit = { _, _ -> },
        waiting: (Candidate) -> Unit = {},
    ): Pair<Play, SourceRace<Candidate, String>> {
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { a, b -> a.language == b.language }, clock,
            fatal, failed, waiting, play.finished)
        race.start()
        return play to race
    }

    @Test fun twoAlternativesPrepareAtOnceAndAFailedOneIsReplacedByTheNext() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val (play) = race(sources, clock)
        assertEquals(listOf("A", "B"), sources.started)
        sources.fail("A")
        assertEquals(listOf("A", "B", "C"), sources.started)
        sources.ready("B")
        assertEquals("url:B", play.winner)
        assertEquals(0L, play.at)
        // The one still preparing is cancelled.
        assertEquals(listOf("C"), sources.aborted)
    }

    @Test fun theBetterSourceReadyFirstStartsAtOnce() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val (play) = race(sources, clock)
        sources.ready("A")
        assertEquals("url:A", play.winner)
        assertEquals(listOf("B"), sources.aborted)
    }

    @Test fun aWorseSourceReadyInTheSameLanguageWaitsForTheBetterOneAtMostFiveSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val told = mutableListOf<String>()
        val (play) = race(sources, clock, waiting = { told += it.name })
        clock.advance(1000)
        sources.ready("B")
        assertEquals(listOf("B"), told)
        clock.advance(4999)
        assertNull(play.winner)
        clock.advance(1)
        assertEquals("url:B", play.winner)
        assertEquals(6000L, play.at)
        assertEquals(listOf("A"), sources.aborted)
        // Its late answer changes nothing.
        sources.ready("A")
        assertEquals("url:B", play.winner)
        assertEquals(6000L, play.at)
    }

    @Test fun theBetterSourceAnsweringWithinTheFiveSecondsWins() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val (play) = race(sources, clock)
        sources.ready("B")
        clock.advance(3000)
        sources.ready("A")
        assertEquals("url:A", play.winner)
        assertEquals(3000L, play.at)
        assertEquals(listOf("B"), sources.aborted)
    }

    @Test fun theBetterSourceFailingStartsTheReadyOneSooner() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play) = race(sources, clock)
        sources.ready("B")
        clock.advance(1200)
        sources.fail("A")
        assertEquals("url:B", play.winner)
        assertEquals(1200L, play.at)
        // B was ready: nothing else had to start.
        assertEquals(listOf("A", "B"), sources.started)
    }

    @Test fun aBetterSourceInAnotherLanguageIsNeverCutShortByTheFiveSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), Candidate("B", "en")))
        val (play) = race(sources, clock)
        sources.ready("B")
        clock.advance(20_000)
        assertNull(play.winner)
        sources.fail("A")
        assertEquals("url:B", play.winner)
        assertEquals(20_000L, play.at)
    }

    @Test fun aProviderWideFailureStopsEveryAttempt() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val account = Exception("invalid_key")
        val failures = mutableListOf<String>()
        val (play) = race(sources, clock, fatal = { it === account }, failed = { c, _ -> failures += c.name })
        sources.fail("A", account)
        assertSame(account, play.error)
        assertEquals(listOf("A", "B"), sources.started)
        assertEquals(listOf("B"), sources.aborted)
        assertEquals(emptyList<String>(), failures)
    }

    @Test fun whenEverySourceFailsTheRaceSaysWhichAndWhy() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val failures = mutableListOf<String>()
        val (play) = race(sources, clock, failed = { c, _ -> failures += c.name })
        val last = Exception("last")
        sources.fail("B")
        sources.fail("A", last)
        assertTrue(play.error is RaceExhausted)
        assertSame(last, play.error!!.cause)
        assertEquals(listOf("B", "A"), failures)
    }

    @Test fun cancellingThePlayCancelsWhatIsPreparingAndIgnoresLaterAnswers() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val (play, race) = race(sources, clock)
        sources.ready("B")
        race.cancel()
        assertTrue(play.error is RaceCancelled)
        assertEquals(listOf("A", "B"), sources.aborted.sorted())
        clock.advance(10_000)
        sources.ready("A")
        assertNull(play.winner)
    }

    @Test fun aFailureAnsweredAtOnceStillPreparesOnlyTwo() {
        val clock = Clock()
        val started = mutableListOf<String>()
        val pending = mutableListOf<String>()
        val play = Play(clock)
        SourceRace(
            listOf(de("A"), de("B"), de("C"), de("D")),
            { c: Candidate, _: RaceCancel, done: (Result<String>) -> Unit ->
                started += c.name
                if (c.name == "A") done(Result.failure(Exception("dead"))) else pending += c.name
            },
            { a, b -> a.language == b.language }, clock, finished = play.finished,
        ).start()
        assertEquals(listOf("A", "B", "C"), started)
        assertEquals(listOf("B", "C"), pending)
    }

    @Test fun noCandidateIsExhaustedAtOnce() {
        val clock = Clock()
        val (play) = race(Preparing(emptyList()), clock)
        assertTrue(play.error is RaceExhausted)
    }
}
