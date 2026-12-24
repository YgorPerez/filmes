package cloud.temestudo.finder

import android.app.Application
import android.provider.Settings
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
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
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowSystemClock

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PlayerLoadingTest {
    private val screen by lazy { PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient()) }
    private fun shown() = screen.allViews.filterIsInstance<TextView>()
        .filter { it.visibility == View.VISIBLE }.joinToString(" ") { it.text }

    @Test fun firstBufferReportsMeasuredProgressWhileTimeIsUnknown() {
        screen.search()
        screen.connect()
        screen.buffer(42)
        assertTrue(shown(), shown().contains("Calculando tempo restante"))
        assertTrue(shown(), shown().contains("42%"))
        assertTrue(shown(), shown().contains("Etapa 3 de 3"))
        screen.done()
        assertEquals(View.GONE, screen.visibility)
    }

    @Test fun connectingWithAnExistingSourceSkipsSearch() {
        screen.connect()
        assertTrue(shown(), shown().contains("Etapa 1 de 2 · Conectando"))
        screen.buffer(60)
        assertTrue(shown(), shown().contains("Etapa 2 de 2"))
    }

    @Test fun aCompletedBufferInformsTheNextEstimateUntilItRunsOver() {
        screen.connect()
        screen.buffer(20)
        ShadowSystemClock.advanceBy(Duration.ofSeconds(4))
        screen.done()
        screen.connect()
        screen.buffer(25)
        assertTrue(shown(), shown().contains("Tempo restante ≈ 4 s"))
        ShadowSystemClock.advanceBy(Duration.ofSeconds(5))
        screen.estimate()
        assertTrue(shown(), shown().contains("Calculando tempo restante"))
        screen.message("Falha na conexão")
        assertFalse(shown().contains("tempo restante"))
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun largerTextKeepsTheTitleStepAndEstimateReadableOnANarrowPhone() {
        RuntimeEnvironment.setFontScale(1.5f)
        screen.describe("A incrível viagem de Vila Serena · T2E1", null)
        screen.search()
        screen.connect()
        screen.buffer(42)
        screen.measure(View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(760, View.MeasureSpec.EXACTLY))
        screen.layout(0, 0, 360, 760)
        for (line in screen.allViews.filterIsInstance<TextView>().filter { it.visibility == View.VISIBLE }) {
            val layout = line.layout
            assertEquals(line.text.toString(), line.text.length, layout.getLineEnd(layout.lineCount - 1))
            assertEquals(line.text.toString(), 0, (0 until layout.lineCount).sumOf { layout.getEllipsisCount(it) })
        }
    }

    @Test fun firstTapScoresAndTheNextCutCanHitWhileBuffering() {
        screen.search()
        screen.measure(View.MeasureSpec.makeMeasureSpec(760, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY))
        screen.layout(0, 0, 760, 360)
        fun touch(action: Int) = screen.dispatchTouchEvent(
            MotionEvent.obtain(0, 0, action, 380f, 180f, 0))
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains("Errou"))
        touch(MotionEvent.ACTION_UP)
        ShadowSystemClock.advanceBy(Duration.ofMillis(750))
        screen.buffer(42)
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains("Acertou"))
        assertTrue(shown().contains("42%"))
        screen.done()
        assertTrue(touch(MotionEvent.ACTION_UP))
        assertFalse(touch(MotionEvent.ACTION_DOWN))
    }

    @Test fun remoteOkScoresOnceAndItsReleaseNeverReachesTheNewVideo() {
        screen.connect()
        fun ok(action: Int, repeat: Int = 0) = screen.startupKey(
            KeyEvent(0, 0, action, KeyEvent.KEYCODE_DPAD_CENTER, repeat))
        assertTrue(ok(KeyEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains("Errou"))
        ShadowSystemClock.advanceBy(Duration.ofMillis(750))
        assertTrue(ok(KeyEvent.ACTION_DOWN, 1))
        assertTrue(shown().contains("Errou"))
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
        val taps = golden.getJSONArray("taps")
        for (i in 0 until taps.length()) {
            val tap = taps.getJSONObject(i)
            ShadowSystemClock.advanceBy(Duration.ofMillis(tap.getLong("waitMs")))
            okTap()
            assertTrue("tap ${i + 1}: ${shown()}", shown().contains(tap.getString("text")))
        }
    }

    @Test fun theRecordStaysOnTheDeviceForTheNextStartup() {
        screen.connect()
        repeat(2) {
            ShadowSystemClock.advanceBy(Duration.ofMillis(if (it == 0) 750 else 1275))
            okTap()
        }
        assertTrue(shown(), shown().contains("Sequência 2 · Recorde 2"))
        screen.done()
        val next = PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient())
        next.connect()
        next.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER))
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

    @Test fun aFailedSourceWhileLoadingKeepsTheGameAndItsStreak() {
        screen.search()
        screen.connect("Tentativa 1")
        ShadowSystemClock.advanceBy(Duration.ofMillis(750))
        okTap()
        assertTrue(shown(), shown().contains("Sequência 1"))
        // The source stops and the same one is tried again, then another.
        screen.connect("Sem progresso. Tentando a mesma fonte novamente.")
        screen.offer("Escolher fonte", "Cancelar")
        assertTrue(shown(), shown().contains("Escolher fonte"))
        assertTrue(shown(), shown().contains("Sequência 1"))
        screen.search("Tentativa 2")
        screen.offer("Escolher fonte", "Cancelar")
        screen.buffer(10)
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
        ShadowSystemClock.advanceBy(Duration.ofMillis(750))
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
        tv.buffer(20)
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
        view.buffer(42, "Procurando em 6 fontes em alemão ao mesmo tempo")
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

    @Test fun disabledAnimationsLeaveOnlyStartupDetailsAndControls() {
        Settings.Global.putFloat(screen.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        screen.search()
        screen.buffer(42)
        assertTrue(shown().contains("42%"))
        assertFalse(shown().contains("Acertar o corte"))
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun theLinesStayPutWhileTheGameIsPlayed() {
        fun places(): List<Int> {
            screen.measure(View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(760, View.MeasureSpec.EXACTLY))
            screen.layout(0, 0, 360, 760)
            val lines = screen.allViews.filterIsInstance<TextView>().filter { it.visibility != View.GONE }.toList()
            return lines.map { it.top } + (lines.first().parent as View).top
        }
        // A first play leaves the times the estimate needs.
        screen.connect()
        screen.buffer(5)
        ShadowSystemClock.advanceBy(Duration.ofSeconds(12))
        screen.done()
        screen.describe("Maré Baixa", null)
        screen.search()
        val start = places()
        screen.connect()
        assertEquals(start, places())
        screen.buffer(5)
        assertTrue(shown(), shown().contains("Tempo restante ≈ 12 s"))
        assertEquals(start, places())
        okTap()
        assertEquals(start, places())
        screen.buffer(42, "Tentando outra fonte, tentativa 2")
        assertEquals(start, places())
        screen.buffer(50)
        assertEquals(start, places())
        ShadowSystemClock.advanceBy(Duration.ofSeconds(13))
        screen.estimate()
        assertEquals(start, places())
        // A note that needs two rows keeps them once it goes.
        screen.buffer(50, "Procurando em 6 fontes em alemão ao mesmo tempo · 2 descartadas")
        val wrapped = places()
        screen.buffer(60)
        assertEquals(wrapped, places())
        screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT))
        assertTrue(shown().contains("Sequência"))
        assertEquals(wrapped, places())
    }
}
