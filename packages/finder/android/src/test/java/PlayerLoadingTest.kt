package cloud.temestudo.finder

import android.app.Application
import android.provider.Settings
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.TextView
import androidx.core.view.allViews
import java.time.Duration
import okhttp3.OkHttpClient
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

    @Test fun disabledAnimationsLeaveOnlyStartupDetailsAndControls() {
        Settings.Global.putFloat(screen.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        screen.search()
        screen.buffer(42)
        assertTrue(shown().contains("42%"))
        assertFalse(shown().contains("Acertar o corte"))
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
    }
}
