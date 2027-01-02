package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What she picked by hand stays until the film stops, and the film goes back to it once that is safe (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class PickRecoveryTest : PickScenes() {
    /** One that is ready and proven waits: her file goes on until it stops, and the film goes back to it. */
    private fun fallsAndReturns(two: Boolean, pick: Pick, tv: Boolean) {
        files = listOf(best, hers, low)
        val play = picked(two, pick, tv)
        rate(hers, .5)
        var stopped: Long? = null
        play.until(150_000) { if (stopped == null && play.stands && play.film == hers) stopped = play.now; play.film == low }
        assertNotNull("It stopped first", stopped)
        assertTrue("${play.now - stopped!!}", play.now - stopped!! <= 6_000)
        assertEquals(if (pick == Pick.QUALITY) null else hers.id, play.keptFile()?.takeIf { it.byHand }?.file)
        if (pick != Pick.FILE) assertEquals(1080, play.keptQuality())
        rate(hers, 4.0)
        play.goesOn(180_000)
        assertEquals("$play", if (two) listOf(hers, low, hers).map { it.n } else listOf(hers, low).map { it.n }, play.shown.map { it.n })
        assertEquals("The best one never opens", 0, play.opened(best))
        assertEquals(if (pick == Pick.QUALITY) null else hers.id, play.keptFile()?.takeIf { it.byHand }?.file)
        assertEquals(1, PacedPlayer.concurrent)
    }
    @Test fun aTvWithTwoDecodersGoesBackToHerFile() = fallsAndReturns(two = true, Pick.FILE, tv = true)
    @Test fun aTvWithTwoDecodersGoesBackToHerQuality() = fallsAndReturns(two = true, Pick.QUALITY, tv = true)
    @Test fun aTvWithTwoDecodersGoesBackToHerFileAndQuality() = fallsAndReturns(two = true, Pick.BOTH, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromHerFile() = fallsAndReturns(two = false, Pick.FILE, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromHerQuality() = fallsAndReturns(two = false, Pick.QUALITY, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromBoth() = fallsAndReturns(two = false, Pick.BOTH, tv = true)
    @Test fun aPhoneGoesBackToHerFile() = fallsAndReturns(two = true, Pick.FILE, tv = false)
    @Test fun aPhoneGoesBackToHerQuality() = fallsAndReturns(two = true, Pick.QUALITY, tv = false)
    @Test fun aPhoneGoesBackToHerFileAndQuality() = fallsAndReturns(two = true, Pick.BOTH, tv = false)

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
}
