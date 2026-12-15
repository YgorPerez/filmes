package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.MediaController
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PhoneVideoTest {
    @Test fun changingQualityKeepsTheCurrentPositionAndPauseState() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video)
        video.setVideoPath("file:///fixture.mp4")
        video.start()
        video.seekTo(13000)
        video.pause()
        video.replaceSource("file:///480.mp4")
        assertEquals(13000, video.currentPosition)
        assertFalse(video.isPlaying)
        video.start()
        video.replaceSource("file:///1080.mp4")
        assertTrue(video.isPlaying)
        assertEquals(13000, video.currentPosition)
    }

    @Test fun theAndroidTransportControlsPauseAtTheChosenPositionAndResume() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video)
        video.setVideoPath("file:///fixture.mp4")
        val controls: MediaController.MediaPlayerControl = video
        controls.start()
        controls.seekTo(13000)
        controls.pause()
        assertFalse(controls.isPlaying)
        assertEquals(13000, controls.currentPosition)
        controls.start()
        assertTrue(controls.isPlaying)
    }

    @Test fun aPhoneWithoutPictureInPictureStillOffersTouchQualityAndTransport() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, false)
        val video = PhoneVideo(activity)
        var choice = 0
        val screen = video.screen { choice = it }
        activity.setContentView(screen)
        video.replaceSource("file:///fixture.mp4", 13000, true)
        video.qualities(listOf(1080, 480), 1080)
        val views = ArrayList<View>()
        screen.findViewsWithText(views, "Janela flutuante", View.FIND_VIEWS_WITH_TEXT)
        assertTrue(views.isEmpty())
        screen.findViewsWithText(views, "Qualidade", View.FIND_VIEWS_WITH_TEXT)
        views.single().performClick()
        val list = ShadowAlertDialog.getLatestAlertDialog().listView
        list.performItemClick(null, 1, 1)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(480, choice)
        video.pause()
        assertFalse(video.isPlaying)
        assertEquals(13000, video.currentPosition)
    }

    class Phone : Activity() {
        lateinit var params: PictureInPictureParams
        override fun enterPictureInPictureMode(value: PictureInPictureParams): Boolean {
            params = value
            return true
        }
        override fun setPictureInPictureParams(value: PictureInPictureParams) { params = value }
    }

    @Test fun theFloatingWindowPausesAndResumesTheSameVideo() {
        val host = Robolectric.buildActivity(Phone::class.java).setup()
        val activity = host.get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, true)
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        video.replaceSource("file:///fixture.mp4", 13000, true)
        val views = ArrayList<View>()
        activity.window.decorView.findViewsWithText(views, "Janela flutuante", View.FIND_VIEWS_WITH_TEXT)
        val button = views.single() as Button
        button.performClick()
        host.pause()
        video.pictureMode(true)
        assertFalse(button.isShown)
        fun toggle() {
            activity.params.actions.single().actionIntent.send()
            shadowOf(Looper.getMainLooper()).idle()
        }
        toggle()
        assertFalse(video.isPlaying)
        toggle()
        assertTrue(video.isPlaying)
        video.pictureMode(false)
        host.resume()
        assertTrue(button.isShown)
        assertEquals(13000, video.currentPosition)
    }
}
