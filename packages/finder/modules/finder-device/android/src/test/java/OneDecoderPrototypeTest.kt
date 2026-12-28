package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.view.Surface
import android.widget.FrameLayout
import androidx.media3.common.Player
import androidx.media3.datasource.FileDataSource
import java.time.Duration
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** THROWAWAY (#5002): the prototype runs at all, before it takes the TV. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class OneDecoderPrototypeTest {
    @get:Rule val decoders = Decoders()
    private val surface = Surface(SurfaceTexture(0))
    @Before fun chip() = decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
    @After fun close() = surface.release()

    @Test fun theFilmsPlayerGoesOnWithTheNewFile() {
        ShadowLog.stream = System.out
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val playback = TitlePlayback(null)
        val view = titleView(activity, playback)
        FrameLayout(activity).addView(view)
        val url = checkNotNull(javaClass.classLoader!!.getResource("keyframes.mkv")).toExternalForm()
        val player = view.createTitlePlayer(playback, url, FileDataSource.Factory())
        player.setVideoSurface(surface)
        fun pass(ms: Long, until: () -> Boolean) {
            val end = System.currentTimeMillis() + ms
            while (!until() && System.currentTimeMillis() < end) {
                shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(5)); Thread.sleep(5)
            }
        }
        playback.open(player, url)
        player.prepare()
        pass(8_000) { player.playbackState == Player.STATE_READY }
        var at = 1_000L
        var said: Result<FileTrial.Ready>? = null
        WarmFile(playback, view, player, url, FileDataSource.Factory(), emptyList(), null, { FilmPlace(at, true) }, 60_000) { said = it }
        pass(4_000) { false }
        assertNull("The film is not there yet: $said", said)
        // It outran the first aim, and the file is sent on to another whole picture.
        at = 5_000
        pass(500) { false }
        assertNull("It waits for the next one", said)
        pass(20_000) { at += 20; said != null }
        val ready = said!!.getOrThrow()
        assertTrue("${ready.at}", ready.at!! > 4_000 && ready.at!! % 4_000 == 0L)
        ready.player!!.warm!!.swap()
        pass(500) { false }
        pass(8_000) { player.playbackState == Player.STATE_READY }
        println("AFTER aim=${ready.at} state=${player.playbackState} pos=${player.currentPosition} held=${player.totalBufferedDuration} error=${player.playerError}")
        assertEquals(Player.STATE_READY, player.playbackState)
        assertTrue(player.currentPosition >= ready.at!!)
        player.release()
    }
}
