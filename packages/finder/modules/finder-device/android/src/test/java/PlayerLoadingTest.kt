package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Looper
import android.provider.Settings
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.allViews
import java.io.File
import java.time.Duration
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PlayerLoadingTest {
    private val screen by lazy { PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient()) }
    private fun shown() = screen.allViews.filterIsInstance<TextView>()
        .filter { it.visibility == View.VISIBLE }.joinToString(" ") { it.text }

    private val bar get() = screen.allViews.filterIsInstance<ProgressBar>().single()
    private fun idle(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun layOut(width: Int, height: Int) {
        screen.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        screen.layout(0, 0, width, height)
    }

    @Test
    @Config(sdk = [25, 35])
    fun theScreenSaysTheTitleAndOneShortLineInTheSitesWords() {
        val lines = golden.getJSONObject("loadingLines")
        screen.describe("T2E1 · Inverno", null)
        screen.search()
        assertEquals("T2E1 · Inverno ${lines.getString("searching")}", shown().trim())
        screen.connect()
        assertEquals("T2E1 · Inverno ${lines.getString("connecting")}", shown().trim())
        screen.buffer()
        assertEquals("T2E1 · Inverno ${lines.getString("preparing")}", shown().trim())
        screen.done()
        assertEquals(View.GONE, screen.visibility)
    }

    @Test fun aNoteTakesThePlaceOfTheStepAndGoesWithIt() {
        screen.search("Tentando fonte compatível · tentativa 2")
        assertEquals("Tentando fonte compatível · tentativa 2", shown().trim())
        screen.note("Tentando fonte compatível · tentativa 3")
        assertEquals("Tentando fonte compatível · tentativa 3", shown().trim())
        screen.connect()
        assertEquals("Conectando", shown().trim())
    }

    @Test fun theBarFollowsTheWaitAndNeverGoesBack() {
        screen.search()
        val seen = mutableListOf(bar.progress)
        fun look() { screen.estimate(); seen += bar.progress }
        repeat(20) { idle(500); look() }
        screen.connect(); look()
        idle(500); look()
        screen.buffer(); look()
        idle(60_000); look()
        assertEquals(seen.sorted(), seen)
        assertTrue(seen.toString(), seen.last() in 90..99)
        screen.done()
        screen.search()
        assertTrue(bar.progress < 10)
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun largerTextKeepsTheTitleAndTheLineReadableOnANarrowPhone() {
        RuntimeEnvironment.setFontScale(1.5f)
        screen.describe("A incrível viagem de Vila Serena · T2E1", null)
        screen.search()
        screen.connect()
        screen.buffer()
        idle(5000)
        layOut(360, 760)
        for (line in screen.allViews.filterIsInstance<TextView>().filter { it.visibility == View.VISIBLE && it.text.isNotEmpty() }) {
            val layout = line.layout
            assertEquals(line.text.toString(), line.text.length, layout.getLineEnd(layout.lineCount - 1))
            assertEquals(line.text.toString(), 0, (0 until layout.lineCount).sumOf { layout.getEllipsisCount(it) })
        }
    }

    private val idleRules by lazy { golden.getJSONObject("idle") }
    private fun word(of: String, input: String) = idleRules.getJSONObject("words").getJSONObject(of).getString(input)

    @Test fun theGameWaitsAndSaysItIsThereAfterFiveSeconds() {
        val hint = word("hint", "touch")
        screen.search()
        idle(idleRules.getLong("hintAfterMs") - 100)
        assertEquals("Procurando fonte", shown().trim())
        // The next step does not start the wait over.
        screen.connect()
        idle(100)
        assertTrue(shown(), shown().contains(hint))
        okTap()
        assertFalse(shown(), shown().contains(hint))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
        // The next opening starts calm again.
        screen.done()
        screen.search()
        assertEquals("Procurando fonte", shown().trim())
        idle(5000)
        assertTrue(shown(), shown().contains(hint))
        screen.message("Falha na conexão")
        assertEquals("Falha na conexão", shown().trim())
    }

    @Test fun aGameStartedBeforeTheHintNeverShowsIt() {
        screen.search()
        okTap()
        idle(6000)
        assertFalse(shown(), shown().contains(word("hint", "touch")))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
    }

    @Test fun firstTapStartsTheGameAndTheNextOneIsAnAttempt() {
        screen.search()
        layOut(760, 360)
        fun touch(action: Int) = screen.dispatchTouchEvent(
            MotionEvent.obtain(0, 0, action, 380f, 180f, 0))
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
        assertFalse(shown(), shown().contains("Sequência"))
        touch(MotionEvent.ACTION_UP)
        idle(750)
        screen.buffer()
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains("Acertou! · Sequência 1"))
        screen.done()
        assertTrue(touch(MotionEvent.ACTION_UP))
        assertFalse(touch(MotionEvent.ACTION_DOWN))
    }

    @Test fun aTapOnCancelarIsNotTheGames() {
        var cancelled = 0
        Robolectric.buildActivity(Activity::class.java).setup().get().setContentView(screen)
        screen.search()
        screen.action.text = "Cancelar"
        screen.action.visibility = View.VISIBLE
        screen.action.setOnClickListener { cancelled++ }
        layOut(760, 360)
        val at = android.graphics.Rect(0, 0, screen.action.width, screen.action.height)
        screen.offsetDescendantRectToMyCoords(screen.action, at)
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP))
            screen.dispatchTouchEvent(MotionEvent.obtain(0, 0, action, at.exactCenterX(), at.exactCenterY(), 0))
        idle(0)
        assertEquals(1, cancelled)
        assertFalse(shown(), shown().contains("Acertar o corte"))
    }

    @Test fun remoteOkStartsThenScoresOnceAndItsReleaseNeverReachesTheNewVideo() {
        screen.connect()
        fun ok(action: Int, repeat: Int = 0) = screen.startupKey(
            KeyEvent(0, 0, action, KeyEvent.KEYCODE_DPAD_CENTER, repeat))
        assertTrue(ok(KeyEvent.ACTION_DOWN))
        idle(750)
        assertTrue(ok(KeyEvent.ACTION_DOWN, 1))
        assertFalse(shown(), shown().contains("Sequência"))
        assertTrue(ok(KeyEvent.ACTION_UP))
        assertTrue(ok(KeyEvent.ACTION_DOWN))
        assertTrue(shown().contains("Acertou"))
        screen.done()
        assertTrue(ok(KeyEvent.ACTION_DOWN, 1))
        assertTrue(ok(KeyEvent.ACTION_UP))
        assertFalse(ok(KeyEvent.ACTION_DOWN))
    }

    /** packages/finder/cut-game-golden.json, which the web's cut-game.ts writes. */
    private val golden by lazy {
        JSONObject(listOf("../../../cut-game-golden.json", "packages/finder/cut-game-golden.json").map(::File).first { it.exists() }.readText())
    }

    private fun okTap() {
        screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER))
        screen.startupKey(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_CENTER))
    }

    @Test fun theCutGameKeepsTheWebsRulesAndStreak() {
        val rules = golden.getJSONObject("rules")
        assertEquals(rules.getLong("startPeriodMs"), CutRules.START_PERIOD_MS)
        assertEquals(rules.getLong("minPeriodMs"), CutRules.MIN_PERIOD_MS)
        assertEquals(rules.getDouble("speedUp"), CutRules.SPEED_UP, 0.0)
        assertEquals(rules.getDouble("startBand"), CutRules.START_BAND, 0.0)
        assertEquals(rules.getDouble("narrow"), CutRules.NARROW, 0.0)
        assertEquals(rules.getDouble("minBand"), CutRules.MIN_BAND, 0.0)
        screen.connect()
        okTap()
        val taps = golden.getJSONArray("taps")
        for (i in 0 until taps.length()) {
            val tap = taps.getJSONObject(i)
            idle(tap.getLong("waitMs"))
            okTap()
            assertTrue("tap ${i + 1}: ${shown()}", shown().contains(tap.getString("text")))
        }
    }

    @Test fun theRecordStaysOnTheDeviceForTheNextStartup() {
        screen.connect()
        okTap()
        repeat(2) {
            idle(if (it == 0) 750 else 1275)
            okTap()
        }
        assertTrue(shown(), shown().contains("Sequência 2 · Recorde 2"))
        screen.done()
        val next = PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient())
        next.connect()
        repeat(2) { next.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)) }
        val text = next.allViews.filterIsInstance<TextView>().joinToString(" ") { it.text }
        assertTrue(text, text.contains("Errou! · Sequência 0 · Recorde 2"))
    }

    @Test fun failureReturnsOkToTheRecoveryActions() {
        screen.search()
        screen.message("Não foi possível conectar")
        screen.offer("Tentar novamente", "Cancelar")
        assertFalse(shown().contains("Acertar o corte"))
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)))
    }

    @Test fun lookingForAnotherSourceKeepsTheGameOnThePhone() {
        screen.search()
        okTap()
        screen.search("Tentando fonte compatível · tentativa 2")
        screen.offer("Escolher fonte", "Cancelar")
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
    }

    @Test fun aFailedSourceWhileLoadingKeepsTheGameAndItsStreak() {
        screen.search()
        screen.connect("Tentativa 1")
        okTap()
        idle(750)
        okTap()
        assertTrue(shown(), shown().contains("Sequência 1"))
        // The source stops and the same one is tried again, then another.
        screen.connect("Sem progresso. Tentando a mesma fonte novamente.")
        screen.offer("Escolher fonte", "Cancelar")
        assertTrue(shown(), shown().contains("Escolher fonte"))
        assertTrue(shown(), shown().contains("Sequência 1"))
        screen.search("Tentativa 2")
        screen.offer("Escolher fonte", "Cancelar")
        screen.buffer()
        assertTrue(shown(), shown().contains("Sequência 1"))
        screen.done()
        assertFalse(shown().contains("Sequência"))
    }

    /** The loading screen on a TV, with a remote and not a finger: Android gives a button no focus in touch mode. */
    private fun television(): PlayerLoading {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        val activity = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get()
        org.robolectric.Shadows.shadowOf(activity.getSystemService(android.app.UiModeManager::class.java))
            .currentModeType = android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        return PlayerLoading(activity, OkHttpClient()).also(activity::setContentView)
    }

    private fun PlayerLoading.press(code: Int) = startupKey(KeyEvent(KeyEvent.ACTION_DOWN, code))
        .also { startupKey(KeyEvent(KeyEvent.ACTION_UP, code)) }
    private val PlayerLoading.game get() = allViews.filterIsInstance<CutGame>().single()

    @Test fun anArrowGivesOkToAButtonAndTheWayBackReturnsItToTheGame() {
        val tv = television()
        tv.search()
        tv.offer("Escolher fonte", "Cancelar")
        tv.holdFocus()
        assertTrue(tv.game.hasFocus())
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        val played = tv.game.text.toString()
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_DOWN))
        assertTrue(tv.action.hasFocus())
        assertFalse(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_DOWN))
        assertTrue(tv.alternative.hasFocus())
        assertFalse(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        assertEquals(View.VISIBLE, tv.game.visibility)
        assertEquals(played, tv.game.text.toString())
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_UP))
        assertTrue(tv.action.hasFocus())
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_UP))
        assertTrue(tv.game.hasFocus())
        idle(750)
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        assertTrue(tv.game.text.toString(), tv.game.text.contains("Sequência 1"))
    }

    @Test fun theButtonAnArrowChoseKeepsOkThroughTheSteps() {
        val tv = television()
        tv.search()
        tv.offer("Assistir em outro idioma", "Cancelar")
        tv.holdFocus()
        repeat(2) { tv.press(KeyEvent.KEYCODE_DPAD_DOWN) }
        assertTrue(tv.alternative.hasFocus())
        // "Cancelar" moves to the main button, and OK goes with it.
        tv.buffer()
        tv.action.text = "Cancelar"
        tv.action.visibility = View.VISIBLE
        tv.holdFocus()
        assertTrue(tv.action.hasFocus())
        assertFalse(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        // Its words are gone: OK acts on no button she did not choose.
        tv.connect()
        tv.offer("Escolher fonte", "Voltar")
        tv.holdFocus()
        assertTrue(tv.game.hasFocus())
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
    }

    @Test fun aFinalFailureGivesOkToItsButtonsAndTheNextStartupToTheGame() {
        val tv = television()
        tv.search()
        tv.offer("Escolher fonte", "Cancelar")
        tv.holdFocus()
        tv.message("Não foi possível conectar")
        tv.offer("Tentar novamente", "Cancelar")
        tv.holdFocus()
        assertEquals(View.GONE, tv.game.visibility)
        assertTrue(tv.action.hasFocus())
        assertFalse(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
        tv.search()
        tv.holdFocus()
        assertTrue(tv.press(KeyEvent.KEYCODE_DPAD_CENTER))
    }

    @Test
    @Config(qualifiers = "w640dp-h320dp-mdpi")
    fun aTapOnAButtonIsNotACut() {
        // On a window: Android posts a button's click there.
        org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get().setContentView(screen)
        screen.search()
        screen.offer("Escolher fonte", "Cancelar")
        val before = shown()
        val pressed = mutableListOf<String>()
        for (button in listOf(screen.action, screen.alternative)) {
            button.setOnClickListener { pressed += button.text.toString() }
            // The window lays it out again under its own bars.
            place(640, 320)
            val (x, y) = centre(button)
            for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP))
                assertTrue(screen.dispatchTouchEvent(MotionEvent.obtain(0, 0, action, x, y, 0)))
            org.robolectric.shadows.ShadowLooper.idleMainLooper()
        }
        assertEquals(listOf("Escolher fonte", "Cancelar"), pressed)
        assertEquals(before, shown())
    }

    private fun place(width: Int, height: Int, view: PlayerLoading = screen) {
        view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        view.layout(0, 0, width, height)
    }

    private fun bounds(view: View, inside: PlayerLoading = screen): android.graphics.Rect {
        val path = generateSequence(view) { it.parent as? View }.takeWhile { it !== inside }.toList()
        val (left, top) = path.sumOf { it.left } to path.sumOf { it.top }
        return android.graphics.Rect(left, top, left + view.width, top + view.height)
    }
    private fun centre(view: View) = bounds(view).let { it.exactCenterX() to it.exactCenterY() }

    /** Every line and both buttons whole, inside the screen, one after the other. */
    private fun fits(width: Int, height: Int, view: PlayerLoading = screen) {
        // Two rows of title on a phone, lying down too.
        view.describe("A incrível viagem de Vila Serena até a Maré Baixa · T2E1", null)
        view.search()
        view.buffer("Procurando em 6 fontes em alemão ao mesmo tempo")
        view.offer("Assistir em outro idioma", "Cancelar")
        place(width, height, view)
        var above = 0
        for (line in view.allViews.filterIsInstance<TextView>().filter { it.visibility == View.VISIBLE }) {
            val at = bounds(line, view)
            val name = "${line.text} $at"
            assertTrue(name, at.left >= 0 && at.right <= width && at.bottom <= height)
            if (line === view.alternative && at.left > bounds(view.action, view).right) assertEquals(name, bounds(view.action, view).top, at.top)
            else assertTrue(name, at.top >= above)
            above = at.bottom
            if (line === view.action || line === view.alternative) assertEquals(name, view.dp(48), at.height())
            else assertTrue(name, at.height() >= line.layout.height + line.paddingTop + line.paddingBottom)
        }
    }

    @Test
    @Config(qualifiers = "w320dp-h568dp-mdpi")
    fun theGameAndTheButtonsFitASmallPhone() = fits(320, 568)

    @Test
    @Config(qualifiers = "w568dp-h320dp-mdpi")
    fun theGameAndTheButtonsFitASmallPhoneLyingDown() = fits(568, 320)

    @Test
    @Config(qualifiers = "w960dp-h540dp-mdpi")
    fun theGameAndTheButtonsFitTheTv() = fits(960, 540, television())

    @Test fun disabledAnimationsLeaveNeitherTheGameNorItsHint() {
        Settings.Global.putFloat(screen.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        screen.search()
        screen.buffer()
        idle(6000)
        assertEquals("Preparando vídeo", shown().trim())
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
        assertEquals("Preparando vídeo", shown().trim())
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun theLinesStayPutFromTheCalmScreenThroughTheGame() {
        fun places(): List<Int> {
            layOut(360, 760)
            val lines = screen.allViews.filterIsInstance<TextView>().filter { it.visibility != View.GONE }.toList()
            return lines.map { it.top } + (lines.first().parent as View).top
        }
        screen.describe("Maré Baixa", null)
        screen.search()
        val start = places()
        screen.connect()
        assertEquals(start, places())
        idle(5000)
        assertTrue(shown(), shown().contains("Toque para jogar"))
        assertEquals(start, places())
        repeat(2) {
            okTap()
            assertEquals(start, places())
        }
        // A line that needs two rows has them from the start.
        screen.search("Procurando em 6 fontes em alemão ao mesmo tempo · 2 descartadas")
        assertEquals(start, places())
        screen.buffer()
        assertEquals(start, places())
        screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT))
        assertTrue(shown().contains("Sequência"))
        assertEquals(start, places())
    }

    /** The whole player on a TV, while the server looks for a source. */
    private fun onTheTv(run: SubtitlePlaceTest.Screen.(key: (Int) -> Unit) -> Unit) {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val intent = Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena","household":"home",
            "attendees":["bruno"],"episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}""")
        val controller = Robolectric.buildActivity(SubtitlePlaceTest.Screen::class.java, intent).setup()
        try {
            val screen = controller.get()
            screen.run { key ->
                for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) screen.dispatchKeyEvent(KeyEvent(action, key))
                idle(0)
            }
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private fun texts(screen: Activity) = screen.window.decorView.allViews.filterIsInstance<PlayerLoading>().single()
        .allViews.filterIsInstance<TextView>().filter { it.isShown && it.text.isNotEmpty() }.map { it.text.toString() }.toList()

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvOkStartsTheGameAndVoltarLeaves() = onTheTv { key ->
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", "Cancelar"), texts(this))
        idle(5000)
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", word("hint", "tv"), "Cancelar"), texts(this))
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(texts(this).toString(), word("prompt", "tv") in texts(this))
        assertFalse(isFinishing)
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(texts(this).toString(), texts(this).any { "Sequência" in it })
        key(KeyEvent.KEYCODE_BACK)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvVoltarLeavesTheCalmScreen() = onTheTv { key ->
        key(KeyEvent.KEYCODE_BACK)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvOkIsCancelarsOnceItHasTheFocus() = onTheTv { key ->
        idle(5000)
        key(KeyEvent.KEYCODE_DPAD_DOWN)
        // A hint for an OK that would cancel is not shown.
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", "Cancelar"), texts(this))
        key(KeyEvent.KEYCODE_DPAD_UP)
        assertTrue(texts(this).toString(), word("hint", "tv") in texts(this))
        key(KeyEvent.KEYCODE_DPAD_DOWN)
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvAControlFocusedWithoutAnArrowKeepsItsOk() = onTheTv { key ->
        window.decorView.allViews.filterIsInstance<PlayerLoading>().single().action.requestFocus()
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(isFinishing)
    }
}
