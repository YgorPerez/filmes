package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.view.KeyEvent
import android.widget.ImageView
import android.widget.SeekBar
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.TextView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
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
import org.robolectric.annotation.GraphicsMode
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

    private fun PlayerControls.texts() = allViews.filterIsInstance<TextView>().filter { it.isShown && it.text.isNotEmpty() }.map { it.text.toString() }.toList()

    private fun PlayerControls.button(label: String) =
        allViews.filterIsInstance<Button>().single { it.isShown && it.text.toString() == label }

    private val mare = FilmFacts("Maré Baixa", year = 2015, duration = "1h38", genres = listOf("Drama", "Romance"),
        synopsis = "Uma cidade espera a maré voltar.", ageRating = "14", directors = listOf("Helena Prado"),
        cast = listOf("Ana Luz", "Rui Mar", "Bia Sol", "Teo Lua"), score = Score(true, "8"),
        evidence = "dirigido por Helena Prado, como 2 filmes a que deu nota alta")

    @Test fun pausingShowsWhatIsOnAsTheWebsPauseScreenFiveSecondsAfterTheLastInput() {
        val controls = controls(false)
        controls.describe(mare, "T1E2 · A Ponte")
        controls.update(5000, 60000, playing = true, active = true)
        assertFalse(controls.texts().contains("Uma cidade espera a maré voltar."))
        controls.update(5000, 60000, playing = false, active = true)
        assertTrue(controls.texts().containsAll(listOf("0:05", "−0:55")))
        assertFalse(controls.texts().contains("Você está assistindo"))
        assertEquals("Reproduzir", controls.toggle.contentDescription)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(4))
        assertTrue(controls.shown)
        assertFalse(controls.texts().contains("Você está assistindo"))
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertFalse(controls.shown)
        val shown = controls.texts()
        assertEquals(listOf("Você está assistindo", "Maré Baixa", "T1E2 · A Ponte", "2015 · 1h38", "14", "Drama, Romance",
            "Nota prevista: 4 de 5 estrelas", "Uma cidade espera a maré voltar.",
            "dirigido por Helena Prado, como 2 filmes a que deu nota alta", "Direção: Helena Prado",
            "Elenco: Ana Luz, Rui Mar, Bia Sol"), shown)
        assertFalse(shown.contains("0:05"))
        // A touch brings the controls back and the pause screen goes.
        controls.show()
        assertFalse(controls.texts().contains("Você está assistindo"))
    }

    @Test fun atTheEndTheControlsStayWithPlayAndNoPauseScreenShows() {
        val controls = controls(true)
        controls.describe(mare, null)
        controls.update(59000, 60000, playing = true, active = true)
        controls.show()
        controls.update(60000, 60000, playing = false, active = true)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(10))
        assertTrue(controls.shown)
        assertFalse(controls.texts().contains("Você está assistindo"))
        // Watching again hides them as before.
        controls.update(0, 60000, playing = true, active = true)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(5))
        assertFalse(controls.shown)
    }

    @Test fun tvControlsStayForFiveSecondsAfterTheLastRemoteInput() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        val clock = shadowOf(Looper.getMainLooper())
        clock.idleFor(Duration.ofSeconds(2))
        controls.show()
        clock.idleFor(Duration.ofMillis(4999))
        assertTrue(controls.shown)
        clock.idleFor(Duration.ofMillis(1))
        assertFalse(controls.shown)
    }

    @Test fun playingHidesTheControlsAfterAWhileAndATouchKeepsThemUp() {
        val controls = controls(false)
        controls.describe(FilmFacts("Maré Baixa"), null)
        controls.update(0, 60000, playing = true, active = true)
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        controls.dispatchTouchEvent(android.view.MotionEvent.obtain(0, 0, android.view.MotionEvent.ACTION_DOWN, 1f, 1f, 0))
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(4))
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertFalse(controls.shown)
        // Paused too, the controls fade after a while and leave the pause screen.
        controls.update(1000, 60000, playing = false, active = true)
        controls.show()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(4))
        assertTrue(controls.shown)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertFalse(controls.shown)
    }

    @Test fun theSidePanelMarksThePickAndBackClosesIt() {
        val controls = controls(true)
        var picked = "Português · AC3 5.1"
        val labels = listOf("Português · AC3 5.1", "Inglês · DTS 5.1")
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel("Voz", {
            listOf(PanelSection("audio", "Voz", labels.map { label -> PanelChoice(label, label == picked) { picked = label } }))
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

    private fun PlayerControls.row(label: String) = allViews.single { it.isShown && it.tag == "menu:$label" }

    private fun PlayerControls.key(code: Int) {
        panel.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        panel.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    @Test fun opcoesOpensEachRowAsASubmenuAndBackReturnsToTheRow() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        var speed = 1f
        var floated = false
        controls.openMenu("Opções") {
            optionRows(speed = speedSection(speed) { speed = it }, picture = PanelSection("picture", "Imagem", listOf(PanelChoice("Ajustar", true) {})), float = { floated = true })
        }
        assertTrue(controls.texts().containsAll(listOf("Opções", "Velocidade", "Normal", "Imagem", "Ajustar", "Janela flutuante")))
        assertTrue(controls.allViews.none { it.isShown && it.contentDescription == "Voltar ao menu" })
        assertSame(controls.row("Velocidade"), controls.panel.findFocus())
        assertEquals("Velocidade, Normal", controls.row("Velocidade").contentDescription)
        // → opens the row on the D-pad, as a tap does.
        controls.key(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertTrue(controls.allViews.any { it.isShown && it.contentDescription == "Voltar ao menu" })
        assertFalse(controls.texts().contains("Imagem"))
        assertEquals("✓  Normal", (controls.panel.findFocus() as Button).text.toString())
        controls.button("1,5×").performClick()
        assertEquals(1.5f, speed)
        assertTrue(controls.texts().contains("✓  1,5×"))
        // ← or Back returns to the menu, on the row that opened the list, which shows the new value.
        controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
        assertSame(controls.row("Velocidade"), controls.panel.findFocus())
        assertTrue(controls.texts().contains("1,5×"))
        controls.row("Imagem").performClick()
        assertTrue(controls.back())
        assertTrue(controls.panel.isOpen)
        assertSame(controls.row("Imagem"), controls.panel.findFocus())
        // A row that acts closes the panel.
        controls.row("Janela flutuante").performClick()
        assertTrue(floated)
        assertFalse(controls.panel.isOpen)
    }

    @Test fun leftLowersTheSubtitleHeightAndOnlyLeavesTheSubmenuFromAnOrdinaryRow() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        var look = SubtitleAppearance(position = "7%")
        var open = false
        controls.openMenu("Opções", APPEARANCE) { listOf(appearanceRow({ look }, open, true, { open = true }) { look = it }) }
        shadowOf(Looper.getMainLooper()).idle()
        fun slider() = controls.panel.allViews.filterIsInstance<SeekBar>().single { it.contentDescription == "Altura da legenda" }
        assertTrue(slider().requestFocus())
        controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
        // Padrão's own height: the look is Padrão, and the slider stays under her hand.
        assertEquals("bottom", look.position)
        assertTrue(controls.button("✓  Padrão").isShown)
        assertSame(slider(), controls.panel.findFocus())
        // The rows drawn again take a key once they have a size.
        shadowOf(Looper.getMainLooper()).idle()
        controls.key(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertEquals("7%", look.position)
        // At the lowest height, ← does nothing.
        repeat(4) {
            shadowOf(Looper.getMainLooper()).idle()
            controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
        }
        assertEquals("5%", look.position)
        assertSame(slider(), controls.panel.findFocus())
        assertTrue(controls.button("✓  Personalizada").requestFocus())
        controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
        assertSame(controls.row(APPEARANCE), controls.panel.findFocus())
    }

    @Test fun leftGoesFromPlusToMinusAndStopsThere() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        val stepper = PanelStepper("0,0 s", "−", "+", {}, {})
        controls.openMenu("Opções", "Atraso") {
            listOf(MenuRow("Atraso", R.drawable.player_text_size, list = PanelSection("delay", "Atraso da legenda", stepper = stepper)))
        }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(controls.button("+").requestFocus())
        repeat(2) {
            controls.key(KeyEvent.KEYCODE_DPAD_LEFT)
            assertSame(controls.button("−"), controls.panel.findFocus())
        }
    }

    @Test fun theDpadReachesEveryRowOfOpcoesAndStaysInThePanel() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        controls.openMenu("Opções") {
            optionRows(speed = speedSection(1f) {}, picture = PanelSection("picture", "Imagem"), float = {}, settings = {})
        }
        shadowOf(Looper.getMainLooper()).idle()
        val reached = mutableListOf<Any?>()
        var at: View = controls.panel.findFocus()
        while (true) {
            reached += at.tag
            at = at.focusSearch(View.FOCUS_DOWN)?.takeIf { it !== at && it.tag !in reached } ?: break
        }
        assertEquals(listOf("menu:Velocidade", "menu:Imagem", "menu:Janela flutuante", "menu:Você › Reprodução"), reached)
        val first = controls.row("Velocidade")
        assertSame(first, first.focusSearch(View.FOCUS_LEFT) ?: first)
        assertTrue(generateSequence(first.focusSearch(View.FOCUS_UP)?.parent) { it.parent }.any { it === controls.panel })
    }

    private fun PlayerControls.described(label: String) = allViews.filterIsInstance<Button>().single { it.contentDescription == label }

    /** The bar's panels as ViewingActivity adds them, in [PlayerOptions.bar]'s order: no Velocidade, which is in Opções. */
    private fun PlayerControls.panels(television: Boolean) {
        // The phone has mute and the level at the left (#3649).
        if (television) action("Volume", R.drawable.player_volume) {}
        attachQuality {}
        showQuality("1080p")
        action("Voz", R.drawable.player_speech) {}
        action("Legenda", R.drawable.player_tracks) {}
        action("Opções", R.drawable.player_options) {}
    }

    @Test fun onTvTheBarHasTheTransportAtTheLeftTheTitleInTheMiddleAndThePanelsAtTheRight() {
        val controls = controls(true)
        controls.panels(true)
        controls.describe(FilmFacts("Maré Baixa"), "T1E2 · A Ponte")
        controls.update(0, 60000, playing = true, active = true)
        val bar = (0 until controls.actions.childCount).map { controls.actions.getChildAt(it) }
        assertEquals(listOf("Voltar 10 segundos", "Pausar", "Avançar 10 segundos", null, "Volume", "Qualidade: 1080p", "Voz", "Legenda", "Opções"),
            bar.map { (it as? Button)?.contentDescription?.toString() })
        assertEquals("Maré Baixa · T1E2 · A Ponte", (bar[3] as TextView).text.toString())
        // Detalhes is the ⓘ beside Voltar, at the top.
        assertNotSame(controls.actions, controls.described("Detalhes").parent)
        assertTrue(controls.described("Voltar").isShown)
        val density = controls.resources.displayMetrics.density
        assertTrue(bar.filterIsInstance<Button>().all { it.layoutParams.width >= 44 * density && it.layoutParams.height >= 44 * density })
    }

    @Test fun onThePhoneTheTransportStaysInTheMiddleOfThePicture() {
        val controls = controls(false)
        controls.panels(false)
        controls.describe(FilmFacts("Maré Baixa"), null)
        controls.update(0, 60000, playing = true, active = true)
        val bar = (0 until controls.actions.childCount).map { controls.actions.getChildAt(it) }
        assertEquals(listOf(null, "Qualidade: 1080p", "Voz", "Legenda", "Opções"), bar.map { (it as? Button)?.contentDescription?.toString() })
        assertEquals("Maré Baixa", (bar[0] as TextView).text.toString())
        assertNotSame(controls.actions, controls.toggle.parent)
        assertTrue(controls.described("Detalhes").isShown)
    }

    @Test fun backOnThePhoneLeavesOnceThePanelIsClosed() {
        val controls = controls(false)
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel("Voz", { listOf(PanelSection("audio", "Voz", note = "O vídeo ainda está abrindo.")) })
        assertTrue(controls.back())
        assertFalse(controls.back())
    }

    @Test fun detalhesTellsTheFilmAndWhatIsPlayingAndBackClosesIt() {
        val controls = controls(true)
        controls.describe(mare, null)
        controls.update(5000, 60000, playing = true, active = true)
        controls.onDetails = {
            controls.openPanel("Detalhes", { 
                detailsPanel(mare, null) { NowPlaying(SourceDetail(1, 1080, "Mare.2015.1080p.WEB", "H.264", addons = listOf("torrentio")),
                    Listener(emptyList())) } })
        }
        controls.described("Detalhes").performClick()
        val shown = controls.texts().map { it.replace("\u200B", "") }
        assertTrue(shown.containsAll(listOf("Maré Baixa", "2015 · 1h38 · Drama · Romance", "14", "Nota prevista: 4 de 5 estrelas",
            "Uma cidade espera a maré voltar.", "Direção", "Helena Prado", "Elenco", "Ana Luz, Rui Mar, Bia Sol, Teo Lua",
            "Em reprodução", "1080p", "Dados técnicos")))
        assertFalse(shown.contains("Mare.2015.1080p.WEB"))
        // OK on the TV opens the page, and Back returns to its line, then closes the panel.
        val line = controls.allViews.filterIsInstance<Button>().single { it.text.toString() == "Dados técnicos" }
        assertTrue(line.requestFocus())
        line.performClick()
        assertTrue(controls.texts().map { it.replace("\u200B", "") }.containsAll(listOf("Fonte", "Fonte 1", "Arquivo",
            "Mare.2015.1080p.WEB", "Add-ons", "Torrentio", "Vídeo", "H.264", "Legenda", "Sem legendas")))
        assertTrue(controls.back())
        assertEquals("Dados técnicos", (controls.findFocus() as Button).text.toString())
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

    /** Lays the controls out over a landscape phone whose camera takes [camera] px at the left. */
    private fun PlayerControls.camera(camera: Int) {
        // The window's own insets, with no camera, arrive first.
        shadowOf(Looper.getMainLooper()).idle()
        ViewCompat.dispatchApplyWindowInsets(this, WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(camera, 0, 0, 0)).build())
        measure(View.MeasureSpec.makeMeasureSpec(800, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY))
        layout(0, 0, 800, 360)
    }

    private fun PlayerControls.at(view: View) = Rect(0, 0, view.width, view.height).also { offsetDescendantRectToMyCoords(view, it) }

    @Test @Config(qualifiers = "w800dp-h360dp-land-mdpi") @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun theDimmingReachesTheEdgesBesideTheCameraAndTheControlsClearIt() {
        val controls = controls(false)
        controls.panels(false)
        controls.update(0, 60000, playing = true, active = true)
        controls.camera(80)
        val bitmap = Bitmap.createBitmap(800, 360, Bitmap.Config.ARGB_8888)
        controls.draw(Canvas(bitmap))
        // Beside the camera each row is as dark as at the other edge, the bands' gradients too.
        for (y in listOf(2, 30, 180, 330, 357)) {
            val dark = Color.alpha(bitmap.getPixel(799, y))
            assertTrue("row $y: $dark", dark > 0)
            for (x in listOf(0, 40, 79)) assertEquals("$x,$y", dark.toFloat(), Color.alpha(bitmap.getPixel(x, y)).toFloat(), 3f)
        }
        val buttons = controls.allViews.filterIsInstance<Button>().filter { it.isShown }.toList()
        assertTrue(buttons.size >= 8)
        for (view in buttons + controls.allViews.filterIsInstance<SeekBar>())
            assertTrue("${view.contentDescription} ${controls.at(view)}", controls.at(view).left >= 80)
        // Play is at the centre of the frame, not of what the camera leaves.
        assertEquals(400f, controls.at(controls.toggle).exactCenterX(), 1f)
        assertEquals(180f, controls.at(controls.toggle).exactCenterY(), 1f)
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
        // The web's words; nothing to choose, not even Desligada.
        assertEquals("Nenhuma legenda disponível nesta fonte.", subtitles.note)
        assertTrue(subtitles.choices.isEmpty())
        assertEquals(listOf("audio", "subtitles"), sections.map { it.key })
        assertEquals(View.GONE, PlayerPanel(activity) {}.visibility)
        media.release()
    }

    private fun PlayerControls.scrub(key: Int) {
        val bar = allViews.filterIsInstance<SeekBar>().single()
        bar.requestFocus()
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) bar.dispatchKeyEvent(KeyEvent(action, key))
    }

    private fun PlayerControls.frame() = allViews.filterIsInstance<ImageView>().single { it.tag == "seek-thumbnail" }

    @Test fun scrubbingShowsTheFrameThereOverItsTimeUntilTheKeysStop() {
        val controls = controls(true)
        controls.update(20_000, 600_000, playing = true, active = true)
        val frame = Bitmap.createBitmap(32, 18, Bitmap.Config.ARGB_8888)
        val asked = mutableListOf<Long>()
        controls.thumbnails = { at, _ -> asked += at; listOf(null, null, frame, null, null) }
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertEquals(listOf(30_000L), asked)
        assertTrue(controls.frame().isShown)
        assertSame(frame, (controls.frame().drawable as android.graphics.drawable.BitmapDrawable).bitmap)
        assertTrue(controls.texts().contains("0:30"))
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1500))
        assertFalse(controls.frame().isShown)
        // Only the bar's own time is left.
        assertEquals(1, controls.texts().count { it == "0:30" })
    }

    @Test fun tvKeepsTheLandingFrameCentredWhenOnlyOneNeighbourIsReady() {
        val controls = controls(true)
        controls.camera(0)
        controls.update(10_000, 600_000, playing = true, active = true)
        val first = Bitmap.createBitmap(32, 18, Bitmap.Config.ARGB_8888)
        val next = Bitmap.createBitmap(32, 18, Bitmap.Config.ARGB_8888)
        controls.thumbnails = { _, _ -> listOf(null, null, first, next, null) }
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        controls.camera(0)
        val images = controls.allViews.filterIsInstance<ImageView>().filter { it.isShown && it.drawable is android.graphics.drawable.BitmapDrawable }
            .filter { (it.drawable as android.graphics.drawable.BitmapDrawable).bitmap in listOf(first, next) }.toList()
        assertEquals(2, images.size)
        val centre = controls.frame()
        assertSame(first, (centre.drawable as android.graphics.drawable.BitmapDrawable).bitmap)
        assertEquals((centre.parent as View).width / 2, (centre.left + centre.right) / 2)
        assertTrue(images.last().left > centre.right)
        assertTrue(images.last().width < centre.width)
    }

    @Test fun withoutAFrameScrubbingShowsOnlyTheTime() {
        val controls = controls(false)
        controls.update(20_000, 600_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        assertFalse(controls.frame().isShown)
        // The centre row steps aside, so the time never covers it.
        assertEquals(0f, (controls.toggle.parent as View).alpha)
        assertTrue(controls.texts().contains("0:10"))
    }

    /** Holds [key] for [ms], as Android repeats it, and lets go. Returns the bar's points on the way. */
    private fun PlayerControls.hold(key: Int, ms: Long): List<Int> {
        val bar = allViews.filterIsInstance<SeekBar>().single()
        bar.requestFocus()
        val clock = shadowOf(Looper.getMainLooper())
        val from = android.os.SystemClock.uptimeMillis()
        val points = mutableListOf<Int>()
        fun send(action: Int, repeat: Int) =
            bar.dispatchKeyEvent(KeyEvent(from, android.os.SystemClock.uptimeMillis(), action, key, repeat))
        send(KeyEvent.ACTION_DOWN, 0)
        points += bar.progress
        clock.idleFor(Duration.ofMillis(500))
        var repeat = 0
        while (android.os.SystemClock.uptimeMillis() - from < ms) {
            send(KeyEvent.ACTION_DOWN, ++repeat)
            points += bar.progress
            clock.idleFor(Duration.ofMillis(50))
        }
        send(KeyEvent.ACTION_UP, 0)
        return points
    }

    @Test fun onTvQuickPressesAreOneJumpDoneWhenTheyStop() {
        val controls = controls(true)
        val jumps = mutableListOf<Int>()
        controls.onSeek = { jumps += it }
        controls.update(60_000, 600_000, playing = true, active = true)
        val clock = shadowOf(Looper.getMainLooper())
        repeat(3) {
            controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
            clock.idleFor(Duration.ofMillis(300))
        }
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        // The film goes on under them, and the bar stays where she is going.
        controls.update(61_000, 600_000, playing = true, active = true)
        assertTrue(controls.texts().containsAll(listOf("1:20", "−8:40")))
        assertEquals(emptyList<Int>(), jumps)
        clock.idleFor(Duration.ofSeconds(1))
        assertEquals(listOf(80_000), jumps)
        controls.update(80_500, 600_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        clock.idleFor(Duration.ofSeconds(1))
        assertEquals(listOf(80_000, 90_500), jumps)
    }

    @Test fun onTvAHeldArrowGoesFasterAndCrossesAFilmInSeconds() {
        val controls = controls(true)
        val jumps = mutableListOf<Int>()
        controls.onSeek = { jumps += it }
        val film = 2 * 60 * 60_000
        controls.update(0, film, playing = true, active = true)
        val short = controls.hold(KeyEvent.KEYCODE_DPAD_RIGHT, 4_000)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        // It stops where she lets go, with one jump for all of it.
        assertEquals(listOf(short.last()), jumps)
        assertTrue("${short.last()}", short.last() in 600_000 until film)
        val steps = short.zipWithNext { a, b -> b - a }
        assertEquals(steps.sorted(), steps)
        assertTrue(steps.last() > steps.first())
        controls.update(0, film, playing = true, active = true)
        assertEquals(film, controls.hold(KeyEvent.KEYCODE_DPAD_RIGHT, 9_000).last())
    }

    @Test fun onTvTheArrowsStopAtTheStartAndAtTheEnd() {
        val controls = controls(true)
        val jumps = mutableListOf<Int>()
        controls.onSeek = { jumps += it }
        val clock = shadowOf(Looper.getMainLooper())
        controls.update(4_000, 60_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        clock.idleFor(Duration.ofSeconds(1))
        controls.update(57_000, 60_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        clock.idleFor(Duration.ofSeconds(1))
        assertEquals(listOf(0, 60_000), jumps)
        // Over, another press forward does not end it twice; back, it goes on from there.
        controls.update(60_000, 60_000, playing = false, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        clock.idleFor(Duration.ofSeconds(2))
        assertEquals(listOf(0, 60_000), jumps)
        controls.scrub(KeyEvent.KEYCODE_DPAD_LEFT)
        clock.idleFor(Duration.ofSeconds(1))
        assertEquals(listOf(0, 60_000, 50_000), jumps)
    }

    @Test fun aTitleThatLeavesTheScreenTakesTheArrowsPointWithIt() {
        val controls = controls(true)
        controls.onSeek = { fail("It moved another title to $it") }
        controls.update(20_000, 600_000, playing = true, active = true)
        controls.scrub(KeyEvent.KEYCODE_DPAD_RIGHT)
        controls.reset()
        controls.update(0, 600_000, playing = true, active = true)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        assertTrue(controls.texts().contains("0:00"))
    }

    @Test fun onTvPlayTakesTheFocusWheneverTheControlsAppearAndNeverVoltar() {
        val controls = controls(true)
        controls.described("Voltar").requestFocus()
        controls.update(0, 60000, playing = true, active = true)
        assertTrue(controls.toggle.hasFocus())
        controls.hide()
        controls.show()
        assertTrue(controls.toggle.hasFocus())
        // Input while they show keeps the button in use.
        controls.described("Detalhes").requestFocus()
        controls.show()
        controls.update(500, 60000, playing = true, active = true)
        assertTrue(controls.described("Detalhes").hasFocus())
        // The next episode opens in the same controls.
        controls.update(0, 0, playing = false, active = false)
        controls.described("Voltar").requestFocus()
        controls.update(0, 60000, playing = true, active = true)
        assertTrue(controls.toggle.hasFocus())
    }

    @Test fun onTvTheControlsLeaveTheFocusWithAChoiceOverThePlayer() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val controls = PlayerControls(activity, true)
        controls.attachTransport(Button(activity), Button(activity), Button(activity))
        val offer = Button(activity).apply { text = "Assistir agora" }
        activity.setContentView(android.widget.FrameLayout(activity).apply {
            addView(controls)
            addView(offer)
        })
        controls.update(0, 60000, playing = true, active = true)
        controls.hide()
        offer.requestFocus()
        controls.show()
        assertTrue(offer.hasFocus())
    }

    @Test fun aTapOutsideThePanelOnlyClosesItEvenOverAButton() {
        val controls = controls(false)
        var left = 0
        val leave = controls.described("Voltar")
        leave.setOnClickListener { left++ }
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel("Voz", { listOf(PanelSection("audio", "Voz", note = "Um")) })
        fun layout() {
            shadowOf(Looper.getMainLooper()).idle()
            controls.measure(View.MeasureSpec.makeMeasureSpec(800, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY))
            controls.layout(0, 0, 800, 400)
        }
        fun tap(x: Float, y: Float) {
            for (action in listOf(android.view.MotionEvent.ACTION_DOWN, android.view.MotionEvent.ACTION_UP))
                controls.dispatchTouchEvent(android.view.MotionEvent.obtain(0, 0, action, x, y, 0))
            shadowOf(Looper.getMainLooper()).idle()
        }
        layout()
        val at = android.graphics.Rect(0, 0, leave.width, leave.height)
        controls.offsetDescendantRectToMyCoords(leave, at)
        assertTrue("$at ${controls.panel.left}", at.width() > 0 && at.exactCenterX() < controls.panel.left)
        tap(controls.panel.left + 20f, 300f)
        assertTrue(controls.panel.isOpen)
        tap(at.exactCenterX(), at.exactCenterY())
        assertFalse(controls.panel.isOpen)
        assertTrue(controls.shown)
        assertEquals(0, left)
        // Closed, the same tap reaches the button.
        tap(at.exactCenterX(), at.exactCenterY())
        assertEquals(1, left)
        // It closes while the player has no title to show, too.
        controls.openPanel("Episódios", { listOf(PanelSection("episodes", "Episódios", note = "Um")) })
        controls.update(0, 0, playing = false, active = false)
        layout()
        tap(20f, 200f)
        assertFalse(controls.panel.isOpen)
    }

    @Test fun theStepperKeepsItsValueClearOfTheArrows() {
        val controls = controls(true)
        controls.update(0, 60000, playing = true, active = true)
        controls.openPanel("Episódios", { listOf(PanelSection("season", "Temporada",
            stepper = PanelStepper("Temporada 2", "‹", "›", {}, {}))) })
        val value = controls.allViews.filterIsInstance<TextView>().single { it.text.toString() == "Temporada 2" }
        val gap = 12 * controls.resources.displayMetrics.density
        assertTrue(value.paddingLeft >= gap && value.paddingRight >= gap)
    }
}
