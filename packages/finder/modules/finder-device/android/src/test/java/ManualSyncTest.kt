package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.MotionEvent
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import javax.crypto.KeyGenerator
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private fun manualTracks(): Tracks {
    fun selected(id: String, mime: String) = Tracks.Group(
        TrackGroup(Format.Builder().setId(id).setSampleMimeType(mime).build()), false,
        intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))

    return Tracks(listOf(selected("en", "audio/aac"), selected("1:finder-imdb-0", "text/vtt")))
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class ManualSyncTest {
    class Screen : ViewingActivity() {
        override val requests by lazy { offline(store) }
        companion object { private val key = KeyGenerator.getInstance("AES").generateKey() }
        override val store by lazy {
            FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        val jobs = ArrayDeque<Runnable>()
        var hold = false
        override val torrentWorker = java.util.concurrent.Executor { if (hold) jobs.add(it) else it.run() }
        override val delaySaver = java.util.concurrent.Executor { it.run() }
        val saved = mutableListOf<JSONObject>()
        var delay = 300L
        override fun saveSubtitleDelay(device: String, body: JSONObject) { saved += body }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(listOf(ExternalSubtitle("finder-imdb-0", "$ORIGIN/api/legendas/${"a".repeat(32)}.vtt", "pt", SubtitleOrigin.IMDB)),
                SubtitleFile(JSONObject(body.toString()).put("language", language).put("hash", "8e245d9679d31e12").put("size", 300_000), delay))
        var offset = -3200
        val sent = mutableListOf<JSONObject>()
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            sent += body
            if (offset == 0) return JSONObject()
            return JSONObject("""{"alignment":{"ratio":0.96,"offset":$offset}}""")
        }
    }

    private val main = shadowOf(Looper.getMainLooper())
    private val tracks = manualTracks()

    private fun viewing(tv: Boolean = false, delay: Long = 300, run: Screen.(TitlePlayback) -> Unit) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            val screen = controller.get()
            screen.delay = delay
            screen.answer(JSONObject("""{"url":"https://download.test/film.mkv","next":1,"sources":[1]}"""))
            main.idle()
            val player = screen.window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
            player.settle()
            val playback = openedPlayback!!
            PlayerEvents.listener.onTracksChanged(tracks)
            val media = object : ForwardingPlayer(player) {
                override fun getCurrentTracks() = tracks
            }
            val controls = screen.window.decorView.allViews.filterIsInstance<PlayerControls>().single()
            controls.openPanel("Legenda", { trackSections(media, playback) {} })
            screen.hold = true
            screen.run(playback)
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private fun Screen.press(label: String, remote: Boolean = false) {
        val button = window.decorView.allViews.filterIsInstance<Button>().firstOrNull { it.isShown && it.text.toString().substringBefore('\n') == label }
            ?: error("Missing $label")
        if (remote) {
            assertTrue(button.requestFocus())
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                button.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        } else {
            for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
                val event = MotionEvent.obtain(0, 0, action, 1f, 1f, 0)
                assertTrue(button.dispatchTouchEvent(event))
                event.recycle()
            }
        }
        main.idle()
    }

    private fun TitlePlayback.hear(atMs: Long) {
        val detector = speech!!
        detector.start(atMs * 1000, 1000)
        repeat(126_000) { ms -> detector.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
        main.idle()
    }

    private fun Screen.reply() {
        jobs.removeFirst().run()
        main.idle()
    }

    @Test fun laterDialogueRefinesTheFitAndSilenceKeepsIt() = viewing { playback ->
        playback.hear(0)
        reply()
        val dialogue = RecordedDialogue(playback, 280_000)
        fun more(lines: Int) {
            val detector = requireNotNull(playback.speech)
            repeat(lines * 1400) { ms ->
                detector.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f)
            }
            main.idle()
        }
        more(15)
        assertTrue(jobs.isEmpty())
        more(15)
        offset = 0
        reply()
        assertEquals("Oi", dialogue.at(265_900_000))
        more(100)
        offset = -1200
        reply()
        assertEquals(3, sent.size)
        assertEquals(-3200, sent.last().getJSONObject("alignment").getJSONObject("previous").getInt("offset"))
        assertNotEquals("Oi", dialogue.at(267_899_000))
        assertEquals("Oi", dialogue.at(267_900_000))
        repeat(4) {
            more(50)
            reply()
        }
        assertEquals(300, sent.last().getJSONObject("alignment").getJSONArray("speech").length())
    }

    @Test fun theOriginalTimeComesBackWhileWaiting() = viewing { playback ->
        playback.hear(0)
        press("Legenda fora de tempo?")
        press("Voltar ao tempo original")
        reply()
        assertEquals(SyncState.RAW, playback.syncState("1:finder-imdb-0"))
        // Her own steps go too.
        playback.assertLineAt(50_000)
        press("Sincronizar automaticamente")
        // Undo is available even before the next scene has enough speech.
        press("Voltar ao tempo original")
        assertNull(playback.speech)
        assertEquals(listOf(0L), saved.map { it.getLong("delay") })
    }

    @Test fun remoteTurnsCaptionsOffBeforeMedia3ReportsTheChange() = viewing(tv = true) { playback ->
        playback.hear(0)
        press("Desligada", remote = true)
        reply()
        val player = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        assertTrue(C.TRACK_TYPE_TEXT in player.trackSelectionParameters.disabledTrackTypes)
        assertNull(playback.syncState("1:finder-imdb-0"))
    }

    private fun TitlePlayback.assertLineAt(ms: Long) {
        val playback = this
        val dialogue = RecordedDialogue(playback, 50_000)
        assertNotEquals("Oi", dialogue.at((ms - 1) * 1000))
        assertEquals("Oi", dialogue.at(ms * 1000))
    }

    @Test fun resyncReplacesTheFitButOnlyTheManualStepSurvivesReopening() {
        var restored = 0L
        viewing { playback ->
            playback.hear(0)
            press("Legenda fora de tempo?")
            press("+")
            reply()
            playback.assertLineAt(45_200)
            press("Sincronizar automaticamente")
            // Keep the last good fit while gathering fresh evidence.
            playback.assertLineAt(45_200)
            playback.hear(10_000)
            fun place(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
            PlayerEvents.listener.onPositionDiscontinuity(place(10_000), place(30_000), Player.DISCONTINUITY_REASON_SEEK)
            offset = -2200
            reply()
            // A jump keeps what was heard before it, and the question about it.
            playback.assertLineAt(46_200)
            playback.hear(30_000)
            offset = -1200
            reply()
            val speech = sent.last().getJSONObject("alignment").getJSONArray("speech")
            assertEquals(10_500L, speech.getJSONArray(0).getLong(0))
            playback.assertLineAt(47_200)
            val step = saved.single()
            assertEquals("8e245d9679d31e12", step.getString("hash"))
            restored = step.getLong("delay")
            assertEquals(400L, restored)
            press("Voltar ao tempo original")
            playback.assertLineAt(50_000)
            assertEquals(0L, saved.last().getLong("delay"))
        }
        viewing(delay = restored) { playback ->
            playback.assertLineAt(50_400)
            assertTrue(saved.isEmpty())
        }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ReferenceControlsTest {
    @Test fun undoRestoresTheRawFileWhileCheckingAnAlreadyAlignedReference() {
        val player = androidx.media3.exoplayer.ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        try {
            val tracks = manualTracks()
            val media = object : ForwardingPlayer(player) {
                override fun getCurrentTracks() = tracks
            }
            val playback = TitlePlayback(null)
            val subtitle = ExternalSubtitle("finder-imdb-0", "$ORIGIN/aligned.vtt", "pt", SubtitleOrigin.IMDB,
                synced = true, raw = "$ORIGIN/original.vtt")
            playback.open(media, "https://fixture.test/film", listOf(subtitle))
            playback.speechSync = SpeechSync(playback, JSONObject(), listOf(subtitle),
                android.os.Handler(Looper.getMainLooper()), { it.run() }, { JSONObject() }, {})
            playback.speechSync!!.select(tracks)
            fun sync() = trackSections(media, playback) {}.single { it.key == "options" }.choices.single().page!!.content().single { it.key == "sync" }
            fun loaded() = player.currentMediaItem!!.localConfiguration!!.subtitleConfigurations.single().uri.toString()
            player.seekTo(42_000)
            sync().choices.first { it.label == "Voltar ao tempo original" }.pick()
            assertEquals(subtitle.raw, loaded())
            playback.speechSync!!.select(tracks)
            assertNull(playback.speech)
            sync().choices.first { it.label == "Sincronizar automaticamente" }.pick()
            assertEquals("$ORIGIN/aligned.vtt?desde=42", loaded())
        } finally {
            player.release()
        }
    }
}
