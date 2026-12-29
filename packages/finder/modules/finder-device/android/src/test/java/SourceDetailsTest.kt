package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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
        val rows = sourceAudioSection(data, listOf(1, 3, 4), 1, { emptyList() }) { chosen = it }.choices
        assertEquals(listOf("Inglês", "Português"), rows.map { it.label })
        assertEquals(listOf(null, null), rows.map { it.note })
        rows.last().pick()
        assertEquals(3, chosen)
    }

    @Test fun aBlockedSourceIsGoneAndSoIsALanguageLeftWithNone() {
        val data = JSONObject("""{"audio":["en"],"sourceDetails":[
            {"next":1,"fileId":"a","audio":["en"]},{"next":2,"fileId":"b","audio":["ger"]},
            {"next":3,"fileId":"c","audio":["pt-BR"]},{"next":4,"fileId":"d","audio":["de"]}
        ]}""")
        var chosen = 0
        fun rows(vararg blocked: String) =
            sourceAudioSection(data, listOf(1, 2, 3, 4), 1, { emptyList() }, blocked = blocked.toSet()) { chosen = it }.choices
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
        val section = sourceAudioSection(data, listOf(1, 2, 3, 4), 1, { emptyList() }, ask = { asked = it }) { switched = it }
        val (unsure, sure) = section.choices.partition { it.unsure }
        assertEquals(listOf("Alemão", "Português", "Sueco"), sure.map { it.label })
        assertEquals(listOf("Inglês", "Espanhol", "Francês", "Italiano", "Japonês", "Coreano", "Chinês", "Russo", "Hindi", "Árabe"),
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

    private fun track(vararg languages: String, on: Int = 0) = TrackGroup(*languages.map {
        Format.Builder().setSampleMimeType("audio/ac3").setLanguage(it).build()
    }.toTypedArray()).let { group ->
        Tracks(listOf(Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length) { it == on })))
    }.available(C.TRACK_TYPE_AUDIO)

    private fun PanelSection.said() = choices.map { (if (it.selected) "✓ " else "") + it.label }

    @Test fun aSourceWithTwoLanguagesAndNoTracksOfThemIsTwoLinesAndATapOnTheOtherLooksForIt() {
        val data = JSONObject("""{"sourceDetails":[{"next":1,"audio":["pt-BR","en"]}]}""")
        val asked = mutableListOf<String>()
        fun section(heard: String) = sourceAudioSection(data, listOf(1), 1, { track(heard) }, asked = "pt-BR", ask = asked::add) {}
        val section = section("und")
        assertEquals(listOf("✓ Português", "Inglês"), section.said().take(2))
        assertFalse(section.choices[1].unsure)
        section.choices[1].pick()
        section.choices[0].pick()
        assertEquals(listOf("en"), asked)
        // The file's only track says which of the two plays.
        assertEquals(listOf("Português", "✓ Inglês"), section("en").said().take(2))
    }

    @Test fun soEstesLeavesHerLanguagesInGreyTooAndTheOriginalSaysSo() {
        val data = JSONObject("""{"sourceDetails":[{"next":1,"audio":["en"]},{"next":2,"audio":["fr"]},{"next":3,"audio":["es"],"ambiguousAudio":true}]}""")
        val lists = LanguageLists(listOf("original", "pt-BR"), onlyAudio = true)
        fun section(opening: String? = null) =
            sourceAudioSection(data, listOf(1, 2, 3), 1, { emptyList() }, lists = lists, original = listOf("de"), opening = opening, ask = {}) {}
        assertEquals(listOf("✓ Inglês", "Português", "Alemão (original)"), section().said())
        assertEquals(listOf(false, true, true), section().choices.map { it.unsure })
        // The one on its way is the one on, though no source says it has it.
        assertEquals(listOf("Inglês", "Português", "✓ Japonês", "Alemão (original)").toSet(), section("ja").said().toSet())
    }

    @Test fun aLanguageOfTheFilePlaysItsTrackAndTheOthersAreBehindItsArrow() {
        var on = 0
        val taken = mutableListOf<String>()
        val section = sourceAudioSection(JSONObject(), listOf(1), 1, { track("de", "en", "en", on = on) }, { track, name ->
            on = track.index
            taken += name
        }) {}
        assertEquals(listOf("✓ Alemão", "Inglês"), section.said())
        assertNull(section.choices[0].versions)
        section.choices[1].pick()
        assertEquals(1, on)
        val versions = section.choices[1].versions!!
        versions.content().single().choices[1].pick()
        assertEquals(listOf("Inglês · faixa 2", "Inglês · faixa 3"), taken)
        // The page reads what plays again.
        assertEquals(listOf(false, true), versions.content().single().choices.map { it.selected })
    }

    @Test fun theFonteRowSaysThePlayingSourceInShort() {
        assertEquals("Fonte 2 · 4K · HEVC · DV · 88,6 GB", sourceSummary(details.single { it.next == 2 }))
        assertEquals("Fonte 1 · 1080p · H.264 · 2,8 GB", sourceSummary(details.single { it.next == 1 }))
        assertEquals("Fonte 3", sourceSummary(details.single { it.next == 3 }))
    }

    @Test fun theRemotesNameEachSourceFromOneReadingOfTheList() {
        var read = 0
        val listed = object : JSONArray("""[{"next":1,"resolution":1080,"codec":"H.264"},{"next":2,"resolution":2160},{"next":3}]""") {
            override fun optJSONObject(index: Int): JSONObject? = super.optJSONObject(index).also { read++ }
        }
        val names = SourceNames()
        repeat(3) { assertEquals("""["4K","1080p · H.264","",""]""", names.of(listed, listOf(2, 1, 3, 9)).toString()) }
        assertEquals(3, read)
        // Other choices, or another list of the same film, are named again.
        assertEquals("""["1080p · H.264"]""", names.of(listed, listOf(1)).toString())
        assertEquals("""["720p"]""", names.of(JSONArray("""[{"next":1,"resolution":720}]"""), listOf(1)).toString())
    }

    @Test fun withoutDetailsTheSourcesAreTheirNumbers() {
        assertEquals(listOf("Fonte 1", "Fonte 2"),
            sourceGroups(SourceDetail.of(null, listOf(1, 2)), 1, Listener(listOf("pt-BR"))).single().rows.map { it.card.quality })
    }
}
