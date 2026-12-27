package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.graphics.Rect
import android.os.Looper
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.View.MeasureSpec
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.ExoPlayer
import cloud.temestudo.finder.device.R
import java.time.Duration
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val SMALL = "w640dp-h360dp-land-mdpi"

/** Mute and the level in the phone's controls (#3649): one tap, a drag, and what the screen reader does. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = SMALL)
class PhoneVolumeTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val seeks = mutableListOf<Int>()
    /** The title that took the place of the first. */
    private var playing: TitleVolume? = null
    private val volume by lazy { TitleVolume(app, "bruno", "serena") }

    /** The phone's controls with every button an episode can have. */
    private fun controls(width: Int = 640, height: Int = 360): PlayerControls {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val controls = PlayerControls(activity, false)
        controls.onSeek = { seeks += it }
        controls.attachTransport(Button(activity), Button(activity), Button(activity))
        controls.attachVolume { playing ?: volume }
        volume.changed = controls::showVolume
        for (label in PlayerOptions.bar - TitleVolume.LABEL + "Avaliar episódio anterior")
            if (label == PlayerOptions.QUALITY) controls.attachQuality {} else controls.action(label, R.drawable.player_options) {}
        controls.showQuality("1080p")
        activity.setContentView(controls)
        controls.update(5000, 60000, playing = true, active = true)
        controls.lay(width, height)
        return controls
    }

    private fun PlayerControls.lay(width: Int, height: Int) {
        idle()
        measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
        layout(0, 0, width, height)
    }

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private val PlayerControls.level get() = allViews.filterIsInstance<SeekBar>().single { it.contentDescription == "Volume do filme" }
    private val PlayerControls.bar get() = allViews.filterIsInstance<SeekBar>().single { it.contentDescription == "Posição de reprodução" }
    private val PlayerControls.mute get() = actions.getChildAt(0) as Button
    private fun PlayerControls.at(view: View) = Rect(0, 0, view.width, view.height).also { offsetDescendantRectToMyCoords(view, it) }
    private fun PlayerControls.touch(action: Int, x: Float, y: Float) =
        MotionEvent.obtain(0, 0, action, x, y, 0).also(::dispatchTouchEvent).recycle()

    /** The finger on the level, [dp] from the middle of its track. */
    private fun PlayerControls.finger(action: Int, dp: Int) =
        at(level).let { touch(action, it.exactCenterX() + dp, it.exactCenterY()) }
    private fun PlayerControls.tap(view: View) = at(view).let {
        touch(MotionEvent.ACTION_DOWN, it.exactCenterX(), it.exactCenterY())
        touch(MotionEvent.ACTION_UP, it.exactCenterX(), it.exactCenterY())
        idle()
    }
    private fun PlayerControls.explained() = allViews.filterIsInstance<TextView>()
        .any { it.isShown && it.text.toString() == "O som vai direto para a soundbar ou o receiver. Mude o volume por lá." }

    @Test fun aDragGoesFromSilenceToTwoHundredAndTheFilmStaysWhereItIs() {
        val controls = controls()
        controls.finger(MotionEvent.ACTION_DOWN, 20)
        controls.finger(MotionEvent.ACTION_MOVE, 500)
        assertEquals(200, volume.level)
        controls.finger(MotionEvent.ACTION_MOVE, -500)
        controls.finger(MotionEvent.ACTION_UP, -500)
        assertEquals(0, volume.level)
        assertTrue(volume.silent)
        assertEquals(emptyList<Int>(), seeks)
        assertEquals(5000, controls.bar.progress)
    }

    private fun PlayerControls.percent() = allViews.filterIsInstance<TextView>()
        .filter { it.isShown }.map { it.text.toString() }.filter { it.endsWith("%") }.toList()

    @Test fun thePercentageShowsWhileTheLevelMovesAndForASecondAfter() {
        val controls = controls()
        assertEquals(emptyList<String>(), controls.percent())
        controls.finger(MotionEvent.ACTION_DOWN, 20)
        controls.finger(MotionEvent.ACTION_MOVE, 500)
        assertEquals(listOf("200%"), controls.percent())
        // Her finger rests on it.
        idle(3_000)
        assertEquals(listOf("200%"), controls.percent())
        controls.finger(MotionEvent.ACTION_MOVE, -500)
        assertEquals(listOf("0%"), controls.percent())
        controls.lay(640, 360)
        val shown = controls.at(controls.allViews.filterIsInstance<TextView>().single { it.isShown && it.text.toString() == "0%" })
        assertTrue("$shown", shown.left >= 0 && shown.bottom <= controls.at(controls.bar).top)
        controls.finger(MotionEvent.ACTION_UP, -500)
        idle(2_100)
        assertEquals(emptyList<String>(), controls.percent())
        // A key and the screen reader too.
        controls.level.performAccessibilityAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, null)
        assertEquals(listOf("${volume.level}%"), controls.percent())
        controls.hide()
        controls.show()
        assertEquals(emptyList<String>(), controls.percent())
    }

    @Test fun thePercentageStaysAwayForAnotherTitlesLevelAndForMute() {
        val controls = controls()
        controls.tap(controls.mute)
        assertEquals(emptyList<String>(), controls.percent())
        playing = TitleVolume(app, "bruno", "farol").also { it.move(60) }
        controls.showVolume()
        assertEquals("60%", ViewCompat.getStateDescription(controls.level))
        assertEquals(emptyList<String>(), controls.percent())
    }

    @Test fun theMarkAtAHundredHoldsTheFingerAndEveryStepBesideItIsStillThere() {
        val controls = controls()
        val half = controls.level.width / 2
        controls.finger(MotionEvent.ACTION_DOWN, -half)
        val levels = (-half..half).map { x ->
            controls.finger(MotionEvent.ACTION_MOVE, x)
            volume.level
        }
        controls.finger(MotionEvent.ACTION_UP, half)
        assertEquals((0..200 step 10).toList(), levels.distinct())
        val stays = levels.groupingBy { it }.eachCount()
        val others = (10..190 step 10).filter { it != 100 }.maxOf(stays::getValue)
        assertTrue("$stays", stays.getValue(100) >= 3 * others)
    }

    @Test fun oneTapMutesAndOneBringsTheLevelBack() {
        val controls = controls()
        val media = ExoPlayer.Builder(app).build()
        volume.attach(media)
        volume.move(60)
        controls.tap(controls.mute)
        assertEquals(0f, media.volume)
        assertEquals("Volume, mudo", controls.mute.contentDescription)
        assertEquals("mudo, 60%", ViewCompat.getStateDescription(controls.level))
        controls.tap(controls.mute)
        assertEquals(.6f, media.volume)
        assertEquals("Volume", controls.mute.contentDescription)
        // Moving the bar is asking to hear.
        controls.tap(controls.mute)
        controls.finger(MotionEvent.ACTION_DOWN, 20)
        controls.finger(MotionEvent.ACTION_MOVE, 500)
        controls.finger(MotionEvent.ACTION_UP, 500)
        assertFalse(volume.silent)
        assertEquals(2f, volume.boost)
        media.release()
    }

    /** They are at the side where two taps on the picture skip (#3650). */
    @Test fun quickTapsOnMuteAndOnTheLevelNeverMoveTheFilm() {
        val controls = controls()
        repeat(2) { controls.tap(controls.mute) }
        assertFalse(volume.silent)
        repeat(3) { controls.tap(controls.level) }
        volume.heard(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_E_AC3).build())
        idle()
        repeat(2) { controls.tap(controls.level) }
        repeat(2) { controls.tap(controls.mute) }
        idle(1_500)
        assertEquals(emptyList<Int>(), seeks)
        assertTrue(controls.shown)
    }

    @Test fun theControlsStayWhileTheFingerIsOnTheBarEvenStill() {
        val controls = controls()
        controls.finger(MotionEvent.ACTION_DOWN, 20)
        idle(20_000)
        assertTrue(controls.shown)
        controls.finger(MotionEvent.ACTION_MOVE, 30)
        controls.finger(MotionEvent.ACTION_UP, 30)
        idle(4_000)
        assertTrue(controls.shown)
        idle(2_000)
        assertFalse(controls.shown)
    }

    @Test fun theScreenReaderReadsAndChangesTheLevel() {
        val controls = controls()
        assertEquals("100%", ViewCompat.getStateDescription(controls.level))
        controls.level.performAccessibilityAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, null)
        assertTrue(volume.level > 100)
        assertEquals("${volume.level}%", ViewCompat.getStateDescription(controls.level))
        controls.level.performAccessibilityAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD, null)
        assertEquals(100, volume.level)
    }

    @Test fun undecodedSoundDimsThemAndATouchSaysWhy() {
        val controls = controls()
        volume.move(50)
        volume.heard(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_E_AC3).setChannelCount(6).setSampleRate(48000).build())
        idle()
        assertTrue(controls.level.alpha < 1 && controls.mute.alpha < 1)
        assertFalse(controls.explained())
        controls.finger(MotionEvent.ACTION_DOWN, 40)
        controls.finger(MotionEvent.ACTION_MOVE, 50)
        controls.finger(MotionEvent.ACTION_UP, 50)
        assertTrue(controls.explained())
        assertEquals(50, volume.level)
        // The touch stays there: it neither hides the controls nor reaches what is under them.
        assertTrue(controls.shown)
        idle(10_000)
        assertFalse(controls.explained())
        controls.show()
        controls.tap(controls.mute)
        assertTrue(controls.explained())
        assertFalse(volume.silent)
        // The screen reader hears why without a touch, and moves nothing.
        assertTrue("soundbar" in ViewCompat.getStateDescription(controls.level)!!)
        controls.level.performAccessibilityAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, null)
        assertEquals(50, volume.level)
        // Another track, decoded here.
        volume.heard(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
            .setChannelCount(2).setSampleRate(48000).build())
        idle()
        assertFalse(controls.explained())
        assertEquals(1f, controls.level.alpha)
        assertEquals("50%", ViewCompat.getStateDescription(controls.level))
    }

    /** Every control of the bottom row inside [width], in order and none over another. */
    private fun PlayerControls.fits(width: Int) {
        val row = (0 until actions.childCount).map(actions::getChildAt).filter { it.visibility == View.VISIBLE }
        row.zipWithNext { a, b -> assertTrue("${at(a)} ${at(b)}", at(a).right <= at(b).left) }
        assertTrue("${at(row.last())}", at(row.last()).right <= width)
        for (button in row.filterIsInstance<Button>()) assertTrue("${button.contentDescription} ${button.width}", button.width >= 40)
    }

    @Config(fontScale = 2f)
    @Test fun everyButtonAndTheBarFitASmallPhoneSidewaysWithTheLargestFont() {
        val controls = controls()
        assertEquals(View.VISIBLE, controls.level.visibility)
        assertTrue("${controls.level.width}", controls.level.width >= 100)
        assertEquals(8, controls.actions.allViews.filterIsInstance<Button>().count())
        controls.fits(640)
        volume.heard(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_E_AC3).build())
        idle()
        controls.tap(controls.level)
        controls.lay(640, 360)
        val note = controls.allViews.filterIsInstance<TextView>().single { it.isShown && "soundbar" in it.text }
        assertTrue("${controls.at(note)}", Rect(0, 0, 640, controls.at(controls.level).top).contains(controls.at(note)))
        assertEquals(0, note.layout.getEllipsisCount(note.lineCount - 1))
    }

    @Test fun besideAnOpenPanelOnlyMuteStaysAndTheBarComesBack() {
        val controls = controls()
        controls.openPanel("Voz", { listOf(PanelSection("audio", "Voz", note = "O vídeo ainda está abrindo.")) })
        controls.lay(640, 360)
        assertEquals(View.GONE, controls.level.visibility)
        assertTrue(controls.mute.isShown)
        controls.fits(controls.panel.left)
        controls.panel.close()
        controls.lay(640, 360)
        assertEquals(View.VISIBLE, controls.level.visibility)
    }

    @Config(fontScale = 2f, qualifiers = "w360dp-h640dp-port-mdpi")
    @Test fun uprightThereIsOnlyMute() {
        val controls = controls(360, 640)
        assertEquals(View.GONE, controls.level.visibility)
        assertTrue(controls.mute.isShown)
        controls.fits(360)
        assertEquals(1, controls.actions.allViews.filterIsInstance<Button>().map { it.width }.distinct().count())
        controls.tap(controls.mute)
        assertTrue(volume.silent)
    }

    @Test fun aKeyboardMovesTheLevelByTen() {
        val controls = controls()
        controls.level.requestFocus()
        controls.level.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT))
        assertEquals(110, volume.level)
    }
}
