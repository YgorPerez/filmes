package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.RendererCapabilities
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class SpeechPlaybackTest {
    class Screen : ViewingActivity() {
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) =
            FoundSubtitles(listOf(ExternalSubtitle("finder-imdb-0", "$ORIGIN/api/legendas/${"a".repeat(32)}.vtt", "pt", SubtitleOrigin.IMDB)))
        val sent = mutableListOf<JSONObject>()
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            sent += body
            if (body.getJSONObject("alignment").getJSONArray("speech").length() < 30) return JSONObject()
            return JSONObject("""{"alignment":{"ratio":0.96,"offset":-3200}}""")
        }
    }

    private fun selected(id: String, mime: String, flags: Int = 0) = Tracks.Group(
        TrackGroup(Format.Builder().setId(id).setSelectionFlags(flags).setSampleMimeType(mime).build()), false,
        intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))

    @Test fun phone() = firstViewing(false)
    @Test fun television() = firstViewing(true)

    @Test fun disabled() = firstViewing(false, false)

    private fun firstViewing(tv: Boolean, autosync: Boolean = true) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        if (!autosync) {
            val session = JSONObject(intent.getStringExtra("viewing")!!)
            session.getJSONObject("playbackProfile").put("subtitleAutosync", false)
            intent.putExtra("viewing", session.toString())
        }
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        val screen = controller.get()
        screen.answer(JSONObject("""{"url":"https://download.test/film.mkv","next":1,"sources":[1]}"""))
        val main = shadowOf(Looper.getMainLooper())
        main.idle()
        val player = screen.window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        // Only the controlled PCM below should reach the detector. Drain the silent
        // source after disabling its renderer before delivering the selected tracks.
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
        player.settle()
        val playback = openedPlayback!!
        val item = player.currentMediaItem
        val playing = player.playWhenReady
        val position = player.currentPosition
        val id = "1:finder-imdb-0"
        val audio = selected("en", "audio/aac")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, selected(id, "text/vtt", C.SELECTION_FLAG_FORCED))))
        assertNull(playback.speech)
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, selected(id, "text/vtt"))))
        if (!autosync) {
            assertNull(playback.speech)
            controller.pause().stop().destroy()
            return
        }
        val speech = playback.speech!!
        speech.start(0, 1000)
        fun hear(count: Int) {
            repeat(count) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
            main.idle()
        }
        hear(28_000)
        assertNull(playback.syncState(id))
        hear(14_000)
        val evidence = screen.sent.last().getJSONObject("alignment")
        assertEquals(setOf("subtitle", "speech"), evidence.keys().asSequence().toSet())
        assertEquals(500L, evidence.getJSONArray("speech").getJSONArray(0).getLong(0))
        assertEquals(SyncState.SYNCED, playback.syncState(id))
        playback.shiftSubtitles(200)
        var visible = ""
        val output = PlacedCues({ visible = it.cues.firstOrNull()?.text.toString() }) { playback }
        val track = object : BaseRenderer(C.TRACK_TYPE_TEXT) {
            override fun getName() = "Late"
            override fun isReady() = true
            override fun isEnded() = false
            override fun supportsFormat(format: Format) = RendererCapabilities.create(C.FORMAT_HANDLED)
            override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
                val cues = if (positionUs in 50_000_000L until 51_000_000L) listOf(Cue.Builder().setText("Oi").build()) else emptyList()
                output.onCues(CueGroup(cues, positionUs))
            }
        }
        val renderer = DelayedText(track, playback) { playback.subtitleDelayMs }
        renderer.render(44_900_000, 0)
        assertNotEquals("Oi", visible)
        renderer.render(45_010_000, 0)
        assertEquals("Oi", visible)
        playback.undoSync(player, id)
        renderer.render(45_020_000, 0)
        assertNotEquals("Oi", visible)
        assertEquals(SyncState.RAW, playback.syncState(id))
        assertEquals(position, player.currentPosition)
        assertSame(item, player.currentMediaItem)
        assertEquals(playing, player.playWhenReady)
        controller.pause().stop().destroy()
    }
}
