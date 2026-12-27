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
    private val watch = StutterWatch { code -> { told += code to it } }
    private var now = 1_000L
    private var at = 0L
    private var shown = 0
    private var dropped = 0

    private fun plays(seconds: Int, drew: Int = 12, lost: Int = 0, seen: Boolean = true) = repeat(seconds * 2) {
        now += 500
        at += 500
        shown += drew
        dropped += lost
        watch.look(now, at, waiting = false, playing = true, drawn = shown.takeIf { seen }, late = dropped)
    }

    private fun waits(seconds: Int) = repeat(seconds * 2) {
        now += 500
        watch.look(now, at, waiting = true, playing = false, drawn = shown, late = dropped)
    }

    @Test fun aFilmThatStopsAndGoesOnSaysHowOftenAndForHowLong() {
        waits(4)
        plays(10)
        waits(3)
        plays(10)
        waits(1)
        plays(5)
        assertTrue(told.isEmpty())
        watch.end()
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
        watch.end()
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
        watch.end()
        assertTrue(told.isEmpty())
    }

    /** What the TV did with a 4K file: a picture every 0.7 s; and a first frame that stood for 7.6 s. */
    @Test fun aPictureThatLosesItsFramesOrStandsStillIsAStutter() {
        plays(10)
        plays(8, drew = 1, lost = 11)
        plays(10)
        plays(6, drew = 0)
        plays(10)
        watch.end()
        val (code, said) = told.single()
        assertEquals("picture_stutter", code)
        assertEquals(listOf(2, 14_000, 8_000, 176), listOf("times", "total", "longest", "dropped").map(said::getInt))
    }

    @Test fun whoStaysHasItToldFiveMinutesLaterOnce() {
        plays(400, drew = 1, lost = 11)
        assertEquals(1, told.size)
        plays(400, drew = 1, lost = 11)
        watch.end()
        assertEquals(1, told.size)
    }
}
