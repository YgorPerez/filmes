package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Rect
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.Player
import java.time.Duration
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Two taps at a side of the phone's player (#3650), over the whole player of an episode a minute long. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class], qualifiers = "w800dp-h360dp-land-mdpi")
class SideTapsTest {
    @get:Rule val screens = Screens()

    private fun later(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun phone(tv: Boolean = false): ArrowsViewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        return screens.open(ArrowsViewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena",
            "household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","autoplay":true,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
    }

    private val ArrowsViewing.screen get() = findViewById<ViewGroup>(android.R.id.content)

    /** Down, [drag] to the side and up, 40 ms later. */
    private fun ArrowsViewing.tap(x: Float, y: Float = 180f, drag: Float = 0f) {
        val down = SystemClock.uptimeMillis()
        fun touch(action: Int, at: Float) = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, at, y, 0).let {
            window.decorView.dispatchTouchEvent(it)
            it.recycle()
        }
        touch(MotionEvent.ACTION_DOWN, x)
        later(40)
        if (drag != 0f) touch(MotionEvent.ACTION_MOVE, x + drag)
        touch(MotionEvent.ACTION_UP, x + drag)
        later(60)
    }
    private fun ArrowsViewing.left(times: Int = 1) = repeat(times) { tap(100f) }
    private fun ArrowsViewing.right(times: Int = 1) = repeat(times) { tap(700f) }
    /** Between the sides, over play. */
    private fun ArrowsViewing.middle(times: Int = 1) = repeat(times) { tap(400f, 100f) }
    private fun ArrowsViewing.tap(view: View) = Rect().let {
        assertTrue(view.getGlobalVisibleRect(it))
        tap(it.exactCenterX(), it.exactCenterY())
    }
    private fun ArrowsViewing.says(text: String) =
        screen.allViews.filterIsInstance<Button>().single { it.isShown && it.text.toString() == text }
    private val ArrowsViewing.at get() = media.currentPosition

