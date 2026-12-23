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

    @Test fun navigatingHandsOkBackToTheControlsUntilTheNextStartup() {
        screen.search()
        val ok = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_UP)))
        screen.buffer(20)
        assertFalse(screen.startupKey(ok))
        assertFalse(shown().contains("Acertar o corte"))
        screen.cancel()
        assertEquals(View.GONE, screen.visibility)
        assertFalse(screen.startupKey(ok))
        screen.connect()
        assertTrue(screen.startupKey(ok))
    }

    @Test fun theRemoteStandsOnTheGameUntilAnArrowGivesOkBack() {
        // A remote, not a finger: Android gives a button no focus in touch mode.
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        val activity = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get()
        org.robolectric.Shadows.shadowOf(activity.getSystemService(android.app.UiModeManager::class.java))
            .currentModeType = android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        val tv = PlayerLoading(activity, OkHttpClient())
        activity.setContentView(tv)
        tv.search()
        tv.action.visibility = View.VISIBLE
        tv.holdFocus()
        assertFalse(tv.action.hasFocus())
        assertTrue(tv.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
        // A new step keeps the game.
        tv.buffer(20)
        tv.action.visibility = View.VISIBLE
        tv.holdFocus()
        assertFalse(tv.action.hasFocus())
        assertTrue(tv.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)))
        assertTrue(tv.action.hasFocus())
    }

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
        assertFalse(shown().contains("Sequência"))
        assertEquals(wrapped, places())
    }
}
