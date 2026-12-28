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

/** Legenda (#2056, #3549, #3655): its pages, the time and Sincronização automática. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SubtitlePanelTest {
    private val exo = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    private var tracks = Tracks.EMPTY
    private val media = object : ForwardingPlayer(exo) {
        override fun getCurrentTracks() = tracks
    }
    private val plan = FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = listOf("pt-br", "es")), false)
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

    private var look = SubtitleAppearance()
    private fun lookMenu() = appearanceRow({ look }, false, true, {}) { look = it }

    private fun sections() = trackSections(media, playback, look = ::lookMenu) {}

    /** What "Legenda fora de tempo?" has. */
    private fun time() = sections().flatMap { it.choices }.single { it.label == "Legenda fora de tempo?" }.page!!.content()

    private fun legendas() = sections().single { it.key == "subtitles" }

    @Test fun tvPairsTheOriginalVoiceWithHerAvailableSubtitleAndFollowsChangesElsewhere() {
        val profile = FinderPlaybackPlan(LanguageLists(listOf("pt-BR", ORIGINAL), subtitles = listOf("de", "pt-BR", "es")), true)
        val title = TitlePlayback(profile).apply { originalAudio = listOf("en") }
        val audio = text(*listOf("en", "pt").map {
            Format.Builder().setSampleMimeType("audio/ac3").setLanguage(it).build()
        }.toTypedArray(), selected = 1)
        fun presets() = languagePresets(trackSections(media, title) {}, profile, title.originalAudio)
        tracks = Tracks(audio.groups + text(*formats).groups)
        val shown = presets()
        assertEquals(listOf("Português", "Inglês com legenda", "Português com legenda"), shown.map { it.label })
        assertTrue(shown.first().selected)
        shown[1].pick()
        val overrides = media.trackSelectionParameters.overrides
        assertEquals(listOf(0), overrides[audio.groups.single().mediaTrackGroup]?.trackIndices)
        assertEquals(listOf(3), overrides[tracks.groups.last().mediaTrackGroup]?.trackIndices)
        tracks = Tracks(audio.groups + text(*formats, selected = 1).groups)
        assertEquals("Português com legenda", presets().single { it.selected }.label)
        tracks = Tracks(audio.groups + text(*formats, selected = 2).groups)
        val changed = presets()
        assertEquals(shown.map { it.label }, changed.map { it.label })
        val current = changed.single { it.selected }
        assertEquals("Português com legenda", current.label)
        current.pick()
        assertEquals(listOf(2), media.trackSelectionParameters.overrides[tracks.groups.last().mediaTrackGroup]?.trackIndices)
        changed[1].pick()
        assertEquals(listOf(3), media.trackSelectionParameters.overrides[tracks.groups.last().mediaTrackGroup]?.trackIndices)
        tracks = Tracks(audio.groups + text(*formats, selected = 4).groups)
        assertFalse(presets().any { it.selected })
        tracks = text(Format.Builder().setSampleMimeType("audio/ac3").setLanguage("pt").build(), selected = 0)
        assertTrue(presets().isEmpty())
        tracks = Tracks.EMPTY
        assertTrue(presets().isEmpty())
    }

    /** The phone's remote (#3036) names an audio as Voz does on the TV (#3185). */
    @Test fun theRemoteNamesEachAudioAsVoz() {
        fun audio(language: String, label: String) = Format.Builder().setSampleMimeType("audio/ac3")
            .setLanguage(language).setLabel(label).setChannelCount(6).build()
        tracks = text(audio("ger", "AC3 5.1 @ 640 kbps"), audio("en", "Original"), audio("en", "Commentary"), selected = 1)
        val frame = org.json.JSONObject().also { LiveTracks(media).report(it) }
        assertEquals("""["Alemão","Inglês","Inglês · comentário"]""", frame.getJSONArray("audioNames").toString())
        assertEquals(2, frame.getInt("selectedAudio"))
        val voz = sections().single { it.key == "audio" }.choices.flatMap { it.versions?.content()?.single()?.choices ?: listOf(it) }.map { listOfNotNull(it.label, it.note).joinToString(" · ") }
        assertEquals(voz.toSet(), List(3) { frame.getJSONArray("audioNames").getString(it) }.toSet())
    }

    /** Legenda open on a screen, as the player opens it. */
    private fun panel(playback: TitlePlayback, television: Boolean = true): PlayerPanel {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        return PlayerPanel(activity, television) {}.apply {
            activity.setContentView(this)
            open("Legenda", { trackSections(media, playback, look = ::lookMenu) {}.filter { it.key != "audio" } }, "subtitles")
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    /** The panel's lines, top to bottom, as the table writes them: the title, the check, the flag and the look in use left out. */
    private fun PlayerPanel.lines(): List<String> {
        val shown = allViews.filterIsInstance<TextView>()
            .filter { it.isShown && it.tag !in setOf("check", "language") && it.text.isNotEmpty() || it.tag == "close" }.toList()
        // A subtitle's note is under its name.
        val rows = shown.drop(shown.indexOfFirst { it.tag == "close" } + 1).fold(listOf<String>()) { rows, view ->
            if (view.tag == "note") rows.dropLast(1) + "${rows.last()}\n${view.text}" else rows + view.text.toString()
        }
        return rows.map { it.removePrefix("✓  ") }
            .filterNot { it.startsWith("Legenda em imagem.") }
            .map { if (it.startsWith("Subtitles provided") || it.startsWith("Aparência")) it.lines().first() else it.replace("\n", " · ") }
    }

    /** The words of a row, without its check and its flag. */
    private fun View.label() = allViews.filterIsInstance<TextView>().first { it.tag !in setOf("check", "language") }
        .text.toString().removePrefix("✓  ").substringBefore('\n')

    private fun PlayerPanel.row(text: String) = allViews.single { it.isShown && it.isClickable && it !== this && it.label() == text }

    private fun PlayerPanel.focused() = findFocus().label()

    private fun PlayerPanel.key(code: Int) {
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    /** Opens a title with the tracks of an [example] and the one that is on. */
    private fun play(example: JSONObject): TitlePlayback {
        val list = example.getJSONArray("tracks").let { all -> List(all.length()) { all.getJSONObject(it) } }
        val languages = example.getJSONArray("languages").strings()
        val playback = TitlePlayback(if (languages.isEmpty()) null
            else FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = languages, onlySubtitles = example.optBoolean("only")), false))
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

    private fun track(language: String, from: String, more: JSONObject.() -> Unit = {}) =
        JSONObject().put("language", language).put("from", from).apply(more)

    private fun example(vararg tracks: JSONObject, languages: List<String> = listOf("pt-BR", "es"), only: Boolean = false) =
        JSONObject().put("languages", JSONArray(languages)).put("tracks", JSONArray(tracks.toList())).put("only", only)

    /** Two in Portuguese, the second on, one in Spanish, two in French. */
    private val several get() = example(
        track("fr", "file"),
        track("pt-BR", "hash") { put("provider", "Subdl") },
        track("pt-BR", "imdb") { put("provider", "Subdl").put("sameRelease", true).put("on", true) },
        track("es", "file"),
        track("fr", "imdb") { put("provider", "OpenSubtitles") })

    private fun PlayerPanel.arrow(language: String) = allViews.single { it.isShown && it.contentDescription == "Versões: $language" }

    @Test fun legendaHasALinePerLanguageAndTheVersionsAreBehindItsArrow() {
        val panel = panel(play(several))
        assertEquals(listOf("Desligada", "Português · mesmo lançamento", "Espanhol · embutida", "Francês · embutida",
            "Subtitles provided by OpenSubtitles.com", "Legenda fora de tempo?", "Aparência"), panel.lines())
        assertEquals("Português", panel.focused())
        assertTrue(panel.allViews.none { it.contentDescription == "Versões: Espanhol" })
        panel.arrow("Francês").performClick()
        assertEquals("Francês", panel.page)
        assertEquals(listOf("Francês 1 · embutida", "Francês 2", "Subtitles provided by OpenSubtitles.com"), panel.lines())
        panel.back()
        assertEquals("Francês", panel.focused())
    }

    @Test fun onTheTvRightOnALineOpensItsVersionsAndBackOrLeftReturnsToTheLine() {
        val panel = panel(play(several))
        // One stop for each language, whichever way she comes.
        panel.row("Francês").requestFocus()
        assertEquals("Espanhol", panel.focusSearch(panel.findFocus(), View.FOCUS_UP)!!.label())
        for (leave in listOf({ panel.back() }, { panel.key(KeyEvent.KEYCODE_DPAD_LEFT) })) {
            panel.key(KeyEvent.KEYCODE_DPAD_RIGHT)
            assertEquals("Francês", panel.page)
            assertEquals("Francês 1", panel.focused())
            leave()
            assertNull(panel.page)
            assertEquals("Francês", panel.focused())
        }
        // One with a single version has nothing to open.
        panel.row("Espanhol").requestFocus()
        panel.key(KeyEvent.KEYCODE_DPAD_RIGHT)
        assertNull(panel.page)
        assertTrue(panel.isOpen)
    }

    /** Media3 answers a pick with the tracks it now plays. */
    private fun PlayerPanel.reselect(index: Int) {
        val group = tracks.groups.single().mediaTrackGroup
        tracks = text(*Array(group.length) { group.getFormat(it) }, selected = index)
        refresh()
    }

    @Test fun aTapPlaysTheBestOfTheLanguageAndAVersionChosenStandsForItsLine() {
        val panel = panel(play(several))
        fun picked() = media.trackSelectionParameters.overrides.values.single().trackIndices.single()
        panel.row("Francês").apply { requestFocus() }.performClick()
        assertEquals(0, picked())
        panel.reselect(0)
        assertEquals("Francês", panel.focused())
        panel.arrow("Francês").performClick()
        panel.row("Francês 2").apply { requestFocus() }.performClick()
        assertEquals(4, picked())
        panel.reselect(4)
        // She stays on the page, with the check on the new one.
        assertEquals("Francês 2, escolhido", panel.findFocus().contentDescription)
        panel.back()
        assertEquals("Francês", panel.focused())
        assertTrue("Francês" in panel.lines())
        assertTrue(panel.row("Francês").isSelected)
    }

    @Test fun soEstesKeepsWhatIsOnAndOnceItIsOffTheFocusGoesToTheOneThatIs() {
        fun only(on: Boolean) = example(track("fr", "file") { put("on", on) }, track("pt-BR", "file"), languages = listOf("pt-BR"), only = true)
        val panel = panel(play(only(true)))
        assertEquals(listOf("Desligada", "Português · embutida", "Francês · embutida", "Legenda fora de tempo?", "Aparência"), panel.lines())
        assertEquals("Francês", panel.focused())
        panel.reselect(1)
        assertFalse(panel.lines().any { it.startsWith("Francês") })
        assertEquals("Português", panel.focused())
        // None of hers: the panel says so.
        val none = panel(play(example(track("fr", "file"), languages = listOf("pt-BR"), only = true)))
        assertEquals(listOf("Nenhuma legenda nos seus idiomas nesta fonte.", "Desligada", "Aparência"), none.lines())
    }

    @Test fun whenTheSubtitlesArriveWithThePanelOpenTheOneThatIsOnTakesTheFocus() {
        val playback = play(several)
        val found = tracks
        val on = panel(playback).focused()
        tracks = Tracks.EMPTY
        val panel = panel(playback)
        assertEquals("Fechar", panel.findFocus().contentDescription)
        tracks = found
        panel.refresh()
        assertEquals(on, panel.focused())
    }

    @Test fun theVersionsHaveTheirNameAndTheWayBackOnThePhone() {
        val panel = panel(play(several), television = false)
        fun way() = panel.allViews.singleOrNull { it.isShown && it.contentDescription?.startsWith("Voltar a") == true }
        assertNull(way())
        panel.arrow("Português").performClick()
        assertEquals("Voltar a Legenda", way()!!.contentDescription)
        way()!!.performClick()
        assertNull(way())
        assertTrue(panel.isOpen)
        assertTrue("Desligada" in panel.lines())
    }

    @Test fun theScreenReaderHearsEachLineInFull() {
        val tv = panel(play(several))
        // The remote does not stop on the arrow, so the line tells of it.
        assertEquals("Português, mesmo lançamento, escolhido, seta para a direita abre as versões", tv.row("Português").contentDescription)
        assertEquals("Espanhol, embutida", tv.row("Espanhol").contentDescription)
        assertEquals("Legenda fora de tempo?, abre outra página", tv.row("Legenda fora de tempo?").contentDescription)
        assertEquals("Aparência, Padrão, abre outra página", tv.row("Aparência").contentDescription)
        val phone = panel(play(several), television = false)
        assertEquals("Português, mesmo lançamento, escolhido", phone.row("Português").contentDescription)
        assertTrue(phone.arrow("Português").isClickable)
        phone.arrow("Português").performClick()
        assertEquals("Português 1, combina com este arquivo", phone.row("Português 1").contentDescription)
        assertEquals("Português 2, mesmo lançamento, escolhido", phone.row("Português 2").contentDescription)
    }

    @Test fun theTimePageOpensOnTheStepsAndHoldingOneRepeatsItUpToTheLimit() {
        val playback = play(several)
        val panel = panel(playback)
        val main = shadowOf(Looper.getMainLooper())
        panel.row("Legenda fora de tempo?").performClick()
        main.idle()
        assertEquals("−", panel.focused())
        assertEquals("Adiantar a legenda 0,1 segundo", panel.row("−").contentDescription)
        val more = panel.row("+")
        assertEquals("Atrasar a legenda 0,1 segundo", more.contentDescription)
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
        assertEquals("+", panel.focused())
        ok(KeyEvent.ACTION_DOWN)
        main.idleFor(Duration.ofSeconds(20))
        ok(KeyEvent.ACTION_UP)
        assertEquals(10_000L, playback.subtitleDelayMs)
        // ← goes to − and stops there (#3029).
        repeat(2) {
            panel.key(KeyEvent.KEYCODE_DPAD_LEFT)
            assertEquals("−", panel.focused())
        }
        // The original time is one press away, and she stays on the line she pressed.
        panel.row("Voltar ao tempo original").apply { requestFocus() }.performClick()
        assertEquals(0L, playback.subtitleDelayMs)
        assertTrue("0,0 s" in panel.lines())
        assertEquals("Voltar ao tempo original", panel.focused())
    }

    /** Synchronizing reads the file again, and Media3 lists no track until it does. */
    @Test fun theTimePageStaysWhileTheSubtitleIsReadAgainAndClosesWhenItIsOff() {
        val playback = play(example(track("pt-BR", "imdb") { put("synced", true).put("on", true) }))
        val panel = panel(playback)
        panel.row("Legenda fora de tempo?").performClick()
        val found = tracks
        tracks = Tracks.EMPTY
        panel.row("Sincronizar automaticamente").apply { requestFocus() }.performClick()
        assertEquals("Legenda fora de tempo?", panel.page)
        assertEquals("Sincronizar automaticamente", panel.focused())
        tracks = found
        panel.refresh()
        assertEquals("Sincronizar automaticamente", panel.focused())
        tracks = text(*Array(found.groups.single().length) { found.groups.single().getTrackFormat(it) })
        panel.refresh()
        assertNull(panel.page)
        assertTrue("Legenda fora de tempo?" !in panel.lines())
        assertEquals("Desligada", panel.focused())
    }

    @Test fun aSubtitleHasTheFlagAndTheCodeOfItsLanguageAndIsReadInWords() {
        val panel = panel(play(example(track("pt-BR", "imdb"), track("pt-PT", "imdb"), track("es-419", "imdb"), track("de", "imdb"))))
        fun mark(row: String) = panel.row(row).allViews.filterIsInstance<TextView>().single { it.tag == "language" }
        assertEquals(listOf("PT", "LAT", "DE"), listOf("Português", "Espanhol", "Alemão").map { mark(it).text.toString() })
        assertTrue(mark("Espanhol").compoundDrawablesRelative[0] is FlagDrawable)
        assertNull(mark("Alemão").compoundDrawablesRelative[0])
        assertEquals("Espanhol latino", panel.row("Espanhol").contentDescription)
        assertEquals("android.widget.Button", panel.row("Espanhol").accessibilityClassName)
        panel.arrow("Português").performClick()
        assertEquals("PT-PT", mark("Português 2").text.toString())
        assertEquals("Português de Portugal 2", panel.row("Português 2").contentDescription)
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

    @Test fun aSyncedSubtitleGoesBackToItsOriginalTimeAndSynchronizesAgainFromTheCurrentSecond() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 1)
        fun details() = technicalFacts(nowPlaying(SourceDetail(1), Listener(emptyList()), media, playback)).last()
        assertEquals("Português 1", details().value)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p · sincronizada automaticamente"), details().notes)
        fun sync() = time().single { it.key == "sync" }.choices
        fun named(label: String) = sync().single { it.label == label }
        fun loaded() = exo.currentMediaItem!!.localConfiguration!!.subtitleConfigurations.first().uri.toString()
        assertEquals(listOf("Sincronizar automaticamente", "Voltar ao tempo original"), sync().map { it.label })
        assertEquals("sincronizada", named("Sincronizar automaticamente").note)
        playback.shiftSubtitles(300)

        exo.seekTo(95_400)
        named("Voltar ao tempo original").pick()
        assertEquals("$ORIGIN/api/legendas/${"b".repeat(32)}.vtt", loaded())
        assertEquals(95_400, exo.currentPosition)
        assertEquals(0L, playback.subtitleDelayMs)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p"), details().notes)
        assertNull(named("Sincronizar automaticamente").note)
        // The release is only in Detalhes.
        assertNull(legendas().choices[1].note)

        named("Sincronizar automaticamente").pick()
        assertEquals("$ORIGIN$legendas?desde=95", loaded())
        assertEquals("sincronizada", named("Sincronizar automaticamente").note)
    }

    @Test fun aSubtitleTheServerDidNotAlignHasNoSynchronization() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 3)
        assertEquals(listOf("Voltar ao tempo original"), time().flatMap { it.choices }.map { it.label })
    }
}
