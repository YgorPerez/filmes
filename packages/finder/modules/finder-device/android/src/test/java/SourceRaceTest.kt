package cloud.temestudo.finder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The timelines of packages/finder/source-race.test.ts, replayed on a clock that moves only when the test says.
 * The app parts from the site in one thing (#3243): a file in the language the play wants, German here, starts
 * as soon as it is ready. The site's waits are the ones of a file in another language.
 */
class SourceRaceTest {
    internal class Clock : RaceTimers {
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
    private fun en(name: String) = Candidate(name, "en")

    private fun heightOf(c: Candidate) = if (c.name.contains("UHD")) 2160 else 1080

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
        keepsOthers: Boolean = false,
        left: (Candidate, Throwable, Long) -> Unit = { _, _, _ -> },
        heavy: Set<String> = emptySet(),
    ): Pair<Play, SourceRace<Candidate, String>> {
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { a, b -> a.language == b.language }, clock,
            fatal, failed, waiting, play.finished, keepsOthers = keepsOthers, wanted = { it.language == "de" },
            left = left, clock = { clock.now }, heavy = { it.name in heavy })
        race.start()
        return play to race
    }

    /** #6247: the one beside a silent 4K is a 1080p, and not another 4K, and it starts as soon as it is ready. */
    @Test fun anOpeningGoesInTheRankingWithALighterFileBesideFromThreeSecondsOfTheTap() {
        val clock = Clock()
        clock.advance(1000)
        val sources = Preparing(listOf(de("UHD"), de("UHD2"), de("HD")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, height = ::heightOf, needed = 1080, wanted = { true })
        race.start()
        clock.advance(1999)
        assertEquals(listOf("UHD"), sources.started)
        clock.advance(1)
        assertEquals(listOf("UHD", "HD"), sources.started)
        clock.advance(500)
        sources.ready("HD")
        assertEquals("url:HD", play.winner)
        assertEquals(3500L, play.at)
        assertEquals(listOf("UHD"), sources.aborted)
    }

    /** #6247: one in her language that was not asked for yet goes first, and holds the others until the deadline. */
    @Test fun anOpeningAsksForHerLanguageBeforeAHigherFile() {
        val clock = Clock()
        val heights = mapOf("leader" to 1080, "dub" to 1080, "hers" to 720)
        val sources = Preparing(listOf(de("leader"), Candidate("dub", "en"), de("hers")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { a, b -> a.language == b.language }, clock, finished = play.finished,
            clock = { clock.now }, openingTap = 0L, height = { heights.getValue(it.name) }, needed = 1080, wanted = { it.language == "de" })
        race.start()
        clock.advance(3000)
        assertEquals(listOf("leader", "hers"), sources.started)
        sources.fail("leader")
        assertEquals(listOf("leader", "hers", "dub"), sources.started)
        sources.ready("dub")
        clock.advance(4999)
        assertNull(play.winner)
        clock.advance(1)
        assertEquals("url:dub", play.winner)
    }

    /** #6247: nothing is known to speak her language, and the one ahead has its wait, as in any race. */
    @Test fun withNoFileKnownToBeHersAReadyOneWaitsForTheOneAhead() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), de("HD")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished,
            clock = { clock.now }, tap = 0L, height = ::heightOf, needed = 1080)
        race.start()
        sources.ready("HD")
        clock.advance(500)
        assertNull(play.winner)
        sources.ready("UHD")
        assertEquals("url:UHD", play.winner)
    }

    /** #6247: on a network that counts, nothing higher opens beside a silent file, nor a 4K beside one of unknown height. */
    @Test fun aMeteredNetworkOpensNothingHigherBesideTheFirst() {
        for ((first, second) in listOf(0 to 2160, 1080 to 2160, 1080 to 0)) {
            val clock = Clock()
            val sources = Preparing(listOf(de("first"), de("other")))
            val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = Play(clock).finished,
                clock = { clock.now }, openingTap = 0L, height = { if (it.name == "first") first else second }, needed = 1080,
                wanted = { true }, metered = { true })
            race.start(sources.candidates.first())
            clock.advance(20_000)
            assertEquals(listOf("first"), sources.started)
            // With nothing else on its way it is the one that is left.
            sources.fail("first")
            assertEquals(listOf("first", "other"), sources.started)
        }
    }

    @Test fun aReadyChallengerWakesTheDecoderAtTheDeadlineOrOnALateAnswer() {
        for (at in listOf(3140L, 9455L)) {
            val clock = Clock()
            val sources = Preparing(listOf(de("UHD"), de("HD")))
            val play = Play(clock)
            lateinit var race: SourceRace<Candidate, String>
            race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
                finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
                height = ::heightOf, needed = 1080, wanted = { true }, checkOpening = {
                    if (race.observeOpening(true, true, false, 0, 0) && race.mayReplaceOpening(0))
                        race.lost(Exception("stalled"))
                })
            race.start()
            sources.ready("UHD")
            clock.advance(at)
            sources.ready("HD")
            clock.advance(maxOf(8000L - at, 0L))
            assertEquals("url:HD", play.winner)
            assertEquals(maxOf(8000L, at), play.at)
        }
    }

    /** #6247: in an episode and in a film, whatever the 4K still does. */
    @Test fun readyHdStartsWithUhdStillComing() {
        for (opening in listOf(0L, null)) {
            val clock = Clock()
            val sources = Preparing(listOf(de("UHD"), de("HD")))
            val play = Play(clock)
            val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished,
                clock = { clock.now }, openingTap = opening, tap = 0L, keepsOthers = true, height = ::heightOf, needed = 1080, wanted = { true })
            race.start()
            clock.advance(3140)
            sources.ready("HD")
            assertEquals("url:HD", play.winner)
            assertEquals(3140L, play.at)
            // The 4K answers late: it stays beside, and the film goes on.
            sources.ready("UHD")
            assertEquals("url:HD", play.winner)
            assertTrue(race.ready)
        }
    }

    /** #6240: slow does not mean absent. A 720p waits for the 1080p, but no longer than the deadline of the tap. */
    @Test fun aLowerFileWaitsForHdUntilTheDeadlineOfTheTap() {
        fun begin(opening: Long?, tap: Long? = 0L, at: Long = 3000, heavy: Boolean = false, hd: Candidate = de("HD")): Triple<Clock, Preparing, Play> {
            val clock = Clock()
            val sources = Preparing(listOf(hd, de("SD")))
            val play = Play(clock)
            SourceRace(sources.candidates, sources.prepare, { a, b -> a.language == b.language }, clock, finished = play.finished,
                clock = { clock.now }, openingTap = opening, tap = tap, height = { if (it.name == "SD") 720 else 1080 }, needed = 1080,
                wanted = { it.language == "de" }, heavy = { heavy && it.name == "HD" }).start()
            clock.advance(at)
            sources.ready("SD")
            return Triple(clock, sources, play)
        }
        for (opening in listOf(0L, null)) {
            begin(opening).let { (clock, sources, play) ->
                clock.advance(1000)
                assertNull(play.winner)
                sources.ready("HD")
                assertEquals("url:HD", play.winner)
                assertEquals(4000L, play.at)
            }
            begin(opening).let { (_, sources, play) ->
                sources.fail("HD")
                assertEquals("url:SD", play.winner)
                assertEquals(3000L, play.at)
            }
            begin(opening).let { (clock, _, play) ->
                clock.advance(4999)
                assertNull(play.winner)
                clock.advance(1)
                assertEquals("url:SD", play.winner)
            }
            // Past the deadline, too heavy for the network, or in another language: nobody waits for it.
            for (scene in listOf(begin(opening, at = 9000), begin(opening, heavy = true), begin(opening, hd = en("HD"))))
                assertEquals("url:SD", scene.third.winner)
        }
        // A race after the film began has no tap.
        assertEquals("url:SD", begin(null, tap = null).third.winner)
    }

    /** She picked 4K: a ready 1080p still waits for it, as before. */
    @Test fun aPickedHeightIsWaitedForUntilTheDeadline() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), de("HD")))
        val play = Play(clock)
        SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished,
            clock = { clock.now }, openingTap = 0L, height = ::heightOf, needed = 2160, wanted = { true }).start()
        clock.advance(3000)
        sources.ready("HD")
        clock.advance(4999)
        assertNull(play.winner)
        clock.advance(1)
        assertEquals("url:HD", play.winner)
    }

    /** Off Wi-Fi a film has one file open until the first is late, or fails. */
    @Test fun aLateChallengerComesWithTheFirstFailure() {
        for (fails in listOf(false, true)) {
            val clock = Clock()
            val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D"), de("E")))
            val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = Play(clock).finished,
                clock = { clock.now }, openingTap = 0L, challengesAfter = { 8000 }, afterFailure = 3, wanted = { true })
            race.start()
            clock.advance(7999)
            assertEquals(listOf("A"), sources.started)
            if (fails) sources.fail("A") else clock.advance(1)
            assertEquals(if (fails) listOf("A", "B", "C", "D") else listOf("A", "B"), sources.started)
        }
    }

    @Test fun aFirstFrameThatStandsForThreeSecondsGivesItsPlace() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), de("HD"), de("third")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = ::heightOf, needed = 1080, wanted = { true })
        race.start()
        clock.advance(1000)
        sources.ready("UHD")
        fun observe() = race.observeOpening(true, true, true, 500, 500)
        assertTrue(observe())
        clock.advance(1999)
        assertEquals(listOf("UHD"), sources.started)
        clock.advance(1)
        assertEquals(listOf("UHD", "HD"), sources.started)
        sources.ready("HD")
        clock.advance(999)
        assertTrue(observe())
        assertFalse(race.mayReplaceOpening(0))
        clock.advance(1)
        assertTrue(observe() && race.mayReplaceOpening(0))
        race.lost(Exception("stalled"))
        assertEquals("url:HD", play.winner)
        assertEquals(4000L, play.at)
    }

    @Test fun rejectionBesideAnOpeningWinnerRefillsOnlyItsOwnSlotUntilMotion() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true)
        race.start()
        clock.advance(3000)
        sources.ready("A")
        sources.fail("B")
        assertEquals(listOf("A", "B", "C"), sources.started)
        repeat(2) { assertFalse(race.observeOpening(true, true, true, 501, 500)) }
        sources.fail("C")
        clock.advance(50000)
        assertEquals(listOf("C"), sources.aborted)
        assertEquals(listOf("A", "B", "C"), sources.started)
        assertEquals("url:A", play.winner)
    }

    @Test fun droppedDubMakesRoomForAnotherOriginalBeforeTheDeadline() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), en("dub"), de("HD")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = ::heightOf, needed = 1080, wanted = { true })
        race.start()
        sources.ready("UHD")
        clock.advance(3000)
        sources.ready("dub")
        race.drop { it.language != "de" }
        assertEquals(listOf("dub"), sources.aborted)
        assertFalse(race.ready)
        sources.ready("HD")
        clock.advance(5000)
        assertTrue(race.mayReplaceOpening(0))
        race.lost(Exception("stalled"))
        assertEquals("url:HD", play.winner)
    }

    @Test fun earlyMotionEndsOnlyAutomaticStartup() {
        for (tap in listOf(0L, null)) {
            val clock = Clock()
            val sources = Preparing(listOf(de("A")))
            val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
                finished = Play(clock).finished, clock = { clock.now }, openingTap = tap, keepsOthers = true)
            race.start()
            sources.ready("A")
            assertFalse(race.observeOpening(true, true, true, 1, 0))
            race.join(listOf(de("B")))
            clock.advance(8000)
            assertEquals(listOf("A"), sources.started)
            assertEquals(tap == null, race.playing)
        }
    }

    @Test fun pausedOpeningDoesNotLaunchOrReplaceUntilResumed() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = Play(clock).finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true)
        race.start()
        sources.ready("A")
        assertFalse(race.observeOpening(false, true, false, 0, 0))
        clock.advance(8000)
        assertEquals(listOf("A"), sources.started)
        assertTrue(race.observeOpening(true, true, false, 0, 0))
        assertEquals(listOf("A", "B"), sources.started)
    }

    @Test fun lateEpisodeListFillsBothSlotsAndStillOpensTheFirstReadyAtFortyTwoSeconds() {
        val clock = Clock()
        clock.advance(6200)
        val sources = Preparing((0..16).map { de("$it") })
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = { if (it.name == "0") 2160 else 1080 }, needed = 1080, wanted = { true })
        race.start()
        assertEquals(listOf("0", "1"), sources.started)
        for (i in 1..15) {
            clock.advance(2000)
            sources.fail("$i")
            assertEquals((0..i + 1).map { "$it" }, sources.started)
        }
        clock.advance(5800)
        assertNull(play.winner)
        sources.ready("16")
        assertEquals("url:16", play.winner)
        assertEquals(42000L, play.at)
    }

    @Test fun anEpisodeKeepsTheSameTorrentCheckThroughDecoderStartup() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), de("HD")))
        val play = Play(clock)
        val checks = mutableListOf<String>()
        lateinit var answer: (Result<Unit>) -> Unit
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = ::heightOf, needed = 1080, wanted = { true },
            check = SourceRace.Check({ it.name == "HD" }) { file, stop, done ->
                checks += file.name
                stop.onCancel { checks += "closed" }
                answer = done
            })
        race.start()
        clock.advance(3000)
        sources.ready("UHD")
        answer(Result.success(Unit))
        assertEquals(listOf("UHD", "HD"), sources.started)
        race.lost(Exception("decoder"))
        sources.ready("HD")
        assertEquals("url:HD", play.winner)
        assertEquals(listOf("HD"), checks)
    }

    /** The data that comes keeps the decoder past the deadline of the tap, for eight seconds of its own, and the file comes back. */
    @Test fun growingBufferKeepsTheDecoderForEightSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(de("UHD"), de("HD")))
        val play = Play(clock)
        val watch = StallWatch()
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = ::heightOf, needed = 1080, wanted = { true }, served = { true })
        race.start()
        clock.advance(7000)
        sources.ready("UHD")
        sources.ready("HD")
        assertEquals("url:UHD", play.winner)
        fun tick(ms: Long, buffer: Long): Boolean {
            clock.advance(ms)
            watch.stalled(clock.now, 0L, buffer, waiting = true, others = race.ready)
            return race.mayReplaceOpening(watch.still(clock.now))
        }
        var buffer = 0L
        repeat(7) { assertFalse(tick(1000, ++buffer)) }
        assertFalse(tick(999, ++buffer))
        assertTrue(tick(1, ++buffer))
        race.lost(Exception("stalled"), mayReturn = true)
        assertEquals("url:HD", play.winner)
        assertTrue(sources.aborted.isEmpty())
        // The other sends nothing: the first comes back without another request, and nothing takes its place while data comes.
        assertFalse(tick(2999, 0))
        assertTrue(tick(1, 0))
        race.lost(Exception("stalled"))
        assertEquals("url:UHD", play.winner)
        assertEquals(listOf("UHD", "HD"), sources.started)
        assertEquals(listOf("HD"), sources.aborted)
        repeat(20) { assertFalse(tick(1000, ++buffer)) }
        // A file that had no turn gets ready: eight seconds are over, and the trickle waits behind it once more.
        race.join(listOf(de("late")))
        sources.ready("late")
        assertTrue(tick(1000, ++buffer) && race.mayReturn)
        race.lost(Exception("stalled"), mayReturn = true)
        assertEquals("url:late", play.winner)
        // That one only trickles too, and the other had its turn: forty seconds.
        repeat(39) { assertFalse(tick(1000, ++buffer)) }
        assertTrue(tick(1000, ++buffer) && race.mayReturn)
        race.lost(Exception("stalled"), mayReturn = true)
        assertEquals("url:UHD", play.winner)
        // With no new file left, the next time it failed.
        repeat(39) { assertFalse(tick(1000, ++buffer)) }
        assertTrue(tick(1000, ++buffer))
        assertFalse(race.mayReturn)
        race.lost(Exception("stalled"), mayReturn = true)
        assertEquals("url:late", play.winner)
        assertEquals(listOf("HD", "UHD"), sources.aborted)
    }

    /** One that came back and stands still again failed: two that stop do not take turns for ever. */
    @Test fun aFileComesBackOnce() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = { 1080 }, needed = 1080, wanted = { true }, served = { true })
        race.start()
        sources.ready("A")
        clock.advance(3000)
        sources.ready("B")
        for (next in listOf("B", "A", "B")) {
            assertTrue(race.mayReplaceOpening(3000))
            race.lost(Exception("stalled"), mayReturn = true)
            assertEquals("url:$next", play.winner)
            clock.advance(3000)
        }
        race.lost(Exception("stalled"), mayReturn = true)
        assertFalse(race.playing)
        assertEquals(listOf("A", "B"), sources.aborted)
    }

    /** The network begins to count: what is beside and higher closes, and the file that plays keeps its own. */
    @Test fun aNetworkThatBeginsToCountClosesWhatIsHigher() {
        var metered = false
        val clock = Clock()
        val sources = Preparing(listOf(de("HD"), de("UHD"), de("SD")))
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = Play(clock).finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            height = { if (it.name == "SD") 720 else heightOf(it) }, needed = 1080, wanted = { true }, metered = { metered },
            challengesAfter = { if (metered) 8000 else 3000 })
        race.start()
        sources.ready("HD")
        clock.advance(3000)
        assertEquals(listOf("HD", "UHD"), sources.started)
        metered = true
        race.networkChanged()
        assertEquals(listOf("UHD"), sources.aborted)
        assertEquals(listOf("HD", "UHD", "SD"), sources.started)
    }

    @Test fun cancellingAnOpeningEpisodeClosesItsPendingCheckAndIgnoresTheAnswer() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val play = Play(clock)
        lateinit var answer: (Result<Unit>) -> Unit
        lateinit var pending: RaceCancel
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true,
            check = SourceRace.Check({ it.name == "B" }) { _, stop, done ->
                pending = stop
                answer = done
            })
        race.start()
        clock.advance(3000)
        sources.ready("A")
        assertFalse(pending.cancelled)
        race.cancel()
        assertTrue(pending.cancelled)
        answer(Result.success(Unit))
        clock.advance(20000)
        assertEquals(listOf("A"), sources.started)
    }

    @Test fun onlyOneChallengerWhileWaitingForTheFirstPicture() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock,
            finished = play.finished, clock = { clock.now }, openingTap = 0L, keepsOthers = true)
        race.start()
        sources.ready("A")
        assertEquals("url:A", play.winner)
        clock.advance(3000)
        race.hurry()
        assertEquals(listOf("A", "B"), sources.started)
        race.confirmed()
        assertEquals(listOf("B"), sources.aborted)
        sources.ready("B")
        assertEquals("url:A", play.winner)
    }

    @Test fun threeFilesPrepareAtOnceAndAFailedOneIsReplacedByTheNext() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D"), de("E")))
        val (play) = race(sources, clock)
        assertEquals(listOf("A", "B", "C"), sources.started)
        sources.fail("A")
        assertEquals(listOf("A", "B", "C", "D"), sources.started)
        sources.ready("B")
        assertEquals("url:B", play.winner)
        assertEquals(0L, play.at)
        // The ones still preparing are cancelled.
        assertEquals(listOf("C", "D"), sources.aborted)
    }

    /** #5013: each file that began and did not play says why and since when, once. */
    @Test fun eachFileLetGoSaysWhyAndTheWinnerSaysNothing() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val left = mutableListOf<Triple<String, Class<*>, Long>>()
        val (_, race) = race(sources, clock, left = { c, why, since -> left += Triple(c.name, why.javaClass, since) })
        clock.advance(2_000)
        sources.fail("A", AlternativeFailure("no_source"))
        clock.advance(1_000)
        sources.ready("B")
        race.cancel()
        assertEquals(listOf(Triple("A", AlternativeFailure::class.java, 0L), Triple("C", AnotherFileWon::class.java, 0L),
            Triple("D", AnotherFileWon::class.java, 2_000L)), left)
    }

    @Test fun whatWaitsBesideTheWinnerIsNotLeftUntilItIsLetGo() {
        val sources = Preparing(listOf(de("A"), de("B")))
        val left = mutableListOf<Pair<String, Class<*>>>()
        val (_, race) = race(sources, Clock(), keepsOthers = true, left = { c, why, _ -> left += c.name to why.javaClass })
        sources.ready("A")
        assertTrue(left.isEmpty())
        race.cancel()
        assertEquals(listOf("B" to RaceCancelled::class.java), left)
    }

    @Test fun aWinnerThatStopsIsReplacedAtOnceByTheOneReadyBesideIt() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val lost = mutableListOf<String>()
        val (play, race) = race(sources, Clock(), failed = { c, _ -> lost += c.name }, keepsOthers = true)
        sources.ready("A")
        assertEquals("url:A", play.winner)
        assertTrue(race.playing)
        assertTrue(sources.aborted.isEmpty())
        // Ready beside the winner: nothing changes, and no other file starts.
        sources.ready("C")
        assertEquals("url:A", play.winner)
        assertEquals(listOf("A", "B", "C"), sources.started)
        assertTrue(race.lost(Exception("stopped")))
        assertEquals("url:C", play.winner)
        assertEquals(listOf("A"), sources.aborted)
        assertEquals(listOf("A"), lost)
    }

    @Test fun withNoneReadyBesideItTheRaceGoesOnAfterAWinnerThatStops() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("A")
        sources.fail("B")
        race.lost(Exception("stopped"))
        assertEquals(listOf("A", "B", "C", "D"), sources.started)
        assertEquals("url:A", play.winner)
        sources.ready("C")
        assertEquals("url:C", play.winner)
        race.lost(Exception("stopped"))
        sources.fail("D")
        assertTrue(play.error is RaceExhausted)
        assertFalse(race.lost(Exception("stopped")))
    }

    /** #3628: a link depends on nobody sharing the file. */
    @Test fun afterATorrentThatStopsAReadyLinkGoesBeforeTheReadyTorrents() {
        val sources = Preparing(listOf(de("A"), de("B"), en("other link"), de("link")))
        val play = Play(Clock())
        val race = SourceRace(sources.candidates, sources.prepare, { a, b -> a.language == b.language }, play.clock,
            finished = play.finished, preparedAtOnce = 4, keepsOthers = true, wanted = { it.language == "de" },
            served = { "link" in it.name })
        race.start()
        sources.ready("A")
        assertEquals("url:A", play.winner)
        for (name in listOf("B", "other link", "link")) sources.ready(name)
        race.lost(Exception("stopped"))
        assertEquals("url:link", play.winner)
        // The link stopped too: the best ranked one that is left.
        race.lost(Exception("stopped"))
        assertEquals("url:B", play.winner)
    }

    /** #3251: a better one ready beside the winner takes its place, and the winner waits in its turn. */
    @Test fun theWinnerGivesItsPlaceToAnotherAndStaysReadyBesideIt() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("B")
        assertEquals(listOf("A" to null, "C" to null), race.beside().map { it.first.name to it.second })
        assertFalse(race.swap { it.name == "A" })
        sources.ready("A")
        assertEquals(listOf("A" to "url:A", "C" to null), race.beside().map { it.first.name to it.second })
        assertTrue(race.swap { it.name == "A" })
        assertEquals(listOf("B" to "url:B", "C" to null), race.beside().map { it.first.name to it.second })
        // Nobody is told again, and nothing closed.
        assertEquals("url:B", play.winner)
        assertTrue(sources.aborted.isEmpty())
        race.lost(Exception("stopped"))
        assertEquals("url:B", play.winner)
        assertEquals(listOf("A"), sources.aborted)
    }

    @Test fun oneThatDidNotPlayBesideTheWinnerIsDroppedForGood() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("B")
        sources.ready("A")
        race.drop { it.name == "A" }
        assertEquals(listOf("A"), sources.aborted)
        assertEquals(listOf("C"), race.beside().map { it.first.name })
        race.lost(Exception("stopped"))
        sources.ready("C")
        assertEquals("url:C", play.winner)
        assertEquals(listOf("A", "B", "C"), sources.started)
    }

    @Test fun aWinnerThatPlaysWellKeepsTheTwoBestBesideIt() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D"), de("E")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.fail("B")
        sources.ready("A")
        assertEquals(listOf("A", "B", "C", "D"), sources.started)
        race.settle()
        assertEquals(emptyList<String>(), sources.aborted)
        sources.ready("D")
        assertTrue(race.ready)
        race.settle()
        assertTrue(race.lost(Exception("stopped")))
        assertEquals("url:D", play.winner)
        assertNull(play.error)
    }

    @Test fun aWinnerInTroubleHasOthersLookedForWhileItMayComeBack() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D"), de("E")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("A")
        sources.fail("B")
        sources.fail("C")
        assertEquals(listOf("A", "B", "C"), sources.started)
        race.hurry()
        assertEquals(listOf("A", "B", "C", "D", "E"), sources.started)
        sources.ready("E")
        // The one that plays keeps the screen until the player gives it up.
        assertEquals("url:A", play.winner)
        assertTrue(race.ready)
        race.lost(Exception("stopped"))
        assertEquals("url:E", play.winner)
    }

    @Test fun oneThatPlayedAndStoppedIsTriedOnceMoreAfterTheOthers() {
        val sources = Preparing(listOf(de("A"), de("B")))
        val failed = mutableListOf<String>()
        val (play, race) = race(sources, Clock(), failed = { c, _ -> failed += c.name }, keepsOthers = true)
        sources.ready("A")
        race.lost(Exception("stopped"), played = true)
        sources.fail("B")
        assertEquals(listOf("B"), failed)
        assertEquals(listOf("A", "B", "A"), sources.started)
        sources.ready("A")
        assertEquals("url:A", play.winner)
        race.lost(Exception("stopped"), played = true)
        assertEquals(listOf("B", "A"), failed)
        assertTrue(play.error is RaceExhausted)
    }

    @Test fun leavingTheTitleClosesTheOnesBesideTheWinner() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("A")
        race.cancel()
        assertEquals(listOf("B", "C"), sources.aborted)
        assertFalse(race.lost(Exception("stopped")))
        sources.ready("B")
        assertEquals("url:A", play.winner)
        assertNull(play.error)
    }

    @Test fun theBetterSourceReadyFirstStartsAtOnce() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B")))
        val (play) = race(sources, clock)
        sources.ready("A")
        assertEquals("url:A", play.winner)
        assertEquals(listOf("B"), sources.aborted)
    }

    @Test fun aSourceReadyInTheWantedLanguageStartsWithoutWaitingForABetterOne() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val told = mutableListOf<String>()
        val (play) = race(sources, clock, waiting = { told += it.name })
        clock.advance(1000)
        sources.ready("C")
        assertEquals("url:C", play.winner)
        assertEquals(1000L, play.at)
        assertEquals(emptyList<String>(), told)
        // What lost is let go, and its late answer changes nothing.
        assertEquals(listOf("A", "B"), sources.aborted)
        sources.ready("A")
        clock.advance(10_000)
        assertEquals("url:C", play.winner)
        assertEquals(1000L, play.at)
    }

    @Test fun theBetterOneReadyLateStaysBesideTheOneThatStartedAtOnce() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("C")
        assertEquals("url:C", play.winner)
        sources.ready("A")
        assertEquals("url:C", play.winner)
        assertTrue(race.ready)
        race.cancel()
        assertEquals(listOf("A", "B"), sources.aborted)
    }

    @Test fun aSourceInTheWantedLanguageStartsBeforeOnesInAnotherThatRankAboveIt() {
        val clock = Clock()
        val sources = Preparing(listOf(en("A"), en("B"), de("C")))
        val (play) = race(sources, clock)
        // Ready first, and waiting for the better one.
        sources.ready("B")
        assertNull(play.winner)
        clock.advance(1000)
        sources.ready("C")
        assertEquals("url:C", play.winner)
        assertEquals(1000L, play.at)
        assertEquals(listOf("A", "B"), sources.aborted)
    }

    @Test fun aWorseSourceReadyInTheSameLanguageWaitsForTheBetterOneAtMostFiveSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(en("A"), en("B")))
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
        val sources = Preparing(listOf(en("A"), en("B")))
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
        val sources = Preparing(listOf(en("A"), en("B"), en("C"), en("D")))
        val (play) = race(sources, clock)
        sources.ready("B")
        clock.advance(1200)
        sources.fail("A")
        assertEquals("url:B", play.winner)
        assertEquals(1200L, play.at)
        // B was ready: nothing else had to start.
        assertEquals(listOf("A", "B", "C"), sources.started)
    }

    @Test fun aBetterSourceInAnotherLanguageIsNeverCutShortByTheFiveSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), en("B")))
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
        val sources = Preparing(listOf(de("A"), de("B"), de("C"), de("D")))
        val account = Exception("invalid_key")
        val failures = mutableListOf<String>()
        val (play) = race(sources, clock, fatal = { it === account }, failed = { c, _ -> failures += c.name })
        sources.fail("A", account)
        assertSame(account, play.error)
        assertEquals(listOf("A", "B", "C"), sources.started)
        assertEquals(listOf("B", "C"), sources.aborted)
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
        val sources = Preparing(listOf(de("A"), en("B")))
        val (play, race) = race(sources, clock)
        sources.ready("B")
        race.cancel()
        assertTrue(play.error is RaceCancelled)
        assertEquals(listOf("A", "B"), sources.aborted.sorted())
        clock.advance(10_000)
        sources.ready("A")
        assertNull(play.winner)
    }

    @Test fun aFailureAnsweredAtOnceStillPreparesOnlyThree() {
        val clock = Clock()
        val started = mutableListOf<String>()
        val pending = mutableListOf<String>()
        val play = Play(clock)
        SourceRace(
            listOf(de("A"), de("B"), de("C"), de("D"), de("E")),
            { c: Candidate, _: RaceCancel, done: (Result<String>) -> Unit ->
                started += c.name
                if (c.name == "A") done(Result.failure(Exception("dead"))) else pending += c.name
            },
            { a, b -> a.language == b.language }, clock, finished = play.finished,
        ).start()
        assertEquals(listOf("A", "B", "C", "D"), started)
        assertEquals(listOf("B", "C", "D"), pending)
    }

    /** Torrents checked before they are prepared (#2699); a name in upper case needs no check. */
    private class Checked(
        names: String, val clock: Clock = Clock(), openAtOnce: Int = SourceRace.PREPARED_AT_ONCE, keepsOthers: Boolean = false,
        spare: (Candidate) -> Boolean = { false },
    ) {
        val prepared = Preparing(names.map { Candidate(it.toString(), "de") })
        val checked = mutableListOf<String>()
        val closed = mutableListOf<String>()
        val failures = mutableListOf<String>()
        val tried = mutableListOf<Int>()
        val play = Play(clock)
        private val answers = mutableMapOf<String, (Result<Unit>) -> Unit>()
        val race = SourceRace(prepared.candidates, prepared.prepare, { a, b -> a.language == b.language }, clock,
            fatal = { it is IllegalStateException }, failed = { c, _ -> failures += c.name }, finished = play.finished,
            tried = { tried += it }, spare = spare, check = SourceRace.Check({ it.name[0].isLowerCase() }) { c, cancel, done ->
                checked += c.name
                cancel.onCancel { closed += c.name }
                answers[c.name] = done
            }, later = { it is TorrentQuiet }, wanted = { it.language == "de" }, openAtOnce = openAtOnce, keepsOthers = keepsOthers).also { it.start() }
        fun shared(name: String) = answers.getValue(name)(Result.success(Unit))
        val checkedNames get() = checked.joinToString("")
        val preparedNames get() = prepared.started.joinToString("")
    }

    @Test fun aTorrentsOtherWayStartsFirstOrFailsWithoutAWordOfTheFile() {
        // "A" and "B" are "a" and "b" through the debrid (#3245).
        val spare = { c: Candidate -> c.name[0].isUpperCase() }
        val race = Checked("AaBb", spare = spare)
        assertEquals(2, race.race.size)
        assertEquals("ab", race.checkedNames)
        assertEquals("AB", race.preparedNames)
        // Not even a failure of the account ends the play: the torrents go on.
        race.prepared.fail("A", IllegalStateException())
        assertEquals(emptyList<String>(), race.failures)
        assertEquals(emptyList<Int>(), race.tried)
        assertNull(race.play.at)
        race.prepared.ready("B")
        assertEquals("url:B", race.play.winner)

        val torrents = Checked("Aa", spare = spare)
        torrents.prepared.fail("A")
        torrents.shared("a")
        torrents.prepared.ready("a")
        assertEquals("url:a", torrents.play.winner)
    }

    @Test fun twelveTorrentsAreCheckedAtOnceAndTheBestThreeThatAnsweredArePrepared() {
        val race = Checked("abcdefghijklmn")
        assertEquals("abcdefghijkl", race.checkedNames)
        assertEquals("", race.preparedNames)
        for (name in listOf("e", "c", "h", "b")) race.shared(name)
        assertEquals("ech", race.preparedNames)
        // The one that waits its turn goes before a later answer; each answer makes room for a check.
        assertEquals("abcdefghijklmn", race.checkedNames)
        race.prepared.fail("e")
        assertEquals("echb", race.preparedNames)
        race.prepared.ready("b")
        assertEquals("url:b", race.play.winner)
        // Every torrent that lost closes; the winner stays open.
        assertEquals("abcdefghijklmn".filter { it != 'b' }, race.closed.sorted().joinToString(""))
    }

    @Test fun aTorrentNobodyAnswersForGivesUpItsPlaceAndGetsASecondCheckAtTheEnd() {
        val race = Checked("abcdefghijklm")
        race.clock.advance(SourceRace.CHECK_MS - 1)
        assertEquals("abcdefghijkl", race.checkedNames)
        race.clock.advance(1)
        assertEquals("abcdefghijklm", race.checkedNames)
        assertEquals(emptyList<String>(), race.failures)
        race.clock.advance(SourceRace.CHECK_MS)
        // Nobody is left: all of them once more, and one has company now.
        assertEquals("abcdefghijklm" + "abcdefghijkl", race.checkedNames)
        race.shared("d")
        race.prepared.ready("d")
        assertEquals("url:d", race.play.winner)
    }

    /** #2794: somebody shares it, and what it sends may only take longer. */
    @Test fun aSharedTorrentThatSentNothingIsTriedOnceMoreAfterTheOthers() {
        val race = Checked("ab")
        race.shared("a")
        race.shared("b")
        race.prepared.fail("a", TorrentQuiet())
        assertEquals("ab", race.checkedNames)
        race.prepared.fail("b")
        assertEquals("aba", race.checkedNames)
        assertEquals(listOf("b"), race.failures)
        race.shared("a")
        race.prepared.fail("a", TorrentQuiet())
        assertEquals("aba", race.checkedNames)
        assertTrue(race.play.error is RaceExhausted)
    }

    /**
     * #3245: torrents somebody shares, each of which takes [holds] ms to be given up (null: it plays 1 s
     * after it is asked for). When the first one that plays got ready, and how many were tried.
     */
    private fun startsAt(holds: List<Long?>, openAtOnce: Int): Pair<Long?, Int> {
        val clock = Clock()
        val play = Play(clock)
        val open = mutableSetOf<Int>()
        var most = 0
        var tried = 0
        SourceRace<Int, String>(
            holds.indices.toList(),
            { i, cancel, done ->
                tried++
                open += i
                most = maxOf(most, open.size)
                cancel.onCancel { open -= i }
                clock.schedule(holds[i] ?: 1_000) {
                    if (!cancel.cancelled) {
                        open -= i
                        done(if (holds[i] == null) Result.success("url:$i") else Result.failure(TorrentQuiet()))
                    }
                }
            },
            { _, _ -> true }, clock, check = SourceRace.Check({ true }) { _, _, done -> done(Result.success(Unit)) },
            finished = { result -> result.onSuccess { play.at = clock.now } },
            later = { it is TorrentQuiet }, wanted = { true }, openAtOnce = openAtOnce,
        ).start()
        clock.advance(200_000)
        assertTrue("$most open", most <= openAtOnce)
        return play.at to tried
    }

    /** The play that took 87 s: five that held their places for the times the log shows, six silent ones, then good ones. */
    @Test fun torrentsThatSendNothingDoNotKeepAGoodOneWaiting() {
        val log = listOf<Long?>(16_500, 24_500, 56_000, 39_000, 31_000) + List(6) { 12_700L } + listOf(null, null)
        // As it was: a quiet one keeps its place, three in all.
        assertEquals(81_900L, startsAt(log, openAtOnce = SourceRace.PREPARED_AT_ONCE).first)
        assertEquals(5_500L, startsAt(log, openAtOnce = SourceRace.OPEN_AT_ONCE).first)
        assertEquals(14_500L, startsAt(log, openAtOnce = SourceRace.OPEN_AT_ONCE_SMALL).first)
    }

    @Test fun aQuietTorrentGivesItsPlaceAndMayStillWin() {
        val race = Checked("abcdef", openAtOnce = 5)
        for (name in "abcdef") race.shared(name.toString())
        assertEquals("abc", race.preparedNames)
        race.clock.advance(SourceRace.QUIET_MS)
        // Three more would be six: the oldest goes on until it had time for somebody to let it in.
        assertEquals("abcde", race.preparedNames)
        race.clock.advance(SourceRace.YIELD_MS - SourceRace.QUIET_MS)
        assertEquals("abcdef", race.preparedNames)
        assertEquals(listOf("a"), race.closed)
        race.prepared.ready("b")
        assertEquals("url:b", race.play.winner)
    }

    /** Beside the one that plays, only two go on: the quiet ones close first. */
    @Test fun theQuietOnesCloseWhenOneStarts() {
        val race = Checked("abcdef", openAtOnce = 8, keepsOthers = true)
        for (name in "abcdef") race.shared(name.toString())
        race.clock.advance(SourceRace.QUIET_MS)
        assertEquals("abcdef", race.preparedNames)
        race.prepared.ready("e")
        assertEquals("url:e", race.play.winner)
        assertEquals("abc", race.closed.sorted().joinToString(""))
        // And no other opens while it plays.
        race.clock.advance(60_000)
        assertEquals("abcdef", race.preparedNames)
    }

    @Test fun aFileCountsOnceAsTriedHoweverManyChecksItTakes() {
        val clock = Clock()
        val counts = mutableListOf<Int>()
        SourceRace<Candidate, String>(listOf(de("a"), de("b")), { _, _, _ -> }, { _, _ -> true }, clock, finished = {},
            check = SourceRace.Check({ true }) { _, _, _ -> }, tried = { counts += it }).start()
        clock.advance(2 * SourceRace.CHECK_MS)
        assertEquals(listOf(1, 2, 2, 2), counts)
    }

    @Test fun afterTheSecondCheckTheRaceIsOver() {
        val race = Checked("ab")
        race.clock.advance(2 * SourceRace.CHECK_MS)
        assertEquals("abab", race.checkedNames)
        assertEquals(listOf("a", "b"), race.failures)
        assertTrue(race.play.error is RaceExhausted)
        assertTrue(race.play.error!!.cause is NobodyAnswered)
    }

    @Test fun realDebridFilesDoNotWaitForTheChecksNorTakeTheirPlaces() {
        val race = Checked("aBcDEfFg")
        assertEquals("acfg", race.checkedNames)
        assertEquals("BDE", race.preparedNames)
        for (name in listOf("a", "c", "f", "g")) race.shared(name)
        assertEquals("BDEacf", race.preparedNames)
        race.prepared.fail("D")
        assertEquals("BDEacfF", race.preparedNames)
    }

    /** #3359, the site's timeline: those of the late add-ons join while the first ones are tried. */
    @Test fun oneThatTurnsUpLateTakesTheNextPlaceAndWhatIsPreparingGoesOn() {
        val sources = Preparing(listOf(de("A"), de("B"), de("C")))
        val (play, race) = race(sources, Clock())
        race.join(listOf(de("D"), de("E")))
        assertEquals(listOf("A", "B", "C"), sources.started)
        sources.fail("A")
        assertEquals(listOf("A", "B", "C", "D"), sources.started)
        sources.fail("B")
        sources.fail("C")
        // The first three failed: the race is not over while a late one is left.
        assertNull(play.error)
        // One in the wanted language starts as soon as it is ready (#3243).
        sources.ready("E")
        assertEquals("url:E", play.winner)
        assertEquals(listOf("D"), sources.aborted)
        // Too late now: nothing starts.
        race.join(listOf(de("F")))
        assertEquals(listOf("A", "B", "C", "D", "E"), sources.started)
    }

    @Test fun oneThatTurnsUpWhileTheWinnerPlaysWaitsUntilItIsNeeded() {
        val sources = Preparing(listOf(de("A")))
        val (play, race) = race(sources, Clock(), keepsOthers = true)
        sources.ready("A")
        race.join(listOf(de("B")))
        assertEquals(listOf("A"), sources.started)
        race.lost(Exception("stopped"))
        assertEquals(listOf("A", "B"), sources.started)
        sources.ready("B")
        assertEquals("url:B", play.winner)
    }

    /** #5593: a torrent that the network does not carry was ready first. */
    @Test fun oneTooHeavyWaitsForALighterOneThatIsGettingReady() {
        fun begin(vararg files: Candidate): Triple<Clock, Preparing, Play> {
            val clock = Clock()
            val sources = Preparing(files.toList())
            return Triple(clock, sources, race(sources, clock, heavy = setOf("H")).first)
        }
        begin(de("A"), de("H")).let { (clock, sources, play) ->
            sources.ready("H")
            clock.advance(3_000)
            assertNull(play.winner)
            sources.ready("A")
            assertEquals("url:A", play.winner)
        }
        begin(de("A"), de("H")).let { (_, sources, play) ->
            sources.ready("H")
            sources.fail("A")
            assertEquals("url:H", play.winner)
            assertEquals(0L, play.at)
        }
        begin(de("A"), de("H")).let { (clock, sources, play) ->
            sources.ready("H")
            clock.advance(SourceRace.GRACE_MS)
            assertEquals("url:H", play.winner)
        }
        // One in another language, or after it (she chose the heavy one), is not waited for.
        for (files in listOf(arrayOf(en("A"), de("H")), arrayOf(de("H"), de("A")))) begin(*files).let { (_, sources, play) ->
            sources.ready("H")
            assertEquals("url:H", play.winner)
        }
    }

    /** #5593 in an episode, whose tap at zero gives it until 8 s: H is UHD that the network does not carry. */
    @Test fun anEpisodesHeavyUhdWaitsForALighterFileThatIsGettingReady() {
        fun begin(vararg names: String, heavy: Set<String> = setOf("H-UHD")): Triple<Clock, Preparing, Play> {
            val clock = Clock()
            val sources = Preparing(names.map(::de))
            val play = Play(clock)
            SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished,
                wanted = { true }, clock = { clock.now }, openingTap = 0L, height = ::heightOf, needed = 1080,
                heavy = { it.name in heavy }).start()
            // Both slots are open from here on.
            clock.advance(3_000)
            assertEquals(names.toSet(), sources.started.toSet())
            return Triple(clock, sources, play)
        }
        for (lighter in listOf("HD", "UHD")) {
            begin(lighter, "H-UHD").let { (clock, sources, play) ->
                sources.ready("H-UHD")
                clock.advance(1_000)
                assertNull(play.winner)
                sources.ready(lighter)
                assertEquals("url:$lighter", play.winner)
                assertEquals(4_000L, play.at)
            }
            // The one it waits for fails: it starts at once.
            begin(lighter, "H-UHD").let { (_, sources, play) ->
                sources.ready("H-UHD")
                sources.fail(lighter)
                assertEquals("url:H-UHD", play.winner)
                assertEquals(3_000L, play.at)
            }
            // At most five seconds, and never past the deadline of the tap.
            for ((readyAt, startsAt) in listOf(3_000L to 8_000L, 6_000L to 8_000L, 9_000L to 9_000L))
                begin(lighter, "H-UHD").let { (clock, sources, play) ->
                    clock.advance(readyAt - 3_000)
                    sources.ready("H-UHD")
                    clock.advance(startsAt - readyAt)
                    assertEquals("url:H-UHD", play.winner)
                    assertEquals(startsAt, play.at)
                }
        }
        // A lighter HD that was ready does not wait for the heavy UHD, and nobody waits for one that is as heavy.
        begin("HD", "H-UHD").let { (_, sources, play) ->
            sources.ready("HD")
            assertEquals("url:HD", play.winner)
        }
        begin("H-HD", "H-UHD", heavy = setOf("H-HD", "H-UHD")).let { (_, sources, play) ->
            sources.ready("H-UHD")
            assertEquals("url:H-UHD", play.winner)
        }
    }

    @Test fun anEpisodesHeavyUhdWaitsNoMoreThanFiveSeconds() {
        val clock = Clock()
        val sources = Preparing(listOf(de("HD"), de("H-UHD")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished,
            wanted = { true }, clock = { clock.now }, openingTap = 0L, height = ::heightOf, needed = 1080, heavy = { it.name == "H-UHD" },
            preparedAtOnce = 2)
        // HD was open before the race gave the heavy one its slot.
        race.start(sources.candidates[0])
        clock.advance(1_000)
        assertTrue(race.widen())
        sources.ready("H-UHD")
        clock.advance(4_999)
        assertNull(play.winner)
        clock.advance(1)
        assertEquals("url:H-UHD", play.winner)
    }

    @Test fun aLighterOneThatTurnedUpLateStartsBeforeTheHeavyOneThatWaits() {
        val sources = Preparing(listOf(de("A"), de("H")))
        val (play, race) = race(sources, Clock(), heavy = setOf("H"))
        race.join(listOf(de("B")))
        sources.ready("H")
        assertNull(play.winner)
        sources.ready("B")
        assertEquals("url:B", play.winner)
    }

    @Test fun oneTooHeavyWaitsAgainAfterTheWinnerStops() {
        val clock = Clock()
        val sources = Preparing(listOf(de("A"), de("B"), de("H")))
        val (play, race) = race(sources, clock, keepsOthers = true, heavy = setOf("H"))
        sources.ready("A")
        sources.ready("H")
        race.lost(Exception("stopped"))
        assertEquals("url:A", play.winner)
        clock.advance(2_000)
        sources.ready("B")
        assertEquals("url:B", play.winner)
    }

    @Test fun noCandidateIsExhaustedAtOnce() {
        val clock = Clock()
        val (play) = race(Preparing(emptyList()), clock)
        assertTrue(play.error is RaceExhausted)
    }

    @Test fun oneMoreBeginsBesideThoseThatAreSilentAndTheFirstThatIsReadyWins() {
        val clock = Clock()
        val sources = Preparing(listOf(en("a"), en("b"), en("c")))
        val play = Play(clock)
        val race = SourceRace(sources.candidates, sources.prepare, { _, _ -> true }, clock, finished = play.finished, preparedAtOnce = 1)
        race.start()
        assertEquals(listOf("a"), sources.started)
        assertTrue(race.widen())
        assertEquals("One at a time", listOf("a", "b"), sources.started)
        sources.ready("b")
        assertEquals("With no wait for the better one", "url:b", play.winner)
        assertEquals(0L, play.at)
        assertEquals(listOf("a"), sources.aborted)
        assertFalse("It is over", race.widen())
    }
}
