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
        {"next":1,"resolution":1080,"release":"Interestelar.2014.1080p.BluRay.5.1.x264.DUAL-WWW.BLUDV.COM.mkv",
         "codec":"H.264","size":2995739771,"audio":["pt-BR","en"],"channels":"5.1","seeds":31,
         "addons":["torrentio"],"site":"Comando"},
        {"next":2,"resolution":2160,"release":"Interstellar.2014.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-KC",
         "codec":"HEVC","hdr":["DV","HDR10"],"size":95100000000,"audio":["en","pt-BR"],"channels":"7.1","seeds":24,
         "addons":["torrentio","mediafusion"]},
        {"next":3}]"""))

    @Test fun audioUsesTheFirstAllowedSourcePerMissingLanguage() {
        val data = JSONObject("""{"audio":["en"],"sourceDetails":[
            {"next":4,"audio":["pt-PT"]},{"next":3,"audio":["eng","pt-BR"]},{"next":2,"audio":["es"]}
        ]}""")
        var chosen = 0
        val rows = requireNotNull(sourceAudioSection(data, listOf(1, 3, 4), 1, null) { chosen = it }).choices
        assertEquals(listOf("Inglês", "Outras fontes com áudio em Português"), rows.map { it.label })
        rows.last().pick()
        assertEquals(3, chosen)
    }

    @Test fun sourcesGroupByResolutionTheHighestFirstAndTheUnknownLast() {
        val groups = sourceGroups(details, playing = 2)
        assertEquals(listOf("4K", "1080p", "Outras"), groups.map { it.label })
        val uhd = groups[0].rows.single()
        assertEquals(listOf("Fonte 2", "HEVC", "DV · HDR10", "88,6 GB", "EN · PT-BR 7.1", "24 seeds", "Torrentio + MediaFusion"), uhd.badges)
        assertEquals(listOf("em reprodução"), uhd.notes)
        val best = groups[1].rows.single()
        assertEquals(listOf("Fonte 1", "H.264", "2,8 GB", "PT-BR · EN 5.1", "31 seeds", "Torrentio · Comando"), best.badges)
        assertEquals("Interestelar.2014.1080p.BluRay.5.1.x264.DUAL-WWW.BLUDV.COM.mkv", best.release)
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
