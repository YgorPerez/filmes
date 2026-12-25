package cloud.temestudo.finder

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The web's examples (packages/finder/source-details.test.ts, frontend/e2e/playback.e2e.ts), on the Android port. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SourceDetailsTest {
    private val details = SourceDetail.list(JSONArray("""[
        {"next":1,"resolution":1080,"release":"A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.5.1.x264.DUAL-WWW.CINEFAROL.EXAMPLE.mkv",
         "codec":"H.264","size":2995739771,"audio":["pt-BR","en"],"channels":"5.1",
         "addons":["torrentio"]},
        {"next":2,"resolution":2160,"release":"Night.of.the.Living.Dead.1968.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-LUA",
         "codec":"HEVC","hdr":["DV","HDR10"],"size":95100000000,"audio":["en","pt-BR"],"channels":"7.1",
         "addons":["torrentio","mediafusion"]},
        {"next":3}]"""))

    @Test fun audioUsesTheFirstAllowedSourcePerMissingLanguage() {
        val data = JSONObject("""{"audio":["en"],"sourceDetails":[
            {"next":4,"audio":["pt-PT"]},{"next":3,"audio":["eng","pt-BR"]},{"next":2,"audio":["es"]}
        ]}""")
        var chosen = 0
        val rows = sourceAudioSection(data, listOf(1, 3, 4), 1, emptyList(), noTracks) { chosen = it }.choices
        assertEquals(listOf("Inglês", "Português"), rows.map { it.label })
        assertEquals(listOf(null, null), rows.map { it.note })
        rows.last().pick()
        assertEquals(3, chosen)
    }

    private val noTracks = audioSection(emptyList()) { _, _ -> }

    @Test fun aBlockedSourceIsGoneAndSoIsALanguageLeftWithNone() {
        val data = JSONObject("""{"audio":["en"],"sourceDetails":[
            {"next":1,"fileId":"a","audio":["en"]},{"next":2,"fileId":"b","audio":["ger"]},
            {"next":3,"fileId":"c","audio":["pt-BR"]},{"next":4,"fileId":"d","audio":["de"]}
        ]}""")
        var chosen = 0
        fun rows(vararg blocked: String) =
            sourceAudioSection(data, listOf(1, 2, 3, 4), 1, emptyList(), noTracks, blocked.toSet()) { chosen = it }.choices
        assertEquals(listOf("Inglês", "Alemão", "Português"), rows().map { it.label })
        val german = rows("b")
        assertEquals(listOf("Inglês", "Português", "Alemão"), german.map { it.label })
        german.last().pick()
        assertEquals(4, chosen)
        assertEquals(listOf("Inglês", "Português"), rows("b", "d").map { it.label })
        // What plays stays, even when its own file is blocked now.
        val alone = rows("a", "b", "c", "d").single()
        assertEquals("Inglês" to true, alone.label to alone.selected)
    }

    @Test fun vozIsOneListWithTheLanguagesNothingIsSureOfInGrey() {
        val data = JSONObject("""{"audio":["de"],"sourceDetails":[
            {"next":1,"audio":["de"]},{"next":2,"audio":["en"],"ambiguousAudio":true},{"next":3,"audio":["pt-BR"]},{"next":4,"audio":["sv"]}
        ]}""")
        var asked = ""
        var switched = 0
        val section = sourceAudioSection(data, listOf(1, 2, 3, 4), 1, emptyList(), noTracks, ask = { asked = it }) { switched = it }
        val (unsure, sure) = section.choices.partition { it.unsure }
        assertEquals(listOf("Alemão", "Português", "Sueco"), sure.map { it.label })
        assertEquals(listOf("Inglês", "Espanhol", "Francês", "Italiano", "Japonês", "Coreano", "Chinês", "Russo", "Híndi", "Árabe"),
            unsure.map { it.label })
        assertEquals(sure + unsure, section.choices)
        assertEquals("Em cinza, o Finder ainda precisa procurar uma fonte.", section.note)
        // A pick asks for the language, known or not; one the app can't ask for plays its source.
        for ((label, code) in listOf("Português" to "pt-BR", "Inglês" to "en", "Japonês" to "ja")) {
            section.choices.single { it.label == label }.pick()
            assertEquals(code to 0, asked to switched)
        }
        section.choices.single { it.label == "Sueco" }.pick()
        assertEquals(4, switched)
    }

    @Test fun sourcesGroupByResolutionTheHighestFirstAndTheUnknownLast() {
        val groups = sourceGroups(details, playing = 2)
        assertEquals(listOf("4K", "1080p", "Outras"), groups.map { it.label })
        val uhd = groups[0].rows.single()
        assertEquals(listOf("Fonte 2", "HEVC", "DV · HDR10", "88,6 GB", "EN · PT-BR 7.1", "Torrentio + MediaFusion"), uhd.badges)
        assertEquals(listOf("em reprodução"), uhd.notes)
        val best = groups[1].rows.single()
        assertEquals(listOf("Fonte 1", "H.264", "2,8 GB", "PT-BR · EN 5.1", "Torrentio"), best.badges)
        assertEquals("A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.5.1.x264.DUAL-WWW.CINEFAROL.EXAMPLE.mkv", best.release)
        assertEquals(listOf("recomendada"), best.notes)
        // A source the server knows nothing of has its number.
        assertEquals(listOf("Fonte 3"), groups[2].rows.single().badges)
    }

    @Test fun theFonteRowSaysThePlayingSourceInShort() {
        assertEquals("Fonte 2 · 4K · HEVC · DV · 88,6 GB", sourceSummary(details.single { it.next == 2 }))
        assertEquals("Fonte 1 · 1080p · H.264 · 2,8 GB", sourceSummary(details.single { it.next == 1 }))
        assertEquals("Fonte 3", sourceSummary(details.single { it.next == 3 }))
    }

    @Test fun manyAudioLanguagesAreCounted() {
        val dubbed = SourceDetail.list(JSONArray("""[{"next":1,"audio":["pt","en","es","fr"]}]"""))
        assertEquals(listOf("Fonte 1", "4 idiomas"), sourceGroups(dubbed, 1).single().rows.single().badges)
    }

    @Test fun withoutDetailsTheSourcesAreTheirNumbers() {
        assertEquals(listOf(listOf("Fonte 1"), listOf("Fonte 2")),
            sourceGroups(SourceDetail.of(null, listOf(1, 2)), 1).single().rows.map { it.badges })
    }
}
