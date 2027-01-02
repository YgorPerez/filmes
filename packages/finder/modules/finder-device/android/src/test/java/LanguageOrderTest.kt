package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** An automatic play asks for the profile's language first, refreshes once, then plays another (#2607). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class LanguageOrderTest {
    @get:Rule val screens = Screens()
    @org.junit.After fun lets() = goesOn()
    /** A link that broke: its player asks for nothing, and the film stays where it was. */
    private fun stands() {
        PlayerEvents.held = PlayerEvents.Held(0, loading = false, state = Player.STATE_IDLE)
        PlayerEvents.at = 5_000
    }
    private fun goesOn() {
        PlayerEvents.held = null
        PlayerEvents.at = null
    }
    open class Viewing : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        /** How often the store asked for its key: once for each record it opens or seals. */
        var opened = 0
        // One key for every activity of a test: a second play reads what the first saved.
        override val store by lazy { FinderStore(this) { opened++; key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
        val beside = mutableListOf<Pair<JSONObject, (JSONObject) -> Unit>>()
        override fun requestAlternative(body: JSONObject, cancel: RaceCancel?, done: (JSONObject) -> Unit) {
            val asked = JSONObject(body.toString())
            beside += asked to done
            cancel?.onCancel { dropped += asked }
        }
        /** Those of [beside] that the play no longer waits for. */
        val dropped = mutableSetOf<JSONObject>()
        companion object {
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private val german = "d".repeat(64)
    private val secondGerman = "e".repeat(64)
    private val english = "a".repeat(64)

    private fun viewing(audio: String, more: String = "") = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
        "playbackProfile":{$more"preferredAudioLanguage":"$audio","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
        "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")

    private fun open(audio: String = "de", tv: Boolean = false): Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(Viewing::class.java, viewing(audio)).get()
    }

    private fun openOnly(vararg list: String, tv: Boolean = false, more: JSONObject = JSONObject()): Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        val intent = viewing(list.first(), """"audioLanguages":${JSONArray(list.toList())},"onlyAudioLanguages":true,""")
        val said = JSONObject(intent.getStringExtra("viewing")!!)
        more.keys().forEach { said.put(it, more.get(it)) }
        return screens.open(Viewing::class.java, intent.putExtra("viewing", said.toString())).get()
    }

    private fun source(n: Int, file: String, vararg audio: String) = JSONObject()
        .put("url", "https://fixture.test/$n").put("next", n).put("sources", JSONArray("[1,2,3]"))
        .put("fileId", file).put("audio", JSONArray(audio.toList()))

    private fun Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun Viewing.shown(text: String) = screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains(text) }
    private fun Viewing.reply(answer: JSONObject) {
        this.answer(answer)
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun ready() = PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
    private fun error() {
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun phoneTriesTheProfileLanguageRefreshesOnceThenPlaysAnother() = preferredFirst(false)

    @Test fun tvTriesTheProfileLanguageRefreshesOnceThenPlaysAnother() = preferredFirst(true)

    private fun preferredFirst(tv: Boolean) {
        val viewing = open(tv = tv)
        val first = viewing.asked.last()
        assertEquals("de", first.getString("requestedAudio"))
        assertEquals("de", first.getString("audio"))
        viewing.reply(source(1, german, "de"))
        ready()
        error()
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        assertEquals("""["$german"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.reply(JSONObject().put("error", "no_source"))
        val refresh = viewing.asked.last()
        assertTrue(refresh.getBoolean("refresh"))
        assertEquals("de", refresh.getString("requestedAudio"))
        assertTrue(viewing.shown("Atualizando fontes para áudio em Alemão"))
        viewing.reply(JSONObject().put("sourceDetails", JSONArray()
            .put(JSONObject().put("next", 1).put("fileId", german).put("audio", JSONArray("[\"de\"]")))
            .put(JSONObject().put("next", 2).put("fileId", english).put("audio", JSONArray("[\"en\"]")))
            .put(JSONObject().put("next", 3).put("fileId", secondGerman).put("audio", JSONArray("[\"de\"]")))))
        val again = viewing.asked.last()
        assertFalse(again.has("refresh"))
        assertEquals("de", again.getString("requestedAudio"))
        viewing.reply(source(3, secondGerman, "de"))
        ready()
        assertEquals("https://fixture.test/3", viewing.player().url)
        error()
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        viewing.reply(JSONObject().put("error", "no_source"))
        // Refreshed once already: another language plays, with no prompt.
        val other = viewing.asked.last()
        assertFalse(other.has("requestedAudio"))
        assertFalse(other.has("refresh"))
        assertEquals("de", other.getString("audio"))
        viewing.reply(source(2, english, "en"))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
        assertEquals(6, viewing.asked.size)
        assertFalse(viewing.screen().allViews.filterIsInstance<Button>().any { it.isShown && it.text == "Trocar fonte" })
    }

    @Test fun withoutAFileInTheLanguageNoRefreshHappens() {
        val viewing = open()
        viewing.reply(JSONObject().put("error", "no_source"))
        val other = viewing.asked.last()
        assertEquals(2, viewing.asked.size)
        assertFalse(other.has("requestedAudio"))
        assertFalse(other.has("refresh"))
        viewing.reply(source(1, english, "en"))
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    @Test fun aRefreshWithNothingNewPlaysAnotherLanguage() {
        val viewing = open()
        viewing.reply(source(1, german, "de"))
        ready()
        error()
        viewing.reply(JSONObject().put("error", "no_source"))
        assertTrue(viewing.asked.last().getBoolean("refresh"))
        viewing.reply(JSONObject().put("sourceDetails", JSONArray()
            .put(JSONObject().put("next", 1).put("fileId", german).put("audio", JSONArray("[\"de\"]")))
            .put(JSONObject().put("next", 2).put("fileId", english).put("audio", JSONArray("[\"en\"]")))))
        assertFalse(viewing.asked.last().has("requestedAudio"))
        assertEquals(4, viewing.asked.size)
    }

    @Test fun theLastStepOfTheLanguageKeepsGoing() {
        val viewing = open()
        viewing.reply(JSONObject("""{"advance":{"next":1,"fileId":"$german","reason":"no_source","remaining":0}}"""))
        assertTrue(viewing.asked.last().getBoolean("refresh"))
    }

    @Test fun aProfileThatAsksForTheOriginalAsksForNoLanguage() {
        val viewing = open("original")
        assertEquals("original", viewing.asked.last().getString("audio"))
        assertFalse(viewing.asked.last().has("requestedAudio"))
    }

    /** #3937: once her first language ran out, her next one plays, and no other. */
    @Test fun withOnlyTheseTheNextOfHerLanguagesPlaysAndNoOther() {
        val viewing = openOnly("de", "it", "en")
        val hindi = "b".repeat(64)
        val italian = "c".repeat(64)
        val secondItalian = "f".repeat(64)
        val files = listed(german to "de", hindi to "hi", english to "en", italian to "it", secondItalian to "it")
            .put(JSONObject().put("next", 6).put("fileId", secondGerman).put("audio", JSONArray()))
        assertEquals("""["de","it","en"]""", viewing.asked.last().getJSONArray("acceptedAudio").toString())
        val numbers = JSONArray("[1,2,3,4,5,6]")
        viewing.reply(source(1, german, "de").put("sources", numbers).put("sourceDetails", files))
        ready()
        error()
        viewing.reply(JSONObject().put("error", "no_source"))
        viewing.reply(JSONObject().put("sourceDetails", files))
        // Any of hers may play now: the server is told so.
        val other = viewing.asked.last()
        assertFalse(other.has("requestedAudio"))
        assertTrue(other.has("acceptedAudio"))
        viewing.reply(source(4, italian, "it").put("sources", numbers).put("sourceDetails", files))
        ready()
        error()
        val beside = viewing.beside.map { it.first.getString("expectedFile") }
        assertFalse(hindi in beside)
        assertFalse(secondGerman in beside)
        assertFalse(english in beside)
    }

    @Test fun withOnlyTheseNothingInHerLanguagesIsAFailureThatSaysSo() {
        val viewing = openOnly("de")
        viewing.reply(JSONObject().put("error", "no_source"))
        assertTrue(viewing.asked.last().has("acceptedAudio"))
        viewing.reply(JSONObject().put("error", "no_source"))
        assertTrue(viewing.shown("nos seus idiomas de áudio"))
    }

    private val korean = "b".repeat(64)
    private val nothing get() = JSONObject().put("error", "no_source").put("status", 404)
    private val question get() = nothing.put("asks", JSONObject().put("message", "Quer assistir em outro idioma?").put("languages",
        JSONArray("""[{"code":"ko","label":"Coreano (original)"},{"code":"en","label":"Inglês"},{"label":"Assistir em outro idioma"}]""")))

    @Test fun phoneAsksBeforeAnotherLanguagePlays() = asksFirst(false)

    @Test fun tvAsksBeforeAnotherLanguagePlays() = asksFirst(true)

    /** Nothing plays until she takes one, and hers stay ahead of all the others (#3940). */
    private fun asksFirst(tv: Boolean) {
        val viewing = openOnly("de", tv = tv)
        viewing.reply(nothing)
        assertFalse(viewing.asked.last().has("requestedAudio"))
        viewing.reply(question)
        val before = viewing.asked.size
        idle()
        assertEquals(before, viewing.asked.size)
        assertTrue(viewing.shown("Quer assistir em outro idioma?"))
        assertTrue(viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
        assertNotNull(viewing.button("Inglês"))
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, viewing.message("Quer assistir em outro idioma?"))
        if (tv) {
            assertTrue(viewing.button("Coreano (original)")!!.hasFocus())
            viewing.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN))
            assertTrue(viewing.button("Inglês")!!.hasFocus())
        }
        viewing.button("Coreano (original)")!!.performClick()
        val asked = viewing.asked.last()
        assertEquals("ko", asked.getString("requestedAudio"))
        assertEquals("""["ko","de"]""", asked.getJSONArray("acceptedAudio").toString())
        assertNull(viewing.button("Inglês"))
        // The steps of the search are not read one by one.
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_NONE, viewing.message("Procurando"))
        viewing.reply(source(1, korean, "ko"))
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    private fun Viewing.message(text: String) = screen().allViews.filterIsInstance<TextView>()
        .first { it.isShown && it.text.contains(text) }.accessibilityLiveRegion

    @Test fun anEpisodeThatHasNotAiredOffersTheLastOneOnThePhone() = lastAired(false)

    @Test fun anEpisodeThatHasNotAiredOffersTheLastOneOnTheTv() = lastAired(true)

    @Test fun aConfirmedTitleTakesThePlaceOfAnEpisodeThatHasNotAired() {
        val message = "Este episódio ainda não estreou"
        val viewing = openOnly("de", tv = true)
        viewing.reply(nothing)
        viewing.reply(JSONObject().put("error", "no_source").put("status", 404).put("notAired", JSONObject().put("message", message)
            .put("last", JSONObject("""{"episode":"tt9050711","season":1,"number":1,"title":"Chegada","code":"T1E1","label":"Assistir"}"""))))
        assertTrue(viewing.shown(message))
        viewing.receive(JSONObject().put("type", "title").put("replace", true).put("film", "tt9000102").put("chooser", "bruno"))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("tt9000102", viewing.asked.last().getString("film"))
        assertFalse(viewing.shown(message))
    }

    /** The server's words and one press (#4920), and no Relatório de falha. */
    private fun lastAired(tv: Boolean) {
        val message = "Este episódio ainda não estreou · Estreia em 27 nov"
        val label = "Assistir ao último que estreou · T1E1"
        val viewing = openOnly("de", tv = tv, more = JSONObject("""{"film":"tt9050701",
            "episode":{"episode":"tt9050712","season":1,"number":2,"title":"A Maré Volta","code":"T1E2"}}"""))
        viewing.reply(nothing)
        viewing.reply(JSONObject().put("error", "no_source").put("status", 404).put("notAired", JSONObject().put("message", message)
            .put("last", JSONObject("""{"episode":"tt9050711","season":1,"number":1,"title":"Chegada","code":"T1E1"}""")
                .put("label", label))))
        assertTrue(viewing.shown(message))
        assertTrue(viewing.shown("Tentar novamente"))
        val button = viewing.button(label)!!
        if (tv) assertTrue(button.hasFocus())
        button.performClick()
        assertEquals("tt9050711", viewing.asked.last().getString("episodeId"))
    }

    @Test fun aFileThatNamesNoLanguagePlaysOnceSheTakesAny() {
        val viewing = openOnly("de")
        viewing.reply(nothing)
        viewing.reply(question)
        viewing.button("Assistir em outro idioma")!!.performClick()
        val asked = viewing.asked.last()
        assertFalse(asked.has("acceptedAudio"))
        assertFalse(asked.has("requestedAudio"))
        assertEquals("de", asked.getString("avoidAudio"))
    }

    /** What the server says when one key was slow with the last file of hers and another refused it. */
    private fun JSONObject.slow() = put("tried", 1).put("failures", JSONObject().put(german, "file_stalled"))
    private val Viewing.leftOut get() = asked.last().getJSONArray("failedFiles").toString()

    @Test fun afterALastFileThatWasOnlySlowSheIsAskedAndTheOneSheTakesPlays() {
        val viewing = openOnly("de")
        viewing.reply(nothing.slow())
        assertFalse(viewing.asked.last().has("requestedAudio"))
        assertEquals("""["$german"]""", viewing.leftOut)
        viewing.reply(question.slow())
        val before = viewing.asked.size
        idle()
        assertEquals(before, viewing.asked.size)
        assertTrue(viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
        viewing.button("Inglês")!!.performClick()
        assertEquals("en", viewing.asked.last().getString("requestedAudio"))
        viewing.reply(source(2, english, "en"))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
    }

    @Test fun afterALastFileThatWasOnlySlowSheMayLeaveAndNothingIsRequested() {
        val viewing = openOnly("de")
        viewing.reply(nothing.slow())
        viewing.reply(question.slow())
        assertNotNull(viewing.button("Inglês"))
        val before = viewing.asked.size
        viewing.screen().allViews.filterIsInstance<Button>().first { "Voltar" in listOf(it.text.toString(), it.contentDescription?.toString()) }.performClick()
        idle()
        assertTrue(viewing.isFinishing)
        assertEquals(before, viewing.asked.size)
    }

    @Test fun afterALastFileThatWasOnlySlowAnotherLanguagePlaysWhereItMay() {
        val viewing = open()
        viewing.reply(nothing.slow())
        val other = viewing.asked.last()
        assertFalse(other.has("requestedAudio"))
        assertEquals("""["$german"]""", viewing.leftOut)
        viewing.reply(source(2, english, "en"))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
    }

    /** The last file of hers broke here, so the server has not said yet what else the title has. */
    @Test fun afterHerLastFileBreaksTheServerSaysWhatToAsk() {
        val viewing = openOnly("de", "it")
        viewing.reply(nothing)
        viewing.reply(source(1, german, "it").put("sources", JSONArray("[1]")))
        ready()
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_DECODING_FAILED))
        idle()
        val asked = viewing.asked.last()
        assertEquals("""["$german"]""", asked.getJSONArray("failedFiles").toString())
        assertFalse(asked.has("requestedAudio"))
        viewing.reply(question)
        assertNotNull(viewing.button("Coreano (original)"))
        // An answer without the question ends the play, and is not asked for again.
        val before = viewing.asked.size
        viewing.button("Assistir em outro idioma")!!.performClick()
        viewing.reply(nothing)
        assertEquals(before + 1, viewing.asked.size)
    }

    /** Its link broke: the film has its 2 minutes first, and then the question comes by itself (#6036, #3940). */
    @Test fun afterTheLinkOfHerLastFileBreaksTheQuestionComesOnceTheTimeIsOver() {
        for (listed in 1..2) for (searchAsks in listOf(true, false)) for (tv in listOf(false, true)) {
            val case = "$listed listed, the search asks $searchAsks, tv $tv"
            val viewing = openOnly("de", "it", tv = tv)
            viewing.reply(nothing)
            val files = listOf(german, secondGerman).take(listed).mapIndexed { n, id ->
                JSONObject().put("next", n + 1).put("fileId", id).put("resolution", 1080).put("audio", JSONArray("[\"it\"]"))
            }
            viewing.reply(source(1, german, "it").put("sources", JSONArray((1..listed).toList())).put("sourceDetails", JSONArray(files))
                .put("remaining", if (searchAsks) 1 else 0))
            ready()
            stands()
            error()
            for (step in 0 until 8) if (viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null }) {
                if (viewing.beside.isNotEmpty()) viewing.beside.removeAt(0).second(nothing)
                else viewing.reply(if (searchAsks) question else nothing)
                shadowOf(Looper.getMainLooper()).idle()
            }
            assertEquals(case, "https://fixture.test/1", viewing.player().url)
            assertNull(case, viewing.button("Coreano (original)"))
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(125))
            if (viewing.button("Coreano (original)") == null) viewing.reply(question)
            assertNotNull(case, viewing.button("Coreano (original)"))
            assertTrue(case, viewing.says("A conexão com a fonte caiu e não voltou. Quer assistir em outro idioma, só neste título?"))
            assertTrue(case, viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
            goesOn()
            viewing.button("Coreano (original)")!!.performClick()
            assertEquals(case, "ko", viewing.asked.last().getString("requestedAudio"))
            screens.close(viewing)
        }
    }

    /** With no other language to offer, the end says what the film did. */
    @Test fun withNoQuestionToAskTheEndSaysWhyTheFilmStopped() {
        val viewing = openOnly("de", "it")
        viewing.reply(nothing)
        viewing.reply(source(1, german, "it").put("sources", JSONArray("[1]")).put("remaining", 0))
        ready()
        stands()
        error()
        for (step in 0 until 4) if (viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null }) viewing.reply(nothing)
        assertEquals("https://fixture.test/1", viewing.player().url)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(125))
        for (step in 0 until 3) if (!viewing.says("caiu e não voltou")) viewing.reply(nothing)
        assertTrue(viewing.says("A conexão com a fonte caiu e não voltou."))
    }
    private fun Viewing.says(text: String) = screen().allViews.any { it is android.widget.TextView && it.isShown && text in it.text }

    @Test fun theNextEpisodeAsksAgain() {
        val viewing = openOnly("de", more = JSONObject("""{"film":"tt9050701",
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}"""))
        viewing.reply(nothing)
        viewing.reply(question)
        viewing.button("Coreano (original)")!!.performClick()
        viewing.reply(source(1, korean, "ko").put("nextEpisode",
            JSONObject("""{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")))
        ready()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        val next = viewing.asked.last()
        assertEquals("tt9050714", next.getString("episodeId"))
        assertEquals("""["de"]""", next.getJSONArray("acceptedAudio").toString())
        assertEquals("de", next.getString("requestedAudio"))
    }

    @Test fun phoneKeepsOnlyTheseInTheEpisodeAfterAPick() = pickedEarlier(false)

    @Test fun tvKeepsOnlyTheseInTheEpisodeAfterAPick() = pickedEarlier(true)

    /** What she picked in Voz goes ahead of hers in the next episode, and no other language starts there (#3936). */
    private fun pickedEarlier(tv: Boolean) {
        val viewing = openOnly("de", "it", tv = tv, more = JSONObject("""{"film":"tt9050701",
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}"""))
        viewing.press("Voz")
        viewing.press("Italiano")
        val here = viewing.asked.last()
        assertEquals("it", here.getString("requestedAudio"))
        // Her pick is not limited in the episode she made it in.
        assertFalse(here.has("acceptedAudio"))
        viewing.reply(source(1, german, "it").put("nextEpisode",
            JSONObject("""{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")))
        ready()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        val next = viewing.asked.last()
        assertEquals("tt9050714", next.getString("episodeId"))
        assertEquals("it", next.getString("requestedAudio"))
        assertEquals("""["it","de"]""", next.getJSONArray("acceptedAudio").toString())
        // With nothing in any of them she is asked, and what she takes goes ahead of the pick.
        viewing.reply(nothing)
        viewing.reply(question)
        viewing.button("Coreano (original)")!!.performClick()
        val taken = viewing.asked.last()
        assertEquals("ko", taken.getString("requestedAudio"))
        assertEquals("""["ko","it","de"]""", taken.getJSONArray("acceptedAudio").toString())
    }

    private fun Viewing.press(name: String) {
        screen().allViews.filterIsInstance<Button>()
            .single { it.isShown && (it.contentDescription == name || it.text.lines().first() == name) }.performClick()
        idle()
    }

    @Test fun aProfileWithoutOnlyTheseAsksAsBefore() {
        assertFalse(open().asked.last().has("acceptedAudio"))
    }

    /** "Assistir em outro idioma" is hers: from then on any language plays. */
    @Test fun anotherLanguageSheAsksForIsNotLimited() {
        val language = PlaybackLanguage(JSONObject("""{"preferredAudioLanguage":"de","audioLanguages":["de"],"onlyAudioLanguages":true}"""))
        val hindi = JSONObject().put("audio", JSONArray().put("hi"))
        assertFalse(language.accepts(hindi))
        assertFalse(language.accepts(JSONObject()))
        language.avoid()
        assertTrue(language.accepts(hindi))
        assertFalse(language.write(JSONObject(), asking = true).has("acceptedAudio"))
    }

    @Test fun guessedEnglishIsNoLanguageOnATitleMadeInAnother() {
        val language = PlaybackLanguage(JSONObject("""{"preferredAudioLanguage":"en","audioLanguages":["en"],"onlyAudioLanguages":true}"""))
        val guess = JSONObject().put("audio", JSONArray().put("en")).put("assumedAudio", true)
        language.learn(JSONArray().put("pt"), null)
        assertFalse(language.accepts(guess))
        language.learn(JSONArray().put("en"), null)
        assertTrue(language.accepts(guess))
    }

    private fun listed(vararg files: Pair<String, String>) = JSONArray(files.mapIndexed { i, (file, audio) ->
        JSONObject().put("next", i + 1).put("fileId", file).put("audio", JSONArray().put(audio))
    })

    private fun Viewing.notice() = org.robolectric.shadows.ShadowToast.getTextOfLatestToast()

    @Test fun theOriginalIsLookedForInTheTitlesOwnLanguageOnceTheResolverSaysIt() {
        val viewing = open("original")
        val files = listed(german to "de", english to "en")
        viewing.reply(source(1, german, "de").put("originalAudio", JSONArray("[\"de\"]")).put("sourceDetails", files))
        ready()
        error()
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        viewing.reply(JSONObject().put("error", "no_source"))
        assertTrue(viewing.asked.last().getBoolean("refresh"))
        viewing.reply(JSONObject().put("sourceDetails", files))
        assertFalse(viewing.asked.last().has("requestedAudio"))
        viewing.reply(source(2, english, "en"))
        ready()
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", viewing.notice())
    }

    /** #6141: what the country speaks chooses the voice of a file, and nothing else. */
    @Test fun aGuessedOriginalAsksForNoLanguageAndSetsNoFileAside() {
        val viewing = open("original")
        val files = listed(german to "de", english to "en")
        viewing.reply(source(1, german, "de").put("guessedOriginal", JSONArray("[\"en\"]")).put("sourceDetails", files))
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertEquals(emptySet<String>(), viewing.store.setAside.ofAll("tt9000101", listOf("en")))
        error()
        assertFalse(viewing.asked.last().has("requestedAudio"))
        assertEquals("original", viewing.asked.last().getString("audio"))
    }

    @Test fun withNoFileInTheOriginalLanguageThePlaySaysSoAndGoesOn() {
        val viewing = open("original")
        viewing.reply(source(2, english, "en").put("originalAudio", JSONArray("[\"de\"]")).put("sourceDetails", listed(english to "en")))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", viewing.notice())
        assertEquals(1, viewing.asked.size)
    }

    @Test fun phoneStartsTheFirstReadyInHerLanguage() = firstReadyInHerLanguage(false)

    @Test fun tvStartsTheFirstReadyInHerLanguage() = firstReadyInHerLanguage(true)

    /** #3243: with a better German file still on its way, the one that is ready plays. */
    private fun firstReadyInHerLanguage(tv: Boolean) {
        val viewing = open(tv = tv)
        val files = listed(german to "de", english to "de", secondGerman to "de")
        viewing.reply(source(1, german, "de").put("sourceDetails", files))
        ready()
        error()
        assertEquals(listOf(english, secondGerman), viewing.beside.map { it.first.getString("expectedFile") })
        viewing.beside[1].second(source(3, secondGerman, "de").put("sourceDetails", files))
        // The game stays until the picture (#3238).
        assertTrue(viewing.screen().allViews.filterIsInstance<CutGame>().single().isShown)
        idle()
        assertEquals("https://fixture.test/3", viewing.player().url)
        assertFalse(viewing.shown(READY_WAIT))
        // The better one answers late: it waits beside, and the video goes on.
        viewing.beside[0].second(source(2, english, "de").put("sourceDetails", files))
        idle()
        assertEquals("https://fixture.test/3", viewing.player().url)
    }

    private class Listed(val file: String, val height: Int, val audio: String? = null, val shared: Boolean = false)

    /** The first of [files] fails: those the app then gets ready side by side. */
    private fun Viewing.besideAfterTheFirst(vararg files: Listed): List<String> {
        reply(source(1, files[0].file, "de").put("sources", JSONArray(files.indices.map { it + 1 })).put("sourceDetails", details(*files)))
        ready()
        error()
        return beside.map { it.first.getString("expectedFile") }
    }

    private fun details(vararg files: Listed) = JSONArray(files.mapIndexed { i, it ->
        JSONObject().put("next", i + 1).put("fileId", it.file).put("resolution", it.height)
            .put("audio", JSONArray(listOfNotNull(it.audio))).apply {
                if (it.shared) put("torrent", JSONObject().put("infoHash", it.file.take(40)).put("fileIdx", 1))
            }
    })

    /** #3844: the app cannot read it before it plays, and the server can. */
    @Test fun aFileThatNamesNoLanguageIsLeftToTheServerBeforeLowerOnesInHers() {
        val viewing = open()
        val files = arrayOf(Listed(german, 2160, "de"), Listed("c".repeat(64), 2160), Listed(secondGerman, 1080, "de"),
            Listed("b".repeat(64), 1080, "de"), Listed("f".repeat(64), 1080, "de"))
        assertTrue(viewing.besideAfterTheFirst(*files).isEmpty())
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        assertEquals("""["$german"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        // The server went on to a lower one, so that file had its turn: the others in hers go side by side again.
        viewing.reply(source(3, secondGerman, "de").put("sources", JSONArray("[1,2,3,4,5]")).put("sourceDetails", details(*files)))
        ready()
        error()
        assertEquals(listOf("b".repeat(64), "f".repeat(64)), viewing.beside.map { it.first.getString("expectedFile") })
    }

    @Test fun thoseInHersOfTheSameHeightGoBeforeOneThatNamesNoLanguage() {
        assertEquals(listOf(secondGerman, "b".repeat(64)), open().besideAfterTheFirst(Listed(german, 2160, "de"), Listed("c".repeat(64), 2160),
            Listed(secondGerman, 2160, "de"), Listed("b".repeat(64), 2160, "de"), Listed("f".repeat(64), 1080, "de")))
    }

    /** Nobody can read it before it plays: it waits until no file in hers is left. */
    @Test fun aTorrentThatNamesNoLanguageHoldsNobodyBack() {
        assertEquals(listOf(secondGerman, "b".repeat(64)), open().besideAfterTheFirst(Listed(german, 2160, "de"),
            Listed("c".repeat(64), 2160, shared = true), Listed(secondGerman, 1080, "de"), Listed("b".repeat(64), 1080, "de")))
    }

    @Test fun theLanguageSheStoppedWaitingForDoesNotPassInFront() {
        val viewing = open()
        viewing.button("Assistir em outro idioma")!!.performClick()
        idle()
        val files = listed("b".repeat(64) to "en", english to "en", german to "de")
        viewing.reply(source(1, "b".repeat(64), "en").put("sourceDetails", files))
        ready()
        error()
        assertEquals(listOf(english, german), viewing.beside.map { it.first.getString("expectedFile") })
        viewing.beside[1].second(source(3, german, "de").put("sourceDetails", files))
        idle()
        assertTrue(viewing.shown(READY_WAIT))
        viewing.beside[0].second(source(2, english, "en").put("sourceDetails", files))
        idle()
        assertEquals("https://fixture.test/2", viewing.player().url)
    }

    @Test fun phoneOffersAnotherLanguageWhileItLooksForHers() = anotherLanguage(false)

    @Test fun tvOffersAnotherLanguageWhileItLooksForHers() = anotherLanguage(true)

    private fun anotherLanguage(tv: Boolean) {
        val viewing = open(tv = tv)
        val button = viewing.screen().allViews.filterIsInstance<Button>().single { it.isShown && it.text == "Assistir em outro idioma" }
        assertTrue(viewing.screen().allViews.filterIsInstance<Button>().any { it.isShown && it.text == "Cancelar" })
        if (tv) assertTrue(viewing.screen().allViews.filterIsInstance<CutGame>().single().hasFocus())
        val late = viewing.answer
        button.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(viewing.asked.last().has("requestedAudio"))
        assertEquals("de", viewing.asked.last().getString("avoidAudio"))
        // What was on its way in her language changes nothing.
        late(source(1, german, "de"))
        viewing.reply(source(2, english, "en"))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
        assertFalse(viewing.shown("Assistir em outro idioma"))
    }

    @Test fun tvKeepsItsButtonsWhileAFileThatDidNotOpenGivesWay() = buttonsStay(true)

    @Test fun phoneKeepsItsButtonsWhileAFileThatDidNotOpenGivesWay() = buttonsStay(false)

    /** The winner of the race stops before its picture, and the search goes on with the files beside it (#4064). */
    private fun buttonsStay(tv: Boolean) {
        val files = (1..4).map { "$it".repeat(64) }
        fun file(n: Int) = source(n, files[n - 1], "de").put("sources", JSONArray("[1,2,3,4]"))
            .put("sourceDetails", listed(*files.map { it to "de" }.toTypedArray()))
        val viewing = open(tv = tv)
        viewing.reply(file(1))
        error()
        viewing.beside.first().second(file(2))
        idle()
        assertEquals("https://fixture.test/2", viewing.player().url)
        error()
        assertNotNull(viewing.button("Assistir em outro idioma"))
        assertNotNull(viewing.button("Cancelar"))
        viewing.beside[1].second(file(3))
        idle()
        ready()
        assertEquals("https://fixture.test/3", viewing.player().url)
        assertNull(viewing.button("Assistir em outro idioma"))
        assertNull(viewing.button("Cancelar"))
    }

    private fun Viewing.button(text: String) =
        screen().allViews.filterIsInstance<Button>().singleOrNull { it.isShown && it.text == text }
    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    /** An English file plays for want of a German one: the device says nothing of its connection. */
    private fun fellBack(tv: Boolean = false): Viewing {
        val viewing = open(tv = tv)
        viewing.reply(JSONObject().put("error", "no_source"))
        viewing.reply(source(2, english, "en"))
        ready()
        idle()
        return viewing
    }

    /** One round finds [german] and gets it ready. */
    private fun Viewing.round() {
        val (refresh, listing) = beside.last()
        assertTrue(refresh.getBoolean("refresh"))
        assertEquals("de", refresh.getString("requestedAudio"))
        listing(JSONObject().put("sources", JSONArray("[1,2]")).put("sourceDetails", listed(german to "de", english to "en")))
        val (request, answer) = beside.last()
        assertEquals(german, request.getString("expectedFile"))
        answer(source(1, german, "de"))
        idle()
    }

    @Test fun phoneSwitchesInPlaceToTheLanguageFoundBesideTheVideo() = foundBeside(false)

    @Test fun tvSwitchesInPlaceToTheLanguageFoundBesideTheVideo() = foundBeside(true)

    private fun foundBeside(tv: Boolean) {
        val viewing = fellBack(tv)
        assertTrue(viewing.beside.isEmpty())
        requireNotNull(viewing.button("Tentar em alemão")).performClick()
        assertTrue(viewing.shown("Procurando em alemão"))
        viewing.round()
        // Offered, never switched to on its own.
        assertEquals("https://fixture.test/2", viewing.player().url)
        requireNotNull(viewing.button("Trocar para alemão")).performClick()
        idle()
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertNull(viewing.button("Tentar em alemão"))
    }

    @Test fun aDeclinedLanguageIsNotLookedForAgain() {
        val viewing = fellBack()
        requireNotNull(viewing.button("Agora não")).performClick()
        assertNull(viewing.button("Tentar em alemão"))
        error()
        viewing.reply(source(3, secondGerman, "es"))
        ready()
        idle()
        assertNull(viewing.button("Tentar em alemão"))
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun onWifiTheSearchRunsByItselfAndLeavingItStops() {
        val connectivity = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        fun connected(transport: Int) = shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork,
            org.robolectric.shadows.ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(transport) })
        connected(android.net.NetworkCapabilities.TRANSPORT_WIFI)
        val viewing = fellBack()
        assertNull(viewing.button("Tentar em alemão"))
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(LanguageSearch.ROUNDS_MS[0]))
        assertEquals(1, viewing.beside.size)
        viewing.round()
        assertNotNull(viewing.button("Trocar para alemão"))
        connected(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        shadowOf(connectivity).networkCallbacks.forEach { it.onLost(requireNotNull(connectivity.activeNetwork)) }
        idle()
        assertNull(viewing.button("Trocar para alemão"))
    }

    @Test fun phoneSourceSheChoosesAsksForNoLanguage() = chosenSource(false)

    @Test fun tvSourceSheChoosesAsksForNoLanguage() = chosenSource(true)

    private fun chosenSource(tv: Boolean) {
        val viewing = open(tv = tv)
        viewing.reply(source(1, german, "de"))
        ready()
        for (start in listOf("Qualidade: ", "Ver todas as fontes"))
            viewing.screen().allViews.single { it.isShown && it.contentDescription?.startsWith(start) == true }.performClick()
        val choice = viewing.screen().allViews.filterIsInstance<SourceCardView>().first { it.isShown && it.contentDescription.startsWith("Fonte 2") }
        if (tv) {
            // The remote moves a focus, a finger does not; the row takes keys once it is laid out.
            InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue(choice.requestFocus())
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                choice.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        } else choice.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        val manual = viewing.asked.last()
        assertTrue(manual.getBoolean("manual"))
        assertFalse(manual.has("requestedAudio"))
        assertEquals("de", manual.getString("audio"))
    }

    @Test fun aReopenedPlayGoesToTheFileThatPlayedLast() {
        val first = open()
        first.reply(source(2, english, "en"))
        ready()
        first.finish()
        val again = open()
        val reopened = again.asked.last()
        assertEquals(english, reopened.getString("preferredFile"))
        // Nobody picked it: the resolver looks for her language ahead of it (#2705).
        assertFalse(reopened.has("pickedFile"))
        assertFalse(reopened.has("requestedAudio"))
        again.reply(source(2, english, "en"))
        ready()
        error()
        // Once it fails, the profile's language comes first again.
        assertFalse(again.asked.last().has("preferredFile"))
        assertEquals("de", again.asked.last().getString("requestedAudio"))
    }

    @Test fun theLastFileComesBackOnceHerLanguageRanOut() {
        val first = open()
        first.reply(source(2, english, "en"))
        ready()
        first.finish()
        val again = open()
        // The resolver put the German file ahead, and it does not open.
        again.reply(source(1, german, "de"))
        error()
        assertEquals("de", again.asked.last().getString("requestedAudio"))
        assertFalse(again.asked.last().has("preferredFile"))
        again.reply(JSONObject().put("error", "no_source"))
        again.reply(JSONObject().put("sourceDetails", listed(german to "de", english to "en")))
        assertFalse(again.asked.last().has("requestedAudio"))
        assertEquals(english, again.asked.last().getString("preferredFile"))
    }

    @Test fun aLanguageSheAcceptedIsTheOneVozMarksInAFileThatSaysTwo() {
        val profile = JSONObject("""{"preferredAudioLanguage":"de","audioLanguages":["de"],"onlyAudioLanguages":true}""")
        fun on(language: PlaybackLanguage) = voiceLines(Voices(said = listOf("pt", "en"), asked = language.asked, lists = LanguageLists.of(profile)))
            .run { lines.single { it.value == on }.label }
        assertEquals("Português", on(PlaybackLanguage(profile)))
        assertEquals("Inglês", on(PlaybackLanguage(profile, accepted = "en")))
        assertEquals("Português", on(PlaybackLanguage(profile, picked = "pt", accepted = "en")))
    }

    @Test fun everyTagOfALanguageIsTheSameLanguage() {
        for (tag in listOf("de", "de-AT", "deu", "ger", "GER", "de_DE")) {
            assertTrue(tag, speaksLanguage(JSONArray().put("en").put(tag), "de"))
            assertTrue(tag, speaksLanguage(JSONArray().put("de"), tag))
            val order = PlaybackLanguage(JSONObject().put("preferredAudioLanguage", "de"))
            order.offered(false, JSONArray().put(tag))
            assertTrue(tag, order.ranOut())
        }
        assertTrue(speaksLanguage(JSONArray().put("por"), "pt-BR"))
        assertFalse(speaksLanguage(JSONArray().put("en").put("").put("und"), "de"))
        assertFalse(speaksLanguage(null, "de"))
        assertFalse(speaksLanguage(JSONArray().put(""), ""))
    }
}
