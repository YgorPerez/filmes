package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/** late-sound.mkv: six seconds of picture, whose sound begins at the third (#5292). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LateSoundTest {
    @get:Rule val decoders = Decoders()
    private val app = RuntimeEnvironment.getApplication()
    private var player: ExoPlayer? = null

    @After fun close() { player?.release() }

    private fun open(): ExoPlayer {
        val url = checkNotNull(javaClass.classLoader!!.getResource("late-sound.mkv")).toExternalForm()
        return PlayerView(app).createTitlePlayer(TitlePlayback(null), url, FileDataSource.Factory()).also {
            player = it
            it.setMediaItem(MediaItem.fromUri(url))
            it.prepare()
        }
    }

    private fun ExoPlayer.step() {
        ShadowSystemClock.advanceBy(Duration.ofMillis(10))
        settle()
    }

    private fun ready() = open().also { media ->
        val end = System.nanoTime() + 20_000_000_000
        while (media.playbackState != Player.STATE_READY) {
            assertTrue("never ready: ${media.playerError}", System.nanoTime() < end)
            media.step()
        }
    }

    /** Where the film is after each hundredth of the next [ms]. */
    private fun ExoPlayer.pass(ms: Int) = (1..ms / 10).map { step(); currentPosition }.also { assertNull(playerError) }

    @Test fun theFilmPlaysFromItsStartWhileItsSoundIsYetToCome() {
        val media = ready()
        media.play()
        val seen = media.pass(1_000)
        assertTrue("${seen.distinct()}", seen.last() in 900..1_100)
        // The simulated sound plays all it gets at once: from here on the clock is the sound's.
        assertTrue("${media.pass(2_200).distinct()}", media.currentPosition >= 3_000)
    }

    @Test fun theTimeStandsWhileTheFilmIsPausedBeforeItsSound() {
        val media = ready()
        media.play()
        media.pass(500)
        media.pause()
        media.step()
        val at = media.currentPosition
        assertEquals(at, media.pass(1_000).last())
        media.play()
        assertTrue("${media.currentPosition}", media.pass(500).last() in at + 400..at + 600)
    }

    @Test fun aSeekBeforeTheSoundPlaysFromThere() {
        val media = ready()
        media.play()
        media.pass(200)
        media.seekTo(1_500)
        assertTrue("${media.currentPosition}", media.pass(500).last() in 1_500..2_100)
    }

    @Test fun twiceTheSpeedCountsTwiceTheTime() {
        val media = ready()
        media.setPlaybackSpeed(2f)
        media.play()
        assertTrue("${media.currentPosition}", media.pass(1_000).last() in 1_800..2_200)
    }
}
