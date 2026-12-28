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
    private val playback = TitlePlayback(FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = listOf("pt-br", "es")), false))
    private var look = SubtitleAppearance()
    private var customizing = false
    private var version = 1
    private val sent = mutableListOf<JSONObject>()
    private var quality: List<PanelChoice> = emptyList()
    private var speed = 1f
    private val volume = TitleVolume()
    private val film = FilmFacts("Estação Norte", 2015, ageRating = "14", score = Score(true, "9"), directors = listOf("Lia Prado"))
    private var nowPlaying = NowPlaying(SourceDetail(2, 1080, release = "Estacao.Norte.S01E02.mkv", audio = listOf("en")), Listener(listOf("en")))

    /** Two seasons, each phone at its own. */
    private fun seasons(): RemotePanels.Source {
        var season = 1
        return RemotePanels.Source("Episódios") {
            listOf(PanelSection("season", "Episódios", stepper = PanelStepper("Temporada $season", "‹", "›", { season-- }, { season++ })),
                PanelSection("episodes", "Episódios", listOf(PanelChoice("T${season}E1", season == 1) {}, PanelChoice("T${season}E2", false, enabled = false) {})))
        }
    }

    /** What went out as a report, and what the server answers to it. */
    private val reported = mutableListOf<JSONObject>()
    private var answer = 204
    private val lost = mutableListOf<Pair<String, Int?>>()
    private val waiting = ArrayDeque<Runnable>()
    private val report by lazy {
        RemoteReport(Problem(JSONObject("""{"operation":"playback","code":"reported","film":"tt9000101","file":{"name":"Estacao.mkv"},
            "steps":[{"ago":1500,"step":"start"}]}"""), "Estação Norte", listOf("iara")) { "token" },
            waiting::add, { true }, { problem -> reported += problem.report; if (answer == 0) throw java.net.SocketTimeoutException("private"); answer },
            { kind, status -> lost += kind to status }) { panels.follow() }
    }
    private fun work() {
        while (waiting.isNotEmpty()) waiting.removeFirst().run()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    }

    private val panels: RemotePanels = RemotePanels({ name ->
        when (name) {
            "subtitles" -> RemotePanels.Source("Legenda") {
                trackSections(media, playback, look = { appearanceRow({ look }, customizing, true, { customizing = true }) { look = it } }) {}.filter { it.key != "audio" }
            }
            "quality" -> RemotePanels.Source("Qualidade") { listOf(PanelSection("quality", "Qualidade", quality)) }
            "episodes" -> seasons()
            "details" -> RemotePanels.Source("Detalhes") { detailsPanel(film, "T1E2 · Plataforma 2") { nowPlaying } }
            "options" -> RemotePanels.Source("Opções") {
                remoteOptions({ speedSection(speed) { speed = it } }, picture = null, volume = volume, report = { report })
            }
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
        ask("take", sent.last().getString("name")) { put("sample", sample).put("row", row).more() }
    private fun take(label: String) = take(sent.last().rows().single { it.getString("label") == label }.getInt("row"))
    private fun back() = ask("back", sent.last().getString("name")) { put("sample", sent.last().getLong("sample")) }
    private fun sections() = sent.last().getJSONArray("sections").objects()

    /** [counts] subtitles of each language, the one of the number [on] selected. */
    private fun subtitles(vararg counts: Pair<String, Int>, on: Int? = null) {
        val formats = counts.flatMap { (language, count) -> List(count) { language } }.mapIndexed { i, language ->
            Format.Builder().setId("$i").setSampleMimeType("text/vtt").setLanguage(language).build()
        }
        val group = TrackGroup(*formats.toTypedArray())
        tracks = Tracks(listOf(Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length) { it == on })))
    }

    /** The names went missing over 2,000 characters of a state frame. */
    @Test fun everyOneOfSixtySubtitlesHasItsNameBehindTheArrowOfItsLanguage() {
        subtitles("fr" to 20, "pt-BR" to 20, "es" to 10, "de" to 10)
        ask("open")
        val first = sent.single()
        assertEquals("p1", first.getString("controller"))
        assertEquals("Legenda", first.getString("title"))
        val labels = first.labels()
        // The languages after hers, by name.
        assertEquals(listOf("Desligada", "Português", "Espanhol", "Alemão", "Francês"), labels.filterNot { it == "Aparência" })
        assertTrue(first.rows().first().getBoolean("selected"))
        assertFalse(first.rows().first().has("versions"))
        val portuguese = first.rows()[1]
        assertEquals("""{"code":"PT","flag":"BR"}""", portuguese.getJSONObject("mark").toString())
        // A remote from before knows no arrow: the row picks the language, and does not open a page.
        assertFalse(portuguese.has("opens"))
        take("Português")
        assertEquals(20, media.trackSelectionParameters.overrides.values.single().trackIndices.single())
        val seen = mutableSetOf<String>()
        for (line in first.rows().filter { it.has("versions") }) {
            take(line.getInt("versions"))
            assertEquals(line.getString("label") to "Legenda", sent.last().run { getString("title") to getString("back") })
            seen += sent.last().labels()
            back()
            assertEquals("Legenda", sent.last().getString("title"))
        }
        assertEquals(60, seen.count { Regex("(Francês|Português|Espanhol|Alemão) \\d+").matches(it) })
    }

    @Test fun aPickMovesTheCheckAndARowOfAnOldSampleIsRefusedAndReadAgain() {
        subtitles("pt-BR" to 2, on = 0)
        ask("open")
        assertEquals(listOf("Desligada", "Português"), sent.last().labels().take(2))
        take(sent.last().rows()[1].getInt("versions"))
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

        // Another subtitle came, and the rows are others now: the TV had no time to say so.
        subtitles("es" to 1, "pt-BR" to 3, on = 2)
        media.trackSelectionParameters = media.trackSelectionParameters.buildUpon().clearOverrides().build()
        take(0, sample)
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
        take("Personalizar")
        fun slider(name: String = "Altura da legenda") = sections().mapNotNull { it.optJSONObject("slider") }.single { it.getString("name") == name }
        // A step that is no whole number goes in parts of one.
        take(slider("Tamanho").getInt("row")) { put("value", 875) }
        assertEquals(87.5f, look.scale)
        assertEquals("87,5%" to 10, slider("Tamanho").run { getString("said") to getInt("parts") })
        take(slider().getInt("row")) { put("value", 300) }
        assertEquals("80%", look.position)
        assertEquals("80%", slider().getString("said"))
        // A row that says no value moves nothing.
        take(slider().getInt("row"))
        assertEquals("80%", look.position)
        take("Amarelo clássico")
        assertEquals("#FFEB3B", look.color)
        // "Outra cor" is a page of its own, with the TV's sliders.
        take(sent.last().rows().first { it.getString("label") == "Outra cor" }.getInt("row"))
        assertEquals("Cor do texto", sent.last().getString("title"))
        take(slider("Matiz").getInt("row")) { put("value", 210) }
        assertEquals("210°", slider("Matiz").getString("said"))
    }

    @Test fun eachPhoneHasItsOwnPageAndOneThatLeftHearsNothing() {
        subtitles("fr" to 2, "pt-BR" to 1)
        ask("open")
        ask("open", phone = "p2")
        take(sent.last().rows().single { it.optString("label") == "Francês" }.getInt("versions"), sent.first().getLong("sample"))
        assertEquals("p1" to "Francês", sent.last().run { getString("controller") to getString("title") })
        panels.keep(setOf("p2"))
        sent.clear()
        subtitles("fr" to 2, "pt-BR" to 2)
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

    @Test fun eachPhoneLooksAtItsOwnSeason() {
        ask("open", "episodes")
        ask("open", "episodes", "p2")
        val sample = sent.first().getLong("sample")
        ask("take", "episodes") { put("sample", sample).put("row", 0).put("by", 1) }
        assertEquals("p1", sent.last().getString("controller"))
        fun season() = sections().first().getJSONObject("stepper").getString("value")
        assertEquals("Temporada 2", season())
        assertEquals(listOf("T2E1", "T2E2"), sent.last().labels())
        assertTrue(sent.last().rows().last().getBoolean("disabled"))
        val count = sent.size
        panels.follow()
        assertEquals("The other phone stays at its own", count, sent.size)
        // The numbers she had were of the other season's.
        ask("take", "episodes") { put("sample", sample).put("row", 0).put("by", 1) }
        assertEquals("Temporada 2", season())
    }

    @Test fun detalhesGoesAsThePlayerSaysItWithTheTechnicalPageClosed() {
        ask("open", "details")
        val (about, playing) = sections()
        fun facts(section: JSONObject) = section.getJSONArray("facts").objects()
        assertEquals("""{"value":"Estação Norte","kind":"title"}""", facts(about)[0].toString())
        assertEquals("""{"value":"T1E2 · Plataforma 2","kind":"subtitle"}""", facts(about)[1].toString())
        assertEquals("""{"value":"2015","kind":"quiet","seal":"14"}""", facts(about)[2].toString())
        assertEquals("Nota prevista: 4,5 de 5 estrelas", facts(about)[3].run { getString("value").take(getInt("marked")) })
        assertEquals("""{"value":"Lia Prado","label":"Direção"}""", facts(about)[4].toString())
        assertEquals("Em reprodução", playing.getString("title"))
        assertEquals("1080p", playing.getJSONObject("card").getString("quality"))
        assertEquals("1080p, áudio em inglês", playing.getJSONObject("card").getString("spoken"))
        take("Dados técnicos")
        assertEquals("Detalhes", sent.last().getString("back"))
        assertEquals("""{"value":"Estacao.Norte.S01E02.mkv","label":"Arquivo","kind":"file"}""",
            facts(sections().single()).single { it.getString("label") == "Arquivo" }.toString())
        // Another source took over: the page stays, and says it.
        nowPlaying = NowPlaying(nowPlaying.detail, nowPlaying.listener, previous = PlaybackRecovery.LeftSource.UNOPENED)
        panels.first()
        panels.follow()
        assertEquals("""["no lugar de uma fonte que não abriu"]""", facts(sections().single())[0].getJSONArray("notes").toString())
    }

    @Test fun opcoesHasOnlyWhatServesWhoHoldsThePhone() {
        ask("open", "options")
        assertEquals(listOf("Velocidade", "Volume do filme", "Relatar problema"), sent.last().labels())
        assertEquals(listOf("Normal", "100%", ""), sent.last().rows().map { it.optString("note") })
        take("Velocidade")
        take("1,5×")
        assertEquals(1.5f, speed)
        assertTrue(sent.last().rows().single { it.getString("label") == "1,5×" }.getBoolean("selected"))
        back()
        assertEquals("1,5×", sent.last().rows().first().getString("note"))
    }

    @Test fun theFilmsVolumeGoesFromNoneToTwiceAndSaysWhyWhenItCannotMove() {
        ask("open", "options")
        take("Volume do filme")
        fun slider() = sections().single().getJSONObject("slider")
        assertEquals("0 200 10 100%", slider().run { "${getInt("min")} ${getInt("max")} ${getInt("step")} ${getString("said")}" })
        take(slider().getInt("row")) { put("value", 200) }
        assertEquals(200, volume.level)
        assertEquals(listOf("Mudo", "Voltar a 100%"), sections().single().getJSONArray("under").objects().map { it.getString("label") })
        volume.heard(Format.Builder().setSampleMimeType("audio/eac3").build())
        work()
        panels.follow()
        assertFalse(sections().single().has("slider"))
        assertEquals("O som vai direto para a soundbar ou o receiver. Mude o volume por lá.", sections().single().getString("note"))
    }

    /** She sees all that goes before it goes, as on the TV's sheet, and hears whether it did. */
    @Test fun aProblemIsReportedFromThePhone() {
        answer = 500
        ask("open", "options")
        take("Relatar problema")
        fun send() = sent.last().rows().last()
        assertEquals("Enviar", send().getString("label"))
        assertTrue("Not before the server says whose it is", send().getBoolean("disabled"))
        work()
        assertFalse(send().has("disabled"))
        val facts = sections().first { it.getString("title") == "O que vai junto" }.getJSONArray("facts").objects()
        assertTrue(facts.any { it.getString("label") == "Código" && it.getString("value") == "reported" })
        take("Arquivo e últimos passos")
        assertTrue("${sent.last()}", sent.last().toString().contains("1,5 s antes · start"))
        back()
        assertTrue(reported.isEmpty())
        take("Enviar")
        assertEquals("Enviando…", send().getString("label"))
        // A source that failed while she read does not take the page away.
        version = 2
        panels.first()
        work()
        assertTrue("${sent.last()}", sent.last().toString().contains("Não deu para enviar"))
        answer = 0
        take("Enviar")
        work()
        // The kind of each failure, and nothing of its words.
        assertEquals(listOf("refused" to 500, "socket_timeout_exception" to null), lost)
        answer = 204
        take("Enviar")
        work()
        assertEquals(3, reported.size)
        assertEquals("Problema enviado. Obrigado!", sections().single().getString("note"))
    }
}
