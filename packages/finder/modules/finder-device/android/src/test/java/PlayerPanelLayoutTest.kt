package cloud.temestudo.finder

import android.app.Application
import android.graphics.Color
import android.view.View.MeasureSpec
import android.widget.TextView
import androidx.core.view.allViews
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The panel drawn at the phone's width, with the fonts measured for real. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w851dp-h393dp-land-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PlayerPanelLayoutTest {
    @Test fun aLongRowNameWrapsBesideItsValueRatherThanLoseWords() {
        // Opções on a phone in landscape: "Aparência da legenda" and its value share 320 dp (#2189).
        val app = RuntimeEnvironment.getApplication()
        val panel = PlayerPanel(app) {}
        panel.openMenu("Opções") { listOf(appearanceRow(SubtitleAppearance(), false, {}) {}) }
        val width = (panelWidthDp(851, false) * app.resources.displayMetrics.density).toInt()
        panel.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(2000, MeasureSpec.AT_MOST))
        panel.layout(0, 0, width, panel.measuredHeight)
        val shown = panel.allViews.filterIsInstance<TextView>().filter { it.layout != null }
            .associate { it.text.toString() to (0 until it.layout.lineCount).sumOf { line -> it.layout.getEllipsisCount(line) } }
        assertEquals(0, shown.getValue("Aparência da legenda"))
        assertEquals(0, shown.getValue("Padrão"))
    }

    @Test fun anUnsureRowIsGreyAndCanBePicked() {
        val panel = PlayerPanel(RuntimeEnvironment.getApplication()) {}
        var picked = false
        panel.open("Voz", { listOf(PanelSection("audio", "Voz", listOf(PanelChoice("Alemão", true) {},
            PanelChoice("Inglês", false) {}, PanelChoice("Japonês", false, unsure = true) { picked = true }))) })
        fun row(name: String) = panel.allViews.filterIsInstance<TextView>().single { it.text.toString() == name }
        assertTrue(Color.alpha(row("Japonês").currentTextColor) < Color.alpha(row("Inglês").currentTextColor))
        assertEquals("Japonês, procurar uma fonte", row("Japonês").contentDescription)
        row("Japonês").performClick()
        assertTrue(picked)
    }

    @Test fun theCheckedRowKeepsItsNoteUnderItsName() {
        val app = RuntimeEnvironment.getApplication()
        val panel = PlayerPanel(app) {}
        panel.open("Voz", { listOf(PanelSection("audio", "", listOf(PanelChoice("Alemão", true, "comentário") {}))) })
        panel.measure(MeasureSpec.makeMeasureSpec(960, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(2000, MeasureSpec.AT_MOST))
        panel.layout(0, 0, 960, panel.measuredHeight)
        val row = panel.allViews.filterIsInstance<TextView>().first { it.text.endsWith("comentário") }
        val name = row.layout.getPrimaryHorizontal(row.text.indexOf("Alemão"))
        assertEquals(name, row.layout.getPrimaryHorizontal(row.text.indexOf("comentário")), 1f)
    }
}
