package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.widget.Button
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import cloud.temestudo.finder.SourceTest.SimulatedTracks
import okhttp3.ResponseBody.Companion.toResponseBody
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
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, SimulatedTracks::class])
class SpeechTransitionsTest {
    class Screen : ViewingActivity() {
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        val held = mutableListOf<Runnable>()
        var holding = false
        override val torrentWorker = java.util.concurrent.Executor { if (holding) held.add(it) else it.run() }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        var cut = 1
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val response = if (request.url.pathSegments.last() == "resolver")
                    """{"url":"https://download.test/$cut.mkv","next":$cut,"sources":[1,2]}"""
                else """{"position":10000,"revisions":[2]}"""
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body(response.toResponseBody()).build()
            }.build(), store)
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) =
            FoundSubtitles((if (url.endsWith("1.mkv")) "ab" else "cd").mapIndexed { index, key ->
                ExternalSubtitle("finder-imdb-$index", "$ORIGIN/api/legendas/${key.toString().repeat(32)}.vtt", "pt", SubtitleOrigin.IMDB)
            })
        val sent = mutableListOf<JSONObject>()
        var offset = -3000
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            sent += body.getJSONObject("alignment")
            return JSONObject("""{"alignment":{"ratio":1,"offset":$offset}}""")
        }
    }

    private fun group(id: String, mime: String, language: String, selected: Boolean) = Tracks.Group(
        TrackGroup(Format.Builder().setId(id).setLanguage(language).setSampleMimeType(mime).build()), false,
        intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(selected))

    @Test fun phone() = transitions(false)
    @Test fun television() = transitions(true)
    private fun transitions(tv: Boolean) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        SimulatedTracks.tracks = Tracks.EMPTY
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        val screen = controller.get()
        val main = shadowOf(Looper.getMainLooper())
        val views = screen.window.decorView
        fun open(): Player {
            screen.worker.runAll()
            main.idle()
            val media = views.allViews.filterIsInstance<PlayerView>().single().player!!
            if (screen.cut == 1) media.pause() else assertFalse(media.playWhenReady)
            media.trackSelectionParameters = media.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
            media.settle()
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            return media
        }
        var player = open()
        assertEquals(10_000L, player.currentPosition)
        val playback = openedPlayback!!
        val events = PlayerEvents.listener
        fun tracks(dub: Boolean, second: Boolean) {
            SimulatedTracks.tracks = Tracks(listOf(
                group("en", "audio/aac", "en", !dub), group("pt", "audio/aac", "pt", dub),
                group("1:finder-imdb-0", "text/vtt", "pt", !second),
                group("2:finder-imdb-1", "text/vtt", "pt", second)))
            PlayerEvents.listener.onTracksChanged(SimulatedTracks.tracks)
        }
        tracks(false, false)
        fun collect(): Runnable {
            // A panel pick re-enables the silent source. Only the fixture should feed PCM.
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
            player.settle()
            screen.holding = true
            val speech = playback.speech!!
            speech.start(player.currentPosition * 1000, 1000)
            repeat(28_000) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
            main.idle()
            screen.holding = false
            return screen.held.single().also { screen.held.clear() }
        }

        // Resume and seek while the first analysis is outstanding.
        val old = collect()
        player.pause()
        player.seekTo(20_000)
        fun place(ms: Long) = Player.PositionInfo(null, 0, player.currentMediaItem, null, 0, ms, ms, -1, -1)
        events.onPositionDiscontinuity(place(10_000), place(20_000), Player.DISCONTINUITY_REASON_SEEK)
        val current = collect()
        current.run()
        main.idle()
        assertEquals(20_500L, screen.sent.last().getJSONArray("speech").getJSONArray(0).getLong(0))
        screen.offset = -1000
        old.run()
        assertEquals(10_500L, screen.sent.last().getJSONArray("speech").getJSONArray(0).getLong(0))
        main.idle()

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
        renderer.render(47_010_000, 0)
        assertEquals("Oi", visible)
        assertEquals(20_000L, player.currentPosition)
        assertFalse(player.playWhenReady)
        fun openTracks(title: String, row: String) {
            views.allViews.filterIsInstance<Button>().single { it.contentDescription == title }.performClick()
            if (!tv) views.allViews.single {
                it.isShown && it.contentDescription?.toString()?.startsWith("$row,") == true
            }.performClick()
        }
        openTracks(if (tv) "Áudio e legendas" else "Legendas", "Idioma e faixa")
        fun pick(label: String) {
            val button = views.allViews.filterIsInstance<Button>().single {
                it.isShown && it.contentDescription?.toString()?.startsWith(label) == true
            }
            if (tv) {
                button.requestFocus()
                for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                    button.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
            } else button.performClick()
        }

        // Same-language alternatives share a label. Keep the explicit track through dubbing.
        pick("Português 2")
        tracks(false, true)
        fun checkChoice() {
            assertTrue(SimulatedTracks.tracks.groups.last().mediaTrackGroup in player.trackSelectionParameters.overrides)
        }
        checkChoice()
        renderer.render(47_010_000, 0)
        assertNotEquals("Oi", visible)
        val original = collect()
        if (!tv) {
            views.allViews.filterIsInstance<Button>().single { it.isShown && it.text == "Fechar" }.performClick()
            openTracks("Áudio", "Faixa")
        }
        pick("Faixa 2")
        tracks(true, true)
        assertTrue(SimulatedTracks.tracks.groups[1].mediaTrackGroup in player.trackSelectionParameters.overrides)
        checkChoice()
        val dubbed = collect()
        player.play()
        dubbed.run()
        main.idle()
        screen.offset = -3000
        original.run()
        main.idle()
        assertEquals("b".repeat(32), screen.sent.last().getString("subtitle"))
        renderer.render(49_010_000, 0)
        assertEquals("Oi", visible)
        assertTrue(player.playWhenReady)

        // Neither cut has a file hash. Even identical track IDs need fresh timing.
        pick("Faixa 1")
        tracks(false, true)
        renderer.render(49_010_000, 0)
        assertNotEquals("Oi", visible)
        player.pause()
        player.seekTo(30_000)
        events.onPositionDiscontinuity(place(20_000), place(30_000), Player.DISCONTINUITY_REASON_SEEK)
        val beforeFallback = player.currentPosition
        val firstCut = collect()
        screen.cut = 2
        events.onPlayerError(PlaybackException("lost", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        main.idle()
        player = open()
        assertEquals("https://download.test/2.mkv", player.url)
        assertEquals(beforeFallback, player.currentPosition)
        tracks(false, true)
        checkChoice()
        collect().run()
        main.idle()
        assertEquals("d".repeat(32), screen.sent.last().getString("subtitle"))
        screen.offset = -1000
        firstCut.run()
        main.idle()
        renderer.render(47_010_000, 0)
        assertEquals("Oi", visible)
        assertEquals(beforeFallback, player.currentPosition)
        assertFalse(player.playWhenReady)
        controller.pause().stop().destroy()
    }
}
