package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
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
class MatchedPlaybackTest {
    class Screen : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
        var origin = SubtitleOrigin.EMBEDDED
        var ratio = 1.0
        var late = 3200
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            if (origin == SubtitleOrigin.EMBEDDED) return FoundSubtitles(emptyList())
            val path = "$ORIGIN/api/legendas/"
            return FoundSubtitles(listOf(ExternalSubtitle("finder-${origin.name.lowercase()}-0", "$path${"a".repeat(32)}.vtt", "pt", origin,
                synced = origin == SubtitleOrigin.IMDB, fps = if (origin == SubtitleOrigin.IMDB) 25.0 else null, raw = "$path${"b".repeat(32)}.vtt")))
        }
        lateinit var evidence: JSONObject
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            evidence = body.getJSONObject("alignment")
            if (late == 0) return JSONObject()
            return JSONObject().put("alignment", JSONObject().put("ratio", ratio).put("offset", -3200))
        }
    }

    private fun selected(id: String, mime: String, flags: Int = 0) = Tracks.Group(
        TrackGroup(Format.Builder().setId(id).setFrameRate(24f).setSelectionFlags(flags).setSampleMimeType(mime).build()), false,
        intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))

    @Test fun embeddedOffset() = viewing(SubtitleOrigin.EMBEDDED, 1.0)
    @Test fun hashDrift() = viewing(SubtitleOrigin.HASH, 0.96)
    @Test fun translatedDialogue() = viewing(SubtitleOrigin.TRANSLATED, 1.0)
    @Test fun inaccurateReference() = viewing(SubtitleOrigin.IMDB, 0.96)
    @Test fun disabled() = viewing(SubtitleOrigin.EMBEDDED, 1.0, false)

    @Test fun accurate() = viewing(SubtitleOrigin.HASH, 1.0, late = 0)
    @Test fun sparse() = viewing(SubtitleOrigin.EMBEDDED, 1.0, count = 4)

    private fun viewing(origin: SubtitleOrigin, ratio: Double, autosync: Boolean = true,
                        late: Int = 3200, count: Int = 20) {
        val tv = origin == SubtitleOrigin.HASH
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
        screen.origin = origin
        screen.ratio = ratio
        screen.late = late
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
        val id = if (origin == SubtitleOrigin.EMBEDDED) "2" else "1:finder-${origin.name.lowercase()}-0"
        val audio = selected("en", "audio/aac")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, selected(id, "text/vtt", C.SELECTION_FLAG_FORCED))))
        assertNull(playback.speech)
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, selected(id, "text/vtt"))))
        if (!autosync) {
            assertNull(playback.speech)
            controller.pause().stop().destroy()
            return
        }
        val output = PlacedCues({}) { playback }
        val line = listOf(Cue.Builder().setText("Oi").build())
        // A completed cue from either superseded window must never reach alignment.
        fun previousCue() {
            output.onCues(CueGroup(line, 100_000))
            output.onCues(CueGroup(emptyList(), 500_000))
        }
        previousCue()
        val dub = selected("pt", "audio/aac")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(selected("video", "video/avc"), dub, selected(id, "text/vtt"))))
        fun place(ms: Long) = Player.PositionInfo(null, 0, item, null, 0, ms, ms, -1, -1)
        if (origin == SubtitleOrigin.EMBEDDED) {
            previousCue()
            PlayerEvents.listener.onPositionDiscontinuity(place(500), place(0), Player.DISCONTINUITY_REASON_SEEK)
        }
        val speech = playback.speech!!
        speech.start(0, 1000)
        repeat(20) { i ->
            val start = 1000 + 5000 * i + i * i % 11 * 200
            val end = start + 1000 + i % 5 * 300
            if (i < count) {
                output.onCues(CueGroup(line, ((start + late) * 1000 / ratio).toLong()))
                output.onCues(CueGroup(emptyList(), ((end + late) * 1000 / ratio).toLong()))
            }
            repeat(5000) { ms ->
                speech.feed(if (5000 * i + ms in start until end) (ms % 3 - 1) * 0.3f else 0.0001f)
            }
        }
        repeat(500) { speech.feed(0.0001f) }
        main.idle()
        if (count == 20) {
            val evidence = screen.evidence
            assertEquals(setOf("speech", "cues"), evidence.keys().asSequence().toSet())
            assertEquals(1000L, evidence.getJSONArray("speech").getJSONArray(0).getLong(0))
            assertEquals(((1000 + late) / ratio).toLong(), evidence.getJSONArray("cues").getJSONArray(0).getLong(0))
            assertEquals(20, evidence.getJSONArray("cues").length())
        }
        val dialogue = RecordedDialogue(playback, 120_000, 600_000)
        val times = when {
            late == 0 || count < 20 -> listOf(120000L, 600000L)
            ratio == 1.0 -> listOf(116800L, 596800L)
            else -> listOf(112000L, 572800L)
        }
        for (time in times) {
            assertNotEquals("Oi", dialogue.at((time - 150) * 1000))
            assertEquals("Oi", dialogue.at((time + 150) * 1000))
        }
        if (origin == SubtitleOrigin.HASH && late != 0) {
            // The TV renders the original 650 s cue at 621.1 s with one manual step.
            playback.shiftSubtitles(300)
            val later = RecordedDialogue(playback, 650_000)
            assertEquals("Oi", later.at(621_100_000))
            later.at(622_060_000)
            repeat(70_000) { ms ->
                speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f)
            }
            main.idle()
            val cues = screen.evidence.getJSONArray("cues")
            assertEquals(650_000L, cues.getJSONArray(cues.length() - 1).getLong(0))
        }
        assertEquals(1f, player.playbackParameters.speed)
        assertEquals(position.toDouble(), player.currentPosition.toDouble(), 100.0)
        assertSame(item, player.currentMediaItem)
        assertEquals(playing, player.playWhenReady)
        controller.pause().stop().destroy()
    }
}
