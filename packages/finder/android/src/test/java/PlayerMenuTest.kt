package cloud.temestudo.finder

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlayerMenuTest {
    private val source = PanelSection("source", "Fonte", listOf(PanelChoice("Fonte 1", true) {}, PanelChoice("Fonte 2", false) {}))

    @Test fun opcoesListsItsRowsInTheWebOrderWithTheirValues() {
        val rows = optionRows(source = source, sourceValue = "1080p · H.264", speed = speedSection(1.5f) {},
            quality = qualitySection(1080) {}, appearance = appearanceRow(SubtitleAppearance(), false, {}) {},
            float = {}, settings = {})
        assertEquals(listOf("Fonte", "Velocidade", "Qualidade", "Aparência da legenda", "Janela flutuante", "Você › Reprodução"),
            rows.map { it.label })
        assertEquals(listOf("1080p · H.264", "1,5×", "Até 1080p", "Padrão", null, null), rows.map { it.value })
    }

    @Test fun rowsTheViewingCannotOfferAreLeftOut() {
        // A download: no source to switch nor quality to ask for, no floating window on this phone, no account to open.
        val rows = optionRows(speed = speedSection(1f) {})
        assertEquals(listOf("Velocidade"), rows.map { it.label })
        assertEquals(listOf("Normal"), rows.map { it.value })
    }

    @Test fun velocidadeOffersTheWebsSpeedsAndChoosingOneSetsIt() {
        var chosen: Float? = null
        val speed = speedSection(1f) { chosen = it }
        assertEquals(listOf("0,5×", "0,75×", "Normal", "1,25×", "1,5×", "1,75×", "2×"), speed.choices.map { it.label })
        assertEquals("Normal", speed.choices.single { it.selected }.label)
        speed.choices.first { it.label == "1,25×" }.pick()
        assertEquals(1.25f, chosen)
    }

    @Test fun qualidadeOffersTheWebsCapsAndAutoFollowsTheDevice() {
        var chosen: Int? = null
        val quality = qualitySection(0) { chosen = it }
        assertEquals(listOf("Auto", "Até 4K", "Até 1080p", "Até 720p"), quality.choices.map { it.label })
        assertEquals("Auto", quality.choices.single { it.selected }.label)
        quality.choices.last().pick()
        assertEquals(720, chosen)
    }

    @Test fun theFonteRowNamesThePlayingSourceAsTheWebDoes() {
        val details = JSONArray("""[{"next":1,"resolution":2160,"codec":"HEVC","hdr":["DV","HDR10"]},{"next":2,"resolution":1080,"codec":"H.264"},{"next":3}]""")
        assertEquals("4K · HEVC · DV", sourceSummary(details, 1))
        assertEquals("1080p · H.264", sourceSummary(details, 2))
        assertEquals("Fonte 3", sourceSummary(details, 3))
        assertEquals("Fonte 2", sourceSummary(null, 2))
        assertNull(sourceSummary(null, 0))
    }
}
