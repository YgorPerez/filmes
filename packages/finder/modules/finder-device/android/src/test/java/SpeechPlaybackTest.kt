package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import java.nio.ByteBuffer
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
import org.robolectric.shadows.ShadowLog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class SpeechPlaybackTest {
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
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) =
            FoundSubtitles(ExternalSubtitle.list(org.json.JSONArray("""[{"url":"/api/legendas/${"a".repeat(32)}.vtt","language":"pt","match":"imdb","fps":25}]""")))
        val sent = mutableListOf<JSONObject>()
        var reply: String? = null
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            sent += body
            reply?.let { return JSONObject(it) }
            if (body.getJSONObject("alignment").getJSONArray("speech").length() < 30) return JSONObject()
            return JSONObject("""{"alignment":{"ratio":0.96,"offset":-3200}}""")
        }
    }

    private fun selected(id: String, mime: String, flags: Int = 0) = Tracks.Group(
        TrackGroup(Format.Builder().setId(id).setFrameRate(24000f / 1001).setSelectionFlags(flags).setSampleMimeType(mime).build()), false,
        intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))

    @Test fun phone() = firstViewing(false)
    @Test fun television() = firstViewing(true)

    @Test fun disabled() = firstViewing(false, false)

    /** What the TV gets undecoded says as much, once decoded beside it (#5438). */
    @Test fun televisionWithTheSoundPassedOn() = firstViewing(true, evidence = Evidence.PASSED_ON)
    @Test fun televisionWithTheFilesOwnSubtitles() = firstViewing(true, evidence = Evidence.FILE)

    private enum class Evidence { DECODED, PASSED_ON, FILE }

    private fun firstViewing(tv: Boolean, autosync: Boolean = true, evidence: Evidence = Evidence.DECODED) {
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
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(selected("video", "video/avc"), audio, selected(id, "text/vtt"))))
        if (!autosync) {
            assertNull(playback.speech)
            controller.pause().stop().destroy()
            return
        }
        val speech = playback.speech!!
        val passedOn = HeardAudioSink(silentSink(), { FakeSpeechDecoder() }) { playback.speech }
        passedOn.configure(Format.Builder().setSampleMimeType("audio/true-hd").setChannelCount(8).setSampleRate(48000).build(), 0, null)
        val lines = playback.file!!.styled!!.cues.reader(7).also { it.format(Format.Builder().setSampleMimeType("application/x-subrip").build()) }
        if (evidence == Evidence.DECODED) speech.start(0, 1000)
        var heard = 0
        fun hear(count: Int) {
            when (evidence) {
                Evidence.DECODED -> repeat(count) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
                // One access unit says when it is, and the decoder makes its sound.
                Evidence.PASSED_ON -> repeat(count / 100) {
                    val unit = ByteBuffer.allocateDirect(8).putInt(heard + it * 100).putInt(100).flip() as ByteBuffer
                    assertTrue(passedOn.handleBuffer(unit, (heard + it * 100) * 1000L, 1))
                    assertEquals(0, unit.position())
                }
                Evidence.FILE -> for (at in heard + 500 until heard + count step 1400) {
                    val sample = "1\n00:00:00,000 --> 00:00:00,400\nx".toByteArray()
                    lines.data(sample, 0, sample.size)
                    lines.sample(at.toLong())
                }
            }
            heard += count
            // The last access unit's sound comes with the next one.
            if (evidence == Evidence.PASSED_ON) passedOn.handleBuffer(ByteBuffer.allocateDirect(8).putInt(heard).putInt(0).flip() as ByteBuffer, heard * 1000L, 1)
            main.idle()
        }
        hear(28_000)
        assertNull(playback.syncState(id))
        hear(14_000)
        val sent = screen.sent.last().getJSONObject("alignment")
        assertEquals(25.0, sent.getDouble("subtitleFps"), 0.0)
        assertEquals(23.976, sent.getDouble("videoFps"), 0.0001)
        assertEquals(setOf("subtitle", "speech", "subtitleFps", "videoFps"), sent.keys().asSequence().toSet())
        assertEquals(500L, sent.getJSONArray("speech").getJSONArray(0).getLong(0))
        assertEquals(SyncState.SYNCED, playback.syncState(id))
        assertTrue(ShadowLog.getLogsForTag("FinderSubtitle").any {
            it.msg == "fitted by ${if (evidence == Evidence.FILE) "file" else "speech"}, 30 spans, ratio 0.96, offset -3200 ms" })
        // Nothing is decoded for its speech once the file's own subtitles gave the fit.
        assertEquals(evidence == Evidence.FILE, speech.paused)
        playback.shiftSubtitles(200)
        val dialogue = RecordedDialogue(playback, 50_000)
        assertNotEquals("Oi", dialogue.at(44_900_000))
        assertEquals("Oi", dialogue.at(45_010_000))
        playback.undoSync(player, id)
        assertNotEquals("Oi", dialogue.at(45_020_000))
        assertEquals(SyncState.RAW, playback.syncState(id))
        assertEquals(position, player.currentPosition)
        assertSame(item, player.currentMediaItem)
        assertEquals(playing, player.playWhenReady)
        controller.pause().stop().destroy()
    }

    /** A film with a title match on, whose server answers what [reply] says. */
    private class Watching(val test: SpeechPlaybackTest) {
        private val controller = Robolectric.buildActivity(Screen::class.java, Intent().putExtra("viewing", """{"film":"tt9000102","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).setup()
        val screen: Screen = controller.get()
        private val main = shadowOf(Looper.getMainLooper())
        val playback: TitlePlayback
        private val cues: FileCues
        private val lines: FileCues.Reader

        init {
            screen.answer(JSONObject("""{"url":"https://download.test/film.mkv","next":1,"sources":[1]}"""))
            main.idle()
            val player = screen.window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
            player.settle()
            playback = openedPlayback!!
            PlayerEvents.listener.onTracksChanged(Tracks(listOf(test.selected("en", "audio/aac"), test.selected("1:finder-imdb-0", "text/vtt"))))
            cues = playback.file!!.styled!!.cues
            lines = cues.reader(7).also { it.format(Format.Builder().setSampleMimeType("application/x-subrip").build()) }
        }

        fun reads(from: Long, count: Int) {
            repeat(count) {
                val sample = "1\n00:00:00,000 --> 00:00:00,400\nx".toByteArray()
                lines.data(sample, 0, sample.size)
                lines.sample(from + it * 1400)
            }
            main.idle()
        }

        fun hears(from: Long, seconds: Int) {
            val speech = playback.speech!!
            speech.start(from * 1000, 1000)
            repeat(seconds * 1000) { ms ->
                speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f)
                if (ms % 1000 == 999) main.idle()
            }
        }

        fun jumps() = playback.speechSync!!.seek()
        /** The extractor hears of the jump later than the player. */
        fun readsElsewhere() = cues.restart()
        fun firsts() = screen.sent.map { it.getJSONObject("alignment").getJSONArray("speech").getJSONArray(0).getLong(0) }
        fun leaves() {
            controller.pause().stop().destroy()
            main.idle()
        }
    }

    private fun logs() = ShadowLog.getLogsForTag("FinderSubtitle").map { it.msg }
    private val right = """{"alignment":null,"confirmed":true}"""

    @Test fun aTimingTheServerConfirmsStopsTheDecodingToo() = Watching(this).run {
        screen.reply = """{"alignment":null}"""
        reads(500, 20)
        assertFalse(playback.speech!!.paused)
        screen.reply = right
        reads(500 + 20 * 1400, 10)
        assertTrue(playback.speech!!.paused)
        assertNull(playback.fit)
        leaves()
        assertEquals("kept its own time, it is right, 30 lines of the file, 0 spans of speech", logs().last())
    }

    @Test fun aJumpBackAsksAboutTheFilesLinesAgain() = Watching(this).run {
        screen.reply = """{"alignment":null}"""
        reads(90 * 60_000L, 30)
        jumps()
        readsElsewhere()
        reads(10 * 60_000L, 20)
        assertEquals(10 * 60_000L, firsts().last())
        leaves()
    }

    @Test fun speechDoesNotMoveWhatTheFilesLinesConfirmed() = Watching(this).run {
        screen.reply = """{"alignment":{"ratio":1.04,"offset":5000},"confirmed":true}"""
        reads(500, 20)
        val fit = playback.fit
        assertNotNull(fit)
        readsElsewhere()
        jumps()
        screen.reply = """{"alignment":{"ratio":1,"offset":-9000},"confirmed":true}"""
        hears(600_000, 60)
        assertEquals(fit, playback.fit)
        // The file's own lines may.
        reads(600_000, 20)
        assertEquals(-9000L, playback.fit!!.offset)
        leaves()
    }

    @Test fun aLongStretchOfSpeechThatFitsIsEnough() = Watching(this).run {
        screen.reply = """{"alignment":{"ratio":1.04,"offset":5000},"confirmed":true}"""
        hears(0, 60)
        assertTrue(playback.speech!!.wants(60_000))
        hears(60_000, 11 * 60)
        assertFalse(playback.speech!!.wants(720_000))
        // Sound that is decoded anyway is still heard.
        assertFalse(playback.speech!!.paused)
        jumps()
        assertTrue(playback.speech!!.wants(0))
        leaves()
    }

    @Test fun whyASubtitleKeptItsTimeCountsTheFilesLines() = Watching(this).run {
        screen.reply = """{"alignment":null}"""
        reads(500, 20)
        leaves()
        assertEquals("kept its own time, no fit, 20 lines of the file, 0 spans of speech", logs().last())
    }
}
