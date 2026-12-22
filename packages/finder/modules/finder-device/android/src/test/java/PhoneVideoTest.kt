package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Looper
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PhoneVideoTest {
    class Phone : Activity() {
        lateinit var params: PictureInPictureParams
        override fun enterPictureInPictureMode(value: PictureInPictureParams): Boolean {
            params = value
            return true
        }
        override fun setPictureInPictureParams(value: PictureInPictureParams) { params = value }
    }

    private fun stage(video: PhoneVideo): ExoPlayer {
        val view = titleView(video.context, null)
        val media = view.createTitlePlayer()
        media.setMediaSource(SilenceMediaSource(60_000_000), 13000)
        video.show(view)
        return media
    }

    @Test fun theTitleViewLeavesTheControlsToOurOverlay() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video)
        val media = stage(video)
        assertFalse(video.view!!.useController)
        media.release()
    }

    @Test fun aPhoneWithoutPictureInPictureDoesNotOfferTheFloatingWindow() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, false)
        assertFalse(PhoneVideo(activity).canFloat)
    }

    @Test fun theFloatingWindowPausesAndResumesTheTitleOnTheStage() {
        val host = Robolectric.buildActivity(Phone::class.java).setup()
        val activity = host.get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, true)
        val video = PhoneVideo(activity)
        activity.setContentView(video)
        val media = stage(video)
        media.play()
        assertTrue(video.canFloat)
        val floating = mutableListOf<Boolean>()
        video.onFloating = { floating += it }
        video.float()
        host.pause()
        video.pictureMode(true)
        fun toggle() {
            activity.params.actions.single().actionIntent.send()
            shadowOf(Looper.getMainLooper()).idle()
        }
        toggle()
        assertFalse(media.playWhenReady)
        assertEquals("Reproduzir", activity.params.actions.single().title)
        toggle()
        assertTrue(media.playWhenReady)
        assertEquals("Pausar", activity.params.actions.single().title)
        video.pictureMode(false)
        host.resume()
        assertEquals(listOf(true, false), floating)
        assertEquals(13000L, media.currentPosition)
        media.release()
    }

    @Test fun anotherTitleReplacesTheViewOnTheStage() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video)
        val first = stage(video)
        val firstView = video.view
        val second = stage(video)
        assertNull(firstView!!.parent)
        assertSame(video, video.view!!.parent)
        video.clear()
        assertNull(video.view)
        assertEquals(0, video.childCount)
        first.release()
        second.release()
    }
}
