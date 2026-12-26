package cloud.temestudo.finder

import android.app.Application
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The web's examples (packages/finder/subtitles.test.ts), on the Android port. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SubtitleListTest {
    private fun subtitle(json: String) = ExternalSubtitle.list(JSONArray("[$json]")).single()
    private val at = """"id":"x","url":"/api/legendas/x.vtt""""

    @Test fun aSubtitleSaysHowItWasFoundByWhomFromWhichReleaseAndWhetherItIsForTheHearingImpaired() {
        assertEquals("traduzida · DeepL · Film.1080p", subtitle(
            """{$at,"language":"pt-BR","match":"translated","provider":"DeepL","release":"Film.1080p","note":"traduzida"}""").label)
        assertEquals("deste arquivo · OpenSubtitles · em inglês; a tradução volta em 18 de dez.", subtitle(
            """{$at,"language":"en","match":"hash","provider":"OpenSubtitles","note":"em inglês; a tradução volta em 18 de dez."}""").label)
        assertEquals("do título · Subdl · Film.720p · para surdos", subtitle(
            """{$at,"language":"pt-BR","match":"imdb","provider":"Subdl","release":"Film.720p","hearingImpaired":true}""").label)
        assertEquals("embutida", subtitle("""{$at,"language":"pt-BR","match":"hash","provider":"embedded"}""").label)
    }

    @Test fun theListGroupsByLanguageHersFirstInHerOrderTheRestFoldedEachEntryNumbered() {
        val sections = subtitleSections(listOf(
            ListedTrack("a", "en", "embutida"),
            ListedTrack("b", "pt-BR", "deste arquivo · OpenSubtitles"),
            ListedTrack("c", "fr", "do título · Subdl"),
            ListedTrack("d", "pt", "do título · OpenSubtitles"),
            ListedTrack("e", "es", "do título · OpenSubtitles"),
            ListedTrack("f", "de", "embutida")
        ), listOf("pt-BR", "es"))
        assertEquals(listOf(
            Triple("Português", false, listOf("Português 1", "Português 2")),
            Triple("Espanhol", false, listOf("Espanhol 1")),
            Triple("Alemão", true, listOf("Alemão 1")),
            Triple("Francês", true, listOf("Francês 1")),
            Triple("Inglês", true, listOf("Inglês 1"))
        ), sections.map { s -> Triple(s.name, s.folded, s.entries.map { it.label }) })
        assertEquals(SubtitleEntry("d", "Português 2", "do título · OpenSubtitles", language = "pt", spoken = "Português 2"), sections[0].entries[1])
    }

    @Test fun anEntrysNoteLeavesOutTheTracksNameWhenItOnlyRepeatsTheLanguage() {
        val sections = subtitleSections(listOf(
            ListedTrack("a", "pt-BR", "embutida · Português"),
            ListedTrack("b", "en", "embutida · English"),
            ListedTrack("c", "en", "embutida · English SDH")
        ), listOf("pt-BR"))
        assertEquals(listOf("embutida", "embutida", "embutida · English SDH"), sections.flatMap { s -> s.entries.map { it.note } })
    }

    @Test fun aTrackWithoutLanguageIsUnderSemIdioma() {
        assertEquals(listOf("Sem idioma 1"), subtitleSections(listOf(ListedTrack("a", "", "embutida")), listOf("pt-BR"))
            .single().entries.map { it.label })
    }

    @Test fun languagePriorityBeatsMatchQualityAndOnlyListedLanguagesStartAutomatically() {
        val plan = FinderPlaybackPlan("en", "en", "pt-br", true, subtitleFallbacks = listOf("es", "en"))
        val choices = listOf(Caption("en"), Caption("es", SubtitleOrigin.IMDB))
        assertEquals(1, plan.subtitleIndex("", choices))
        assertEquals(1, plan.subtitleIndex("", choices + Caption("pt", forced = true)))
        assertEquals(2, plan.subtitleIndex("", choices + Caption("pt-BR", SubtitleOrigin.TRANSLATED)))
        assertNull(plan.subtitleIndex("pt", choices))
        assertNull(plan.copy(subtitleFallbacks = listOf("fr")).subtitleIndex("", choices))
    }
}
