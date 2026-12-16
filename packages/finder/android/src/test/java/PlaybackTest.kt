package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.ui.PlayerView
import org.robolectric.Shadows.shadowOf
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.media3.exoplayer.ExoPlayer
import org.robolectric.RuntimeEnvironment
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlaybackTest {
    @Test fun browserIntentOpensFinderForTheExactEpisode() {
        val app = RuntimeEnvironment.getApplication()
        val link = "intent://play/tt9000102/2/7#Intent;scheme=finder;package=${app.packageName};end"
        val intent = Intent.parseUri(link, Intent.URI_INTENT_SCHEME).addCategory(Intent.CATEGORY_BROWSABLE)
        assertEquals("finder://play/tt9000102/2/7", intent.dataString)
        assertEquals(MainActivity::class.java.name, intent.resolveActivity(app.packageManager)?.className)
    }

    private fun withEpisode(check: (PlayerView, ExoPlayer) -> Unit) {
        val view = PlayerView(RuntimeEnvironment.getApplication())
        val media = view.createEpisodePlayer()
        try {
            media.setMediaSource(SilenceMediaSource(60_000_000))
            media.play()
            media.prepare()
            check(view, media)
        } finally {
            view.player = null
            media.release()
        }
    }

    @Test fun episodeScreenStaysAwakeOnlyWhilePlayingOrBuffering() = withEpisode { view, media ->
        fun checkScreen(expected: Boolean) {
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(expected, view.keepScreenOn)
        }
        checkScreen(true)
        media.pause()
        checkScreen(false)
        media.play()
        checkScreen(true)
        media.stop()
        checkScreen(false)
    }

    @Test fun episodeAudioYieldsToAnInterruptionAndResumesOnGain() = withEpisode { view, media ->
        val audio = shadowOf(view.context.getSystemService(AudioManager::class.java))
        fun drainPlayback() {
            val done = CountDownLatch(1)
            Handler(media.playbackLooper).post { done.countDown() }
            assertTrue(done.await(5, TimeUnit.SECONDS))
            shadowOf(Looper.getMainLooper()).idle()
        }
        drainPlayback()
        val focus = requireNotNull(audio.lastAudioFocusRequest).listener
        focus.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        drainPlayback()
        assertEquals(Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS, media.playbackSuppressionReason)
        assertFalse(view.keepScreenOn)
        focus.onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN)
        drainPlayback()
        assertEquals(Player.PLAYBACK_SUPPRESSION_REASON_NONE, media.playbackSuppressionReason)
        assertTrue(view.keepScreenOn)
    }

    @Test fun keepsTheChoosersLanguageAndSubtitlePreferences() {
        val plan = FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"pt-BR", "fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR", "subtitlesOnlyWhenAudioDiffers":true,
            "subtitleSize":"large", "subtitleStyle":"yellow"
        }"""))
        assertEquals("pt-br", plan.audioLanguage)
        assertEquals("en", plan.secondaryAudioLanguage)
        assertEquals("pt-br", plan.subtitleLanguage)
        assertTrue(plan.subtitlesOnlyWhenAudioDiffers)
        assertEquals(130, plan.subtitleSizePercent)
        assertEquals(0xFFFFEB3B.toInt(), plan.subtitleTextColor)
        assertEquals(1, plan.audioIndex(listOf("eng", "por")))
        assertEquals(0, plan.audioIndex(listOf("eng", "fra")))
        assertEquals(1, plan.subtitleIndex("eng", listOf("eng", "por"), emptySet()))
        assertNull(plan.subtitleIndex("por", listOf("pt"), emptySet()))
        assertEquals(0, plan.subtitleIndex("por", listOf("pt"), setOf(0)))
    }

    @Test fun episodeFallbackRestoresPositionAndPlayIntentBeforePreparation() {
        val playback = EpisodePlayback(JSONObject("""{"episode":{"episode":"tt9050713"}}"""))
        fun player() = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        for ((attempt, playing) in listOf(true, false, true).withIndex()) {
            val media = player()
            try {
                playback.open(media, "file:///fixture.mp4")
                assertEquals(playing, media.playWhenReady)
                assertEquals(if (attempt == 0) 0L else 12345L, media.currentPosition)
                media.seekTo(12345L)
                val current = LivePlayer(media, "tt9050701", attempt + 1, source = attempt + 2)
                val frame = current.state()
                assertEquals(attempt + 2, frame.getInt("source"))
                current.applyCommand(frame.put("type", if (playing) "pause" else "play"))
                playback.remember(current)
            } finally {
                media.release()
            }
        }
    }

    @Test fun fallbackKeepsTheEpisodeAndReportsItOnceToTheSelectedViewers() {
        val session = JSONObject("""{"household":"casa-do-bruno","film":"tt9050701",
            "attendees":["iara","bruno"],"episode":{"episode":"tt9050713","season":2,"number":1}}""")
        val playback = EpisodePlayback(session)
        val retry = playback.resolve(3)
        assertEquals("tt9050701", retry.getString("film"))
        assertEquals(2, retry.getInt("season"))
        assertEquals(1, retry.getInt("episode"))
        assertEquals(3, retry.getInt("from"))
        assertNull(playback.watched(890, 1000))
        val report = requireNotNull(playback.watched(920, 1000))
        assertEquals("tt9050713", report.getString("episode"))
        assertEquals("tt9050701", report.getString("show"))
        assertEquals("""["iara","bruno"]""", report.getJSONArray("attendees").toString())
        assertNull(playback.watched(950, 1000))
        assertNull(playback.reportFinished(false))
        assertNull(playback.watched(980, 1000))
        val retryReport = playback.watched(1000, 1000, completed = true)
        assertEquals(report.toString(), retryReport.toString())
        assertNull(playback.reportFinished(true))
        assertNull(playback.watched(1000, 1000, completed = true))
    }

    @Test fun completionDuringAPendingPostRetriesOnlyOnFailure() {
        for (saved in listOf(true, false)) {
            val playback = EpisodePlayback(JSONObject("""{"film":"tt9050701",
                "attendees":["iara","bruno"],"episode":{"episode":"tt9050713"}}"""))
            val report = requireNotNull(playback.watched(900, 1000))
            assertNull(playback.watched(1000, 1000, completed = true))
            val retry = playback.reportFinished(saved)
            if (saved) assertNull(retry) else {
                assertEquals(report.toString(), retry.toString())
                assertNull(playback.reportFinished(false))
            }
            assertNull(playback.watched(1000, 1000, completed = true))
        }
    }
}
