package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Which file the film goes back to, and what comes before the return (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class PickReturnTest : PickScenes() {
    /** Another copy of the same quality is no return to her file. */
    @Test fun itGoesBackToHerFileAndNotToOneLikeIt() {
        files = listOf(first, hers, low)
        val play = picked(two = true, Pick.FILE)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film == low }
        rate(first, 4.0)
        play.goesOn(120_000)
        assertEquals("Only hers is tried", low, play.film)
        rate(hers, 4.0)
        play.until(700_000) { play.film == hers }
    }

    @Test fun herFileRefusedForGoodLeavesHerQuality() {
        files = listOf(first, hers, low)
        val play = picked(two = true, Pick.BOTH)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film == low }
        rate(first, 4.0)
        gone += hers
        play.goesOn(240_000)
        assertEquals("$play", first.n, play.film?.n)
        assertTrue("${play.opened(hers)}", play.opened(hers) <= 3)
    }

    @Test fun aNewPickWinsOverTheReturn() {
        files = listOf(first, hers, low, lowToo)
        val play = picked(two = true, Pick.BOTH)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film?.height == 720 }
        val other = if (play.film == low) lowToo else low
        play.pick(other)
        play.until(20_000) { play.film == other && !play.searches }
        rate(hers, 4.0)
        play.goesOn(180_000)
        assertEquals(other, play.film)
        assertEquals(other.id, play.keptFile()?.file)
    }

    /** While a pause lasts nothing opens, and a jump opens nothing twice: the film still goes back to hers after them. */
    @Test fun aPauseAndAJumpLeaveTheReturnForLater() {
        val play = fallen(Pick.BOTH)
        rate(hers, 4.0)
        play.pause(true)
        play.goesOn(2_000)
        val before = play.openings
        play.goesOn(120_000)
        assertEquals(before, play.openings)
        assertEquals(low, play.film)
        play.pause(false)
        play.jump(60_000)
        play.until(300_000) { play.film == hers }
        assertTrue("${play.opened(hers)}", play.opened(hers) <= 2)
    }

    /** What she picks while hers gets ready beside the film wins over it. */
    @Test fun aNewPickWinsOverAReturnUnderWay() {
        val play = fallen(Pick.BOTH)
        rate(hers, 4.0)
        play.until(300_000) { play.searches || play.film == hers }
        assertEquals("It is on its way", low, play.film)
        play.pick(least)
        play.until(20_000) { play.film == least && !play.searches }
        play.goesOn(180_000)
        assertEquals(least, play.film)
        assertEquals(least.id, play.keptFile()?.file)
    }
}
