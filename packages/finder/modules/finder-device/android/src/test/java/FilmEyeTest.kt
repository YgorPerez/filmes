package cloud.temestudo.finder

import org.junit.Assert.assertEquals
import org.junit.Test

/** What the frames and the sound of a player say of a start (#4327). Each case ends in the contract's own verdict. */
class FilmEyeTest {
    private val told = mutableListOf<StartEvent>(StartEvent.Started(0, StartTrigger.PLAY))
    private val eye = FilmEye { told += it }
    private var now = 0L
    private var silent = false
    private val outcome get() = startOutcome(told)

    /** The player goes on to [until], 25 frames a second and a look each half second. */
    private fun run(until: Long, frames: Boolean = true, sound: Boolean = true) {
        while (now < until) {
            now += 40
            if (frames) eye.frame(now * 1_000, now)
            if (sound) eye.heard(now)
            if (now % 500 < 40) eye.look(now, silent)
        }
    }

    @Test fun aFilmThatRunsForTenSecondsPasses() {
        eye.playing(1_000)
        now = 1_000
        run(12_000)
        assertEquals(StartVerdict.PASSED, outcome.verdict)
        assertEquals(1_080L, outcome.startMs)
    }

    @Test fun oneFrameThatFreezesIsNoStart() {
        eye.playing(1_000)
        eye.frame(5, 1_000)
        run(20_000, frames = false)
        assertEquals(null, outcome.startMs)
        assertEquals(true, outcome.waiting)
    }

    @Test fun theSamePlaceDrawnTwiceDoesNotMove() {
        eye.playing(100)
        eye.frame(5, 1_000)
        eye.frame(5, 1_040)
        eye.look(1_500, false)
        assertEquals(null, outcome.startMs)
    }

    @Test fun aLateSoundIsWhenTheFilmBegins() {
        run(9_000, sound = false)
        eye.playing(9_000)
        run(9_500)
        assertEquals(9_000L, outcome.startMs)
        assertEquals(StartReason.SLOW, outcome.reason)
    }

    @Test fun aPictureThatFreezesWhileTheSoundGoesOnMissesFromItsLastFrame() {
        eye.playing(100)
        run(4_000)
        run(6_000, frames = false)
        assertEquals(StartReason.STALLED, outcome.reason)
        assertEquals(4_000L, told.filterIsInstance<StartEvent.Picture>().last().at)
    }

    @Test fun aStopBetweenTwoLooksIsSeen() {
        eye.playing(100)
        run(4_000)
        now += 1_200
        run(6_000)
        assertEquals(StartReason.STALLED, outcome.reason)
    }

    @Test fun aSoundThatEndsWhileThePictureGoesOnMisses() {
        eye.playing(100)
        run(4_000)
        run(8_000, sound = false)
        assertEquals(StartReason.STALLED, outcome.reason)
    }

    @Test fun aDeviceThatNeverSaysTheSoundPlaysNeverPasses() {
        run(15_000)
        assertEquals(StartReason.UNMEASURED, outcome.reason)
        assertEquals(40L * 2, outcome.startMs)
    }

    @Test fun aFileWithNoSoundTrackStartsWithItsPicture() {
        silent = true
        run(12_000, sound = false)
        assertEquals(StartVerdict.PASSED, outcome.verdict)
    }

    @Test fun aPlayerThatTakesOverInTimeIsNoStop() {
        eye.playing(100)
        run(4_000)
        eye.jumped()
        now += 300
        run(12_000)
        assertEquals(StartVerdict.PASSED, outcome.verdict)
    }
}
