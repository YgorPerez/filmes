package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The player's panels in the phones' remotes (#3765), as the phones hear them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RemotePanelsTest {
    private val exo = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    private var tracks = Tracks.EMPTY
    private val media = object : ForwardingPlayer(exo) {
        override fun getCurrentTracks() = tracks
    }
    private val playback = TitlePlayback(FinderPlaybackPlan("en", "en", "pt-br", false, subtitleFallbacks = listOf("es")))
    private var look = SubtitleAppearance()
    private var version = 1
    private val sent = mutableListOf<JSONObject>()
    private var quality: List<PanelChoice> = emptyList()
    private val panels = RemotePanels({ name ->
        when (name) {
            "subtitles" -> RemotePanels.Source("Legenda") {
                trackSections(media, playback, look = { appearanceRow(look, false, {}) { look = it } }) {}.filter { it.key != "audio" }
            }
            "quality" -> RemotePanels.Source("Qualidade") { listOf(PanelSection("quality", "Qualidade", quality)) }
            else -> null
        }
    }, { version }, { sent.add(JSONObject(it.toString())) })

    @After fun release() = exo.release()

    private fun ask(what: String, name: String = "subtitles", phone: String = "p1", more: JSONObject.() -> Unit = {}) =
        panels.receive(JSONObject().put("type", "panel").put("name", name).put("do", what).put("controller", phone).apply(more))

    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    private fun JSONObject.rows() = getJSONArray("sections").objects().flatMap { it.optJSONArray("rows")?.objects().orEmpty() }
    private fun JSONObject.labels() = rows().map { it.getString("label") }
    private fun take(row: Int, sample: Long = sent.last().getLong("sample"), more: JSONObject.() -> Unit = {}) =
        ask("take") { put("sample", sample).put("row", row).more() }
    private fun take(label: String) = take(sent.last().rows().single { it.getString("label") == label }.getInt("row"))

    /** [counts] subtitles of each language, the one of the number [on] selected. */
    private fun subtitles(vararg counts: Pair<String, Int>, on: Int? = null) {
        val formats = counts.flatMap { (language, count) -> List(count) { language } }.mapIndexed { i, language ->
            Format.Builder().setId("$i").setSampleMimeType("text/vtt").setLanguage(language).build()
        }
        val group = TrackGroup(*formats.toTypedArray())
        tracks = Tracks(listOf(Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length) { it == on })))
    }

    /** The names went missing over 2,000 characters of a state frame. */
    @Test fun everyOneOfSixtySubtitlesHasItsNameInThePlayersOrderWithTheOthersBehindOneLine() {
        subtitles("fr" to 20, "pt-BR" to 20, "es" to 10, "de" to 10)
        ask("open")
        val first = sent.single()
        assertEquals("p1", first.getString("controller"))
        assertEquals("Legenda", first.getString("title"))
        val labels = first.labels()
        assertEquals("Desligada", labels.first())
        assertTrue(first.rows().first().getBoolean("selected"))
        assertTrue("$labels", "Outros idiomas (2)" in labels)
        val portuguese = first.rows().first { it.getString("label") == "Português 1" }
        assertEquals("""{"code":"PT","flag":"BR"}""", portuguese.getJSONObject("mark").toString())
        val seen = labels.toMutableSet()
        fun visit() {
            for (line in sent.last().rows().filter { it.optBoolean("opens") && Regex(".* \\(\\d+\\)").matches(it.getString("label")) }) {
                val before = sent.last().getString("title")
                take(line.getString("label"))
                assertEquals(before, sent.last().getString("back"))
                seen += sent.last().labels()
                visit()
                ask("back") { put("sample", sent.last().getLong("sample")) }
                assertEquals(before, sent.last().getString("title"))
            }
        }
        visit()
        assertEquals(60, seen.count { Regex("(Francês|Português|Espanhol|Alemão) \\d+").matches(it) })
    }

    @Test fun aPickMovesTheCheckAndARowOfAnOldSampleIsRefusedAndReadAgain() {
        subtitles("pt-BR" to 2, on = 0)
        ask("open")
        val sample = sent.last().getLong("sample")
        take("Português 2")
        assertEquals(1, media.trackSelectionParameters.overrides.values.single().trackIndices.single())
        subtitles("pt-BR" to 2, on = 1)
        panels.follow()
        assertTrue(sent.last().rows().single { it.getString("label") == "Português 2" }.getBoolean("selected"))
        // The rows are the same: only the check moved.
        assertEquals(sample, sent.last().getLong("sample"))
        panels.follow()
        val count = sent.size
        panels.follow()
        assertEquals(count, sent.size)

        // Another subtitle came, and row 2 is of it now: the TV had no time to say so.
        subtitles("es" to 1, "pt-BR" to 3, on = 2)
        media.trackSelectionParameters = media.trackSelectionParameters.buildUpon().clearOverrides().build()
        take(2, sample)
        assertTrue(media.trackSelectionParameters.overrides.isEmpty())
        assertTrue("Português 3" in sent.last().labels())
        assertTrue(sent.last().getLong("sample") > sample)
        // The same words of another source are other rows.
        val last = sent.last().getLong("sample")
        version = 2
        take(1, last)
        assertTrue(media.trackSelectionParameters.overrides.isEmpty())
        assertTrue(sent.last().getLong("sample") > last)
    }

    @Test fun theTimeAndTheLookOfTheSubtitleChangeFromThePhone() {
        subtitles("pt-BR" to 1, on = 0)
        ask("open")
        take("Legenda fora de tempo?")
        fun stepper() = sent.last().getJSONArray("sections").getJSONObject(0).getJSONObject("stepper")
        assertEquals("0,0 s", stepper().getString("value"))
        assertTrue(stepper().getBoolean("holds"))
        val sample = sent.last().getLong("sample")
        take(stepper().getInt("row"), sample) { put("by", -1) }
        // Another press before the answer to the first counts too.
        take(stepper().getInt("row"), sample) { put("by", -5) }
        assertEquals(-600L, playback.subtitleDelayMs)
        assertEquals("−0,6 s", stepper().getString("value"))
        take("Voltar ao tempo original")
        assertEquals(0L, playback.subtitleDelayMs)
        ask("back") { put("sample", sent.last().getLong("sample")) }

        take("Aparência")
        fun slider() = sent.last().getJSONArray("sections").getJSONObject(0).getJSONObject("slider")
        assertEquals("Altura da legenda", slider().getString("name"))
        take(slider().getInt("row")) { put("value", 300) }
        assertEquals("80%", look.position)
        assertEquals("80%", slider().getString("said"))
        // A row that says no value moves nothing.
        take(slider().getInt("row"))
        assertEquals("80%", look.position)
        take("Amarelo clássico")
        assertEquals("yellow", look.color)
    }

    @Test fun eachPhoneHasItsOwnPageAndOneThatLeftHearsNothing() {
        subtitles("fr" to 1, "pt-BR" to 1)
        ask("open")
        ask("open", phone = "p2")
        take(sent.last().rows().single { it.optString("label") == "Outros idiomas (1)" }.getInt("row"), sent.first().getLong("sample"))
        assertEquals("p1" to "Outros idiomas", sent.last().run { getString("controller") to getString("title") })
        panels.keep(setOf("p2"))
        sent.clear()
        subtitles("fr" to 1, "pt-BR" to 2)
        panels.follow()
        assertEquals(listOf("p2" to "Legenda"), sent.map { it.getString("controller") to it.getString("title") })
        // Its panel is gone from the TV: a late row gets no answer but that.
        take(0, 1)
        assertTrue(sent.last().getBoolean("closed"))
        ask("close", phone = "p2")
        sent.clear()
        panels.follow()
        assertTrue(sent.isEmpty())
    }

    @Test fun aRowThatClosesThePlayersPanelClosesThePhones() {
        quality = listOf(PanelChoice("1080p", false) { panels.close() }, PanelChoice("4K", false, enabled = false) { error("Off") })
        ask("open", "quality")
        val sample = sent.last().getLong("sample")
        ask("take", "quality") { put("sample", sample).put("row", 1) }
        assertFalse(sent.last().has("closed"))
        ask("take", "quality") { put("sample", sample).put("row", 0) }
        assertEquals("""{"type":"panel","controller":"p1","name":"quality","closed":true}""", sent.last().toString())
        ask("open", "dance")
        assertTrue(sent.last().getBoolean("closed"))
    }

    @Test fun theSourcesGoAsTheirCardsAndNeverOverWhatTheServerTakes() {
        val card = SourceCard("1080p", "HDR", "4,1 GB", listOf(LanguageMark("EN", "US")), 2, false, true, "5.1", listOf(RECOMMENDED), "1080p, HDR")
        fun source(i: Int, spoken: String) = PanelChoice(spoken, i == 0, section = "1080p", card = card) {}
        quality = List(2) { source(it, "1080p, HDR") }
        ask("open", "quality")
        assertEquals(JSONObject("""{"quality":"1080p","hdr":"HDR","size":"4,1 GB","languages":[{"code":"EN","flag":"US"}],
            "more":2,"dubbed":true,"channels":"5.1","notes":["recomendada"]}""").toString(), sent.last().rows().first().getJSONObject("card").toString())
        quality = List(400) { source(it, "x".repeat(200)) }
        ask("open", "quality")
        assertTrue(sent.last().toString().length <= 60_000)
        assertTrue(sent.last().rows().size > 100)
    }
}
