package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import org.json.JSONArray
import org.json.JSONObject
import androidx.core.view.allViews
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlayerMenuTest {
    /** packages/finder/player-options-golden.json, which the web's player-options.ts writes. */
    private val golden by lazy {
        JSONObject(listOf("../../../player-options-golden.json", "packages/finder/player-options-golden.json").map(::File).first { it.exists() }.readText())
    }

    @Test fun pictureSurvivesSourceChangesAndIsLocalToTheTitle() {
        val context = org.robolectric.RuntimeEnvironment.getApplication()
        val view = titleView(context, null)
        val picture = Picture(context, "series")
        picture.applyTo(view)
        assertEquals("Ajustar", picture.section(view).chosen())
        for (name in listOf("Preencher", "Esticar", "Ajustar")) {
            picture.section(view).choices.single { it.label == name }.pick()
            val next = titleView(context, null)
            Picture(context, "series").applyTo(next)
            assertEquals(name, picture.section(next).chosen())
            Picture(context, "other").applyTo(next)
            assertEquals("Ajustar", Picture(context, "other").section(next).chosen())
        }
    }

    @Test fun opcoesAndTheBarFollowTheOrderAndLabelsTheWebShares() {
        val rows = golden.getJSONArray("rows")
        assertEquals((0 until rows.length()).map { rows.getJSONObject(it).let { row -> row.getString("key") to row.getString("label") } },
            PlayerOptions.rows)
        val bar = golden.getJSONArray("bar")
        assertEquals((0 until bar.length()).map(bar::getString), PlayerOptions.bar)
        assertFalse("Velocidade" in PlayerOptions.bar)
    }

    @Test fun opcoesListsItsRowsInTheWebOrderWithTheirValues() {
        val rows = optionRows(speed = speedSection(1.5f) {},
            float = {}, settings = {}, download = MenuRow("Baixar", R.drawable.player_download, "Na fila"))
        assertEquals(listOf("Velocidade", "Baixar", "Janela flutuante", "Você › Reprodução"), rows.map { it.label })
        assertEquals(listOf("1,5×", "Na fila", null, null), rows.map { it.value })
    }

    @Test fun aTvOffersConectarCelularAndListsThePhonesItRemembers() {
        var removed = ""
        val phones = listOf(Remote("p1", "Celular da Iara", true), Remote("p2", "Celular do Teo", false))
        val remote = remoteRow(phones) { removed = it }
        val rows = optionRows(speed = speedSection(1f) {}, settings = {}, connect = {}, remote = remote)
        assertEquals(listOf("Velocidade", "Conectar celular", "Controles conectados", "Você › Reprodução"), rows.map { it.label })
        assertEquals("1 conectado", remote.value)
        assertEquals("Controles conectados", remote.lists.single().title)
        assertEquals(listOf("Remover Celular da Iara · conectado", "Remover Celular do Teo"), remote.lists.single().choices.map { it.label })
        remote.lists.single().choices.last().pick()
        assertEquals("p2", removed)
        val none = remoteRow(emptyList()) {}
        assertEquals("Nenhum", none.value)
        assertEquals("Nenhum celular. Use Conectar celular para ligar um a esta TV.", none.lists.single().note)
        assertEquals("2 conectados", remoteRow(phones.map { it.copy(connected = true) }) {}.value)
    }

    @Test fun aPhoneWithATvOpenOffersVerNaTvAfterWhatActsHere() {
        val rows = optionRows(speed = speedSection(1f) {}, float = {}, settings = {}, tv = {})
        assertEquals(listOf("Velocidade", "Janela flutuante", "Ver na TV", "Você › Reprodução"), rows.map { it.label })
    }

    @Test fun aPhoneOfASiteThatCastsOffersTransmitirBeforeTheTvs() {
        val rows = optionRows(speed = speedSection(1f) {}, float = {}, settings = {}, cast = {}, guide = {})
        assertEquals(listOf("Velocidade", "Janela flutuante", "Transmitir", "Finder na sua TV", "Você › Reprodução"), rows.map { it.label })
    }

    @Test fun aPhoneWithNoTvOpenOffersTheGuideInItsPlace() {
        val rows = optionRows(speed = speedSection(1f) {}, float = {}, settings = {}, guide = {})
        assertEquals(listOf("Velocidade", "Janela flutuante", "Finder na sua TV", "Você › Reprodução"), rows.map { it.label })
    }

    @Test fun aSourceWithNoTrackMedia3CanListStillShowsItsAudio() {
        val audio = audioSection({ emptyList() }) { _, _ -> }
        assertEquals("Voz", audio.title)
        assertEquals(listOf("Idioma não informado"), audio.choices.map { it.label })
        assertEquals(true, audio.choices.single().selected)
    }

    @Test fun thePhonePanelLeavesTheFilmMoreThanHalfAndTheTvKeepsItsWidth() {
        // A phone in landscape: 851 dp wide, its play button 84 dp in the middle.
        assertEquals(320, panelWidthDp(851, false))
        assertEquals(true, 851 - panelWidthDp(851, false) >= 851 / 2 + 42)
        assertEquals(262, panelWidthDp(640, false))
        assertEquals(true, 640 - panelWidthDp(640, false) >= 640 / 2 + 42)
        assertEquals(420, panelWidthDp(960, true))
    }

    @Test fun onANarrowScreenThePanelNarrowsRatherThanCoverThePlayButton() {
        // A small phone, or one turned upright: the panel never reaches the button.
        for (screen in listOf(600, 480, 411, 360, 320)) {
            assertEquals(true, screen - panelWidthDp(screen, false) >= screen / 2 + 42 + 16)
        }
        assertEquals(182, panelWidthDp(480, false))
        assertEquals(122, panelWidthDp(360, false))
    }

    @Test fun rowsTheViewingCannotOfferAreLeftOut() {
        // A download: no floating window on this phone, no account to open.
        val rows = optionRows(speed = speedSection(1f) {})
        assertEquals(listOf("Velocidade"), rows.map { it.label })
        assertEquals(listOf("Normal"), rows.map { it.value })
    }

    @Test fun aRowThatChangesByItselfKeepsItsPlaceAndTheRest() {
        // A download's progress moves while she reads Opções: nothing under her finger is rebuilt.
        var progress: String? = null
        var taps = 0
        val panel = PlayerPanel(org.robolectric.RuntimeEnvironment.getApplication()) {}
        fun named(label: String) = panel.allViews.single { it.tag == "menu:$label" }
        panel.openMenu("Opções") {
            optionRows(speed = speedSection(1f) {}, settings = {},
                download = MenuRow("Baixar", R.drawable.player_download, progress, act = if (progress == null) ({ taps++ }) else null))
        }
        val speed = named("Velocidade")
        assertTrue(named("Baixar").isClickable)
        progress = "≈1%"
        panel.renew("Baixar")
        val running = named("Baixar")
        assertEquals("Baixar, ≈1%", running.contentDescription)
        progress = "≈2%"
        panel.renew("Baixar")
        assertEquals("Baixar, ≈2%", running.contentDescription)
        assertSame(running, named("Baixar"))
        assertSame(speed, named("Velocidade"))
        assertEquals(listOf("menu:Velocidade", "menu:Baixar", "menu:Você › Reprodução"),
            panel.allViews.mapNotNull { it.tag as? String }.filter { it.startsWith("menu:") }.toList())
        running.performClick()
        assertTrue(panel.isOpen)
        assertEquals(0, taps)
    }

    @Test fun velocidadeOffersTheWebsSpeedsAndChoosingOneSetsIt() {
        var chosen: Float? = null
        val speed = speedSection(1f) { chosen = it }
        assertEquals(listOf("0,5×", "0,75×", "Normal", "1,25×", "1,5×", "1,75×", "2×"), speed.choices.map { it.label })
        assertEquals("Normal", speed.choices.single { it.selected }.label)
        speed.choices.first { it.label == "1,25×" }.pick()
        assertEquals(1.25f, chosen)
    }

    @Test fun qualidadeMarksWhatShePickedAndLeadsToEverySource() {
        var chosen: QualityLine? = null
        val lines = listOf(QualityLine(label = AUTOMATIC), QualityLine(2160, "4K", "20 GB", "só em inglês"), QualityLine(1080, "1080p", "3 GB"))
        val sources = PanelSection("source", SOURCES, listOf(PanelChoice("Fonte 1", true) {}, PanelChoice("Fonte 2", false) {}))
        val quality = qualitySection(lines, 1080, sources) { chosen = it }
        assertEquals(listOf(AUTOMATIC, "4K", "1080p", "Ver todas as fontes (2)"), quality.choices.map { it.label })
        assertEquals(listOf(null, "20 GB · só em inglês", "3 GB", null), quality.choices.map { it.note })
        assertEquals("1080p", quality.choices.single { it.selected }.label)
        quality.choices[1].pick()
        assertEquals(lines[1], chosen)
        assertSame(sources, quality.choices.last().page!!.content().single())
        assertEquals(AUTOMATIC, qualitySection(lines, null, null) {}.choices.single { it.selected }.label)
        assertTrue(qualitySection(lines, null, null) {}.choices.none { it.page != null })
    }

    @Test fun theFonteRowNamesThePlayingSourceAsTheWebDoes() {
        val details = JSONArray("""[{"next":1,"resolution":2160,"codec":"HEVC","hdr":["DV","HDR10"]},{"next":2,"resolution":1080,"codec":"H.264"},{"next":3}]""")
        assertEquals("Fonte 1 · 4K · HEVC · DV", sourceSummary(details, 1))
        assertEquals("Fonte 2 · 1080p · H.264", sourceSummary(details, 2))
        assertEquals("Fonte 3", sourceSummary(details, 3))
        assertEquals("Fonte 2", sourceSummary(null, 2))
        assertNull(sourceSummary(null, 0))
    }

    @Test fun everyRowOfOpcoesHasItsOwnIcon() {
        val rows = optionRows(speed = speedSection(1f) {},
            float = {}, settings = {},
            connect = {}, remote = remoteRow(emptyList()) {}, picture = PanelSection("picture", "Imagem"),
            download = MenuRow("Baixar", R.drawable.player_download))
        assertTrue(rows.any { it.label == "Imagem" })
        assertEquals(rows.map { it.label }, rows.distinctBy { it.icon }.map { it.label })
    }
}
