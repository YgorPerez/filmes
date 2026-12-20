package cloud.temestudo.finder

import android.app.Application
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
}
