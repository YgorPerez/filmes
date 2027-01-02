package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.SeekBar
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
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

private const val SIDEWAYS = "w800dp-h360dp-land-mdpi"
private const val UPRIGHT = "w411dp-h891dp-port-mdpi"
private const val TV = "w960dp-h540dp-land-mdpi"

/** The whole player with a panel open (#3648): the film whole beside it, or over it on an upright phone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [InitiallyPausedTitle::class], qualifiers = SIDEWAYS)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PanelRoomTest {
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
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
    }

    private fun viewing(tv: Boolean = false, run: Viewing.() -> Unit) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        // The remote moves a focus, a finger does not.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            val screen = controller.get()
            screen.answer(JSONObject().put("url", "https://download.test/film.mkv").put("next", 1).put("sources", JSONArray().put(1)))
            Viewing(screen).run()
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private class Viewing(val screen: Screen) {
        val root: View = screen.window.decorView
        val controls = root.allViews.filterIsInstance<PlayerControls>().single()
        val view = root.allViews.filterIsInstance<PlayerView>().single()
        /** The picture as it is drawn: Media3 gives it the film's shape. */
        val frame = view.findViewById<AspectRatioFrameLayout>(androidx.media3.ui.R.id.exo_content_frame)!!
        val player get() = view.player!!

        init {
            settle()
            playByTheTestsClock()
            controls.update(5000, 60000, playing = true, active = true)
            settle()
        }

        fun settle() = shadowOf(Looper.getMainLooper()).idle()

        /** What the player's own thread has to do, done and told. */
        fun drain() = repeat(6) {
            val done = CountDownLatch(1)
            Handler((player as ExoPlayer).playbackLooper).post { done.countDown() }
            assertTrue(done.await(5, TimeUnit.SECONDS))
            settle()
        }

        /**
         * The title ready and playing, far from its end: without its audio the player counts by the test's clock,
         * which only a frame drawn moves, and not by the simulated audio track, which runs to the end by itself.
         */
        fun playByTheTestsClock() {
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
            drain()
            player.play()
            drain()
            assertEquals(Player.STATE_READY, player.playbackState)
            assertTrue(player.isPlaying)
        }

        fun rect(of: View) = IntArray(2).let { at ->
            of.getLocationInWindow(at)
            Rect(at[0], at[1], at[0] + of.width, at[1] + of.height)
        }

        fun button(name: String) = root.allViews.filterIsInstance<Button>().single { it.isShown && it.contentDescription == name }

        fun open(name: String = "Opções") {
            button(name).performClick()
            settle()
            assertTrue(controls.panel.isOpen)
        }

        fun film(ratio: Float, mode: Int = AspectRatioFrameLayout.RESIZE_MODE_FIT) {
            frame.setAspectRatio(ratio)
            view.resizeMode = mode
            settle()
        }

        /** What an open panel leaves of the window. */
        val room get() = rect(controls.panel).let { panel ->
            if (panel.width() == root.width) Rect(0, 0, root.width, panel.top) else Rect(0, 0, panel.left, root.height)
        }
    }

    private val shapes = listOf(1.33f, 1.78f, 2.39f, .56f)
    private val pictures = listOf("Ajustar", "Preencher", "Esticar")

    /** With a panel open, no part of the film is under it or off the screen, in any shape and any choice of picture. */
    private fun wholeFilm(tv: Boolean = false) = viewing(tv) {
        for (picture in pictures) {
            Picture(screen, "tt9000102").section(view).choices.single { it.label == picture }.pick()
            for (shape in shapes) {
                frame.setAspectRatio(shape)
                settle()
                open()
                val film = rect(frame)
                val case = "$picture $shape: $film in $room"
                assertTrue(case, film.width() > 0 && film.height() > 0 && room.contains(film))
                if (picture != "Esticar") assertEquals(case, shape, film.width() / film.height().toFloat(), .03f)
                assertTrue(case, film.contains(rect(view.subtitleView!!)))
                // It is as large as the room lets it be.
                assertTrue(case, film.width() >= room.width() - 2 || film.height() >= room.height() - 2)
                controls.panel.close()
                settle()
            }
        }
    }

    @Test fun sidewaysTheWholeFilmStandsBesideThePanel() = wholeFilm()

    @Test @Config(qualifiers = UPRIGHT) fun uprightTheWholeFilmStandsOverTheSheet() = wholeFilm()

    @Test @Config(qualifiers = TV) fun onTheTvTheWholeFilmStandsBesideThePanel() = wholeFilm(tv = true)

    @Test fun theFilmTakesTheWholeScreenBackWithThePictureSheChose() = viewing {
        Picture(screen, "tt9000102").section(view).choices.single { it.label == "Preencher" }.pick()
        frame.setAspectRatio(2.39f)
        settle()
        val before = rect(frame)
        open()
        assertNotEquals(before, rect(frame))
        controls.panel.close()
        settle()
        assertEquals(before, rect(frame))
        assertEquals(Rect(0, 0, root.width, root.height), rect(view))
    }

    @Test fun preencherPickedInThePanelWaitsForItToClose() = viewing {
        frame.setAspectRatio(2.39f)
        settle()
        open()
        fun tap(tag: String) = controls.panel.allViews.single { it.isShown && it.tag == tag }.performClick()
        tap("menu:Imagem")
        root.allViews.filterIsInstance<Button>().single { it.isShown && it.text.toString() == "Preencher" }.performClick()
        settle()
        assertTrue(root.allViews.filterIsInstance<Button>().any { it.isShown && it.text.toString() == "✓  Preencher" })
        assertTrue("${rect(frame)}", room.contains(rect(frame)))
        controls.panel.close()
        settle()
        assertTrue("${rect(frame)}", rect(frame).width() > root.width && rect(frame).height() >= root.height - 1)
    }

    @Test @Config(qualifiers = UPRIGHT) fun uprightThePanelIsASheetAsWideAsTheScreen() = viewing {
        open()
        val sheet = rect(controls.panel)
        assertEquals(listOf(0, root.width, root.height), listOf(sheet.left, sheet.right, sheet.bottom))
        assertTrue("$sheet", sheet.top in root.height / 4..root.height / 2)
    }

    @Test fun turningThePhoneMovesAnOpenPanelUnderThePicture() = viewing {
        open()
        RuntimeEnvironment.setQualifiers("w360dp-h800dp-port-mdpi")
        val spec = { size: Int -> View.MeasureSpec.makeMeasureSpec(size, View.MeasureSpec.EXACTLY) }
        root.measure(spec(360), spec(800))
        root.layout(0, 0, 360, 800)
        assertTrue(controls.panel.isOpen)
        assertEquals(360, controls.panel.width)
        assertTrue("${rect(view)}", rect(view).bottom <= rect(controls.panel).top)
    }

    private fun centred(tv: Boolean = false) = viewing(tv) {
        film(1.78f)
        open()
        val all = controls.allViews.filter { it.isShown && (it is Button || it is SeekBar) }
            .filter { view -> generateSequence(view.parent) { it.parent }.none { it === controls.panel } }.toList()
        assertTrue(all.size >= 8)
        for (control in all) assertTrue("${control.contentDescription} ${rect(control)} in $room", room.contains(rect(control)))
        if (!tv) {
            assertEquals(rect(frame).exactCenterX(), rect(controls.toggle).exactCenterX(), 1f)
            assertEquals(rect(frame).exactCenterY(), rect(controls.toggle).exactCenterY(), 1f)
        }
        val bar = rect(controls.allViews.filterIsInstance<SeekBar>().single { it.contentDescription == "Posição de reprodução" })
        assertFalse(!tv && Rect.intersects(bar, rect(controls.toggle)))
    }

    @Test fun sidewaysTheControlsAreCentredOnTheFilmLeftInView() = centred()
    @Test @Config(qualifiers = UPRIGHT) fun uprightTheControlsAreCentredOnTheFilmLeftInView() = centred()
    @Test @Config(qualifiers = TV) fun onTheTvTheControlsStayOnTheFilmLeftInView() = centred(tv = true)

    /** The same view, surface and player, still asked to play from the same file: only the layout changes. */
    private fun uninterrupted(tv: Boolean = false) = viewing(tv) {
        film(1.78f)
        val surface = view.videoSurfaceView!!
        val holder = surface.parent
        val said = mutableListOf<String>()
        var left = 0
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) { said += "state $state" }
            override fun onPlayWhenReadyChanged(play: Boolean, reason: Int) { said += "play $play" }
            override fun onMediaItemTransition(item: androidx.media3.common.MediaItem?, reason: Int) { said += "item" }
            override fun onIsPlayingChanged(playing: Boolean) { said += "playing $playing" }
            override fun onPositionDiscontinuity(from: Player.PositionInfo, to: Player.PositionInfo, reason: Int) { said += "seek" }
        })
        surface.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) = Unit
            override fun onViewDetachedFromWindow(v: View) { left++ }
        })
        val playing = player
        repeat(2) {
            open()
            drain()
            assertTrue(rect(surface).width() in 1 until root.width)
            controls.panel.close()
            settle()
            drain()
        }
        assertSame(playing, player)
        assertSame(surface, view.videoSurfaceView)
        assertSame(holder, surface.parent)
        // HDR and Dolby Vision need the window's own layer, which a TextureView or a scaled view would lose.
        assertTrue(surface is android.view.SurfaceView)
        assertEquals(1f, surface.scaleX * view.scaleX * (view.parent as View).scaleX, 0f)
        assertEquals(0, left)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun openingAndClosingAPanelLeavesThePlayerAndItsSurfaceAlone() = uninterrupted()
    @Test @Config(qualifiers = TV) fun onTheTvAPanelLeavesThePlayerAndItsSurfaceAlone() = uninterrupted(tv = true)

    @Test @Config(qualifiers = TV) fun onTheTvBackClosesThePanelOnItsButton() = viewing(tv = true) {
        for (name in listOf("Voz", "Legenda", "Opções", "Detalhes")) {
            button(name).requestFocus()
            assertTrue(name, button(name).hasFocus())
            open(name)
            assertFalse(button(name).hasFocus())
            screen.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK))
            screen.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK))
            settle()
            assertFalse(name, controls.panel.isOpen)
            assertTrue("$name: ${screen.currentFocus?.contentDescription}", button(name).hasFocus())
        }
    }

    private fun Viewing.camera(insets: Insets) {
        ViewCompat.dispatchApplyWindowInsets(controls, WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.displayCutout(), insets).build())
        settle()
    }

    @Test fun theFilmAndThePanelsRowsClearTheCameraAtEitherSide() = viewing {
        film(2.39f)
        open()
        val rows = { controls.panel.allViews.filterIsInstance<Button>().filter { it.isShown }.map(::rect).toList() }
        camera(Insets.of(80, 0, 0, 0))
        assertTrue("${rect(frame)}", rect(frame).left >= 80 && room.contains(rect(frame)))
        assertEquals(rect(frame).exactCenterX(), rect(controls.toggle).exactCenterX(), 1f)
        camera(Insets.of(0, 0, 80, 0))
        assertTrue("${rect(frame)}", room.contains(rect(frame)))
        assertTrue("${rows()}", rows().all { it.right <= root.width - 80 })
        // Closed, the film is under the camera as before.
        controls.panel.close()
        settle()
        assertEquals(Rect(0, 0, root.width, root.height), rect(view))
    }

    @Test @Config(qualifiers = UPRIGHT) fun uprightTheFilmClearsTheCameraAtTheTop() = viewing {
        film(1.78f)
        open()
        camera(Insets.of(0, 60, 0, 0))
        assertTrue("${rect(frame)}", rect(frame).top >= 60 && room.contains(rect(frame)))
        assertEquals(rect(frame).exactCenterY(), rect(controls.toggle).exactCenterY(), 1f)
    }

    @Test fun theFloatingWindowShowsOnlyTheFilm() = viewing {
        film(1.78f)
        open()
        screen.onPictureInPictureModeChanged(true, screen.resources.configuration)
        settle()
        assertFalse(controls.panel.isOpen)
        assertEquals(Rect(0, 0, root.width, root.height), rect(view))
        assertTrue(controls.allViews.filterIsInstance<Button>().none { it.isShown })
        screen.onPictureInPictureModeChanged(false, screen.resources.configuration)
        settle()
        open()
        assertTrue(room.contains(rect(frame)))
    }

    private fun largeType(tv: Boolean = false) {
        RuntimeEnvironment.setFontScale(2f)
        viewing(tv) {
            film(1.78f)
            open()
            assertTrue(room.contains(rect(frame)))
            val close = button("Fechar")
            assertTrue(rect(controls.panel).contains(rect(close)))
            assertTrue("${rect(close)}", close.width >= 48 && close.height >= 48)
            val shown = controls.allViews.filterIsInstance<Button>().filter { it.isShown }.toList()
            for (button in shown.filter { it.parent === controls.actions || it === controls.toggle })
                assertTrue("${button.contentDescription} ${rect(button)}", room.contains(rect(button)))
        }
    }

    @Test fun sidewaysAtTwiceTheFontSizeEverythingFits() = largeType()
    @Test @Config(qualifiers = UPRIGHT) fun uprightAtTwiceTheFontSizeEverythingFits() = largeType()
    @Test @Config(qualifiers = TV) fun onTheTvAtTwiceTheFontSizeEverythingFits() = largeType(tv = true)

    /** The subtitle's lines, painted inside the film that is left in view. */
    @Test fun theSubtitleIsDrawnInsideTheFilm() = viewing {
        film(2.39f)
        open()
        val captions = view.subtitleView!!
        captions.setCues(CueGroup(listOf(Cue.Builder().setText("Ágil, a maré puxa o jangadeiro\naté a ponte de Açu").build()), 0).cues)
        settle()
        val bitmap = Bitmap.createBitmap(captions.width, captions.height, Bitmap.Config.ARGB_8888)
        captions.draw(Canvas(bitmap))
        val columns = (0 until bitmap.width).filter { x -> (0 until bitmap.height).any { bitmap.getPixel(x, it) != 0 } }
        assertTrue(columns.isNotEmpty())
        // Centred on the film, with nothing kept free for a panel that is no longer over it.
        assertEquals(bitmap.width / 2f, (columns.first() + columns.last()) / 2f, 3f)
    }

    private fun notice(tv: Boolean = false) = viewing(tv) {
        film(1.78f)
        open()
        controls.tellPick(switchNotice(Switch.AnotherSubtitle))
        settle()
        val notice = rect(controls.allViews.filterIsInstance<PickNotice>().single())
        assertTrue("$notice in $room", room.contains(notice))
        assertEquals(room.exactCenterX(), notice.exactCenterX(), 2f)
    }

    /** What is told while a panel is open is beside it, whole (#5462). */
    @Test fun aLongNoticeIsWholeBesideThePanel() = notice()
    @Test @Config(qualifiers = TV) fun onTheTvALongNoticeIsWholeBesideThePanel() = notice(tv = true)

    /** How much lighter the icon of [button] is than what is just round it, over a frame all of [picture]. */
    private fun Viewing.contrast(button: Button, picture: Int): Double {
        val at = rect(button)
        val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(picture)
        controls.draw(canvas)
        val lights = buildList {
            for (x in at.centerX() - 14..at.centerX() + 14) for (y in at.centerY() - 14..at.centerY() + 14)
                add(Color.luminance(bitmap.getPixel(x, y)).toDouble())
        }
        return (lights.max() + .05) / (lights.min() + .05)
    }

    private fun clearPlay(tv: Boolean = false) = viewing(tv) {
        controls.show()
        // On the TV the focus draws its own disc; the one looked at is without it.
        if (tv) button("Opções").requestFocus()
        settle()
        for (name in listOf("Pausar", "Voltar 10 segundos", "Avançar 10 segundos")) for (picture in listOf(Color.WHITE, Color.BLACK))
            assertTrue("$name ${contrast(button(name), picture)}", contrast(button(name), picture) >= 4.5)
        // The title gives way to another that loads: no play until it is there.
        controls.update(0, 0, playing = false, active = false)
        assertFalse(controls.toggle.isShown)
    }

    @Test fun playIsClearOverAWhiteFrameAndABlackOneAndWaitsForTheTitle() = clearPlay()
    @Test @Config(qualifiers = TV) fun onTheTvPlayIsClearOverAWhiteFrameAndABlackOne() = clearPlay(tv = true)
}
