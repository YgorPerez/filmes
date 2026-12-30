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
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import okhttp3.ResponseBody.Companion.toResponseBody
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
import java.time.Duration

/** The player's buttons while the title is on its way, and the way to the title's page (#3466). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class], qualifiers = "w960dp-h540dp-land-mdpi")
class LoadingChoicesTest {
    @get:Rule val screens = Screens()

    class Viewing : ViewingActivity() {
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor {
                if (it.request().url.encodedPath != "/api/legendas/late.vtt") throw java.io.IOException("offline")
                okhttp3.Response.Builder().request(it.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body("WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nChoveu.\n".toResponseBody()).build()
            }.build(), store)
        }
        val lookedUp = mutableListOf<String>()
        internal val found = mutableMapOf<String, FoundSubtitles>()
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            lookedUp += language
            return found[language] ?: FoundSubtitles(emptyList())
        }
        var pending: MutableList<Runnable>? = null
        override val torrentWorker = java.util.concurrent.Executor { task ->
            pending?.add(task) ?: task.run()
        }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
        companion object {
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private fun open(tv: Boolean, more: String = ""): Viewing {
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}$more}""")
        return screens.open(Viewing::class.java, intent).get()
    }

    private val episode = """,
        "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}"""

    private fun source(n: Int) = JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("sources", JSONArray("[1,2]"))
        .put("fileId", "$n".repeat(64)).put("audio", JSONArray("[\"en\"]"))

    private val Viewing.screen get() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private val Viewing.player get() = screen.allViews.filterIsInstance<PlayerView>().single().player!!
    private val Viewing.game get() = screen.allViews.filterIsInstance<CutGame>().single()
    private val Viewing.panel get() = screen.allViews.filterIsInstance<PlayerPanel>().single()
    private fun Viewing.bar(label: String) = screen.allViews.filterIsInstance<Button>().single { it.contentDescription == label }
    private fun Viewing.row(label: String) =
        panel.allViews.filterIsInstance<Button>().single { it.isShown && it.text.lines().first().removePrefix("✓  ") == label }
    private fun Viewing.texts() = screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
    private fun settle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun Viewing.reply(answer: JSONObject) {
        this.answer(answer)
        settle()
    }
    private fun ready() = PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
    private fun View.press() {
        performClick()
        settle()
    }
    private fun Viewing.key(code: Int) {
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) dispatchKeyEvent(KeyEvent(action, code))
        settle()
    }

    private fun tracks(type: Int, mime: String, vararg languages: String) = Tracks.Group(
        TrackGroup(type.toString(), *languages.map { Format.Builder().setSampleMimeType(mime).setLanguage(it).build() }.toTypedArray()),
        false, IntArray(languages.size) { C.FORMAT_HANDLED }, BooleanArray(languages.size))

    @Test fun theButtonsOfThePlayerAreThereWhileItLoadsInThePlacesTheyKeep() {
        val viewing = open(false)
        fun places() = listOf("Detalhes", "Voz", "Legenda", "Volume", "Opções").map { label ->
            val button = viewing.bar(label)
            assertTrue(label, button.isShown)
            IntArray(2).also(button::getLocationInWindow).toList()
        }
        val loading = places()
        assertFalse(viewing.bar("Reproduzir").isShown)
        fun seek() = viewing.screen.allViews.single { it.contentDescription == "Posição de reprodução" }
        assertFalse(seek().isShown)
        assertTrue("Cancelar" in viewing.texts())
        viewing.reply(source(1))
        ready()
        settle()
        assertEquals(loading, places())
        assertTrue(seek().isShown)
    }

    /** No button lies over another, nor over the game. */
    private fun apart() {
        val viewing = open(false)
        settle(6000)
        fun at(view: View) = android.graphics.Rect().also { assertTrue(view.getGlobalVisibleRect(it)) }
        val loading = viewing.screen.allViews.filterIsInstance<PlayerLoading>().single()
        assertEquals("Assistir em outro idioma", loading.action.text)
        val under = listOf(loading.action, loading.alternative, viewing.game)
        for (label in listOf("Voltar", "Detalhes", "Voz", "Legenda", "Volume", "Opções")) for (view in under)
            assertFalse("$label ${at(viewing.bar(label))} ${at(view)}", android.graphics.Rect.intersects(at(viewing.bar(label)), at(view)))
        viewing.screen.allViews.filterIsInstance<LevelBar>().filter { it.isShown }.forEach { level ->
            for (view in under) assertFalse("${at(level)} ${at(view)}", android.graphics.Rect.intersects(at(level), at(view)))
        }
    }

    @Config(qualifiers = "w640dp-h360dp-land-mdpi")
    @Test fun theyFitBesideTheGameOnAPhoneLyingDown() = apart()

    @Config(qualifiers = "w360dp-h640dp-port-mdpi")
    @Test fun theyFitUnderTheGameOnAPhoneStanding() = apart()

    @Test fun volumeIsTheSeriesAndLeavesTheDevicesAlone() {
        val device = RuntimeEnvironment.getApplication().getSystemService(android.media.AudioManager::class.java)
        val before = device.getStreamVolume(android.media.AudioManager.STREAM_MUSIC)
        val viewing = open(true, episode)
        // While the title is on its way, too.
        viewing.bar("Volume").press()
        repeat(6) { viewing.key(KeyEvent.KEYCODE_DPAD_LEFT) }
        viewing.reply(source(1))
        ready()
        settle()
        assertEquals(.4f, viewing.player.volume)
        viewing.row("Mudo").press()
        assertEquals(0f, viewing.player.volume)
        assertTrue(viewing.bar("Volume, mudo").isShown)
        for (key in listOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE))
            assertFalse(viewing.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key)))
        assertEquals(before, device.getStreamVolume(android.media.AudioManager.STREAM_MUSIC))
        screens.close(viewing)
        // The next episode, on another day: her level, and never muted.
        val next = open(true, episode.replace("tt9050713", "tt9050714"))
        assertTrue(next.bar("Volume").isShown)
        next.reply(source(1))
        assertEquals(.4f, next.player.volume)
    }

    @Config(qualifiers = "w640dp-h360dp-land-mdpi")
    @Test fun onThePhoneTheBarsVolumeIsTheSeriesAndLeavesTheDevicesAlone() {
        val device = RuntimeEnvironment.getApplication().getSystemService(android.media.AudioManager::class.java)
        val before = device.getStreamVolume(android.media.AudioManager.STREAM_MUSIC)
        fun Viewing.level() = screen.allViews.filterIsInstance<LevelBar>().single()
        val viewing = open(false, episode)
        settle()
        // While the title is on its way, too.
        assertTrue(viewing.level().isShown)
        repeat(6) { viewing.level().performAccessibilityAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD, null) }
        viewing.reply(source(1))
        ready()
        settle()
        assertEquals(.4f, viewing.player.volume)
        viewing.bar("Volume").press()
        assertEquals(0f, viewing.player.volume)
        assertTrue(viewing.bar("Volume, mudo").isShown)
        assertFalse(viewing.panel.isOpen)
        assertEquals(before, device.getStreamVolume(android.media.AudioManager.STREAM_MUSIC))
        screens.close(viewing)
        // The next episode, on another day: her level, and never muted.
        val next = open(false, episode.replace("tt9050713", "tt9050714"))
        next.reply(source(1))
        assertTrue(next.bar("Volume").isShown)
        assertEquals(4, next.level().progress)
        assertEquals(.4f, next.player.volume)
    }

    @Test fun aFailureTakesThemAway() {
        val viewing = open(false)
        viewing.reply(JSONObject().put("error", "provider_denied"))
        settle(500)
        assertFalse(viewing.bar("Voz").isShown)
        assertFalse(viewing.bar("Detalhes").isShown)
    }

    @Test fun anotherQualitySearchesAgainWithWhatFailedLeftOut() {
        val viewing = open(false)
        viewing.reply(JSONObject("""{"advance":{"next":2,"fileId":"${"1".repeat(64)}","reason":"no_source","remaining":4}}"""))
        val before = viewing.asked.size
        viewing.bar("Qualidade: Auto").press()
        // Nobody knows yet what the title has.
        assertEquals(listOf("✓  Automática", "4K", "1080p", "720p"),
            viewing.panel.allViews.filterIsInstance<Button>().filter { it.isShown && (it.tag as? String)?.startsWith("quality:") == true }.map { it.text.toString() }.toList())
        viewing.row("720p").press()
        assertEquals(before + 1, viewing.asked.size)
        val asked = viewing.asked.last()
        assertEquals(720, asked.getInt("exactQuality"))
        assertTrue(viewing.bar("Qualidade: 720p").isShown)
        assertEquals("1".repeat(64), asked.getJSONArray("failedFiles").getString(0))
        assertFalse(viewing.panel.isOpen)
        assertTrue("Procurando fonte" in viewing.texts())
    }

    @Test fun aSubtitleLanguageRestartsNothingAndTheTitleBeginsWithIt() {
        val viewing = open(true)
        viewing.bar("Legenda").press()
        assertTrue(viewing.row("Português").isSelected)
        viewing.row("Espanhol").press()
        assertTrue(viewing.panel.isOpen)
        assertTrue(viewing.row("Espanhol").isSelected)
        assertEquals(1, viewing.asked.size)
        viewing.reply(source(1))
        assertEquals(listOf("pt-BR", "es"), viewing.lookedUp)
        val text = tracks(C.TRACK_TYPE_TEXT, "text/vtt", "pt-BR", "es")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(tracks(C.TRACK_TYPE_AUDIO, "audio/mp4a-latm", "en"), text)))
        ready()
        assertEquals(listOf(1), viewing.player.trackSelectionParameters.overrides[text.mediaTrackGroup]?.trackIndices)
        assertEquals(1, viewing.asked.size)
        // The panel she opened stays, over the title.
        assertTrue(viewing.panel.isOpen)
    }

    private fun lists(vararg audio: String) = """,
        "playbackProfile":{"audioLanguages":${JSONArray(audio.toList())},"onlyAudioLanguages":true,"preferredAudioLanguage":"${audio[0]}",
        "fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","subtitleFallbacks":["en"],"onlySubtitleLanguages":true,
        "subtitlesOnlyWhenAudioDiffers":true}"""

    private fun Viewing.languages() = panel.allViews.filterIsInstance<Button>()
        .filter { it.isShown && it.text.isNotEmpty() }.map { it.text.toString() }.toList()

    @Test fun withSoEstesOnlyHerLanguagesAreOfferedAndTheOriginalSaysSoOnceItIsKnown() {
        val viewing = open(true, lists("original", "pt-BR"))
        viewing.bar("Voz").press()
        assertEquals(listOf("✓  Áudio original", "Português"), viewing.languages())
        // The answer says which one it is, before the picture.
        viewing.reply(source(1).put("originalAudio", JSONArray("[\"de\"]")))
        viewing.panel.refresh()
        assertEquals(listOf("Português", "✓  Alemão (original)"), viewing.languages())
        viewing.panel.close()
        viewing.bar("Legenda").press()
        assertEquals(listOf("Desligada", "✓  Português", "Inglês"), viewing.languages().take(3))
        assertFalse("Espanhol" in viewing.languages())
    }

    @Test fun theOriginalStillSaysSoWhileAnotherLanguageIsLookedFor() {
        val viewing = open(false)
        viewing.reply(source(1).put("originalAudio", JSONArray("[\"de\"]")))
        viewing.bar("Voz").press()
        viewing.row("Francês").press()
        viewing.bar("Voz").press()
        assertTrue(viewing.row("Francês").isSelected)
        assertFalse(viewing.row("Alemão (original)").isSelected)
    }

    @Test fun originalAudioStartsWhileTheSubtitleRequestIsPending() = late(false)
    @Test fun lateBrazilianDialogueAppearsWithoutReopeningTheVideo() = late(true)

    private fun late(dialogue: Boolean) {
        val viewing = open(true, lists("original"))
        val pending = mutableListOf<Runnable>()
        viewing.pending = pending
        viewing.reply(source(1).put("originalAudio", JSONArray("[\"en\"]")))
        while (viewing.screen.allViews.filterIsInstance<PlayerView>().none { it.player?.currentMediaItem != null }) {
            pending.removeAt(0).run()
            settle()
        }
        assertTrue(viewing.lookedUp.isEmpty())
        val audio = tracks(C.TRACK_TYPE_AUDIO, "audio/mp4a-latm", "pt", "en")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio)))
        ready()
        PlayerEvents.listener.onRenderedFirstFrame()
        val first = viewing.player.currentMediaItem
        assertEquals(listOf(1), viewing.player.trackSelectionParameters.overrides[audio.mediaTrackGroup]?.trackIndices)
        if (dialogue) viewing.found["pt-BR"] = FoundSubtitles(ExternalSubtitle.list(JSONArray(
            """[{"url":"/api/legendas/late.vtt","language":"pt-BR","match":"imdb"}]""")))
        viewing.pending = null
        pending.forEach { it.run() }
        settle()
        assertEquals(listOf("pt-BR"), viewing.lookedUp)
        assertEquals(first, viewing.player.currentMediaItem)
        assertEquals(listOf(1), viewing.player.trackSelectionParameters.overrides[audio.mediaTrackGroup]?.trackIndices)
        if (dialogue) {
            assertEquals("Choveu.", viewing.player.currentCues.cues.firstOrNull()?.text?.toString())
            viewing.bar("Legenda").press()
            viewing.row("Desligada").press()
            assertTrue(viewing.player.currentCues.cues.isEmpty())
        }
    }

    @Test fun desligadaBeforeTheFirstFrameStartsWithoutSubtitles() {
        val viewing = open(true)
        viewing.bar("Legenda").press()
        viewing.row("Desligada").press()
        viewing.reply(source(1))
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(tracks(C.TRACK_TYPE_TEXT, "text/vtt", "pt-BR"))))
        ready()
        assertTrue(C.TRACK_TYPE_TEXT in viewing.player.trackSelectionParameters.disabledTrackTypes)
    }

    // Keep the opening frame inside the four-second cue. Robolectric can consume the whole silent film on prepare.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aLanguageChosenOnceTheFileIsOpeningBringsItsSubtitles() {
        val viewing = open(true)
        viewing.found["es"] = FoundSubtitles(ExternalSubtitle.list(JSONArray(
            """[{"url":"/api/legendas/late.vtt","language":"es","match":"imdb"}]""")))
        viewing.reply(source(1))
        val first = viewing.player.currentMediaItem
        assertEquals(listOf("pt-BR"), viewing.lookedUp)
        viewing.bar("Legenda").press()
        viewing.row("Espanhol").press()
        assertEquals(listOf("pt-BR", "es"), viewing.lookedUp)
        assertSame(first, viewing.player.currentMediaItem)
        assertEquals("Choveu.", viewing.player.currentCues.cues.firstOrNull()?.text?.toString())
        assertEquals(1, viewing.asked.size)
    }

    @Test fun anOpenPanelHoldsTheGameAndKeepsItsSequence() {
        val viewing = open(true)
        viewing.key(KeyEvent.KEYCODE_DPAD_CENTER)
        settle(750)
        viewing.key(KeyEvent.KEYCODE_DPAD_CENTER)
        val scored = viewing.game.text.toString()
        assertTrue(scored, "Sequência 1" in scored)
        // The next cut would be right half a turn from now; a panel open for any time in between does not count.
        settle(CutRules.period(1) / 4)
        viewing.bar("Voz").press()
        settle(7_340)
        viewing.game.press()
        assertEquals(scored, viewing.game.text.toString())
        viewing.key(KeyEvent.KEYCODE_BACK)
        assertFalse(viewing.panel.isOpen)
        assertFalse(viewing.isFinishing)
        settle(CutRules.period(1) / 4)
        viewing.game.press()
        assertTrue(viewing.game.text.toString(), "Sequência 2" in viewing.game.text)
    }

    @Test fun onTheTvArrowsReachEveryButtonAndOkStaysTheGamesUntilThen() {
        val viewing = open(true)
        assertTrue(viewing.game.hasFocus())
        viewing.key(KeyEvent.KEYCODE_DPAD_UP)
        assertTrue(viewing.bar("Detalhes").hasFocus())
        // The steps go on under it, and it keeps the remote.
        settle(1000)
        assertTrue(viewing.bar("Detalhes").hasFocus())
        viewing.key(KeyEvent.KEYCODE_DPAD_DOWN)
        assertTrue(viewing.game.hasFocus())
        viewing.key(KeyEvent.KEYCODE_DPAD_DOWN)
        val loading = viewing.screen.allViews.filterIsInstance<PlayerLoading>().single()
        assertTrue(loading.action.hasFocus())
        repeat(2) { if (!viewing.bar("Volume").hasFocus()) viewing.key(KeyEvent.KEYCODE_DPAD_DOWN) }
        assertTrue(viewing.bar("Volume").hasFocus())
        // Sideways is Android's own search, which the window runs when the player does not take the key.
        assertFalse(viewing.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)))
        val row = listOf("Volume", "Qualidade: Auto", "Voz", "Legenda").map { viewing.bar(it) }
        for ((from, to) in row.zipWithNext()) assertSame(to, from.focusSearch(View.FOCUS_RIGHT))
        // Qualidade opens on the choice in use, and Back returns to its button (#3653).
        assertTrue(row[1].requestFocus())
        viewing.key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertEquals("✓  Automática", (viewing.panel.findFocus() as Button).text.toString())
        viewing.key(KeyEvent.KEYCODE_BACK)
        assertFalse(viewing.panel.isOpen)
        assertTrue(row[1].hasFocus())
        assertTrue(viewing.bar("Voz").requestFocus())
        viewing.key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(viewing.panel.isOpen)
        // The steps under the panel leave the focus in it.
        settle(1000)
        assertTrue(viewing.panel.hasFocus())
        viewing.key(KeyEvent.KEYCODE_BACK)
        assertTrue(viewing.bar("Voz").hasFocus())
        // The title starts and the button she is on keeps the focus.
        viewing.reply(source(1))
        ready()
        settle()
        assertTrue(viewing.bar("Voz").hasFocus())
    }

    private fun details(run: (MutableList<JSONObject>) -> Unit) {
        val opened = mutableListOf<JSONObject>()
        PlaybackSettingsLink.details = { opened += JSONObject(it) }
        try {
            run(opened)
        } finally {
            PlaybackSettingsLink.details = null
        }
    }

    @Test fun verMaisDetalhesClosesTheSearchAndOpensTheEpisodesPage() = details { opened ->
        val viewing = open(false, episode)
        viewing.bar("Detalhes").press()
        assertFalse("Em reprodução" in viewing.texts())
        viewing.row("Ver mais detalhes").press()
        assertEquals("tt9050701", opened.single().getString("film"))
        assertEquals("T2E1", opened.single().getString("code"))
        assertTrue(viewing.isFinishing)
    }

    @Test fun duringTheFilmVerMaisDetalhesComesBeforeTheFilmAndKeepsThePlace() = details { opened ->
        val viewing = open(true)
        viewing.reply(source(1))
        // Never playing: the simulated audio could take the title to its end.
        viewing.player.playWhenReady = false
        ready()
        viewing.player.seekTo(31_000)
        viewing.bar("Detalhes").press()
        val shown = viewing.texts()
        assertTrue(shown.toString(), shown.indexOf("Ver mais detalhes") in 0 until shown.lastIndexOf("Vila Serena"))
        assertTrue(shown.toString(), shown.lastIndexOf("Vila Serena") < shown.indexOf("Em reprodução"))
        val way = viewing.row("Ver mais detalhes")
        assertTrue(way.hasFocus())
        way.press()
        assertFalse(opened.single().has("code"))
        assertTrue(viewing.isFinishing)
        assertEquals(31_000, JSONObject(shadowOf(viewing).resultIntent.getStringExtra("playback")!!).getInt("position"))
    }

    @Test fun withoutTheAppBehindItThereIsNoPageToOpen() {
        val viewing = open(false)
        viewing.bar("Detalhes").press()
        assertFalse("Ver mais detalhes" in viewing.texts())
    }

    @Test fun theNoteOfTheSearchNamesTheLanguageAndTheFilesLeft() {
        assertEquals("Procurando em 15 fontes em alemão ao mesmo tempo", PlaybackRecovery.languageNote("de", 0, 15))
        assertEquals("Procurando em 15 fontes em alemão ao mesmo tempo · 15 descartadas", PlaybackRecovery.languageNote("de", 15, 15))
    }

    @Test fun offersThatArriveBeforeThePlayerCanRecoverToo() {
        val viewing = open(true)
        viewing.found["pt-BR"] = FoundSubtitles(ExternalSubtitle.list(JSONArray(
            """[{"url":"/api/legendas/bad.vtt","language":"pt-BR","match":"hash"},
                {"url":"/api/legendas/late.vtt","language":"pt-BR","match":"imdb"}]""")))
        viewing.reply(source(1))
        val first = viewing.player.currentMediaItem
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(tracks(C.TRACK_TYPE_AUDIO, "audio/mp4a-latm", "en"))))
        ready()
        settle()
        assertEquals("Choveu.", viewing.player.currentCues.cues.firstOrNull()?.text?.toString())
        assertSame(first, viewing.player.currentMediaItem)
    }
}
