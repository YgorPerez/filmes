package cloud.temestudo.finder

import android.app.Application
import android.net.NetworkCapabilities
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.util.ReflectionHelpers

/** What she does while another file stands in for the one she picked (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class PickKeptTest : PickScenes() {
    /** It only stood in for hers: her tap makes it the file she wants. */
    @Test fun aTapOnTheFileThatStandsInForHersKeepsIt() {
        for (pick in Pick.entries) {
            val play = fallen(pick)
            play.pick(low)
            rate(hers, 4.0)
            play.goesOn(180_000)
            assertEquals("$pick", low, play.film)
            assertEquals("$pick", low.id, play.keptFile()?.takeIf { it.byHand }?.file)
            screens.closeAll()
        }
    }

    @Test fun theQualityItFellToMayBecomeHers() {
        for (pick in Pick.entries) {
            val play = fallen(pick)
            play.pick(720)
            rate(hers, 4.0)
            play.goesOn(180_000)
            assertEquals("$pick", low, play.film)
            assertEquals("$pick", 720, play.keptQuality())
            assertNotEquals("$pick", hers.id, play.keptFile()?.file)
            screens.closeAll()
        }
    }

    /** What plays for hers is never kept as her pick: the title opens again in her file, and the next episode in her quality. */
    @Test fun theTitleOpensAgainInWhatShePicked() {
        for (pick in Pick.entries) {
            fallen(pick)
            screens.closeAll()
            val body = plays(two = true).viewing.asked.first()
            assertEquals("$pick", if (pick == Pick.QUALITY) "" else hers.id, body.optString("preferredFile").takeIf { body.optBoolean("handPicked") }.orEmpty())
            assertEquals("$pick", if (pick == Pick.FILE) 0 else 1080, body.optInt("exactQuality"))
            screens.closeAll()
            val next = plays(two = true, episode = """"episode":{"episode":"${title}02","season":1,"number":2,"code":"T1E2","title":"Winter"},""").viewing.asked.first()
            assertEquals("$pick", if (pick == Pick.FILE) 0 else 1080, next.optInt("exactQuality"))
            screens.closeAll()
        }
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

    /** What was kept on Wi-Fi is as large as the film, and may not open on mobile data: a smaller one gets ready (#6284). */
    @Test fun mobileDataGetsASmallerCopyReadyWhenTheOneKeptIsAsLarge() {
        files = listOf(File(first.n, first.height, ""), low)
        val (film, smaller) = files
        PacedPlayer.tags[film.url] = "und"
        files.forEach { rate(it, 4.0) }
        val play = plays(two = true, scene = null)
        play.start = film
        play.until(20_000) { play.film == film && !play.stands }
        play.goesOn(5_000)
        val kept = Class.forName("cloud.temestudo.finder.ViewingActivity\$Rescue").declaredConstructors.first().apply { isAccessible = true }
        val playing = ReflectionHelpers.getField<Any>(play.viewing, "playingSource")
        ReflectionHelpers.setField(play.viewing, "rescue", kept.newInstance(playing, playing, null, null, null, true, null))
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        rate(film, .5)
        PacedPlayer.of(play.viewing.player()!!).held = 20_000.0
        play.until(60_000) { play.opened(smaller) > 0 || play.stands }
        assertFalse("Before the stop", play.stands)
    }
}
