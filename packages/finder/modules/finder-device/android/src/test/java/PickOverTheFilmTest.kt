package cloud.temestudo.finder

import android.app.AlertDialog
import android.app.Application
import org.robolectric.shadows.ShadowAlertDialog
import android.content.Intent
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.core.widget.doAfterTextChanged
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.ui.PlayerView
import java.time.Duration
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

/** A pick in Qualidade, Voz or Fonte answers at once, and the film goes on until the new file is ready (#3915). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class PickOverTheFilmTest {
    @get:Rule val screens = Screens()

    @Test
    @Config(sdk = [25])
    fun aPendingPickDrawsAndSchedulesItsNextFrameOnNougat() {
        val mark = ChangingMark(RuntimeEnvironment.getApplication())
        mark.setBounds(0, 0, 100, 100)
        var scheduled = false
        val host = object : Drawable.Callback {
            override fun invalidateDrawable(who: Drawable) = Unit
            override fun unscheduleDrawable(who: Drawable, what: Runnable) { scheduled = false }
            override fun scheduleDrawable(who: Drawable, what: Runnable, at: Long) { scheduled = true }
        }
        mark.callback = host
        mark.draw(Canvas())
        assertTrue(scheduled)
    }

    private class File(val n: Int, val height: Int, val audio: String = "de") {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }

    private val best = File(1, 2160)
    private val better = File(2, 1080)
    private val playing = File(3, 720)
    private val lower = File(4, 480)
    private val english = File(5, 720, "en")
    private val files = listOf(best, better, playing, lower, english)

    /** What the server asks this device to read of each file. */
    private var needs = emptyList<String>()

    private fun source(file: File, listed: List<File> = files) = JSONObject().put("subtitleNeeds", JSONArray(needs))
        .put("subtitleFile", JSONObject("""{"query":{"hash":"8e245d9679d31e12","size":1812,"language":"pt-BR"},"delay":0}"""))
        .put("url", file.url).put("next", file.n).put("fileId", file.id)
        .put("audio", JSONArray().put(file.audio)).put("sources", JSONArray(listed.map { it.n }))
        .put("sourceDetails", JSONArray(listed.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        }))

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    /** The film is in 720p, in German, 17 s in. */
    private fun watching(tv: Boolean = false, player: Class<out LanguageOrderTest.Viewing> = LanguageOrderTest.Viewing::class.java,
                         start: JSONObject = source(playing), episode: Boolean = false, opened: (LanguageOrderTest.Viewing) -> Unit = {}): LanguageOrderTest.Viewing {
        // Independent phone and TV cases share storage inside a single test.
        if (kept() != null && kept() != playing.height)
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode) """"episode":{"episode":"tt9050713","season":2,"number":1,"code":"T2E1","title":"Winter"},""" else ""
        val viewing = screens.open(player, Intent().putExtra("viewing", """{"film":"tt9050701",$item
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        // The episode is already playing when the higher qualities become available.
        viewing.answers(if (episode) source(playing, listOf(playing)).put("more", true) else start)
        opened(viewing)
        ready()
        if (episode) {
            val (request, answer) = viewing.beside.single()
            assertTrue(request.getBoolean("list"))
            answer(JSONObject().put("sources", start.getJSONArray("sources")).put("sourceDetails", start.getJSONArray("sourceDetails")))
            idle()
            assertEquals(playing.url, viewing.player().url)
        }
        film = PlayerEvents.listener
        viewing.player().seekTo(17_000)
        return viewing
    }

    /** The listener of the film in play: a file tried beside it has its own. */
    private lateinit var film: Player.Listener

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun LanguageOrderTest.Viewing.buttons() = screen().allViews.filterIsInstance<Button>()
    private fun LanguageOrderTest.Viewing.says(name: String) =
        buttons().single { it.contentDescription?.startsWith(name) == true }.contentDescription.toString()
    private fun LanguageOrderTest.Viewing.notice() = screen().allViews.filterIsInstance<PickNotice>().single()
        .takeIf { it.isShown }?.text?.toString().orEmpty()
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.quality(label: String) {
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun LanguageOrderTest.Viewing.voice(label: String) {
        tap { it.contentDescription?.startsWith("Voz") == true }
        tap { it is Button && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun LanguageOrderTest.Viewing.source(at: Int) {
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
        screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[at - 1].performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.finds(file: File) = answers(source(file))
    private fun LanguageOrderTest.Viewing.answers(what: JSONObject) {
        answer(what)
        idle()
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun Player.Listener.breaks() {
        onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
    }
    private val nothing get() = JSONObject().put("error", "no_source")

    @Test fun theButtonFollowsThePictureEvenWhenTheFileWasAdvertisedAtAnotherQuality() {
        val viewing = watching(tv = true)
        film.onVideoSizeChanged(VideoSize(1280, 544))
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        viewing.quality("480p")
        film.onVideoSizeChanged(VideoSize(1024, 576))
        assertEquals("Qualidade: 480p, mudando", viewing.says("Qualidade"))
        viewing.finds(lower)
        ready()
        ready()
        val current = PlayerEvents.listener
        current.onVideoSizeChanged(VideoSize(640, 360))
        assertEquals("Qualidade: 360p", viewing.says("Qualidade"))
        film.onVideoSizeChanged(VideoSize(1920, 1080))
        assertEquals("Qualidade: 360p", viewing.says("Qualidade"))
        current.onVideoSizeChanged(VideoSize(1024, 576))
        assertEquals("Qualidade: 576p", viewing.says("Qualidade"))
    }

    @Test fun aPictureKnownBeforeReadyAlsoGoesInTheNotice() {
        val viewing = watching()
        viewing.quality("480p")
        viewing.finds(lower)
        ready()
        PlayerEvents.listener.onVideoSizeChanged(VideoSize(640, 360))
        assertEquals("Qualidade: 480p, mudando", viewing.says("Qualidade"))
        ready()
        assertEquals("Qualidade: 360p", viewing.says("Qualidade"))
        assertEquals("A fonte de 480p tem outra qualidade. Tocando em 360p.", viewing.notice())
    }

    /** What the notice says once the file listed as 480p shows a picture of [width] by [height]. */
    private fun opens480pAt(width: Int, height: Int): String {
        val viewing = watching(tv = true)
        viewing.quality("480p")
        viewing.finds(lower)
        ready()
        PlayerEvents.listener.onVideoSizeChanged(VideoSize(width, height))
        ready()
        return viewing.notice()
    }

    @Test fun aFileListedInTheWrongQualityIsNotSaidToHaveFailed() =
        assertEquals("A fonte de 480p tem outra qualidade. Tocando em 720p.", opens480pAt(1280, 544))

    @Test fun aCroppedPictureKeepsItsQuality() = assertEquals("Tocando em 480p.", opens480pAt(854, 364))

    @Test fun onThePhoneAQualityIsSaidAtOnceAndTheFilmGoesOnUntilItsFileIsReady() = atOnce(false)

    @Test fun onTheTvAQualityIsSaidAtOnceAndTheFilmGoesOnUntilItsFileIsReady() = atOnce(true)

    private fun atOnce(tv: Boolean) {
        val viewing = watching(tv)
        val before = viewing.player()
        viewing.quality("1080p")
        assertEquals("Qualidade: 1080p, mudando", viewing.says("Qualidade"))
        assertEquals("Mudando para 1080p…", viewing.notice())
        viewing.finds(better)
        assertSame(before, viewing.player())
        // It stays as long as the change does.
        idle(10_000)
        assertEquals("Mudando para 1080p…", viewing.notice())
        assertFalse(viewing.buttons().single { it.contentDescription?.startsWith("Qualidade") == true }.isShown)
        before.seekTo(27_000)
        ready()
        // It was reading where the film had been.
        assertSame(before, viewing.player())
        ready()
        assertEquals(better.url, viewing.player().url)
        assertEquals(27_000L, viewing.player().currentPosition)
        // The controls had hidden: a file that takes over does not bring them back.
        assertFalse(viewing.buttons().single { it.contentDescription?.startsWith("Qualidade") == true }.isShown)
        ready()
        assertEquals("Qualidade: 1080p", viewing.says("Qualidade"))
        assertEquals("Tocando em 1080p.", viewing.notice())
        assertFalse(viewing.buttons().single { it.contentDescription?.startsWith("Qualidade") == true }.isShown)
        idle(4_000)
        assertEquals("", viewing.notice())
    }

    /** A TV with a phone connected, and what that hears. */
    class Controlled : LanguageOrderTest.Viewing() {
        val heard = mutableListOf<JSONObject>()
        private lateinit var server: okhttp3.WebSocketListener
        private val socket = object : okhttp3.WebSocket {
            override fun request(): okhttp3.Request = error("Unused")
            override fun queueSize() = 0L
            override fun send(text: String) = heard.add(JSONObject(text))
            override fun send(bytes: okio.ByteString) = true
            override fun close(code: Int, reason: String?) = true
            override fun cancel() = Unit
        }
        override val host by lazy {
            LiveHost(this, { store }, object : okhttp3.WebSocket.Factory {
                override fun newWebSocket(request: okhttp3.Request, listener: okhttp3.WebSocketListener) = socket.also { server = listener }
            }, {}).also {
                it.onScreen(true)
                server.onMessage(socket, """{"type":"opened","id":"tv","remotes":[{"id":"phone","name":"Celular","connected":true}]}""")
            }
        }
        fun ask(what: String, more: JSONObject.() -> Unit = {}): JSONObject {
            receive(JSONObject().put("type", "panel").put("name", "quality").put("do", what).put("controller", "phone").apply(more))
            return heard.last { it.getString("type") == "panel" }
        }
        fun takes(label: String) {
            val panel = ask("open")
            val rows = panel.getJSONArray("sections").getJSONObject(0).getJSONArray("rows")
            val row = List(rows.length(), rows::getJSONObject).single { it.getString("label") == label }
            heard.clear()
            assertTrue(ask("take") { put("sample", panel.getLong("sample")).put("row", row.getInt("row")) }.getBoolean("closed"))
        }
    }

    @Test fun aPickFromThePhoneIsSaidThereAtOnceAndNotOverTheFilm() {
        val viewing = watching(tv = true, player = Controlled::class.java) as Controlled
        fun states() = viewing.heard.filter { it.getString("type") != "panel" }
        fun said() = states().last().run { if (has("pick")) getString("pick") else null }
        viewing.takes("1080p")
        assertEquals("Mudando para 1080p…", said())
        assertEquals("", viewing.notice())
        assertEquals("Qualidade: 1080p, mudando", viewing.says("Qualidade"))
        // Another tap takes its place, and one on what plays cancels it.
        viewing.takes("4K")
        assertEquals("Mudando para 4K…", said())
        viewing.takes("720p")
        assertEquals("Continua em 720p.", said())
        viewing.takes("1080p")
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
        // The remote keeps the player on it while the picture changes, however long that takes.
        idle(3_000)
        ready()
        idle(600)
        assertTrue("${states()}", states().all { it.getString("type") == "state" })
        assertEquals("Tocando em 1080p.", said())
        assertEquals("", viewing.notice())
        idle(4_600)
        assertNull(said())
    }

    /** The TV shows nothing of it over a paused film: its screen follows the pause, as without a pick (#4669). */
    @Test fun aPreparationThatOnlyThePhoneSaysDoesNotKeepTheTvOn() {
        val viewing = watching(tv = true, player = Controlled::class.java) as Controlled
        viewing.takes("1080p")
        viewing.answers(source(better).apply { remove("url") }.put("advance", JSONObject().put("fileId", better.id)
            .put("next", better.n).put("reason", "preparing").put("remaining", 0)))
        val told = viewing.heard.last { it.getString("type") != "panel" }.optString("pick")
        assertEquals(preparingNote(if (viewing.player().playWhenReady) WaitsOver.PLAYING else WaitsOver.PAUSED), told)
        assertEquals("", viewing.notice())
        assertEquals(emptyList<View>(), viewing.screen().allViews.filter { it.keepScreenOn }.toList())
    }

    @Test fun aPickOnTheTvIsSaidOnBothAndOneFromThePhoneTakesItsNoticeAway() {
        val viewing = watching(tv = true, player = Controlled::class.java) as Controlled
        viewing.quality("1080p")
        assertEquals("Mudando para 1080p…", viewing.notice())
        assertEquals("Mudando para 1080p…", viewing.heard.last { it.getString("type") == "state" }.getString("pick"))
        viewing.takes("4K")
        assertEquals("", viewing.notice())
        viewing.answers(nothing)
        assertEquals("4K não abriu. Continua em 720p.", viewing.heard.last { it.getString("type") == "state" }.getString("pick"))
        assertEquals("", viewing.notice())
    }

    @Test fun aFilmShePausedStaysPausedAndOneThatPlaysGoesOn() {
        for (playing in listOf(true, false)) {
            val viewing = watching()
            viewing.player().playWhenReady = playing
            viewing.quality("1080p")
            viewing.finds(better)
            ready()
            assertEquals(playing, openedPlayback!!.playWhenReady)
            screens.close(viewing)
        }
    }

    @Test fun everyFileOfTheQualityIsTriedAndTheFilmDoesNotStartAgainWhenNoneOpens() {
        val viewing = watching()
        val before = viewing.player()
        viewing.quality("1080p")
        viewing.finds(better)
        PlayerEvents.listener.breaks()
        assertEquals("""["${better.id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertEquals("Mudando para 1080p…", viewing.notice())
        // The next one down is what plays: it stops there.
        viewing.finds(playing)
        assertSame(before, viewing.player())
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
    }

    /** Qualidade as it is drawn: what each row says under its name. */
    private fun LanguageOrderTest.Viewing.known(): Map<String, String?> {
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        val rows = buttons().filter { it.isShown && (it.tag as? String)?.startsWith("quality:") == true }
            .map { it.text.lines() }.filterNot { it.first().startsWith("Ver todas") }
            .associate { it.first().removePrefix("✓  ") to it.getOrNull(1) }
        screen().allViews.filterIsInstance<PlayerPanel>().single().close()
        idle()
        return rows
    }
    private fun advance(file: File, reason: String) = source(playing).apply { remove("url") }
        .put("advance", JSONObject().put("fileId", file.id).put("next", file.n).put("reason", reason).put("remaining", 5))

    @Test fun onThePhoneAQualitySaysWhetherItPlayedAndGoesOnceNothingOfItOpened() = qualitiesKnown(false)

    @Test fun onTheTvAQualitySaysWhetherItPlayedAndGoesOnceNothingOfItOpened() = qualitiesKnown(true)

    private fun qualitiesKnown(tv: Boolean) {
        val viewing = watching(tv)
        val before = viewing.player()
        val asked = viewing.asked.size
        val untried = mapOf("Automática" to "agora em 720p", "4K" to "a confirmar", "1080p" to "a confirmar", "720p" to "já tocou", "480p" to "a confirmar")
        assertEquals(untried, viewing.known())
        // Nothing is asked to find that out.
        assertEquals(asked, viewing.asked.size)
        viewing.quality("1080p")
        viewing.answers(advance(better, "no_source"))
        viewing.finds(playing)
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        assertEquals(untried - "1080p" + ("Automática" to null), viewing.known())
        assertSame(before, viewing.player())
        assertEquals(17_000L, viewing.player().currentPosition)
        viewing.quality("480p")
        viewing.finds(lower)
        ready()
        ready()
        assertEquals("já tocou", viewing.known()["480p"])
        assertEquals("já tocou", viewing.known()["720p"])
    }

    @Test fun aQualityBeingPreparedIsNotRefusedAndCanBePickedAgain() {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.answers(advance(better, "preparing"))
        viewing.finds(playing)
        assertEquals("preparando", viewing.known()["1080p"])
        viewing.quality("1080p")
        assertFalse(better.id in viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.finds(better)
        ready()
        ready()
        assertEquals("já tocou", viewing.known()["1080p"])
    }

    /** The answer opens [file], and says that the debrid was slow with [slow]. */
    private val LanguageOrderTest.Viewing.leftOut get() = asked.last().getJSONArray("failedFiles").toString()

    @Test fun aFileTheDebridWasSlowWithKeepsItsQualityAndOpensWhenPickedAgain() {
        val viewing = watching()
        viewing.quality("4K")
        viewing.answers(inUltra(ultra[1]).put("failures", JSONObject().put(best.id, "file_stalled")))
        PlayerEvents.listener.breaks()
        // The search goes on without both.
        assertTrue(best.id in viewing.leftOut && ultra[1].id in viewing.leftOut)
        viewing.finds(playing)
        val known = viewing.known()
        assertEquals("a confirmar", known["4K"])
        assertEquals("a confirmar", known["1080p"])
        viewing.quality("4K")
        assertFalse(best.id in viewing.leftOut)
        viewing.finds(best)
        ready()
        ready()
        assertEquals("já tocou", viewing.known()["4K"])
    }

    @Test fun onlyAFileThatDoesNotPlayTakesItsQualityAway() {
        for ((code, stays) in listOf(
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED to true,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT to true,
            PlaybackException.ERROR_CODE_DECODING_FAILED to false,
            null to true,
        )) {
            val viewing = watching(tv = code == null)
            val before = viewing.player()
            viewing.quality("4K")
            starved {
                viewing.finds(best)
                if (code == null) idle(30_000)
                else {
                    PlayerEvents.listener.onPlayerError(PlaybackException("lost", null, code))
                    idle()
                }
            }
            // It does not go back to it by itself.
            assertTrue("$code", best.id in viewing.leftOut)
            viewing.finds(playing)
            assertSame("$code: the film goes on", before, viewing.player())
            // In the 30 seconds the controls had hidden.
            if (code == null) viewing.press(android.view.KeyEvent.KEYCODE_DPAD_UP)
            assertTrue("$code: the controls", viewing.buttons().any { it.isShown && it.contentDescription?.startsWith("Qualidade: ") == true })
            assertEquals("$code", stays, "4K" in viewing.known())
            screens.close(viewing)
        }
    }

    @Test fun aQualityBeingPreparedStaysSoAfterAnotherOneIsPicked() {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.answers(advance(better, "preparing"))
        viewing.finds(playing)
        viewing.quality("480p")
        // Asked for again, all the same.
        assertFalse(better.id in viewing.leftOut)
        viewing.finds(lower)
        ready()
        ready()
        assertEquals("preparando", viewing.known()["1080p"])
    }

    @Test fun aServerThatDidNotAnswerTakesNoQualityAway() {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.answers(JSONObject().put("error", "network_timeout"))
        assertEquals("a confirmar", viewing.known()["1080p"])
    }

    @Test fun aLowerQualityCannotTakeOverWithoutConsent() {
        val viewing = watching()
        viewing.quality("4K")
        viewing.finds(best)
        PlayerEvents.listener.breaks()
        viewing.finds(better)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(2160, kept())
        assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
    }

    @Test fun onThePhoneALowerQualityTakesOverOnlyWithConsent() = goesDown(false)

    @Test fun onTheTvALowerQualityTakesOverOnlyWithConsent() = goesDown(true)

    /** Over a film in 1080p: the two files in 720p do not open, and the one in 480p does (#4669). */
    private fun goesDown(tv: Boolean) {
        for (plays in listOf(true, false)) try {
            val seeks = mutableListOf<Pair<androidx.media3.exoplayer.ExoPlayer, Long>>()
            PlayerEvents.seeks = seeks
            val viewing = watching(tv, start = source(better))
            val before = viewing.player()
            fun sought() = seeks.filter { it.first === before }.map { it.second }
            // The one of the test itself: a seek of the film is seen.
            assertEquals(listOf(17_000L), sought())
            var place = 17_000L
            // The simulated sound would run a playing film to its end at once.
            fun goesOnTo(at: Long) {
                if (!plays) return
                place = at
                PlayerEvents.at = at
                PlayerEvents.held = PlayerEvents.Held(8_000)
            }
            goesOnTo(17_000)
            before.playWhenReady = plays
            val title = openedPlayback!!
            title.speed = 1.5f
            title.turnCaptionsOff()
            val voices = before.trackSelectionParameters.preferredAudioLanguages
            viewing.quality("720p")
            for (copy in listOf(playing, File(5, 720))) {
                viewing.answers(source(copy).apply {
                    getJSONArray("sourceDetails").getJSONObject(4).put("audio", JSONArray().put("de"))
                })
                PlayerEvents.listener.breaks()
                // Nothing touches the film, and nothing new is said of it.
                assertSame(before, viewing.player())
                assertEquals(better.url, before.url)
                assertEquals(place, before.currentPosition)
                assertEquals(listOf(17_000L), sought())
                assertEquals(plays, before.playWhenReady)
                assertEquals("Mudando para 720p…", viewing.notice())
                goesOnTo(place + 1_500)
            }
            viewing.answers(nothing)
            assertEquals(720, kept())
            ShadowAlertDialog.getLatestAlertDialog().getButton(AlertDialog.BUTTON_POSITIVE).performClick()
            idle()
            assertFalse(viewing.asked.last().has("exactQuality"))
            viewing.finds(lower)
            ready()
            ready()
            assertEquals(lower.url, viewing.player().url)
            assertEquals(if (plays) 20_000L else 17_000L, place)
            assertEquals(place, viewing.player().currentPosition)
            // The held place is of every player: this is the one that the new player itself was given.
            assertEquals(place, openedAt)
            assertEquals(listOf(17_000L), sought())
            assertEquals(plays, openedPlayback!!.playWhenReady)
            // The title's own state goes on: the voice, the subtitle, the speed and the volume are in it.
            assertSame(title, openedPlayback)
            assertEquals("off", title.subtitleChoice)
            assertEquals(1.5f, viewing.player().playbackParameters.speed)
            assertEquals(voices, viewing.player().trackSelectionParameters.preferredAudioLanguages)
            assertEquals("Qualidade: 480p", viewing.says("Qualidade"))
            assertEquals("Automática", viewing.ticked())
            assertNull(kept())
            screens.close(viewing)
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
        } finally {
            PlayerEvents.at = null
            PlayerEvents.held = null
            PlayerEvents.seeks = null
        }
    }

    /** She went to 1080p, and the film plays there. */
    private fun inFullHd(): LanguageOrderTest.Viewing = watching().also { viewing ->
        viewing.quality("1080p")
        viewing.finds(better)
        ready()
        ready()
        assertEquals(better.url, viewing.player().url)
    }

    @Test fun aQualityThatAlreadyPlayedComesBackWithNoSearch() {
        val viewing = inFullHd()
        val asked = viewing.asked.size
        viewing.quality("720p")
        assertEquals("Mudando para 720p…", viewing.notice())
        ready()
        ready()
        assertEquals(playing.url, viewing.player().url)
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        viewing.quality("1080p")
        ready()
        ready()
        assertEquals(better.url, viewing.player().url)
        assertEquals(asked, viewing.asked.size)
        // One that did not play yet is searched for.
        viewing.quality("480p")
        assertEquals(asked + 1, viewing.asked.size)
    }

    @Test fun aLinkThatNoLongerOpensIsAskedForAgainAndItsFileDidNotFail() {
        val viewing = inFullHd()
        val asked = viewing.asked.size
        viewing.quality("720p")
        PlayerEvents.listener.breaks()
        assertEquals(asked + 1, viewing.asked.size)
        assertEquals("[]", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertEquals("Mudando para 720p…", viewing.notice())
        viewing.finds(playing)
        ready()
        ready()
        assertEquals(playing.url, viewing.player().url)
    }

    /** What the server answers when the time ends on a slow file ([best] was slow before [better]), from
     * packages/finder/slow-file-golden.json, which the tests of the resolver and of the site read too. */
    private fun slowStep(): JSONObject {
        val file = listOf("../../../slow-file-golden.json", "packages/finder/slow-file-golden.json").map { java.io.File(it) }.first { it.exists() }
        val answer = JSONObject(file.readText())
        val names = listOf(answer.getJSONObject("failures").keys().next() to best.id, answer.getJSONObject("advance").getString("fileId") to better.id)
        return JSONObject(names.fold(answer.toString()) { text, (from, to) -> text.replace(from, to) })
    }

    @Test fun whenTheTimeEndsOnASlowFileTheNextRequestOpensTheOneLeftAndTheQualityStays() {
        val viewing = watching(start = source(lower))
        val asked = viewing.asked.size
        viewing.quality("4K")
        viewing.answers(slowStep())
        // It goes on by itself, without both.
        assertEquals(asked + 2, viewing.asked.size)
        assertTrue(viewing.leftOut, best.id in viewing.leftOut && better.id in viewing.leftOut)
        viewing.answers(nothing)
        assertEquals(lower.url, viewing.player().url)
        assertEquals(2160, kept())
        assertEquals("a confirmar", viewing.known()["4K"])
        assertEquals("a confirmar", viewing.known()["1080p"])
    }

    private val ultra = listOf(best, File(6, 2160), File(7, 2160))

    /** [file] in a list with the given 4K choices. */
    private fun inUltra(file: File, choices: List<File> = ultra) = (choices + files.drop(1)).let { all ->
        source(file).put("sources", JSONArray(all.map { it.n })).put("sourceDetails", JSONArray(all.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        }))
    }

    /** The server did not open the first file in 4K, and there are two more. */
    private fun firstFails(viewing: LanguageOrderTest.Viewing) {
        viewing.quality("4K")
        viewing.answers(inUltra(best).put("advance", JSONObject().put("fileId", best.id).put("next", best.n).put("reason", "no_source").put("remaining", 5))
            .apply { remove("url") })
    }

    @Test fun afterAFileThatDoesNotOpenTheNextTwoOfTheQualityGetReadyTogether() {
        val viewing = watching()
        val asked = viewing.asked.size
        firstFails(viewing)
        assertEquals(asked + 1, viewing.asked.size)
        val together = viewing.beside.filter { it.first.has("expectedFile") }
        assertEquals(ultra.drop(1).map { it.id }, together.map { it.first.getString("expectedFile") })
        together[0].second(nothing)
        together[1].second(inUltra(ultra[2]))
        idle()
        assertEquals("Mudando para 4K…", viewing.notice())
        ready()
        ready()
        assertEquals(ultra[2].url, viewing.player().url)
    }

    @Test fun aSlowFileOfThoseGettingReadyLeavesTheRestTheirTurnAndKeepsItsQuality() {
        // Qualidade draws the list of the film in play, which has the three of them.
        val viewing = watching(start = inUltra(playing))
        firstFails(viewing)
        val asked = viewing.asked.size
        for ((body, answer) in viewing.beside.filter { it.first.has("expectedFile") }) {
            val file = body.getString("expectedFile")
            answer(JSONObject().put("error", "no_source").put("failures", JSONObject().put(file, "file_stalled")))
        }
        idle()
        assertEquals(asked + 1, viewing.asked.size)
        assertTrue(viewing.leftOut, ultra.all { it.id in viewing.leftOut })
        viewing.answers(inUltra(playing))
        assertEquals("a confirmar", viewing.known()["4K"])
    }

    @Test fun whenNoneOfThemOpensTheServerGoesOnAndACancelledPickHearsNothing() {
        val viewing = watching()
        firstFails(viewing)
        val asked = viewing.asked.size
        viewing.beside.filter { it.first.has("expectedFile") }.forEach { it.second(nothing) }
        idle()
        assertEquals(asked + 1, viewing.asked.size)
        val failed = viewing.asked.last().getJSONArray("failedFiles").toString()
        assertTrue(failed, ultra.all { it.id in failed })
        screens.close(viewing)

        val other = watching()
        firstFails(other)
        val together = other.beside.filter { it.first.has("expectedFile") }
        other.quality("720p")
        assertEquals("Continua em 720p.", other.notice())
        together.forEach { it.second(inUltra(ultra[1])) }
        idle()
        assertEquals("Continua em 720p.", other.notice())
        assertEquals(playing.url, other.player().url)
    }

    @Test fun anEpisodeNeedsAPictureOfTheRequestedSizeBeforeReplacingTheFilm() = listOf(false, true).forEach { tv ->
        val viewing = watching(tv, episode = true)
        viewing.quality("4K")
        assertEquals(2160, viewing.asked.last().getInt("exactQuality"))
        viewing.finds(best)
        ready()
        assertEquals(playing.url, viewing.player().url)
        screens.close(viewing)
    }

    @Test fun aFailed4kEpisodeDoesNotReplace720pWith1080p() = listOf(false, true).forEach { tv ->
        val viewing = watching(tv, episode = true)
        viewing.quality("4K")
        assertEquals(2160, viewing.asked.last().getInt("exactQuality"))
        viewing.answers(source(better).put("failures", JSONObject().put(best.id, "no_source")))
        assertEquals(playing.url, viewing.player().url)
        assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
        screens.close(viewing)
    }

    @Test fun aWorseQualityThanTheOneInPlayNeverTakesItsPlace() = listOf(false, true).forEach { tv ->
        val viewing = watching(tv)
        viewing.quality("1080p")
        // As the server does, it says that the one in 1080p did not open.
        viewing.answers(source(lower).put("failures", JSONObject().put(better.id, "no_source")))
        assertEquals(playing.url, viewing.player().url)
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        screens.close(viewing)
    }

    /** She picked 1080p, and what came first is the 480p, with no word of the 1080p: the film goes on as it was, and so
     * does the pick (#4669). [then] goes on from there; `sought` are the seeks of the film. */
    private fun worseFirst(tv: Boolean, plays: Boolean, shown: Boolean = true, then: (LanguageOrderTest.Viewing, Player, sought: () -> List<Long>) -> Unit) = try {
        val seeks = mutableListOf<Pair<androidx.media3.exoplayer.ExoPlayer, Long>>()
        PlayerEvents.seeks = seeks
        val viewing = watching(tv)
        val before = viewing.player()
        PlayerEvents.at = 17_000
        if (plays) PlayerEvents.held = PlayerEvents.Held(8_000)
        before.playWhenReady = plays
        // Its first picture came before the pick, and comes only once. With sound and none for 5 s, a file is left.
        if (shown) film.onRenderedFirstFrame()
        told.clear()
        viewing.screen().allViews.filterIsInstance<PickNotice>().single().doAfterTextChanged { told += "$it" }
        fun sought() = seeks.filter { it.first === before }.map { it.second }
        viewing.quality("1080p")
        viewing.finds(lower)
        viewing.goesOnAsItWas(before, plays, ::sought)
        assertEquals("Mudando para 1080p…", viewing.notice())
        // The 4K and the English 720p come after the film in the order too: all of those are left out at once.
        assertEquals("""["${lower.id}","${best.id}","${english.id}"]""", viewing.leftOut)
        assertEquals(1080, viewing.asked.last().getInt("exactQuality"))
        then(viewing, before, ::sought)
        screens.close(viewing)
    } finally {
        PlayerEvents.at = null
        PlayerEvents.held = null
        PlayerEvents.seeks = null
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
    }

    /** All that the notice over the film said since the pick, in order; nothing is the notice gone. */
    private val told = mutableListOf<String>()

    private fun LanguageOrderTest.Viewing.goesOnAsItWas(before: Player, plays: Boolean, sought: () -> List<Long>) {
        assertSame(before, player())
        assertEquals(playing.url, before.url)
        // Where the time of the test took it: nothing else moves it.
        assertEquals(PlayerEvents.at, before.currentPosition)
        assertEquals(plays, before.playWhenReady)
        // The one of the test itself.
        assertEquals(listOf(17_000L), sought())
    }

    /** Time goes by, and a playing film with it. */
    private fun goesBy(ms: Long, plays: Boolean) = repeat((ms / 1_000).toInt()) {
        if (plays) PlayerEvents.at = PlayerEvents.at!! + 1_000
        idle(1_000)
    }

    /** Each form runs, whatever the ones before it gave. */
    private fun onEach(check: (tv: Boolean, plays: Boolean) -> Unit) {
        val failed = listOf(false, true).flatMap { tv -> listOf(true, false).map { plays -> tv to plays } }.mapNotNull { (tv, plays) ->
            runCatching { check(tv, plays) }.exceptionOrNull()?.let { AssertionError("tv=$tv plays=$plays: ${it.message}", it) }
        }
        failed.firstOrNull()?.let { first -> throw first.apply { failed.drop(1).forEach(::addSuppressed) } }
    }

    /** The end of a pick that found nothing: once, and nothing more is asked for, whatever comes late. */
    private fun LanguageOrderTest.Viewing.ends(before: Player, plays: Boolean, sought: () -> List<Long>, how: () -> Unit) {
        val requests = asked.size
        val late = answer
        how()
        goesOnAsItWas(before, plays, sought)
        assertEquals("1080p não abriu. Continua em 720p.", notice())
        // To the last request of the pick, answered already or not.
        late(source(better))
        goesBy(PICK_LIMIT_MS, plays)
        assertEquals(requests, asked.size)
        assertEquals("Qualidade: 720p", says("Qualidade"))
        assertEquals(listOf("Mudando para 1080p…", "1080p não abriu. Continua em 720p.", ""), told)
        goesOnAsItWas(before, plays, sought)
    }

    private fun endsWhenThePickedOneFailsToo(tv: Boolean, plays: Boolean) = worseFirst(tv, plays) { viewing, before, sought ->
        viewing.finds(better)
        PlayerEvents.listener.breaks()
        viewing.goesOnAsItWas(before, plays, sought)
        assertEquals("Mudando para 1080p…", viewing.notice())
        assertEquals("""["${better.id}","${lower.id}","${best.id}","${english.id}"]""", viewing.leftOut)
        viewing.ends(before, plays, sought) { viewing.answers(nothing) }
    }

    @Test fun thePickEndsOnceWhenThePickedOneFailsTooOnThePhonePlaying() = endsWhenThePickedOneFailsToo(tv = false, plays = true)
    @Test fun thePickEndsOnceWhenThePickedOneFailsTooOnThePhonePaused() = endsWhenThePickedOneFailsToo(tv = false, plays = false)
    @Test fun thePickEndsOnceWhenThePickedOneFailsTooOnTheTvPlaying() = endsWhenThePickedOneFailsToo(tv = true, plays = true)
    @Test fun thePickEndsOnceWhenThePickedOneFailsTooOnTheTvPaused() = endsWhenThePickedOneFailsToo(tv = true, plays = false)

    /** The control of the film that goes on: one that really stopped is still seen, and left. */
    private fun aStoppedFilmIsLeft(tv: Boolean) = worseFirst(tv, plays = true) { viewing, before, sought ->
        viewing.answers(nothing)
        goesBy(10_000, plays = true)
        assertSame(before, viewing.player())
        val at = PlayerEvents.at!!
        PlayerEvents.held = PlayerEvents.Held(8_000, state = Player.STATE_BUFFERING)
        goesBy(20_000, plays = false)
        assertEquals("the same file once more, in its place", listOf(17_000L, at), sought())
        goesBy(PICK_LIMIT_MS, plays = false)
        assertFalse(before === viewing.screen().allViews.filterIsInstance<PlayerView>().firstOrNull()?.player)
    }

    /** And one that plays its sound with no picture, all along. */
    private fun aDarkFilmIsLeft(tv: Boolean) = worseFirst(tv, plays = true, shown = false) { viewing, before, _ ->
        viewing.answers(nothing)
        assertSame(before, viewing.player())
        goesBy(7_000, plays = true)
        assertFalse(before === viewing.screen().allViews.filterIsInstance<PlayerView>().firstOrNull()?.player)
    }

    @Test fun afterAPickAFilmWithNoPictureIsLeftOnThePhone() = aDarkFilmIsLeft(tv = false)
    @Test fun afterAPickAFilmWithNoPictureIsLeftOnTheTv() = aDarkFilmIsLeft(tv = true)

    @Test fun afterAPickAFilmThatReallyStoppedIsLeftOnThePhone() = aStoppedFilmIsLeft(tv = false)
    @Test fun afterAPickAFilmThatReallyStoppedIsLeftOnTheTv() = aStoppedFilmIsLeft(tv = true)

    @Test fun afterAWorseOneThePickedOneTakesThePlaceOnce() = onEach { tv, plays ->
        worseFirst(tv, plays) { viewing, before, _ ->
            viewing.finds(better)
            // Not before it is ready.
            assertSame(before, viewing.player())
            val requests = viewing.asked.size
            ready()
            ready()
            assertEquals(better.url, viewing.player().url)
            assertEquals(17_000L, openedAt)
            assertEquals(plays, openedPlayback!!.playWhenReady)
            assertEquals("Qualidade: 1080p", viewing.says("Qualidade"))
            assertEquals(requests, viewing.asked.size)
        }
    }

    @Test fun withOnlyAWorseOneBesideTheFilmThePickEndsAtOnce() = listOf(false, true).forEach { tv ->
        val viewing = watching(tv)
        viewing.quality("1080p")
        val requests = viewing.asked.size
        val two = listOf(playing, lower)
        viewing.answers(source(lower).put("sources", JSONArray(two.map { it.n })).put("sourceDetails", JSONArray(two.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        })))
        assertEquals(playing.url, viewing.player().url)
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        assertEquals(requests, viewing.asked.size)
        screens.close(viewing)
    }

    /** Ten copies in English, ready, that can never take the place of a German film cost one request. */
    @Test fun aLowerOneIsNotReachedAfterIneligibleCopies() = listOf(false, true).forEach { tv ->
        val ready = List(10) { File(it + 10, 720, "en") }
        val listed = listOf(better, playing) + ready + lower
        fun among(file: File) = source(file).put("sources", JSONArray(listed.map { it.n })).put("sourceDetails", JSONArray(listed.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        }))
        val viewing = watching(tv, start = among(better))
        viewing.quality("720p")
        viewing.answers(among(playing))
        PlayerEvents.listener.breaks()
        val requests = viewing.asked.size
        viewing.answers(among(ready[0]))
        assertEquals(requests, viewing.asked.size)
        assertEquals(better.url, viewing.player().url)
        assertEquals(720, kept())
        screens.close(viewing)
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
    }

    /** What a pick left out is for that pick alone. */
    @Test fun whatAPickLeftOutHasItsTurnAfterIt() = listOf("480p" to 480, "4K" to 2160, "Automática" to null).forEach { (label, height) ->
        worseFirst(tv = false, plays = false) { viewing, _, _ ->
            viewing.answers(nothing)
            assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
            val requests = viewing.asked.size
            viewing.quality(label)
            // Automática is what plays already.
            if (height == null) return@worseFirst assertEquals(playing.url, viewing.player().url)
            assertEquals(requests + 1, viewing.asked.size)
            assertEquals(height, viewing.asked.last().getInt("exactQuality"))
            assertEquals("[]", viewing.leftOut)
        }
    }

    @Test fun whatAPickLeftOutHasItsTurnWhenTheFilmBreaksLater() = worseFirst(tv = false, plays = false) { viewing, _, _ ->
        viewing.answers(nothing)
        film.breaks()
        val left = (viewing.asked.last().getJSONArray("failedFiles").strings() + viewing.beside.map { it.first.getString("expectedFile") }).toSet()
        val named = viewing.beside.map { it.first.getString("expectedFile") }
        assertTrue("$left", lower.id in named || lower.id !in left)
        assertTrue("$left", best.id in named || best.id !in left)
    }

    /** A guess leaves no file out unseen, and one of a later list is judged by itself. */
    @Test fun onlyWhatTheListIsSureOfIsLeftOutUnseen() {
        fun entry(file: File) = JSONObject().put("next", file.n).put("fileId", file.id).put("resolution", file.height)
            .put("audio", JSONArray().put(file.audio))
        val sure = listOf(File(5, 720, "en"), File(6, 720, "fr"))
        val both = File(7, 720)
        val details = listOf(better, playing, lower).map(::entry) + entry(sure[0]) + entry(sure[1]) +
            entry(both).put("audio", JSONArray("[\"en\",\"fr\"]")) + entry(File(8, 720)).put("audio", JSONArray()) +
            entry(File(9, 720, "en")).put("ambiguousAudio", true) + entry(File(10, 720, "en")).put("assumedAudio", true) +
            entry(File(11, 720, "en")).apply { remove("resolution") }
        fun among(file: File, all: List<JSONObject> = details) = source(file).put("sources", JSONArray(all.map { it.getInt("next") }))
            .put("sourceDetails", JSONArray(all))
        val viewing = watching(start = among(better))
        viewing.quality("720p")
        viewing.answers(among(playing))
        PlayerEvents.listener.breaks()
        viewing.answers(among(sure[0]))
        assertEquals("""["${playing.id}","${sure[0].id}","${lower.id}","${sure[1].id}","${both.id}"]""", viewing.leftOut)
        val late = File(12, 720, "en")
        viewing.answers(among(late, details + entry(late)))
        assertEquals("""["${playing.id}","${sure[0].id}","${lower.id}","${sure[1].id}","${both.id}","${late.id}"]""", viewing.leftOut)
    }

    /** The files passed by grow with each answer, or the pick ends. */
    private fun endsWithNoId(tv: Boolean, plays: Boolean) = worseFirst(tv, plays) { viewing, before, sought ->
        viewing.ends(before, plays, sought) { viewing.answers(source(lower).put("fileId", "")) }
    }

    private fun endsWithTheSameFile(tv: Boolean, plays: Boolean) = worseFirst(tv, plays) { viewing, before, sought ->
        viewing.ends(before, plays, sought) { viewing.finds(lower) }
    }

    private fun endsWithItsTime(tv: Boolean, plays: Boolean) = worseFirst(tv, plays) { viewing, before, sought ->
        viewing.ends(before, plays, sought) { goesBy(PICK_LIMIT_MS, plays) }
    }

    @Test fun thePickEndsOnAFileWithNoIdOnThePhonePlaying() = endsWithNoId(tv = false, plays = true)
    @Test fun thePickEndsOnAFileWithNoIdOnThePhonePaused() = endsWithNoId(tv = false, plays = false)
    @Test fun thePickEndsOnAFileWithNoIdOnTheTvPlaying() = endsWithNoId(tv = true, plays = true)
    @Test fun thePickEndsOnAFileWithNoIdOnTheTvPaused() = endsWithNoId(tv = true, plays = false)
    @Test fun thePickEndsOnTheSameFileAgainOnThePhonePlaying() = endsWithTheSameFile(tv = false, plays = true)
    @Test fun thePickEndsOnTheSameFileAgainOnThePhonePaused() = endsWithTheSameFile(tv = false, plays = false)
    @Test fun thePickEndsOnTheSameFileAgainOnTheTvPlaying() = endsWithTheSameFile(tv = true, plays = true)
    @Test fun thePickEndsOnTheSameFileAgainOnTheTvPaused() = endsWithTheSameFile(tv = true, plays = false)
    @Test fun thePickEndsWithItsTimeOnThePhonePlaying() = endsWithItsTime(tv = false, plays = true)
    @Test fun thePickEndsWithItsTimeOnThePhonePaused() = endsWithItsTime(tv = false, plays = false)
    @Test fun thePickEndsWithItsTimeOnTheTvPlaying() = endsWithItsTime(tv = true, plays = true)
    @Test fun thePickEndsWithItsTimeOnTheTvPaused() = endsWithItsTime(tv = true, plays = false)

    @Test fun afterAWorseOneSheMayLeaveThePickOrPickAgain() = onEach { tv, plays ->
        worseFirst(tv, plays) { viewing, before, sought ->
            val requests = viewing.asked.size
            val late = viewing.answer
            viewing.quality("720p")
            assertEquals("Continua em 720p.", viewing.notice())
            late(source(better))
            idle(1_000)
            assertEquals(requests, viewing.asked.size - viewing.asked.drop(requests).count { it.optBoolean("list") })
            viewing.goesOnAsItWas(before, plays, sought)
        }
        worseFirst(tv, plays) { viewing, before, sought ->
            val late = viewing.answer
            viewing.quality("4K")
            assertEquals(2160, viewing.asked.last().getInt("exactQuality"))
            // What the other pick passed by has its turn in this one.
            assertEquals("[]", viewing.leftOut)
            val requests = viewing.asked.size
            late(source(better))
            idle()
            assertEquals(requests, viewing.asked.size)
            assertEquals("Mudando para 4K…", viewing.notice())
            viewing.goesOnAsItWas(before, plays, sought)
        }
    }

    @Test fun aServerThatDoesNotAnswerIsSaidToo() {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.answers(JSONObject().put("error", "network_timeout"))
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        viewing.source(2)
        viewing.answers(JSONObject().put("error", "network_timeout"))
        assertEquals("Fonte 2 não abriu. Continua na Fonte 3. O Finder demorou demais para responder. Confira a conexão e tente novamente.",
            viewing.notice())
        viewing.source(2)
        viewing.answers(JSONObject().put("error", "file_restricted"))
        assertTrue(viewing.notice(), viewing.notice().startsWith("O serviço de debrid bloqueou o arquivo."))
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun aFileThatNeverGetsReadyIsLeft() {
        val viewing = watching()
        viewing.source(2)
        viewing.finds(better)
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        try {
            idle(59_000)
            assertEquals("Mudando para a Fonte 2…", viewing.notice())
            idle(2_000)
        } finally {
            PlayerEvents.held = null
        }
        assertEquals("Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun anotherPickTakesThePlaceOfTheOneUnderWay() {
        val viewing = watching()
        viewing.quality("1080p")
        val late = viewing.answer
        viewing.quality("4K")
        assertEquals("Mudando para 4K…", viewing.notice())
        late(source(better))
        idle()
        assertEquals("Qualidade: 4K, mudando", viewing.says("Qualidade"))
        viewing.finds(best)
        ready()
        assertEquals(best.url, viewing.player().url)
    }

    @Test fun aTapOnWhatPlaysCancelsTheChange() {
        val viewing = watching()
        val before = viewing.player()
        viewing.quality("1080p")
        viewing.finds(better)
        val late = PlayerEvents.listener
        viewing.quality("720p")
        assertEquals("Continua em 720p.", viewing.notice())
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        late.onPlaybackStateChanged(Player.STATE_READY)
        idle()
        assertSame(before, viewing.player())
        viewing.source(2)
        assertEquals("Mudando para a Fonte 2…", viewing.notice())
        viewing.source(3)
        assertEquals("Continua na Fonte 3.", viewing.notice())
        assertSame(before, viewing.player())
    }

    @Test fun automaticaThatFindsTheFileInPlayLeavesItAlone() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val viewing = watching()
        val before = viewing.player()
        viewing.quality("Automática")
        assertEquals("Mudando para a qualidade automática…", viewing.notice())
        viewing.finds(playing)
        assertSame(before, viewing.player())
        assertEquals("Continua em 720p.", viewing.notice())
    }

    @Test fun automaticaAfterASourceOfHerOwnChoosesAgain() {
        val viewing = watching()
        viewing.source(2)
        viewing.finds(better)
        ready()
        ready()
        assertEquals("Tocando: Fonte 2 · 1080p", viewing.notice())
        val asked = viewing.asked.size
        viewing.quality("Automática")
        assertEquals("Mudando para a qualidade automática…", viewing.notice())
        // It chose this one before, and its link is still here (#4616).
        assertEquals(asked, viewing.asked.size)
        ready()
        ready()
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun aVoiceInAnotherFileIsSaidTheSameWay() {
        val viewing = watching()
        viewing.voice("Inglês")
        assertEquals("Voz: Inglês, mudando", viewing.says("Voz"))
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        assertEquals("Mudando para inglês…", viewing.notice())
        viewing.finds(english)
        ready()
        ready()
        assertEquals(english.url, viewing.player().url)
        assertEquals("Áudio: Inglês", viewing.notice())
        assertEquals("Voz", viewing.says("Voz"))
        viewing.voice("Francês")
        viewing.answers(nothing)
        assertEquals("Francês não abriu. Continua em inglês.", viewing.notice())
        viewing.voice("Francês")
        viewing.voice("Inglês")
        assertEquals("Continua em inglês.", viewing.notice())
    }

    @Test fun aSourceThatDoesNotOpenSaysWhichOneGoesOn() {
        val viewing = watching()
        val before = viewing.player()
        viewing.source(2)
        // The button says the quality that is coming.
        assertEquals("Qualidade: 1080p, mudando", viewing.says("Qualidade"))
        viewing.finds(better)
        PlayerEvents.listener.breaks()
        assertSame(before, viewing.player())
        assertEquals("Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
    }

    @Test fun aFileThatGotReadyAndDoesNotPlayGivesTheFilmBackAndTheSearchGoesOn() {
        val viewing = watching()
        viewing.quality("4K")
        viewing.finds(best)
        ready()
        assertEquals(best.url, viewing.player().url)
        PlayerEvents.listener.breaks()
        assertEquals(playing.url, viewing.player().url)
        assertEquals(17_000L, viewing.player().currentPosition)
        assertEquals("Mudando para 4K…", viewing.notice())
        ready()
        assertEquals("Qualidade: 4K, mudando", viewing.says("Qualidade"))
        viewing.finds(better)
        ready()
        ready()
        assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
    }

    @Test fun aFilmThatBreaksWaitsForWhatSheAskedFor() {
        val viewing = watching()
        viewing.source(2)
        film.breaks()
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
    }

    @Test fun aFilmThatBreaksGoesOnToAnotherFileWhenThePickFails() {
        val viewing = watching()
        viewing.source(2)
        film.breaks()
        viewing.answers(nothing)
        assertFalse(viewing.asked.last().has("manual"))
        assertTrue(playing.id in viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.finds(english)
        ready()
        assertEquals(english.url, viewing.player().url)
    }

    private fun LanguageOrderTest.Viewing.triesAgain() = window.decorView.allViews.filterIsInstance<android.widget.TextView>()
        .any { "Tentando a mesma fonte" in it.text }

    /**
     * The player says it waits for bytes, where it is, for as long as [run] lasts. The simulated sound goes on in its
     * own thread, and any step of it would start the wait again (#4105).
     */
    private fun starved(run: () -> Unit) {
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        PlayerEvents.at = 17_000L
        try {
            run()
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
        }
    }

    /** For [seconds] a little more of the film comes: slow, and not stopped, whatever the simulated sound does meanwhile
     * in its own thread (#4251). */
    private fun arriving(seconds: Int) {
        PlayerEvents.at = 17_000L
        try {
            for (second in 1..seconds) {
                PlayerEvents.held = PlayerEvents.Held(second * 10L, state = Player.STATE_BUFFERING)
                idle(1_000)
            }
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
        }
    }

    @Test fun aFilmThatComesBackAndStallsLetsTheSearchGoOn() {
        val viewing = watching()
        viewing.player().playWhenReady = true
        viewing.quality("4K")
        viewing.finds(best)
        ready()
        PlayerEvents.listener.breaks()
        assertEquals(playing.url, viewing.player().url)
        viewing.player().playWhenReady = true
        val asked = viewing.asked.size
        starved { repeat(2) { idle(20_000) } }
        assertEquals(asked + 1, viewing.asked.size)
        val failed = viewing.asked.last().getJSONArray("failedFiles").toString()
        assertTrue(failed, best.id in failed && playing.id in failed)
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
    }

    @Test fun afterEscolherFonteTheSameQualityIsAskedForAgain() = askedAgain("1080p")

    @Test fun afterEscolherFonteAutomaticaIsAskedForAgain() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        askedAgain("Automática")
    }

    private fun askedAgain(label: String) {
        val viewing = watching()
        viewing.player().playWhenReady = true
        viewing.quality(label)
        fun choose(it: View) = it is Button && it.isShown && it.text.toString() == "Escolher fonte"
        starved {
            // The film is tried again as it stalls, and the button is there until that one plays.
            repeat(100) { if (viewing.buttons().none(::choose)) idle(500) }
            viewing.tap(::choose)
        }
        val asked = viewing.asked.size
        viewing.tap { it.contentDescription == "Voltar ao menu" }
        viewing.tap { it.tag == "menu:Qualidade" }
        viewing.tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
        assertEquals(asked + 1, viewing.asked.size)
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
    }

    /** Reads the text of the file in play on a thread of its own, and tells each time it asked whether it may. */
    class Reading : LanguageOrderTest.Viewing() {
        var apart = false
        override val torrentWorker = java.util.concurrent.Executor { if (apart) kotlin.concurrent.thread(block = it::run) else it.run() }
        val answers = java.util.concurrent.LinkedBlockingQueue<Boolean>()
        override fun mayRead(wifi: WifiCheck) = super.mayRead(wifi).also(answers::add)
        fun next() = answers.poll(10, java.util.concurrent.TimeUnit.SECONDS)
    }

    @Test fun theTextOfTheFilmIsNotReadWhileThePickedFileGetsReady() {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        needs = listOf("embedded")
        val viewing = watching(player = Reading::class.java) { (it as Reading).apart = true } as Reading
        viewing.quality("1080p")
        PlayerEvents.held = PlayerEvents.Held(0, loading = false)
        try {
            openedPlayback!!.loading = false
            repeat(3) { assertEquals(false, viewing.next()) }
            viewing.answers(nothing)
            assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
            assertTrue(generateSequence(viewing::next).first { it })
        } finally {
            PlayerEvents.held = null
        }
    }

    @Test fun onTheTvTheNoticeLeavesTheFocusWhereItIsAndIsReadOnce() {
        val viewing = watching(tv = true)
        val spoken = mutableListOf<String>()
        val notice = viewing.screen().allViews.filterIsInstance<PickNotice>().single()
        assertFalse(notice.isFocusable || notice.isClickable)
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, notice.accessibilityLiveRegion)
        // The place is on the screen before its first words.
        assertTrue(notice.isShown)
        notice.addTextChangedListener(object : android.text.TextWatcher {
            override fun afterTextChanged(text: android.text.Editable) = Unit
            override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {
                if (!text.isNullOrEmpty()) spoken += text.toString()
            }
        })
        viewing.buttons().single { it.contentDescription == "Qualidade: 720p" }.requestFocus()
        viewing.quality("1080p")
        val held = viewing.screen().findFocus()
        viewing.finds(better)
        idle(1_000)
        ready()
        ready()
        idle(1_000)
        assertTrue(held!!.isShown)
        assertSame(held, viewing.screen().findFocus())
        assertEquals(listOf("Mudando para 1080p…", "Tocando em 1080p."), spoken)
    }

    private val h264 = picture(androidx.media3.common.MimeTypes.VIDEO_H264, androidx.media3.common.C.FORMAT_HANDLED)
    private val theora = picture("video/theora", androidx.media3.common.C.FORMAT_UNSUPPORTED_SUBTYPE)
    private fun picture(type: String, support: Int) = androidx.media3.common.Tracks(listOf(androidx.media3.common.Tracks.Group(
        androidx.media3.common.TrackGroup(androidx.media3.common.Format.Builder().setId("0").setSampleMimeType(type).build()),
        false, intArrayOf(support), booleanArrayOf(support == androidx.media3.common.C.FORMAT_HANDLED))))

    private fun opening(source: JSONObject): LanguageOrderTest.Viewing {
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true,"maxResolution":2160,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.answers(source)
        viewing.player().playWhenReady = true
        return viewing
    }

    /** The sound goes on, and no picture comes: [ms] of it, in an answer's own time. */
    private fun sounds(ms: Long) {
        PlayerEvents.held = PlayerEvents.Held(20_000)
        try {
            ready()
            repeat((ms / 500).toInt()) { idle(500) }
        } finally {
            PlayerEvents.held = null
        }
    }

    /** Media3 leaves out a track it does not know, and a decoder may show nothing of a size it does not say it takes. */
    @Test fun aPictureThatDoesNotComeIsLeftInSeconds() {
        val large = picture(androidx.media3.common.MimeTypes.VIDEO_H264, androidx.media3.common.C.FORMAT_HANDLED)
        for (tracks in listOf(large, null)) {
            val viewing = opening(source(best))
            tracks?.let(PlayerEvents.listener::onTracksChanged)
            sounds(4_000)
            assertEquals(best.url, viewing.player().url)
            sounds(3_000)
            assertTrue(viewing.screen().allViews.none { it is PlayerView })
            screens.close(viewing)
        }
    }

    @Test fun aFileThatIsOnlySoundOrShowsItsPictureGoesOn() {
        val sound = JSONObject().put("url", best.url).put("next", 1).put("sources", JSONArray("[1,2]"))
        for ((answer, picture) in listOf(sound to false, source(best) to true)) {
            val viewing = opening(answer)
            if (picture) PlayerEvents.listener.onRenderedFirstFrame()
            sounds(20_000)
            assertEquals(best.url, viewing.player().url)
            screens.close(viewing)
        }
    }

    /** With no pick, a film opened from nothing too. */
    @Test fun aFileThisDeviceDoesNotDecodeNeverPlaysItsSoundAlone() {
        val viewing = opening(source(best))
        PlayerEvents.listener.onTracksChanged(h264)
        idle()
        assertEquals(best.url, viewing.player().url)
        assertTrue(viewing.beside.isEmpty())
        PlayerEvents.listener.onTracksChanged(theora)
        idle()
        assertTrue(viewing.screen().allViews.none { it is PlayerView })
        assertEquals(better.n - 1, viewing.beside.first().first.getInt("from"))
    }

    private fun refused(status: Int) = PlaybackException("refused", androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException(
        status, null, null, emptyMap(), androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY), ByteArray(0)),
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)

    /** The link of [better], through the app's engine. */
    private fun relayed() = source(better).put("url", "http://127.0.0.1:40000/relay").put("relay", "d".repeat(40)).put("direct", better.url)

    @Test fun aLinkThatIsGoneIsNotReadAgainByAnotherWay() {
        for ((status, again) in listOf(404 to false, 410 to false, 429 to false, 403 to true, 502 to true)) {
            val viewing = watching()
            viewing.source(2)
            viewing.answers(relayed())
            val relay = PlayerEvents.listener
            relay.onPlayerError(refused(status))
            idle()
            assertEquals("$status", again, PlayerEvents.listener !== relay)
            assertEquals("$status", if (again) "Mudando para a Fonte 2…" else "Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
            screens.close(viewing)
        }
    }

    @Test fun aPictureThatTakesLongBringsNoLoadingScreenAndNoControls() {
        val viewing = watching(tv = true)
        viewing.quality("1080p")
        viewing.finds(better)
        idle(10_000)
        ready()
        assertEquals(better.url, viewing.player().url)
        fun shown() = viewing.screen().allViews.filterIsInstance<PlayerLoading>().single().isShown ||
            viewing.buttons().any { it.isShown && it.contentDescription?.startsWith("Qualidade") == true }
        repeat(6) {
            idle(1_000)
            assertFalse("$it", shown())
        }
        ready()
        assertFalse(shown())
        assertEquals("Tocando em 1080p.", viewing.notice())
    }

    @Test fun aPictureThatNeverComesGivesTheFilmBack() {
        val viewing = watching()
        viewing.source(2)
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
        idle(16_000)
        assertEquals(playing.url, viewing.player().url)
        ready()
        assertEquals("Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
    }

    /** The server never answers, or each file it gives is slow: a minute is all a pick has. */
    @Test fun aPickThatOpensNothingEndsInAMinute() {
        for (slow in listOf(false, true)) {
            val viewing = watching()
            val before = viewing.player()
            viewing.quality("4K")
            starved {
                if (slow) {
                    viewing.finds(best)
                    idle(30_000)
                    viewing.answers(inUltra(ultra[1]))
                    idle(28_000)
                } else idle(58_000)
                assertEquals("Mudando para 4K…", viewing.notice())
                idle(3_000)
            }
            assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
            assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
            assertSame(before, viewing.player())
            // What comes after it changes nothing.
            viewing.finds(better)
            assertSame(before, viewing.player())
            assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
            screens.close(viewing)
        }
    }

    @Test fun anotherPickHasAMinuteOfItsOwn() {
        val viewing = watching(tv = true)
        viewing.quality("4K")
        idle(50_000)
        // The controls had hidden.
        viewing.press(android.view.KeyEvent.KEYCODE_DPAD_UP)
        viewing.quality("1080p")
        idle(50_000)
        assertEquals("Mudando para 1080p…", viewing.notice())
        idle(11_000)
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
    }

    /** The file was ready ahead of the film as the minute ended, which then went elsewhere: nothing opens after it, by its link either. */
    @Test fun aFileThatWasOnlyWaitedForIsTheLastOneToo() {
        for (why in listOf(FileTrial.Stuck(), FileBeside.NoRoom())) {
            val viewing = watching(player = Searching::class.java) as Searching
            val before = viewing.player()
            viewing.source(2)
            viewing.answers(relayed())
            val now = org.robolectric.util.ReflectionHelpers.getField<Any>(viewing, "picking")
            val trial = org.robolectric.util.ReflectionHelpers.getField<FileTrial>(now, "trial")
            val done = org.robolectric.util.ReflectionHelpers.getField<(Result<FileTrial.Ready>) -> Unit>(trial, "done")
            trial.cancel()
            org.robolectric.util.ReflectionHelpers.setField(now, "trial", object : Trial {
                override fun hurry() = true
                override fun cancel() = Unit
            })
            idle(61_000)
            assertEquals("Mudando para a Fonte 2…", viewing.notice())
            val opened = PlayerEvents.listener
            val asked = viewing.asked.size
            done(Result.failure(why))
            idle()
            assertSame("Nothing else opens", opened, PlayerEvents.listener)
            assertEquals(asked, viewing.asked.size)
            assertSame(before, viewing.player())
            assertEquals("Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
            val report = viewing.sent.single()
            assertEquals("media_stalled", report.getString("code"))
            val steps = report.getJSONArray("steps").let { all -> List(all.length(), all::getJSONObject) }
            assertEquals("late", steps.single { it.getString("step") == "left_file" }.getString("reason"))
            assertEquals("Why it waited", why is FileBeside.NoRoom, steps.any { it.optString("reason") == "no_room" })
            screens.close(viewing)
        }
    }

    /** The file is almost there as the minute ends: it takes over, and if it does not play nothing else is tried. */
    @Test fun aFileReadyAsTheMinuteEndsIsTheLastOne() {
        val viewing = watching()
        viewing.quality("4K")
        idle(55_000)
        viewing.finds(best)
        ready()
        idle(6_000)
        assertEquals(best.url, viewing.player().url)
        assertEquals("Mudando para 4K…", viewing.notice())
        idle(5_000)
        assertEquals(playing.url, viewing.player().url)
        val asked = viewing.asked.size
        ready()
        assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
        assertEquals(asked, viewing.asked.size)
    }

    private fun LanguageOrderTest.Viewing.press(key: Int) {
        for (action in listOf(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP))
            dispatchKeyEvent(android.view.KeyEvent(action, key))
        idle()
    }

    /** The new file took over, to play, and shows nothing yet. */
    private fun changing(tv: Boolean, player: Class<out LanguageOrderTest.Viewing> = LanguageOrderTest.Viewing::class.java): LanguageOrderTest.Viewing {
        val viewing = watching(tv, player)
        // Paused until then: a playing film moves by the simulated sound's clock.
        viewing.quality("1080p")
        viewing.finds(better)
        ready()
        assertEquals(better.url, viewing.player().url)
        openedPlayback!!.restore(17_000, true)
        viewing.player().playWhenReady = true
        return viewing
    }

    @Test fun aPauseWhileThePictureChangesIsKept() {
        for (tv in listOf(false, true)) {
            val viewing = changing(tv)
            viewing.press(android.view.KeyEvent.KEYCODE_MEDIA_PAUSE)
            assertFalse(viewing.player().playWhenReady)
            assertFalse(openedPlayback!!.playWhenReady)
            ready()
            assertFalse(viewing.player().playWhenReady)
            assertEquals("Tocando em 1080p.", viewing.notice())
            // And play goes on.
            viewing.press(android.view.KeyEvent.KEYCODE_MEDIA_PLAY)
            assertTrue(viewing.player().playWhenReady)
            screens.close(viewing)
        }
    }

    @Test fun aPauseWhileThePictureChangesIsKeptByTheFilmThatComesBack() {
        val viewing = changing(tv = true)
        viewing.press(android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        PlayerEvents.listener.breaks()
        assertEquals(playing.url, viewing.player().url)
        assertFalse(openedPlayback!!.playWhenReady)
        // Nor is one pressed as it comes back lost.
        viewing.player().playWhenReady = false
        viewing.press(android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        assertTrue(viewing.player().playWhenReady)
    }

    @Test fun aPauseFromThePhoneWhileThePictureChangesIsKept() {
        val viewing = changing(tv = true, player = Controlled::class.java)
        viewing.receive(JSONObject().put("type", "pause"))
        assertFalse(viewing.player().playWhenReady)
        viewing.receive(JSONObject().put("type", "play"))
        assertTrue(viewing.player().playWhenReady)
    }

    /** Paused, a film that comes back and gets no byte was waited for with no end. */
    @Test fun aPausedFilmThatDoesNotComeBackIsNotWaitedForForever() {
        val viewing = watching()
        viewing.player().playWhenReady = false
        viewing.quality("4K")
        viewing.finds(best)
        ready()
        PlayerEvents.listener.breaks()
        assertEquals(playing.url, viewing.player().url)
        assertFalse(viewing.player().playWhenReady)
        val asked = viewing.asked.size
        starved { repeat(40) { idle(1_000) } }
        // What she asked for is looked for without it, and then any other file.
        assertEquals(asked + 1, viewing.asked.size)
        assertTrue(playing.id in viewing.asked.last().getJSONArray("failedFiles").toString())
        idle(21_000)
        assertEquals(asked + 2, viewing.asked.size)
        assertEquals(2160, viewing.asked.last().getInt("exactQuality"))
    }

    @Test fun aPickEndsWhileItsFilmIsTriedAgain() {
        val viewing = watching()
        viewing.player().playWhenReady = true
        viewing.quality("4K")
        arriving(30)
        // The film stops, and it is prepared again where it was.
        starved { repeat(20) { idle(1_000) } }
        assertTrue(viewing.triesAgain())
        assertEquals("Qualidade: 4K, mudando", viewing.says("Qualidade"))
        // It is not left a second time before the minute of the pick ends.
        arriving(11)
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        ready()
        assertEquals(playing.url, viewing.player().url)
        assertTrue(viewing.player().playWhenReady)
    }

    @Test fun aFixedQualityOnCellularWaitsForForegroundRecovery() {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) })
        fixedRecovery(cellular = true)
    }

    @Test fun aFileThatTookOverAndStopsIsTriedAgainAndThenLeft() = fixedRecovery(cellular = false)

    private fun fixedRecovery(cellular: Boolean) {
        // A fixed 4K choice has the other 4K file first. The 1080p neighbor is for a stop with none of hers left (#6253).
        val choices = ultra.take(2)
        val replacement = choices.last()
        val viewing = watching(start = inUltra(playing, choices))
        viewing.player().playWhenReady = true
        viewing.quality("4K")
        viewing.answers(inUltra(best, choices))
        ready()
        ready()
        assertEquals("Qualidade: 4K", viewing.says("Qualidade"))
        viewing.player().playWhenReady = true
        val asked = viewing.asked.size
        starved { repeat(20) { idle(1_000) } }
        assertTrue(viewing.triesAgain())
        assertEquals(best.url, viewing.player().url)
        assertEquals(asked, viewing.asked.size)
        // On mobile data only a smaller picture gets ready before the stop.
        if (cellular) assertTrue(viewing.beside.none { it.first.optString("expectedFile") == replacement.id })
        starved { repeat(20) { idle(1_000) } }
        assertEquals("Qualidade: 4K", viewing.says("Qualidade"))
        // The known alternative needs no new list from the resolver.
        assertEquals(asked, viewing.asked.size)
        val (next, answer) = viewing.beside.last { it.first.has("expectedFile") }
        assertEquals(replacement.id, next.getString("expectedFile"))
        answer(inUltra(replacement, choices))
        idle()
        ready()
        assertEquals(replacement.url, viewing.player().url)
        assertEquals("Qualidade: 4K", viewing.says("Qualidade"))
        assertEquals(asked, viewing.asked.size)
        assertEquals("4K", viewing.says("Qualidade").substringAfter(": "))
    }

    @Test fun aFilmOnItsWayBackAsTheMinuteEndsStillComes() {
        val viewing = watching()
        viewing.quality("4K")
        idle(55_000)
        viewing.finds(best)
        ready()
        PlayerEvents.listener.breaks()
        assertEquals(playing.url, viewing.player().url)
        val asked = viewing.asked.size
        idle(6_000)
        assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
        ready()
        assertEquals(playing.url, viewing.player().url)
        assertEquals("Qualidade: 720p", viewing.says("Qualidade"))
        assertEquals(asked, viewing.asked.size)
    }

    private fun LanguageOrderTest.Viewing.ticked(): String {
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        return screen().allViews.filterIsInstance<Button>().single { (it.tag as? String)?.startsWith("quality:") == true && it.text.startsWith("✓") }
            .text.lines().first().removePrefix("✓  ")
    }
    private fun kept() = KeptQualities(RuntimeEnvironment.getApplication()).of("home", "bruno", "tt9050701")

    @Test fun exhaustedQualityWaitsForConsentOnPhoneAndTv() {
        for (tv in listOf(false, true)) {
            val viewing = watching(tv)
            viewing.quality("1080p")
            viewing.answers(nothing)
            val dialog = ShadowAlertDialog.getLatestAlertDialog()
            assertTrue(dialog.isShowing)
            dialog.cancel()
            idle()
            assertEquals(1080, kept())
            assertEquals(17_000L, viewing.player().currentPosition)
            viewing.quality("4K")
            viewing.answers(nothing)
            val automatic = ShadowAlertDialog.getLatestAlertDialog().getButton(AlertDialog.BUTTON_POSITIVE)
            assertEquals("Usar qualidade automática", automatic.text.toString())
            if (tv) assertTrue(automatic.hasFocus())
            val count = viewing.asked.size
            automatic.performClick()
            automatic.performClick()
            idle()
            assertEquals(count + 1, viewing.asked.size)
            assertFalse(viewing.asked.last().has("exactQuality"))
            assertNull(kept())
            viewing.finds(better)
            ready()
            assertEquals(17_000L, viewing.player().currentPosition)
            screens.close(viewing)
        }
    }

    @Test fun aQualityLeftForAnotherSourceIsNotTheTitlesChoice() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val viewing = watching()
        viewing.quality("1080p")
        viewing.source(3)
        assertEquals("Continua em 720p.", viewing.notice())
        assertEquals(720, kept())
        // A tap on the one that plays picks it.
        viewing.quality("1080p")
        viewing.quality("720p")
        assertEquals(720, kept())
        assertEquals("720p", viewing.ticked())
    }

    /** A torrent engine that is still looking for who shares a file while [searching], and the reports sent. */
    open class Searching : LanguageOrderTest.Viewing() {
        var searching = false
        val waiting = mutableListOf<Runnable>()
        val sent = mutableListOf<JSONObject>()
        private val fake = FakeEngine()
        private val engine = TorrentEngine(fake, okhttp3.OkHttpClient())
        override val torrentEngine get() = engine.takeIf { searching }
        override val torrentWorker = java.util.concurrent.Executor { if (searching) waiting += it else it.run() }
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val asked = chain.request()
                if (asked.url.encodedPath != "/api/falhas") throw java.io.IOException("No network in a test")
                if (asked.method == "POST")
                    sent += JSONObject(okio.Buffer().also { asked.body!!.writeTo(it) }.readUtf8()).getJSONObject("report")
                okhttp3.Response.Builder().request(asked).protocol(okhttp3.Protocol.HTTP_1_1).message("fixture").code(200)
                    .body(okhttp3.ResponseBody.create(null, """{"automatic":true,"words":true}""")).build()
            }.build(), store)
        }
        /** What the player hands over from here on is done at once; the engine still answers nothing. */
        fun tells() { searching = false }
    }

    private fun torrent(file: File) = source(file).apply {
        // The torrent and its same-height successor are listed as the resolver would return them.
        if (file == best) getJSONArray("sourceDetails").getJSONObject(1).put("resolution", 2160)
        remove("url")
        put("torrent", JSONObject().put("infoHash", "${file.n}".repeat(40)).put("fileIdx", 0))
        getJSONArray("sourceDetails").getJSONObject(file.n - 1).put("torrent", getJSONObject("torrent"))
    }

    /** Reported failure 631: the server had answered, and what took the whole minute was the file. */
    @Test fun aTorrentThatTakesTheWholeMinuteIsNotAServerThatDidNotAnswer() {
        val viewing = watching(tv = true, player = Searching::class.java) as Searching
        viewing.source(2)
        viewing.searching = true
        viewing.answers(torrent(better))
        assertEquals(1, viewing.waiting.size)
        idle(58_000)
        assertEquals("Mudando para a Fonte 2…", viewing.notice())
        viewing.tells()
        idle(3_000)
        assertEquals("Fonte 2 não abriu. Continua na Fonte 3.", viewing.notice())
        assertEquals(playing.url, viewing.player().url)
        val report = viewing.sent.single()
        assertEquals("media_stalled", report.getString("code"))
        assertEquals(better.id, report.getJSONObject("file").getString("id"))
    }

    /** How a pick that found no source ended, as its report says (#4866). */
    private fun ending(tv: Boolean = false, pick: Searching.() -> Unit): String {
        val viewing = watching(tv, player = Searching::class.java) as Searching
        viewing.pick()
        assertEquals(playing.url, viewing.player().url)
        val report = viewing.sent.single()
        assertEquals("no_source", report.getString("code"))
        assertFalse(report.toString(), "fixture.test" in report.toString())
        return report.optString("ending")
    }

    /** [file], in a list with none left that goes before the film: the pick ends at once. */
    private fun Searching.findsOnly(file: File) {
        val before = asked.size
        val left = listOf(playing, lower).map { it.n }
        answers(source(file).apply {
            val details = getJSONArray("sourceDetails")
            put("sources", JSONArray(left))
            put("sourceDetails", JSONArray(List(details.length(), details::getJSONObject).filter { it.getInt("next") in left }))
        })
        assertEquals("nothing else is asked", before, asked.size)
    }

    /** One that goes before the film is left: the pick asks for it, without [file] (#4669), and nothing comes. */
    private fun Searching.goesPast(file: File) {
        val before = asked.size
        finds(file)
        assertEquals("nothing is said yet", emptyList<JSONObject>(), sent)
        assertEquals(before + 1, asked.size)
        assertTrue(file.id in leftOut)
        answers(nothing)
    }

    @Test fun aQualityThatOnlyFindsTheFileInPlaySaysItWasTheSame() {
        for (tv in listOf(false, true)) assertEquals("same_file", ending(tv) {
            quality("1080p")
            findsOnly(playing)
        })
    }

    @Test fun aQualityThatOnlyFindsAWorseFileSaysSo() {
        for (tv in listOf(false, true)) assertEquals("not_better", ending(tv) {
            quality("1080p")
            findsOnly(lower)
        })
    }

    @Test fun aQualityThatPassedTheFileInPlayByAndFoundNothingElseSaysItWasTheSame() {
        for (tv in listOf(false, true)) assertEquals("same_file", ending(tv) {
            quality("1080p")
            goesPast(playing)
        })
    }

    @Test fun aQualityThatPassedAWorseFileByAndFoundNothingElseSaysSo() {
        for (tv in listOf(false, true)) assertEquals("not_better", ending(tv) {
            quality("1080p")
            goesPast(lower)
        })
    }

    @Test fun aSourceThatLeftTheListUnderThePanelSaysSo() {
        val viewing = watching(player = Searching::class.java) as Searching
        viewing.quality("1080p")
        viewing.answers(source(better).put("more", true))
        ready()
        ready()
        viewing.tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        viewing.tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
        val last = viewing.screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.last()
        // The addons that answered late give a shorter list.
        val list = source(better).getJSONArray("sourceDetails")
        while (list.length() > better.n) list.remove(better.n)
        viewing.beside.last { it.first.optBoolean("list") }.second(JSONObject().put("sourceDetails", list).put("sources", JSONArray("[1,2]")))
        idle()
        last.performClick()
        idle()
        val report = viewing.sent.single()
        assertEquals("no_source", report.getString("code"))
        assertEquals("left_list", report.optString("ending"))
        assertEquals(better.url, viewing.player().url)
    }

    @Test fun aSourceAnsweredWithAnotherFileSaysItLeftTheList() = assertEquals("left_list", ending {
        source(2)
        finds(lower)
    })

    @Test fun aVoiceWithNoFileLeftSaysTheLanguageRanOut() = assertEquals("no_language", ending {
        voice("Francês")
        answers(nothing)
    })

    @Test fun aSourceTheServerDoesNotFindSaysSo() = assertEquals("nothing_found", ending {
        source(2)
        answers(nothing)
    })

    @Test fun aQualityWithNoFileThatOpensSaysNothingWasFound() = assertEquals("nothing_found", ending {
        quality("1080p")
        while (sent.isEmpty() && asked.size < 9) answers(nothing)
    })

    @Test fun aPickThatEndsForAnotherReasonHasNoEnding() {
        val viewing = watching(player = Searching::class.java) as Searching
        viewing.source(2)
        viewing.answers(JSONObject().put("error", "provider_unavailable").put("status", 502))
        assertFalse(viewing.sent.single().has("ending"))
    }

    @Test fun aServerThatDoesNotAnswerInTheMinuteIsReportedAsThat() {
        val viewing = watching(tv = true, player = Searching::class.java) as Searching
        viewing.source(2)
        idle(61_000)
        val report = viewing.sent.single()
        assertEquals("network_timeout", report.getString("code"))
        assertEquals(60_000, waited(report))
    }

    /** How long the server had been asked for when [report] was made; none with nothing asked of it. */
    private fun waited(report: JSONObject): Int? {
        val steps = report.getJSONArray("steps")
        return List(steps.length(), steps::getJSONObject).singleOrNull { it.getString("step") == "request" }
            ?.also { assertEquals("unanswered", it.getString("reason")) }?.getInt("duration")
    }

    /** Reported failure 978: the server had answered, a torrent took its time, and the minute ended in the next request. */
    private fun askedAgainAsTheMinuteEnds(tv: Boolean) {
        val viewing = watching(tv, player = Searching::class.java) as Searching
        viewing.quality("4K")
        idle(41_000)
        viewing.searching = true
        viewing.answers(torrent(best))
        val asked = viewing.asked.size
        idle(PICK_SILENT_LIMIT_MS)
        assertEquals(asked + 1, viewing.asked.size)
        viewing.tells()
        idle(10_000)
        assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
        val report = viewing.sent.single()
        assertEquals("media_stalled", report.getString("code"))
        assertEquals(best.id, report.getJSONObject("file").getString("id"))
        assertTrue("${waited(report)}", waited(report) in 8_500..9_000)
    }
    @Test fun onThePhoneAServerAskedAgainAsTheMinuteEndsIsNotBlamed() = askedAgainAsTheMinuteEnds(false)
    @Test fun onTheTvAServerAskedAgainAsTheMinuteEndsIsNotBlamed() = askedAgainAsTheMinuteEnds(true)

    /** The file broke in its own way, and the server took what was left, or said that it did not answer. */
    @Test fun aPickSaysHowItsLastFileEndedWhenTheServerIsSilentAfterIt() {
        for (says in listOf(false, true)) {
            val viewing = watching(player = Searching::class.java) as Searching
            viewing.quality("4K")
            viewing.finds(best)
            PlayerEvents.listener.breaks()
            idle(20_000)
            if (says) viewing.answers(JSONObject().put("error", "network_timeout")) else idle(41_000)
            assertEquals("4K não abriu. Continua em 720p.", viewing.notice())
            val report = viewing.sent.single()
            assertEquals("media_io_unspecified", report.getString("code"))
            assertEquals(best.id, report.getJSONObject("file").getString("id"))
            assertEquals(if (says) null else 60_000, waited(report))
            screens.close(viewing)
        }
    }

    /** The file in play came again after hers broke, and is passed by (#4866): the pick does not fail for it. */
    @Test fun aPickSaysHowItsLastFileEndedAfterOneItPassedBy() {
        for (tv in listOf(false, true)) {
            val viewing = watching(tv, player = Searching::class.java) as Searching
            viewing.quality("4K")
            viewing.finds(best)
            PlayerEvents.listener.breaks()
            idle(1_000)
            val asked = viewing.asked.size
            viewing.answers(inUltra(playing))
            assertEquals(asked + 1, viewing.asked.size)
            idle(61_000)
            val report = viewing.sent.single()
            assertEquals("media_io_unspecified", report.getString("code"))
            assertEquals(best.id, report.getJSONObject("file").getString("id"))
            screens.close(viewing)
        }
    }

    @Test fun aTorrentLeftForItsTimeIsInTheReport() {
        val viewing = watching(tv = true, player = Searching::class.java) as Searching
        viewing.quality("4K")
        viewing.searching = true
        viewing.answers(torrent(best))
        idle(PICK_FILE_LIMIT_MS + 1_000)
        viewing.tells()
        viewing.answers(nothing)
        val steps = viewing.sent.single().getJSONArray("steps")
        assertEquals(listOf("late"), List(steps.length(), steps::getJSONObject)
            .filter { it.getString("step") == "torrent" }.map { it.getString("reason") })
    }

    @Test fun aTorrentWithNoOtherFileToTakeOverIsWaitedForLonger() {
        val viewing = watching(tv = true, player = Searching::class.java) as Searching
        viewing.quality("4K")
        viewing.searching = true
        val asked = viewing.asked.size
        // The only other one better than the film does not play here.
        viewing.answers(torrent(best).apply { getJSONArray("sourceDetails").getJSONObject(1).put("unplayable", true) })
        idle(19_000)
        assertEquals(asked, viewing.asked.size)
        idle(2_000)
        assertEquals(asked + 1, viewing.asked.size)
    }

    /** Reported failure 631: one torrent nobody sends does not keep the minute from the files after it. */
    @Test fun aTorrentThatDoesNotOpenInItsTimeGivesWayToTheNextFile() {
        val viewing = watching(tv = true, player = Searching::class.java) as Searching
        viewing.quality("4K")
        viewing.searching = true
        val asked = viewing.asked.size
        viewing.answers(torrent(best))
        idle(9_000)
        assertEquals(asked, viewing.asked.size)
        idle(2_000)
        assertEquals(asked + 1, viewing.asked.size)
        assertEquals("""["${best.id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertEquals("Mudando para 4K…", viewing.notice())
        assertEquals(playing.url, viewing.player().url)
        assertEquals(listOf("pick left torrent, nobody_answered, in 10000 ms"), org.robolectric.shadows.ShadowLog
            .getLogsForTag("FinderOpening").map { it.msg }.filter { it.startsWith("pick left") })
        // The engine's late answer changes nothing.
        viewing.waiting.toList().forEach(Runnable::run)
        idle()
        assertEquals(asked + 1, viewing.asked.size)
        viewing.tells()
        viewing.answers(inUltra(ultra[1]))
        ready()
        assertEquals(ultra[1].url, viewing.player().url)
    }
}
