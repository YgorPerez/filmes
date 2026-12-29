package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.exoplayer.SeekParameters
import java.time.Duration
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Where the player takes a film to begin (#5003): only a whole picture's place, whatever else the file's index has. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PictureIndexTest {
    @get:Rule val decoders = Decoders()
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

    @Before fun chip() = decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)

    /** Where a jump of the player to [ms] lands, by the file's own index. */
    private fun lands(ms: Long, by: SeekParameters, film: ByteArray = subtitleInTheIndex()): Long {
        val player = titleView(activity, null).createTitlePlayer(TitlePlayback(null), "https://fixture.test/film.mkv", { ByteArrayDataSource(film) })
        try {
            player.setMediaItem(androidx.media3.common.MediaItem.fromUri("https://fixture.test/film.mkv"))
            player.prepare()
            fun until(what: () -> Boolean) {
                val end = System.currentTimeMillis() + 8_000
                while (!what()) {
                    assertTrue("${player.playerError}", System.currentTimeMillis() < end)
                    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
                    Thread.sleep(5)
                }
            }
            until { player.currentTracks.groups.isNotEmpty() }
            player.setSeekParameters(by)
            player.seekTo(ms)
            until { player.currentPosition != ms || player.playbackState == Player.STATE_READY }
            return player.currentPosition
        } finally {
            player.release()
        }
    }

    @Test fun aSubtitlesPlaceInTheIndexIsNoWholePicture() {
        assertEquals(6_000, lands(3_000, SeekParameters.NEXT_SYNC))
        assertEquals(0, lands(5_000, SeekParameters.PREVIOUS_SYNC))
    }

    @Test fun anIndexWithNoPictureInItStaysAsItIs() =
        assertEquals(4_000, lands(5_000, SeekParameters.PREVIOUS_SYNC, subtitleInTheIndex(pictures = false)))
}
