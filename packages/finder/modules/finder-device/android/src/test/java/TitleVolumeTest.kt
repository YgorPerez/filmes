package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.os.Looper
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.View.MeasureSpec
import android.widget.Button
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import cloud.temestudo.finder.device.R
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Volume (#3556): the film's own sound, on the ruler, in the samples, and as it is kept. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TitleVolumeTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private fun volume(person: String = "bruno", film: String = "serena") = TitleVolume(app, person, film)

    private fun controls(volume: TitleVolume, television: Boolean): PlayerControls {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val controls = PlayerControls(activity, television)
        controls.attachTransport(Button(activity), Button(activity), Button(activity))
        activity.setContentView(controls)
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel("Volume", { listOf(volume.section()) }, "volume")
        shadowOf(Looper.getMainLooper()).idle()
        return controls
    }
    private val PlayerControls.ruler get() = panel.allViews.filterIsInstance<SeekBar>().single()
    private fun PlayerControls.shows() = panel.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
    private fun PlayerControls.press(label: String) {
        panel.allViews.filterIsInstance<Button>().single { it.text.toString().removePrefix("✓  ") == label }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun PlayerControls.key(code: Int, repeats: Int = 0) {
        for (repeat in 0..repeats) dispatchKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, repeat))
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    @Test fun theRemoteMovesTheRulerByTenAndHeldItGoesOn() {
        val volume = volume()
        val controls = controls(volume, true)
        val ruler = controls.ruler
        assertSame(ruler, controls.panel.findFocus())
        controls.key(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertEquals(110, volume.level)
        assertTrue("Volume do filme · 110%" in controls.shows())
        controls.key(KeyEvent.KEYCODE_DPAD_RIGHT, repeats = 20)
        assertEquals(200, volume.level)
        controls.key(KeyEvent.KEYCODE_DPAD_LEFT, repeats = 4)
        assertEquals(150, volume.level)
        // The same slider all along: what is under it changed, and it kept the focus.
        assertSame(ruler, controls.panel.findFocus())
        controls.press("Voltar a 100%")
        assertEquals(100, volume.level)
        assertFalse("Voltar a 100%" in controls.shows())
        assertSame(controls.ruler, controls.panel.findFocus())
    }

    @Test fun aFingerDragsTheRulerOnThePhone() {
        val volume = volume()
        val ruler = controls(volume, false).ruler
        ruler.layout(0, 0, 400, 60)
        val from = ruler.paddingLeft
        val track = 400 - from - ruler.paddingRight
        fun touch(action: Int, share: Float) = MotionEvent.obtain(0, 0, action, from + track * share, 30f, 0)
            .also(ruler::dispatchTouchEvent).recycle()
        touch(MotionEvent.ACTION_DOWN, .5f)
        touch(MotionEvent.ACTION_MOVE, .75f)
        assertEquals(150, volume.level)
        touch(MotionEvent.ACTION_MOVE, .25f)
        touch(MotionEvent.ACTION_UP, .25f)
        assertEquals(50, volume.level)
    }

    @Test fun mudoSilencesAndBringsTheLevelBackAndTheScreenReaderHearsBoth() {
        val volume = volume()
        volume.move(150)
        val media = ExoPlayer.Builder(app).build()
        volume.attach(media)
        val controls = controls(volume, true)
        fun spoken() = ViewCompat.getStateDescription(controls.ruler)
        assertEquals("150%", spoken())
        controls.press("Mudo")
        assertEquals(0f, media.volume)
        assertTrue(volume.silent)
        assertEquals("mudo, 150%", spoken())
        assertTrue(controls.panel.allViews.any { it.contentDescription == "Mudo, escolhido" })
        controls.press("Mudo")
        assertEquals(1f, media.volume)
        assertEquals(1.5f, volume.boost)
        // Moving the ruler is asking to hear.
        controls.press("Mudo")
        assertTrue(controls.ruler.requestFocus())
        assertSame(controls.ruler, controls.panel.findFocus())
        controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
        assertFalse(volume.silent)
        assertEquals("140%", spoken())
        media.release()
    }

    @Test fun theLevelIsKeptForTheProfileAndTheTitleAndNeverMuted() {
        volume().move(150)
        volume().toggleMute()
        assertEquals(150, volume().level)
        assertFalse(volume().silent)
        assertEquals(100, volume(film = "farol").level)
        assertEquals(100, volume(person = "iara").level)
        // 0% is silence too: the title opens with its sound.
        volume().move(0)
        assertEquals(100, volume().level)
        volume().move(70)
        FinderStore(app).signOut()
        assertEquals(100, volume().level)
    }

    @Test fun aNewSourceTakesTheLevelAndTheMute() {
        val volume = volume()
        volume.move(40)
        val first = ExoPlayer.Builder(app).build()
        volume.attach(first)
        assertEquals(.4f, first.volume)
        volume.toggleMute()
        val second = ExoPlayer.Builder(app).build()
        volume.attach(second)
        assertEquals(0f, second.volume)
        volume.toggleMute()
        assertEquals(.4f, second.volume)
        first.release()
        second.release()
    }

    @Test fun aSoundThatGoesUndecodedHasNoRulerAndIsLeftWhole() {
        val volume = volume()
        val media = ExoPlayer.Builder(app).build()
        volume.attach(media)
        volume.move(50)
        volume.toggleMute()
        val controls = controls(volume, true)
        volume.rerouted = { controls.panel.refresh() }
        val inner = Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, _, _ -> null } as AudioSink
        val sink = RoutedSink(inner) { volume }
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_E_AC3).setChannelCount(6).setSampleRate(48000).build(), 0, null)
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue("O som vai direto para a soundbar ou o receiver. Mude o volume por lá." in controls.shows())
        assertTrue(controls.panel.allViews.none { it is SeekBar })
        assertFalse("Mudo" in controls.shows())
        assertEquals(1f, media.volume)
        assertFalse(volume.silent)
        // Another track, decoded here: the ruler and her level are back.
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
            .setChannelCount(2).setSampleRate(48000).build(), 0, null)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(50, volume.level)
        assertEquals(0f, media.volume)
        assertNotNull(controls.ruler)
        media.release()
    }

    /** A second of a 220 Hz tone in both channels, the right at half, as loud as [loudness] says at each frame. */
    private fun tone(loudness: (Int) -> Double) = ShortArray(2 * RATE) { i ->
        val frame = i / 2
        (32767 * loudness(frame) * sin(2 * PI * 220 * frame / RATE) / (1 + i % 2)).toInt().toShort()
    }

    private fun heard(samples: ShortArray, boost: () -> Float): ShortArray {
        val sound = LoudSound(boost)
        sound.configure(AudioProcessor.AudioFormat(RATE, 2, C.ENCODING_PCM_16BIT))
        sound.flush()
        val out = ArrayList<Short>()
        for (chunk in samples.asIterable().chunked(2048)) {
            val buffer = ByteBuffer.allocateDirect(chunk.size * 2).order(ByteOrder.nativeOrder())
            chunk.forEach(buffer::putShort)
            buffer.flip()
            sound.queueInput(buffer)
            assertFalse(buffer.hasRemaining())
            val output = sound.output
            while (output.hasRemaining()) out += output.getShort()
        }
        return out.toShortArray()
    }

    @Test fun atAHundredTheSamplesAreTheFiles() {
        val file = tone { 1.0 }
        file[7] = Short.MIN_VALUE
        assertArrayEquals(file, heard(file) { 1f })
    }

    @Test fun aLowFilmIsRaisedInFull() {
        val file = tone { .2 }
        val loud = heard(file) { 2f }
        for (i in file.indices) assertEquals(file[i] * 2, loud[i].toInt())
    }

    @Test fun aLoudSceneIsHeldUnderFullScaleWithoutCrackingAndTheRestComesBack() {
        // Low, then at full scale for a fifth of a second, then low.
        val file = tone { if (it in 12000 until 21600) 1.0 else .2 }
        val loud = heard(file) { 2f }
        val peak = loud.maxOf { abs(it.toInt()) }
        assertTrue("$peak", peak in 32000..32767)
        // Neither wrapped round nor flattened: the loud wave keeps its shape, and the two channels their balance.
        for (i in 2 * 14000 until 2 * 21000) assertEquals(file[i].toDouble(), loud[i].toDouble(), 32767 * .05)
        for (i in 0 until loud.size step 2) assertEquals(loud[i] / 2.0, loud[i + 1].toDouble(), 2.0)
        assertTrue(abs(loud.takeLast(2000).maxOf { it.toInt() } / 32767.0 - .4) < .02)
    }

    @Test fun aSampleAtTheVeryBottomDoesNotWrap() {
        val loud = heard(ShortArray(2 * RATE) { if (it / 96 % 2 == 0) Short.MIN_VALUE else Short.MAX_VALUE }) { 2f }
        assertTrue(loud.all { abs(it.toInt()) >= 32700 && it != Short.MIN_VALUE })
        for (i in loud.indices) assertEquals(i / 96 % 2 == 0, loud[i] < 0)
    }

    @Test fun goingBackToAHundredEndsInTheFilesOwnSamples() {
        val file = tone { .3 }
        var asked = 0
        val loud = heard(file) { if (asked++ < 10) 2f else 1f }
        assertArrayEquals(file.takeLast(20000).toShortArray(), loud.takeLast(20000).toShortArray())
        // The way down makes no click: no jump beyond what the raised wave itself does.
        val step = (2..loud.size - 2 step 2).maxOf { abs(loud[it] - loud[it - 2]) }
        assertTrue("$step", step < 32767 * .3 * 2 * 2 * PI * 220 / RATE * 1.3)
    }

    private fun bar(television: Boolean, width: Int): PlayerControls {
        val controls = controls(volume(), television)
        controls.panel.close()
        for (label in PlayerOptions.bar) controls.action(label, R.drawable.player_options) {}
        controls.action("Avaliar episódio anterior", R.drawable.player_rate) {}
        val density = controls.resources.displayMetrics.density
        controls.measure(MeasureSpec.makeMeasureSpec((width * density).toInt(), MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec((640 * density).toInt(), MeasureSpec.EXACTLY))
        controls.layout(0, 0, controls.measuredWidth, controls.measuredHeight)
        return controls
    }

    @Config(fontScale = 2f, qualifiers = "w320dp-h640dp-port-mdpi")
    @Test fun everyButtonFitsANarrowPhoneUprightWithTheLargestFont() {
        val controls = bar(false, 320)
        val buttons = controls.actions.allViews.filterIsInstance<Button>().toList()
        assertEquals(7, buttons.size)
        assertEquals(1, buttons.map { it.width }.distinct().size)
        assertTrue(buttons.first().width >= 40)
        buttons.zipWithNext { a, b -> assertTrue(a.right <= b.left) }
        assertTrue(buttons.last().right <= controls.actions.width)
    }

    @Test fun theRemoteReachesEachButtonOfTheBar() {
        val controls = bar(true, 960)
        val reached = mutableListOf(controls.toggle.contentDescription)
        var at: View = controls.toggle
        while (true) {
            at = at.focusSearch(View.FOCUS_RIGHT)?.takeIf { it !== at } ?: break
            reached += at.contentDescription
        }
        assertEquals(listOf("Avançar 10 segundos") + PlayerOptions.bar + "Avaliar episódio anterior", reached.drop(1))
    }

    private companion object { const val RATE = 48000 }
}
