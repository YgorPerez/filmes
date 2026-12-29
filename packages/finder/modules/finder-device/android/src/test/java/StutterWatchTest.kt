package cloud.temestudo.finder

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A film that stops and goes on, and a picture that does not follow it (#4057), as in the web's stutter-watch.test.ts. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class StutterWatchTest {
    private val told = mutableListOf<Pair<String, JSONObject>>()
    private var watch = StutterWatch { code -> { told += code to it } }
    private var now = 1_000L
    private var held = 0L
    /** Since the last look, which comes twice a second whatever happens. */
    private var sinceLook = 0L
    private var at = 0L
    private var shown = 0
    private var dropped = 0

    /** The player says it stopped, or went on, as it happens. */
    private fun turns(waiting: Boolean) = watch.turn(now, at, held, waiting, !waiting)

    private fun look(waiting: Boolean, seen: Boolean = true) =
        watch.look(now, at, held, waiting, !waiting, drawn = shown.takeIf { seen }, late = dropped)

    private fun plays(seconds: Int, drew: Int = 12, lost: Int = 0, seen: Boolean = true) {
        turns(false)
        repeat(seconds * 2) {
            now += 500
            at += 500
            shown += drew
            dropped += lost
            look(false, seen)
        }
    }

    private fun waits(seconds: Int) {
        turns(true)
        repeat(seconds * 2) {
            now += 500
            look(true)
        }
    }

    /** [ms] go by, with [pace] seconds of film arriving in each. */
    private fun goes(ms: Long, pace: Double = 1.0, waiting: Boolean = false) {
        turns(waiting)
        var left = ms
        while (left > 0) {
            val step = minOf(left, 500 - sinceLook)
            now += step
            left -= step
            if (!waiting) at += step
            held = maxOf(0, held + (step * (if (waiting) pace else pace - 1)).toLong())
            if (!waiting) shown += (step * 24 / 1000).toInt()
            sinceLook = (sinceLook + step) % 500
            if (sinceLook == 0L) look(waiting)
        }
    }

    private fun stops(ms: Long, pace: Double = 1.0) = goes(ms, pace, waiting = true)

    private fun leaves() = watch.end(now)

    private fun JSONObject.numbers(vararg names: String) = names.map(::getLong)

    @Test fun aFilmThatStopsAndGoesOnSaysHowOftenAndForHowLong() {
        waits(4)
        plays(10)
        waits(3)
        plays(10)
        waits(1)
        plays(5)
        assertTrue(told.isEmpty())
        leaves()
        val (code, said) = told.single()
        assertEquals("media_paused", code)
        assertEquals(listOf(2, 4_000, 3_000), listOf("times", "total", "longest").map(said::getInt))
    }

    @Test fun aStopThePlayerActsOnIsToldAsAStallAndNotHereToo() {
        plays(10)
        waits(15)
        watch.stalled()
        waits(10)
        plays(10)
        leaves()
        assertTrue(told.isEmpty())
    }

    @Test fun theOpeningAJumpAndAFilmOutOfSightSayNothing() {
        waits(20)
        plays(30)
        at = 600_000
        waits(20)
        plays(30)
        plays(30, drew = 0, seen = false)
        plays(30)
        leaves()
        assertTrue(told.isEmpty())
    }

    /** What the TV did with a 4K file: a picture every 0.7 s; and a first frame that stood for 7.6 s. */
    @Test fun aPictureThatLosesItsFramesOrStandsStillIsAStutter() {
        plays(10)
        plays(8, drew = 1, lost = 11)
        plays(10)
        plays(6, drew = 0)
        plays(10)
        leaves()
        val (code, said) = told.single()
        assertEquals("picture_stutter", code)
        assertEquals(listOf(2, 14_000, 8_000, 176), listOf("times", "total", "longest", "dropped").map(said::getInt))
    }

    @Test fun whoStaysHasItToldFiveMinutesLaterOnce() {
        plays(400, drew = 1, lost = 11)
        assertEquals(1, told.size)
        plays(400, drew = 1, lost = 11)
        leaves()
        assertEquals(1, told.size)
    }

    @Test fun aStopCountsForAsLongAsItWasWhereverTheLooksFell() {
        for ((before, stop) in listOf(3_000L to 520L, 3_240L to 520L, 3_490L to 700L, 3_010L to 980L)) {
            told.clear()
            watch = StutterWatch { code -> { told += code to it } }
            goes(before)
            stops(stop)
            goes(2_000)
            leaves()
            assertEquals("$stop", 0, told.size)
            // Two more make it worth telling: the sum is theirs, not the looks'.
            stops(300)
            goes(1_700)
            stops(1_210)
            goes(5_000)
            leaves()
            assertEquals(listOf(3L, stop + 300 + 1_210, 1_210L), told.single().second.numbers("times", "total", "longest"))
        }
    }

    @Test fun whoLeavesInTheMiddleOfAStopHasItToldWhole() {
        goes(4_000)
        stops(1_730)
        leaves()
        assertEquals(listOf(1L, 1_730L), told.single().second.numbers("times", "total"))
    }

    /** It comes at 0.6 of its speed: the second it began with is gone in 2.5 s. */
    @Test fun aPauseSaysWhenItFirstStoppedWhatWasHeldAndHowFastTheFileCame() {
        stops(2_000)
        held = 1_000
        goes(2_500, pace = .6)
        stops(2_100, pace = .9)
        goes(20_000, pace = 2.0)
        stops(400)
        goes(1_000)
        leaves()
        val said = told.single().second
        assertEquals(listOf(2L, 2_500L, 2_500L, 1_000L, 0L, 60L),
            said.numbers("times", "total", "first", "heldStart", "heldStop", "pace"))
        assertEquals("start", said.getString("after"))
    }

    @Test fun thePaceIsOfTheLastTenSeconds() {
        held = 20_000
        goes(60_000)
        goes(10_000, pace = .5)
        stops(1_500)
        goes(1_000)
        leaves()
        assertEquals(listOf(70_000L, 20_000L, 15_000L, 50L),
            told.single().second.numbers("first", "heldStart", "heldStop", "pace"))
    }

    private fun after(): String {
        stops(1_200)
        goes(1_000)
        leaves()
        return told.last().second.getString("after")
    }

    @Test fun aPauseSaysAChangeOfSourceOrAJumpCameBeforeIt() {
        watch = StutterWatch(changed = true) { code -> { told += code to it } }
        goes(3_000)
        assertEquals("change", after())

        watch = StutterWatch { code -> { told += code to it } }
        goes(3_000)
        at = 600_000
        held = 0
        watch.jumped(now, at)
        // The wait after it is not a stop.
        stops(4_000)
        goes(2_000)
        assertEquals("jump", after())
        assertEquals(listOf(1L, 1_200L), told.last().second.numbers("times", "total"))
    }

    /** Setting the film again empties the player, so what it held is what it had until then. */
    @Test fun aSubtitleThatComesLateSaysItStoppedTheFilm() {
        held = 1_000
        goes(4_000, pace = 3.0)
        watch.setAgain()
        held = 0
        stops(1_300)
        goes(2_000)
        leaves()
        val said = told.single().second
        assertEquals("subtitle", said.getString("after"))
        assertEquals(listOf(4_000L, 1_000L, 9_000L, 300L), said.numbers("first", "heldStart", "heldStop", "pace"))
    }

    /** Media3 guesses where the film is between two answers, and may be some milliseconds ahead as it stops. */
    @Test fun aStopThatPutsTheFilmAFewMillisecondsBackIsNoJump() {
        goes(4_000)
        at -= 40
        stops(1_500)
        goes(1_000)
        leaves()
        assertEquals(1_500, told.single().second.getInt("total"))
    }

    @Test fun aPictureThatBreaksSaysNothingOfAStop() {
        plays(10)
        plays(8, drew = 1, lost = 11)
        leaves()
        assertEquals(setOf("times", "total", "longest", "played", "shown", "dropped"), told.single().second.keys().asSequence().toSet())
    }
}
