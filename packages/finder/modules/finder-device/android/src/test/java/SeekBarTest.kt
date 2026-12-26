package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Rect
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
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

/** The player's bar (#3763), over the whole player of an episode a minute long: a drag on the phone, the arrows on the TV. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class], qualifiers = "w800dp-h360dp-land-mdpi")
class SeekBarTest {
    @get:Rule val screens = Screens()

    private fun later(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    /** The phone's player at 30 s, with the controls up. */
    private fun phone(): ArrowsViewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", false)
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
        val viewing = screens.open(ArrowsViewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena",
            "household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","autoplay":true,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        viewing.playFrom(30_000)
        viewing.finger(400f, 100f).up()
        later(400)
        assertTrue(viewing.bar.isShown)
        return viewing
    }

    private fun ArrowsViewing.jumps() = mutableListOf<Long>().also { jumps ->
        media.addListener(object : Player.Listener {
            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) jumps += new.positionMs
            }
        })
    }

    /** One finger on the player, from its touch down. */
    private inner class Finger(private val viewing: ArrowsViewing, private var x: Float, private val y: Float) {
        private val down = SystemClock.uptimeMillis()
        init { send(MotionEvent.ACTION_DOWN) }
        private fun send(action: Int) {
            MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0).let {
                viewing.window.decorView.dispatchTouchEvent(it)
                it.recycle()
            }
            later(20)
        }
        fun to(x: Float) = apply { this.x = x; send(MotionEvent.ACTION_MOVE) }
        fun up() = send(MotionEvent.ACTION_UP)
        fun cancel() = send(MotionEvent.ACTION_CANCEL)
    }
    private fun ArrowsViewing.finger(x: Float, y: Float) = Finger(this, x, y)

    private val ArrowsViewing.track get() = Rect().also {
        assertTrue(bar.getGlobalVisibleRect(it))
        it.left += bar.paddingLeft
        it.right -= bar.paddingRight
    }
    /** Where a time of the minute is on the bar, just past it: a pixel is a tenth of a second. */
    private fun ArrowsViewing.x(seconds: Int) = track.let { it.left + it.width() * seconds / 60f + .5f }
    private fun ArrowsViewing.press(x: Float) = finger(x, track.exactCenterY())

    @Test fun aDragSeeksOnceWhenSheLetsGoAndSaysHowFarSheGoes() {
        val viewing = phone()
        val jumps = viewing.jumps()
        val finger = viewing.press(viewing.x(30)).to(viewing.x(40)).to(viewing.x(45))
        assertEquals(emptyList<Long>(), jumps)
        assertTrue("${viewing.texts()}", "0:45 (+0:15)" in viewing.texts())
        // The film is still where it was.
        assertTrue("${viewing.texts()}", "0:30" in viewing.texts())
        finger.to(viewing.x(10))
        assertTrue("${viewing.texts()}", "0:10 (−0:20)" in viewing.texts())
        finger.up()
        assertEquals(1, jumps.size)
        assertEquals(10_000f, jumps.single().toFloat(), 100f)
        assertFalse("${viewing.texts()}", viewing.texts().any { "(" in it })
    }

    @Test fun backAtTheMarkTheThumbHoldsVibratesOnceAndLettingGoStays() {
        val viewing = phone()
        val jumps = viewing.jumps()
        val mark = viewing.x(30)
        val finger = viewing.press(mark).to(mark + 60)
        assertEquals(-1, shadowOf(viewing.bar).lastHapticFeedbackPerformed())
        finger.to(mark + 7)
        assertEquals(HapticFeedbackConstants.CLOCK_TICK, shadowOf(viewing.bar).lastHapticFeedbackPerformed())
        assertEquals(30_000, viewing.bar.progress)
        finger.to(mark + 15)
        assertEquals(30_000, viewing.bar.progress)
        finger.up()
        assertEquals(emptyList<Long>(), jumps)
    }

    @Test fun aDragThatNeverLeavesTheMarkStaysToo() {
        val viewing = phone()
        val jumps = viewing.jumps()
        val mark = viewing.x(30)
        viewing.press(mark).to(mark + 6).up()
        assertEquals(emptyList<Long>(), jumps)
        assertEquals(-1, shadowOf(viewing.bar).lastHapticFeedbackPerformed())
    }

    @Test fun aTapAlwaysGoesThereHoweverNear() {
        val viewing = phone()
        val jumps = viewing.jumps()
        val near = viewing.x(30) + 5
        viewing.press(near).to(near + 2).up()
        assertEquals(1, jumps.size)
        assertTrue("$jumps", jumps.single() in 30_300..31_000)
        viewing.press(viewing.x(50)).up()
        assertEquals(50_000f, jumps.last().toFloat(), 100f)
    }

    @Test fun aDragTheSystemTakesAwayStays() {
        val viewing = phone()
        val jumps = viewing.jumps()
        viewing.press(viewing.x(30)).to(viewing.x(50)).cancel()
        assertEquals(emptyList<Long>(), jumps)
        assertEquals(30_000, viewing.bar.progress)
        assertFalse("${viewing.texts()}", viewing.texts().any { "(" in it })
    }

    @Test fun theControlsStayWhileAFingerRestsOnTheBar() {
        val viewing = phone()
        val finger = viewing.press(viewing.x(30)).to(viewing.x(50))
        later(7_000)
        assertTrue(viewing.bar.isShown)
        assertTrue("${viewing.texts()}", "0:50 (+0:20)" in viewing.texts())
        finger.up()
        later(6_000)
        assertFalse(viewing.bar.isShown)
    }

    @Test fun theScreenReaderMovesTheFilmAtOnce() {
        val viewing = phone()
        val jumps = viewing.jumps()
        viewing.bar.performAccessibilityAction(AccessibilityAction.ACTION_SET_PROGRESS.id,
            Bundle().apply { putFloat(android.view.accessibility.AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE, 42_000f) })
        assertEquals(listOf(42_000L), jumps)
    }

    @Test @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    fun onTvTheArrowsSayTheDifferenceFromWhereTheyBegan() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(30_000)
        val jumps = viewing.jumps()
        fun right() = listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP).forEach {
            viewing.window.decorView.dispatchKeyEvent(KeyEvent(it, KeyEvent.KEYCODE_DPAD_RIGHT))
        }
        fun left() = listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP).forEach {
            viewing.window.decorView.dispatchKeyEvent(KeyEvent(it, KeyEvent.KEYCODE_DPAD_LEFT))
        }
        right()
        assertTrue("${viewing.texts()}", "0:40 (+0:10)" in viewing.texts())
        right()
        assertTrue("${viewing.texts()}", "0:50 (+0:20)" in viewing.texts())
        repeat(3) { left() }
        assertTrue("${viewing.texts()}", "0:20 (−0:10)" in viewing.texts())
        assertEquals(emptyList<Long>(), jumps)
        later(2_000)
        assertEquals(listOf(20_000L), jumps)
        assertFalse("${viewing.texts()}", viewing.texts().any { "(" in it })
        // The next ones begin where the film is now.
        right()
        assertTrue("${viewing.texts()}", "0:30 (+0:10)" in viewing.texts())
    }
}
