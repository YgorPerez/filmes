package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.view.KeyEvent
import android.widget.ImageView
import android.widget.SeekBar
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlayerControlsTest {
    private fun controls(television: Boolean): PlayerControls {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val controls = PlayerControls(activity, television)
        controls.attachTransport(Button(activity).apply { text = "−10 s" }, Button(activity),
            Button(activity).apply { text = "+10 s" })
        activity.setContentView(controls)
        return controls
    }

    private fun PlayerControls.texts() = allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()

    private fun PlayerControls.button(label: String) =
        allViews.filterIsInstance<Button>().single { it.isShown && it.text.toString() == label }

    @Test fun pausingShowsTheTitleEpisodeAndSynopsisOverTheFrame() {
        val controls = controls(false)
        controls.describe("Maré Baixa", "T1E2 · A Ponte", "2023 · 48 min", "Uma cidade espera a maré voltar.")
        controls.update(5000, 60000, playing = true, active = true)
        assertFalse(controls.texts().contains("Uma cidade espera a maré voltar."))
        controls.update(5000, 60000, playing = false, active = true)
        assertTrue(controls.texts().containsAll(listOf("0:05", "−0:55")))
        assertFalse(controls.texts().contains("Você está assistindo"))
        assertEquals("Reproduzir", controls.toggle.contentDescription)
        // The pause screen takes the place of the controls once they fade.
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(3))
        val shown = controls.texts()
        assertTrue(shown.contains("Você está assistindo"))
        assertTrue(shown.contains("T1E2 · A Ponte"))
        assertTrue(shown.contains("Uma cidade espera a maré voltar."))
        assertFalse(shown.contains("0:05"))
    }

    @Test fun playingHidesTheControlsAfterAWhileAndATouchKeepsThemUp() {
        val controls = controls(false)
        controls.describe("Maré Baixa", null, null, null)
        controls.update(0, 60000, playing = true, active = true)
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        controls.dispatchTouchEvent(android.view.MotionEvent.obtain(0, 0, android.view.MotionEvent.ACTION_DOWN, 1f, 1f, 0))
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertFalse(controls.shown)
        // Paused too, the controls fade after a while and leave the pause screen.
        controls.update(1000, 60000, playing = false, active = true)
        controls.show()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertFalse(controls.shown)
    }

    @Test fun theSidePanelMarksThePickAndBackClosesIt() {
        val controls = controls(true)
        var picked = "Português · AC3 5.1"
        val labels = listOf("Português · AC3 5.1", "Inglês · DTS 5.1")
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel({
            listOf(PanelSection("audio", "Áudio", labels.map { label -> PanelChoice(label, label == picked) { picked = label } }))
        }, "audio")
        assertTrue(controls.panel.isOpen)
        assertEquals("✓  Português · AC3 5.1", controls.panel.findFocus().let { (it as Button).text.toString() })
        controls.button("Inglês · DTS 5.1").performClick()
        assertEquals("Inglês · DTS 5.1", picked)
        assertTrue(controls.texts().contains("✓  Inglês · DTS 5.1"))
        assertEquals("Inglês · DTS 5.1, escolhido", controls.button("✓  Inglês · DTS 5.1").contentDescription)
        assertTrue(controls.back())
        assertFalse(controls.panel.isOpen)
        assertTrue(controls.back())
        assertFalse(controls.shown)
        assertFalse(controls.back())
    }

    @Test fun backOnThePhoneLeavesOnceThePanelIsClosed() {
        val controls = controls(false)
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel({ listOf(PanelSection("audio", "Áudio", note = "O vídeo ainda está abrindo.")) })
        assertTrue(controls.back())
        assertFalse(controls.back())
    }

    @Test fun backFromDetailsReturnsToTheControls() {
        val controls = controls(true)
        controls.describe("Maré Baixa", null, null, "Uma cidade espera a maré voltar.")
        controls.update(5000, 60000, playing = true, active = true)
        controls.showDetails()
        assertTrue(controls.texts().contains("Uma cidade espera a maré voltar."))
        assertTrue(controls.back())
        assertTrue(controls.shown)
        assertFalse(controls.texts().contains("Uma cidade espera a maré voltar."))
    }

    @Test fun theSubtitleDelayStepsByATenthAndStaysInBounds() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val playback = TitlePlayback(null)
        val view = titleView(activity, playback)
        val media = view.createTitlePlayer(playback)
        media.setMediaSource(SilenceMediaSource(60_000_000))
        media.prepare()
        shadowOf(Looper.getMainLooper()).idle()
        val delay = PanelStepper(delayLabel(playback.subtitleDelayMs), "−0,1 s", "+0,1 s",
            { playback.shiftSubtitles(-100) }, { playback.shiftSubtitles(100) })
        delay.up()
        delay.up()
        assertEquals("+0,2 s", delayLabel(playback.subtitleDelayMs))
        repeat(200) { playback.shiftSubtitles(-100) }
        assertEquals("−10,0 s", delayLabel(playback.subtitleDelayMs))
        assertEquals("0,0 s", delayLabel(0))
        media.release()
    }

    @Test fun aSourceWithoutSubtitlesSaysSoInThePanel() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val playback = TitlePlayback(null)
        val media = titleView(activity, playback).createTitlePlayer(playback)
        media.setMediaSource(SilenceMediaSource(60_000_000))
        media.prepare()
        shadowOf(Looper.getMainLooper()).idle()
        val sections = trackSections(media, playback) {}
        val subtitles = sections.single { it.key == "subtitles" }
        assertEquals("Esta fonte não traz legendas.", subtitles.note)
        assertEquals(listOf("Desligadas"), subtitles.choices.map { it.label })
        assertTrue(subtitles.choices.single().selected)
        assertTrue(sections.none { it.key == "delay" })
        assertEquals(View.GONE, PlayerPanel(activity) {}.visibility)
        media.release()
    }

    private fun PlayerControls.scrub(key: Int) {
        val bar = allViews.filterIsInstance<SeekBar>().single()
        bar.requestFocus()
        bar.onKeyDown(key, KeyEvent(KeyEvent.ACTION_DOWN, key))
    }

    private fun PlayerControls.frame() = allViews.filterIsInstance<ImageView>().single { it.tag == "seek-thumbnail" }

    @Test fun scrubbingShowsTheFrameThereOverItsTimeUntilTheKeysStop() {
        val controls = controls(true)
        controls.update(20_000, 600_000, playing = true, active = true)
        val frame = Bitmap.createBitmap(32, 18, Bitmap.Config.ARGB_8888)
        val asked = mutableListOf<Long>()
        controls.thumbnail = { at -> asked += at; frame }
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertEquals(listOf(30_000L), asked)
        assertTrue(controls.frame().isShown)
        assertSame(frame, (controls.frame().drawable as android.graphics.drawable.BitmapDrawable).bitmap)
        assertTrue(controls.texts().contains("0:30"))
        // The centre row steps aside, so the frame never covers it.
        assertEquals(0f, (controls.toggle.parent as View).alpha)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1500))
        assertFalse(controls.frame().isShown)
        assertEquals(1f, (controls.toggle.parent as View).alpha)
        assertFalse(controls.texts().contains("0:30"))
    }

    @Test fun withoutAFrameScrubbingShowsOnlyTheTime() {
        val controls = controls(false)
        controls.update(20_000, 600_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        assertFalse(controls.frame().isShown)
        assertTrue(controls.texts().contains("0:10"))
    }
}
