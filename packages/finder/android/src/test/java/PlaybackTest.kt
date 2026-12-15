package cloud.temestudo.finder

import android.app.Application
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
                media.playWhenReady = !playing
                playback.remember(media)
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
