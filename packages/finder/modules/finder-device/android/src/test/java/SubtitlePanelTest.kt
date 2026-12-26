package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import java.io.File
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Legenda (#2056, #3549): its pages, the delay and Sincronização automática. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SubtitlePanelTest {
    private val exo = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    private var tracks = Tracks.EMPTY
    private val media = object : ForwardingPlayer(exo) {
        override fun getCurrentTracks() = tracks
    }
    private val plan = FinderPlaybackPlan("en", "en", "pt-br", false, subtitleFallbacks = listOf("es"))
    private val playback = TitlePlayback(plan)
    private val legendas = "/api/legendas/${"a".repeat(32)}.vtt"
    private val subtitles = ExternalSubtitle.list(JSONArray("""[
        {"url":"$legendas","raw":"/api/legendas/${"b".repeat(32)}.vtt","synced":true,"language":"pt-BR",
         "match":"imdb","provider":"OpenSubtitles","release":"Farol.2019.1080p"},
        {"url":"/api/legendas/${"c".repeat(32)}.vtt","language":"pt-BR","match":"hash","provider":"Subdl"}]"""))

    @After fun release() = exo.release()

    private fun text(vararg formats: Format, selected: Int? = null): Tracks {
        val group = TrackGroup(*formats)
        return Tracks(listOf(Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED },
            BooleanArray(group.length) { it == selected })))
    }

    private fun format(id: String, language: String, label: String? = null) =
        Format.Builder().setId(id).setSampleMimeType("text/vtt").setLanguage(language).setLabel(label).build()

    private val formats = arrayOf(
        format("0", "en", "English SDH"),
        format("1:finder-imdb-0", "pt-BR"),
        format("2", "es"),
        format("1:finder-hash-1", "pt-BR"),
        format("3", "fr")
    )

    private fun sections() = trackSections(media, playback) {}

    private fun legendas() = sections().single { it.key == "subtitles" }

    /** The phone's remote (#3036) names an audio as Voz does on the TV (#3185). */
    @Test fun theRemoteNamesEachAudioAsVoz() {
        fun audio(language: String, label: String) = Format.Builder().setSampleMimeType("audio/ac3")
            .setLanguage(language).setLabel(label).setChannelCount(6).build()
        tracks = text(audio("ger", "AC3 5.1 @ 640 kbps"), audio("en", "Original"), audio("en", "Commentary"), selected = 1)
        val frame = org.json.JSONObject().also { LiveTracks(media).report(it) }
        assertEquals("""["Alemão","Inglês","Inglês · comentário"]""", frame.getJSONArray("audioNames").toString())
        assertEquals(2, frame.getInt("selectedAudio"))
        val voz = sections().single { it.key == "audio" }.choices.map { listOfNotNull(it.label, it.note).joinToString(" · ") }
        assertEquals(voz, List(3) { frame.getJSONArray("audioNames").getString(it) })
    }

    /** packages/finder/subtitle-pages-golden.json, which every player's Legenda follows (#3549). */
    private val golden by lazy {
        JSONObject(listOf("../../../subtitle-pages-golden.json", "packages/finder/subtitle-pages-golden.json").map(::File).first { it.exists() }.readText())
    }

    private fun JSONArray.strings() = List(length()) { getString(it) }

    /** Legenda open on a screen, as the player opens it. */
    private fun panel(playback: TitlePlayback, television: Boolean = true): PlayerPanel {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        return PlayerPanel(activity, television) {}.apply {
            activity.setContentView(this)
            open("Legenda", { trackSections(media, playback) {}.filter { it.key != "audio" } }, "subtitles")
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    /** The panel's lines, top to bottom, as the table writes them: the title, the time's controls and the notes left out. */
    private fun PlayerPanel.lines(): List<String> {
        val shown = allViews.filterIsInstance<TextView>().filter { it.isShown }.toList()
        return shown.drop(shown.indexOfFirst { it.tag == "close" } + 1).map { it.text.toString().removePrefix("✓  ") }.filterNot {
            it in setOf("−0,1 s", "0,0 s", "+0,1 s", "Para mais tarde, +; para antes, −.", "Desfazer", "Sincronizar de novo") ||
                it.contains("acerta a legenda pelo trecho") || it.startsWith("Legenda em imagem.")
        }.map { if (it.startsWith("Subtitles provided")) it.lines().first() else it.replace("\n", " · ") }
    }

    private fun PlayerPanel.row(text: String) = allViews.filterIsInstance<Button>().single {
        it.isShown && it.text.toString().removePrefix("✓  ").substringBefore('\n') == text
    }

    private fun PlayerPanel.focused() = (findFocus() as Button).text.toString().removePrefix("✓  ").substringBefore('\n')

    private fun PlayerPanel.key(code: Int) {
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    /** Opens the title of an example of the table, with its tracks and the one that is on. */
    private fun play(example: JSONObject): TitlePlayback {
        val list = example.getJSONArray("tracks").let { all -> List(all.length()) { all.getJSONObject(it) } }
        val languages = example.getJSONArray("languages").strings()
        val playback = TitlePlayback(if (languages.isEmpty()) null
            else FinderPlaybackPlan("en", "en", languages.first(), false, subtitleFallbacks = languages.drop(1)))
        val outside = JSONArray()
        val formats = list.map { track ->
            val from = track.getString("from")
            val format = Format.Builder().setLanguage(track.getString("language").ifEmpty { null })
                .setSampleMimeType(if (track.optBoolean("image")) "application/pgs" else "text/vtt")
                .setSelectionFlags(if (track.optBoolean("forced")) C.SELECTION_FLAG_FORCED else 0)
            if (from != "file") {
                format.setId("1:finder-$from-${outside.length()}")
                val url = "/api/legendas/${outside.length().toString().repeat(32)}.vtt"
                outside.put(JSONObject(track.toString()).put("match", from).put("url", url).put("raw", "$url?raw"))
            }
            format.build()
        }
        playback.open(media, "https://fixture.test/1", ExternalSubtitle.list(outside))
        tracks = if (formats.isEmpty()) Tracks.EMPTY
            else text(*formats.toTypedArray(), selected = list.indexOfFirst { it.optBoolean("on") }.takeIf { it >= 0 })
        return playback
    }

    @Test fun eachPageOfLegendaHasTheLinesOfTheSharedTableAndBackReturnsToTheLineThatOpenedIt() {
        val cases = golden.getJSONArray("cases")
        assertTrue(cases.length() > 0)
        for (i in 0 until cases.length()) {
            val example = cases.getJSONObject(i)
            val name = example.getString("name")
            val pages = example.getJSONObject("pages")
            val panel = panel(play(example))
            assertEquals(name, pages.getJSONArray("Legenda").strings(), panel.lines())
            if (!example.isNull("focus")) assertEquals(name, example.getString("focus"), panel.focused())
            val seen = mutableSetOf("Legenda")
            /** Opens every line that leads to a page, and comes back to it. */
            fun visit() {
                for (line in panel.lines().filter { Regex(".* \\(\\d+\\)").matches(it) }) {
                    val title = line.substringBeforeLast(" (")
                    panel.row(line).requestFocus()
                    panel.key(KeyEvent.KEYCODE_DPAD_RIGHT)
                    assertEquals(title, panel.page)
                    seen += title
                    if (pages.has(title)) assertEquals("$name: $title", pages.getJSONArray(title).strings(), panel.lines())
                    visit()
                    panel.back()
                    assertEquals("$name: $title", line, panel.focused())
                }
            }
            visit()
            assertTrue("$name: $seen", seen.containsAll(pages.keys().asSequence().toList()))
            panel.back()
            assertFalse(panel.isOpen)
        }
    }

    private val french get() = List(golden.getJSONArray("cases").length()) { golden.getJSONArray("cases").getJSONObject(it) }
        .first { it.getJSONObject("pages").has("Francês") }

    /** Media3 answers a pick with the tracks it now plays. */
    private fun PlayerPanel.reselect(index: Int) {
        val group = tracks.groups.single().mediaTrackGroup
        tracks = text(*Array(group.length) { group.getFormat(it) }, selected = index)
        refresh()
    }

    @Test fun aSubtitleChosenOnASecondPageIsMarkedThereAndIsOnTheFirstPageWithTheFocusWhenThePanelOpensAgain() {
        val playback = play(french)
        val panel = panel(playback)
        panel.row("Outros idiomas (3)").performClick()
        panel.row("Francês (2)").performClick()
        val listed = panel.lines()
        panel.row("Francês 2").apply { requestFocus() }.performClick()
        assertEquals(8, media.trackSelectionParameters.overrides.values.single().trackIndices.single())
        panel.reselect(8)
        // The page stays as it was under her, with the check on the new one.
        assertEquals(listed, panel.lines())
        assertEquals("Francês 2, escolhido", panel.findFocus().contentDescription)
        panel.back()
        // Outros idiomas too is the page she opened, whose Francês leads to the same two.
        assertEquals("Francês (2)", panel.focused())
        panel.back()
        assertTrue("Francês 2" in panel.lines())
        assertEquals("Outros idiomas (3)", panel.focused())
        val again = panel(playback)
        assertEquals("Francês 2", again.focused())
        assertTrue("Português 3 · embutida" in again.lines())
        assertFalse("Português 4 · sincronizada" in again.lines())
    }

    @Test fun whenTheLineThatOpenedAPageIsGoneBackFocusesTheSubtitleThatIsOn() {
        val playback = play(french)
        val panel = panel(playback)
        panel.row("Mais em Espanhol (1)").performClick()
        panel.row("Espanhol 1").performClick()
        panel.reselect(6)
        panel.back()
        assertTrue(panel.lines().none { it.startsWith("Mais em Espanhol") })
        assertEquals("Espanhol 1", panel.focused())
    }

    @Test fun whenTheSubtitlesArriveWithThePanelOpenTheOneThatIsOnTakesTheFocus() {
        val playback = play(french)
        val found = tracks
        val on = panel(playback).focused()
        tracks = Tracks.EMPTY
        val panel = panel(playback)
        assertEquals("Fechar", panel.findFocus().contentDescription)
        tracks = found
        panel.refresh()
        assertEquals(on, panel.focused())
    }

    @Test fun aSecondPageHasItsNameAndTheWayBackOnThePhone() {
        val playback = play(french)
        val panel = panel(playback, television = false)
        fun way() = panel.allViews.singleOrNull { it.isShown && it.contentDescription?.startsWith("Voltar a") == true }
        assertNull(way())
        panel.row("Outros idiomas (3)").performClick()
        panel.row("Alemão (1)").performClick()
        assertEquals("Voltar a Outros idiomas", way()!!.contentDescription)
        way()!!.performClick()
        assertEquals("Voltar a Legenda", way()!!.contentDescription)
        way()!!.performClick()
        assertNull(way())
        assertTrue(panel.isOpen)
        assertTrue("Sem legendas" in panel.lines())
    }

    @Test fun leftLeavesASecondPage() {
        val panel = panel(play(french))
        panel.row("Outros idiomas (3)").performClick()
        panel.key(KeyEvent.KEYCODE_DPAD_LEFT)
        assertEquals("Outros idiomas (3)", panel.focused())
        assertTrue(panel.isOpen)
    }

    @Test fun theScreenReaderHearsTheLanguageTheOneThatIsOnAndThatALineOpensAnotherPage() {
        val panel = panel(play(french))
        assertEquals("Português 2, mesmo lançamento, escolhido", panel.row("Português 2").contentDescription)
        assertEquals("Português 1, deste arquivo", panel.row("Português 1").contentDescription)
        assertEquals("Mais em Português, 1 legenda, abre outra página", panel.row("Mais em Português (1)").contentDescription)
        assertEquals("Outros idiomas, 3 idiomas, abre outra página", panel.row("Outros idiomas (3)").contentDescription)
        panel.row("Outros idiomas (3)").performClick()
        assertEquals("Francês, 2 legendas, abre outra página", panel.row("Francês (2)").contentDescription)
    }

    @Test fun theDelayIsAFewPressesUpAndHoldingAStepRepeatsItUpToTheLimit() {
        val playback = play(french)
        val panel = panel(playback)
        val main = shadowOf(Looper.getMainLooper())
        var presses = 0
        while (panel.focused() !in setOf("−0,1 s", "+0,1 s")) {
            val next = panel.findFocus().focusSearch(View.FOCUS_UP)
            assertTrue("stopped at ${panel.focused()}", next != null && next !== panel.findFocus())
            next.requestFocus()
            presses++
        }
        assertTrue("$presses presses", presses <= 4)
        val more = panel.row("+0,1 s")
        more.requestFocus()
        fun ok(action: Int) = panel.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        // A press is one step.
        ok(KeyEvent.ACTION_DOWN)
        ok(KeyEvent.ACTION_UP)
        main.idle()
        assertEquals(100L, playback.subtitleDelayMs)
        ok(KeyEvent.ACTION_DOWN)
        main.idleFor(Duration.ofSeconds(2))
        val held = playback.subtitleDelayMs
        assertTrue("$held", held > 1000)
        assertTrue(delayLabel(held) in panel.allViews.filterIsInstance<TextView>().map { it.text.toString() })
        ok(KeyEvent.ACTION_UP)
        main.idleFor(Duration.ofSeconds(1))
        assertEquals(held, playback.subtitleDelayMs)
        assertEquals("+0,1 s", panel.focused())
        ok(KeyEvent.ACTION_DOWN)
        main.idleFor(Duration.ofSeconds(20))
        ok(KeyEvent.ACTION_UP)
        assertEquals(10_000L, playback.subtitleDelayMs)
        // ← goes to − and stops there (#3029).
        repeat(2) {
            panel.key(KeyEvent.KEYCODE_DPAD_LEFT)
            assertEquals("−0,1 s", panel.focused())
        }
    }

    @Test fun anOpenSubtitlesOfferCarriesItsRequiredCreditInLegendas() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats)
        assertEquals(OPENSUBTITLES_CREDIT, legendas().credit)
        assertEquals("Subtitles provided by OpenSubtitles.com", OPENSUBTITLES_CREDIT.text)
        assertEquals("https://opensubtitles.com", OPENSUBTITLES_CREDIT.url)
    }

    @Test fun thePanelShowsTheCreditAsALinkOnThePhoneAndWithItsAddressOnTv() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats)
        fun shown(television: Boolean) = PlayerPanel(RuntimeEnvironment.getApplication(), television) {}.apply {
            open("Legenda", { sections() })
        }.allViews.filterIsInstance<TextView>().single { it.text.startsWith("Subtitles provided by") }
        val phone = shown(false)
        assertEquals("Subtitles provided by OpenSubtitles.com", phone.text.toString())
        phone.performClick()
        val opened = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        assertEquals("https://opensubtitles.com", opened.dataString)
        assertEquals("Subtitles provided by OpenSubtitles.com\nhttps://opensubtitles.com", shown(true).text.toString())
    }

    @Test fun withoutAnOpenSubtitlesOfferLegendasNamesNoCredit() {
        playback.open(media, "https://fixture.test/1", subtitles.filter { it.provider != "OpenSubtitles" })
        tracks = text(format("0", "en"), format("1:finder-hash-1", "pt-BR"))
        assertNull(legendas().credit)
    }

    @Test fun aSyncedSubtitleOffersDesfazerThenSincronizarDeNovoFromTheCurrentSecond() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 1)
        fun details() = playingFacts(PlayingDetails("4K"), media, playback).last()
        assertEquals("Português 1", details().value)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p · sincronizada automaticamente"), details().notes)
        fun sync() = sections().single { it.key == "sync" }
        fun loaded() = exo.currentMediaItem!!.localConfiguration!!.subtitleConfigurations.first().uri.toString()
        assertEquals(listOf("Desfazer", "Sincronizar de novo"), sync().choices.map { it.label })
        assertEquals("Sincronizada automaticamente", sync().note!!.lines().first())
        // The time comes before the tracks.
        assertEquals(listOf("audio", "delay", "sync", "subtitles"), sections().map { it.key })

        exo.seekTo(95_400)
        sync().choices.first().pick()
        assertEquals("$ORIGIN/api/legendas/${"b".repeat(32)}.vtt", loaded())
        assertEquals(95_400, exo.currentPosition)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p"), details().notes)
        assertEquals("No tempo original da legenda", sync().note!!.lines().first())
        assertEquals(listOf("Sincronizar de novo"), sync().choices.map { it.label })
        // The release is only in Detalhes.
        assertNull(legendas().choices[1].note)

        sync().choices.single().pick()
        assertEquals("$ORIGIN$legendas?desde=95", loaded())
        assertEquals(listOf("Desfazer", "Sincronizar de novo"), sync().choices.map { it.label })
    }

    @Test fun aSubtitleTheServerDidNotAlignHasNoSynchronization() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 3)
        assertNull(sections().firstOrNull { it.key == "sync" })
    }
}