    @Test fun twoTapsAtASideMoveTenSecondsAndSayWhichWay() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.right(2)
        assertTrue("${viewing.texts()}", "+10 s" in viewing.texts())
        later(2_000)
        assertEquals(30_000L, viewing.at)
        assertFalse("+10 s" in viewing.texts())
        viewing.left(2)
        assertTrue("${viewing.texts()}", "−10 s" in viewing.texts())
        later(2_000)
        assertEquals(20_000L, viewing.at)
        assertFalse(viewing.bar.isShown)
    }

    @Test fun furtherTapsAddUpIntoOneJump() {
        val viewing = phone()
        viewing.playFrom(20_000)
        val moves = mutableListOf<Long>()
        viewing.media.addListener(object : Player.Listener {
            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) moves += new.positionMs
            }
        })
        viewing.right(4)
        assertTrue("${viewing.texts()}", "+30 s" in viewing.texts())
        assertEquals(emptyList<Long>(), moves)
        later(2_000)
        assertEquals(listOf(50_000L), moves)
    }

    @Test fun aTapStillShowsAndHidesTheControls() {
        val viewing = phone()
        viewing.playFrom(20_000)
        for (x in listOf(100f, 400f, 700f)) {
            viewing.tap(x, 100f)
            later(400)
            assertTrue("$x", viewing.bar.isShown)
            viewing.tap(x, 100f)
            later(400)
            assertFalse("$x", viewing.bar.isShown)
        }
        // A finger that slides a little still taps.
        viewing.tap(100f, drag = 60f)
        assertTrue(viewing.bar.isShown)
        assertEquals(20_000L, viewing.at)
    }

    @Test fun aTapAtASideActsAtOnce() {
        val viewing = phone()
        viewing.playFrom(20_000)
        for (shown in listOf(true, false)) {
            val now = SystemClock.uptimeMillis()
            for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP))
                viewing.window.decorView.dispatchTouchEvent(MotionEvent.obtain(now, now, action, 100f, 100f, 0))
            assertEquals(shown, viewing.bar.isShown)
            later(400)
        }
    }

    private val ArrowsViewing.controls get() = screen.allViews.filterIsInstance<PlayerControls>().single()

    /** Every time the controls come or go. */
    private fun ArrowsViewing.changes() = mutableListOf<Boolean>().also { changes ->
        val shown = controls.onShown
        controls.onShown = { changes += it; shown(it) }
    }

    @Test fun aPairLeavesOnlyTheCircleWhetherTheControlsWereUpOrNot() {
        val viewing = phone()
        viewing.playFrom(20_000)
        val changes = viewing.changes()
        viewing.right(3)
        later(250)
        assertFalse(viewing.bar.isShown)
        assertTrue("${viewing.texts()}", "+20 s" in viewing.texts())
        later(1_000)
        assertEquals(listOf(true, false), changes)
        assertEquals(40_000L, viewing.at)
        viewing.middle()
        changes.clear()
        viewing.left(2)
        assertFalse(viewing.bar.isShown)
        assertTrue("${viewing.texts()}", "−10 s" in viewing.texts())
        later(1_000)
        assertEquals(listOf(false), changes)
        assertEquals(30_000L, viewing.at)
        // The next tap brings them back whole.
        viewing.right()
        assertTrue(viewing.bar.isShown)
        later(1_000)
        assertTrue(viewing.bar.isShown)
        assertEquals(1f, generateSequence(viewing.bar as View) { it.parent as? View }.minOf { it.alpha })
    }

    @Test fun theControlsFadeInsteadOfBlinking() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.right()
        // Frames as a phone draws them. The choreographer is not paused: paused, Robolectric keeps one next frame
        // for every thread, and the one a player of an earlier test left behind may take the screen's (#3998).
        org.robolectric.shadows.ShadowChoreographer.setFrameDelay(Duration.ofMillis(16))
        val seen = mutableListOf<Float>()
        val frames = android.view.Choreographer.getInstance()
        fun look() {
            if (!viewing.bar.isShown || seen.size == 30) return
            seen += generateSequence(viewing.bar as View) { it.parent as? View }.minOf { it.alpha }
            frames.postFrameCallback { look() }
        }
        val now = SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP))
            viewing.window.decorView.dispatchTouchEvent(MotionEvent.obtain(now, now, action, 700f, 180f, 0))
        frames.postFrameCallback { look() }
        later(1_000)
        assertFalse(viewing.bar.isShown)
        assertTrue("$seen", seen.size in 5..15)
        assertEquals(seen.sortedDescending(), seen)
        assertTrue("$seen", seen.last() < .3f)
    }

    /** The first tap brings a control up and the next, [wait] ms later, is over it. */
    private fun over(wait: Long, x: Float, y: Float, then: (ArrowsViewing) -> Unit): Long {
        val viewing = phone()
        viewing.playFrom(20_000)
        var presses = 0
        viewing.button("Opções").setOnClickListener { presses++ }
        viewing.tap(x, 100f)
        assertTrue(viewing.bar.isShown)
        later(wait)
        viewing.tap(x, y)
        later(1_000)
        assertEquals(if (wait == 0L) 0 else 1, presses)
        then(viewing)
        return viewing.at
    }

    private fun place(label: String) = phone().let { viewing ->
        viewing.playFrom(20_000)
        viewing.middle()
        Rect().also { viewing.button(label).getGlobalVisibleRect(it) }.also { screens.close(viewing) }
    }

    @Test fun theSecondTapOverAButtonTheFirstBroughtUpIsStillThePairs() {
        val at = place("Opções")
        assertEquals(30_000L, over(0, at.exactCenterX(), at.exactCenterY()) { assertFalse(it.bar.isShown) })
    }

    @Test fun aSlowSecondTapPressesTheButton() {
        val at = place("Opções")
        assertEquals(20_000L, over(400, at.exactCenterX(), at.exactCenterY()) { assertTrue(it.bar.isShown) })
    }

    @Test fun theSecondTapOverTheSeekBarIsStillThePairs() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.left()
        val bar = Rect().also { viewing.bar.getGlobalVisibleRect(it) }
        viewing.tap(200f, bar.exactCenterY())
        later(1_000)
        assertEquals(10_000L, viewing.at)
        // Slowly, the bar has it.
        viewing.left()
        later(400)
        viewing.tap(200f, bar.exactCenterY())
        later(1_000)
        assertNotEquals(10_000L, viewing.at)
        assertNotEquals(0L, viewing.at)
    }

    @Test fun aTapAtEachSideIsNotAPair() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.left()
        viewing.right()
        later(1_000)
        assertEquals(20_000L, viewing.at)
        // One showed the controls and the other hid them.
        assertFalse(viewing.bar.isShown)
    }

    @Test fun theOtherSideStartsAnotherJump() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.right(3)
        viewing.left(2)
        later(1_000)
        assertEquals(30_000L, viewing.at)
    }

    @Test fun tapsOnTheControlsDoNotCount() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.middle()
        val bar = Rect().also { viewing.bar.getGlobalVisibleRect(it) }
        // Beside the bar, on its time, which takes no touch of its own.
        repeat(2) { viewing.tap(bar.left - 20f, bar.exactCenterY()) }
        later(1_000)
        assertEquals(20_000L, viewing.at)
        viewing.middle()
        assertFalse(viewing.bar.isShown)
        // Between two taps at a side, one on a button away from it.
        var pressed = 0
        viewing.button("Opções").setOnClickListener { pressed++ }
        viewing.left()
        viewing.tap(viewing.button("Opções"))
        viewing.left()
        later(1_000)
        assertEquals(1, pressed)
        assertEquals(20_000L, viewing.at)
    }

    /** Mute and the level (#3649) are at the left, under the side that goes back. */
    @Test fun withTheControlsUpOneTapMutesAndADragMovesTheLevelAndNotTheFilm() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.middle()
        assertTrue(viewing.bar.isShown)
        later(1_000)
        val changes = viewing.changes()
        viewing.tap(viewing.button("Volume"))
        assertEquals(0f, viewing.media.volume)
        viewing.tap(viewing.button("Volume, mudo"))
        assertEquals(1f, viewing.media.volume)
        val level = Rect().also { viewing.screen.allViews.filterIsInstance<LevelBar>().single().getGlobalVisibleRect(it) }
        // From the mark to the start, right after the taps.
        viewing.tap(level.exactCenterX(), level.exactCenterY(), drag = -200f)
        assertEquals(0f, viewing.media.volume)
        viewing.tap(level.exactCenterX(), level.exactCenterY(), drag = -level.width() / 4f)
        assertTrue("${viewing.media.volume}", viewing.media.volume in .3f..0.8f)
        later(1_000)
        assertEquals(20_000L, viewing.at)
        assertTrue(viewing.bar.isShown)
        assertEquals(emptyList<Boolean>(), changes)
    }

    @Test fun tapsOnThePanelAndTheOneThatClosesItDoNotCount() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.middle()
        viewing.button("Opções").performClick()
        later(0)
        val panel = viewing.screen.allViews.filterIsInstance<PlayerPanel>().single()
        viewing.tap(790f, 350f)
        viewing.tap(790f, 350f)
        assertTrue(panel.isOpen)
        viewing.left()
        assertFalse(panel.isOpen)
        viewing.left()
        later(1_000)
        assertEquals(20_000L, viewing.at)
    }

    @Test fun tapsOnAnOfferDoNotCount() {
        val viewing = phone()
        viewing.playFrom(20_000, """{"audio":["pt"],"nextEpisode":{"episode":"tt9050715","number":3,"season":2,"title":"Outono","code":"T2E3",
            "missing":{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}}}""")
        // The card's own edge, which has no button.
        val offer = Rect().also { (viewing.says("Tentar em inglês").parent.parent as View).getGlobalVisibleRect(it) }
        repeat(2) { viewing.tap(offer.right - 3f, offer.top + 3f) }
        later(1_000)
        assertEquals(20_000L, viewing.at)
        assertFalse(viewing.bar.isShown)
        viewing.button("Próximo episódio").performClick()
        later(0)
        val next = Rect().also { (viewing.says("Cancelar").parent.parent as View).getGlobalVisibleRect(it) }
        repeat(2) { viewing.tap(next.left + 3f, next.top + 3f) }
        later(1_000)
        assertEquals(20_000L, viewing.at)
    }

    @Test fun theSkipTakenDuringAJumpHasTheLastWord() {
        val viewing = phone()
        viewing.playFrom(5_000, """{"markers":{"intro":{"start":0,"end":40}}}""")
        viewing.right(2)
        viewing.tap(viewing.says("Pular abertura"))
        later(1_000)
        assertEquals(40_000L, viewing.at)
    }

    @Test fun aPanelOpenedDuringAJumpLetsItLand() {
        val viewing = phone()
        viewing.playFrom(20_000)
        viewing.right(2)
        viewing.button("Opções").performClick()
        later(1_000)
        assertEquals(30_000L, viewing.at)
        assertTrue("0:30" in viewing.texts())
    }

    @Test fun whileTheTitleOpensTheTapsAreTheGames() {
        val viewing = phone()
        viewing.right(2)
        assertFalse("${viewing.texts()}", "+10 s" in viewing.texts())
        viewing.playFrom(20_000)
        assertEquals(20_000L, viewing.at)
    }

    @Test fun atTheStartItStops() {
        val viewing = phone()
        viewing.playFrom(15_000)
        viewing.left(4)
        assertTrue("${viewing.texts()}", "Início" in viewing.texts())
        later(1_000)
        assertEquals(0L, viewing.at)
    }

    private val next = """"nextEpisode":{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}"""

    /** Paused silence never drains: without it the title is over. */
    private fun ArrowsViewing.end() {
        (media as androidx.media3.exoplayer.ExoPlayer).removeMediaItem(0)
        media.settle()
        assertEquals(Player.STATE_ENDED, media.playbackState)
    }

    @Test fun atTheEndItStopsAndTheNextEpisodeWaitsForHer() {
        val viewing = phone()
        viewing.playFrom(45_000, "{$next}")
        viewing.right(4)
        assertTrue("${viewing.texts()}", "Fim" in viewing.texts())
        later(1_000)
        assertTrue("${viewing.at}", viewing.at >= 59_990)
        viewing.end()
        val opened = viewing.media
        viewing.right(2)
        later(15_000)
        assertSame(opened, viewing.media)
        assertTrue("${viewing.texts()}", "Próximo episódio · T2E2" in viewing.texts())
    }

    @Test fun onATvATouchOnlyShowsTheControls() {
        val viewing = phone(tv = true)
        viewing.playFrom(20_000)
        viewing.tap(700f)
        assertTrue(viewing.bar.isShown)
        viewing.tap(700f)
        later(1_000)
        assertEquals(20_000L, viewing.at)
    }
}
