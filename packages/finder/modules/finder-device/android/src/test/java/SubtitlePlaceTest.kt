package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.SeekBar
import androidx.core.view.allViews
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import javax.crypto.KeyGenerator
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Where the subtitle is drawn in the whole player (#3184): just above the bar while the controls show. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class], qualifiers = "w800dp-h360dp-land-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SubtitlePlaceTest {
    class Screen : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            answer = done
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) =
            FoundSubtitles(emptyList())
    }

    private val sizes = listOf("x-small", "small", "medium", "large", "x-large")
    private val positions = listOf("5%", "bottom", "higher", "38%", "80%", "top")

    /** The player of a title on screen, with a line of two rows, in a picture of [ratio] or the whole screen. */
    private fun viewing(tv: Boolean = false, ratio: Float = 0f, run: Player.() -> Unit) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            val screen = controller.get()
            screen.answer(JSONObject().put("url", "https://download.test/film.mkv").put("next", 1).put("sources", JSONArray().put(1)))
            shadowOf(Looper.getMainLooper()).idle()
            Player(screen, ratio).run()
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private class Player(screen: Screen, ratio: Float) {
        private val root = screen.window.decorView
        val controls = root.allViews.filterIsInstance<PlayerControls>().single()
        private val captions: SubtitleView = root.allViews.filterIsInstance<PlayerView>().single().subtitleView!!
        val playback = openedPlayback!!
        val height get() = controls.height
        /** The top of the seek bar's row, the bar's first line. */
        val bar get() = rect(root.allViews.filterIsInstance<SeekBar>().single { it.contentDescription == "Posição de reprodução" }).top
        /** Play as it is drawn: the icon, for its disc is clear. */
        val play get() = rect(controls.toggle).apply {
            val icon = controls.toggle.compoundDrawables[0].bounds
            inset((width() - icon.width()) / 2, (height() - icon.height()) / 2)
        }

        init {
            controls.update(5000, 60000, playing = true, active = true)
            playback.cues = PlacedCues(object : TextOutput {
                override fun onCues(cueGroup: CueGroup) = captions.setCues(cueGroup.cues)
            }) { playback }
            playback.cues!!.onCues(CueGroup(listOf(Cue.Builder().setText("Ágil, a maré puxa o jangadeiro\naté a ponte de Açu").build()), 0))
            // The picture gets its shape once the video says it, with the controls already there.
            if (ratio != 0f) (captions.parent as AspectRatioFrameLayout).setAspectRatio(ratio)
            shadowOf(Looper.getMainLooper()).idle()
        }

        private fun rect(view: View) = IntArray(2).let { at ->
            view.getLocationInWindow(at)
            Rect(at[0], at[1], at[0] + view.width, at[1] + view.height)
        }

        fun look(size: String, position: String) {
            playback.appearance = SubtitleAppearance(size = size, position = position, background = 75)
            controls.hide()
            controls.show()
        }

        /** What the subtitle paints, in the window. */
        fun ink(): Rect {
            val bitmap = Bitmap.createBitmap(captions.width, captions.height, Bitmap.Config.ARGB_8888)
            captions.draw(Canvas(bitmap))
            val pixels = IntArray(bitmap.width * bitmap.height)
            bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
            val rows = pixels.indices.filter { pixels[it] != 0 }.map { it / bitmap.width }
            val columns = pixels.indices.filter { pixels[it] != 0 }.map { it % bitmap.width }
            assertTrue("the subtitle is drawn", rows.isNotEmpty())
            val at = rect(captions)
            return Rect(at.left + columns.min(), at.top + rows.min(), at.left + columns.max() + 1, at.top + rows.max() + 1)
        }
    }

    private fun clears(tv: Boolean, ratio: Float) = viewing(tv, ratio) {
        for (size in sizes) for (position in positions) {
            look(size, position)
            val ink = ink()
            val case = "$size $position, picture $ratio: $ink, bar $bar, play $play"
            assertTrue(case, ink.bottom <= bar)
            assertFalse(case, Rect.intersects(ink, play))
        }
    }

    @Test fun onThePhoneTwoLinesClearPlayAndTheBarAtEverySizeAndPosition() = clears(tv = false, ratio = 0f)

    @Test fun inAWideFilmTheLinesClearPlayAndTheBarToo() = clears(tv = false, ratio = 2.39f)

    @Test @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    fun onTheTvTwoLinesClearTheBarAtEverySizeAndPosition() = clears(tv = true, ratio = 0f)

    @Test @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    fun onTheTvTheLinesOfAWideFilmClearTheBar() = clears(tv = true, ratio = 2.39f)

    @Test fun theLineSitsOnTheBarWhileTheControlsShowAndReturnsWhenTheyHide() = viewing {
        look("medium", "bottom")
        assertTrue("${ink()} on the bar at $bar", bar - ink().bottom in 0..12)
        controls.hide()
        // Its own place: 8% of the picture above the edge.
        assertTrue("${ink()} of $height", height - ink().bottom in 27..40)
        controls.show()
        assertTrue("${ink()} on the bar at $bar", bar - ink().bottom in 0..12)
    }

    @Test fun aLineAtTheTopSitsUnderTheTopBarAndReturnsWhenItHides() = viewing {
        look("medium", "top")
        val back = controls.allViews.filterIsInstance<Button>().single { it.contentDescription == "Voltar" }
        assertTrue("${ink()} under ${back.bottom}", ink().top - back.bottom in 0..12)
        controls.hide()
        assertTrue("${ink()} of $height", ink().top in 18..34)
    }

    private fun onlyVoltarAndDetalhes(tv: Boolean) = viewing(tv) {
        val described = controls.allViews.mapNotNull { it.contentDescription?.toString() }.toList()
        assertTrue(described.containsAll(listOf("Voltar", "Detalhes")))
        assertTrue("$described", described.none { it.startsWith("Atraso da legenda") || it.startsWith("0,5 s") })
    }

    @Test fun theDelayIsNotInThePhonesControls() = onlyVoltarAndDetalhes(tv = false)

    @Test @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    fun theDelayIsNotInTheTvsControls() = onlyVoltarAndDetalhes(tv = true)
}
