package cloud.temestudo.finder

import android.app.Application
import android.media.MediaPlayer
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ViewingControlsTest {
    private val app = RuntimeEnvironment.getApplication()
    private val reports = mutableListOf<JSONObject>()
    private val positions = mutableListOf<Int>()
    private val completions = mutableListOf<Boolean>()
    private lateinit var controls: ViewingControls

    private fun replay(player: LivePlayer, episode: EpisodePlayback? = null) {
        val checkpoint = PlaybackCheckpoint(JSONObject("""{"position":0,"revisions":[0]}"""))
        controls = ViewingControls({ completed ->
            val current = requireNotNull(controls.player)
            if (episode == null) {
                positions.add(if (completed) 0 else current.currentPosition)
            } else {
                checkpoint.save(episode.sample(current.currentPosition), completed) {
                    completions.add(it.getBoolean("completed"))
                    it
                }
            }
        }, { reports.add(controls.state()) })
        val button = controls.playPauseButton(app)
        controls.prepared = player
        val stale = controls.state().put("type", "pause")
        controls.complete()
        assertEquals("idle", reports.last().getString("type"))
        controls.receive(stale.put("type", "play"))
        assertEquals("idle", reports.last().getString("type"))
        button.performClick()
        val replay = reports.last()
        assertEquals("state", replay.getString("type"))
        assertTrue(replay.getBoolean("playing"))
        assertEquals(stale.getString("film"), replay.getString("film"))
        assertTrue(replay.getLong("sample") > stale.getLong("sample"))
    }

    private fun remotePause() {
        controls.receive(JSONObject(reports.last().toString()).put("type", "pause"))
        assertFalse(reports.last().getBoolean("playing"))
    }

    @Test fun localFilmReplayRestoresRemotePauseAndProgress() {
        val source = "file:///fixture.mp4"
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(source), ShadowMediaPlayer.MediaInfo(60000, 0))
        val media = MediaPlayer()
        try {
            media.setDataSource(source)
            media.prepare()
            media.start()
            shadowOf(media).invokeCompletionListener()
            replay(LivePlayer(media, "tt9000102", 1))
            shadowOf(media).invokeSeekCompleteListener()
            assertEquals(0, media.currentPosition)
            media.seekTo(12000)
            shadowOf(media).invokeSeekCompleteListener()
            remotePause()
            assertFalse(media.isPlaying)
            assertEquals(listOf(0, 12000), positions)
        } finally {
            media.release()
        }
    }

    @Test fun media3ReplayKeepsTheSameSampleSequenceAndRejectsAnOldPause() {
        val media = ExoPlayer.Builder(app).build()
        try {
            controls = ViewingControls({}, { reports.add(controls.state()) })
            val ready = { controls.episodeReady { LivePlayer(media, "tt9050701", 1, 2) } }
            media.play()
            val first = requireNotNull(ready())
            val stale = controls.state().put("type", "pause")
            controls.complete()
            assertNull(controls.player)
            media.seekTo(0)
            ready()
            assertSame(first, controls.player)
            val resumed = controls.state()
            assertEquals(2, resumed.getInt("source"))
            assertTrue(resumed.getLong("sample") > stale.getLong("sample"))
            controls.receive(stale)
            assertTrue(media.playWhenReady)
            remotePause()
            assertFalse(media.playWhenReady)
        } finally {
            media.release()
        }
    }

    @Test fun localEpisodeReplayReopensThePausedEpisodeBeforeCompletingAgain() {
        val episode = EpisodePlayback(JSONObject("""{"film":"tt9050701","household":"casa",
            "attendees":["bruno"],"episode":{"episode":"tt9050713","season":2,"number":1}}"""))
        val media = ExoPlayer.Builder(app).build()
        try {
            media.setMediaSource(SilenceMediaSource(60_000_000))
            media.seekTo(60000)
            media.play()
            replay(LivePlayer(media, "tt9050701", 1), episode)
            assertEquals(0L, media.currentPosition)
            remotePause()
            assertFalse(media.playWhenReady)
            controls.complete()
            assertEquals("idle", controls.state().getString("type"))
            assertEquals(listOf(true, false, true), completions)
            controls.prepared = null
            controls.playPauseButton(app).performClick()
            assertFalse(media.playWhenReady)
            assertEquals("idle", controls.state().getString("type"))
        } finally {
            media.release()
        }
    }
}
