package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Looper
import android.view.View
import android.widget.Button
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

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

    @Test fun aPhoneWithoutPictureInPictureStillOffersTouchQualityAndTransport() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, false)
        val video = PhoneVideo(activity)
        var choice = 0
        val screen = video.screen { choice = it }
        activity.setContentView(screen)
        val media = stage(video)
        assertTrue(video.view!!.useController)
        video.qualities(listOf(1080, 480), 1080)
        val views = ArrayList<View>()
        screen.findViewsWithText(views, "Janela flutuante", View.FIND_VIEWS_WITH_TEXT)
        assertTrue(views.isEmpty())
        screen.findViewsWithText(views, "Opções", View.FIND_VIEWS_WITH_TEXT)
        views.single().performClick()
        val panel = ShadowAlertDialog.getLatestAlertDialog().listView
        assertEquals("Qualidade · 1080p", panel.adapter.getItem(0))
        panel.performItemClick(null, 0, 0)
        shadowOf(Looper.getMainLooper()).idle()
        ShadowAlertDialog.getLatestAlertDialog().listView.performItemClick(null, 1, 1)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(480, choice)
        media.release()
    }

    @Test fun theFloatingWindowPausesAndResumesTheTitleOnTheStage() {
        val host = Robolectric.buildActivity(Phone::class.java).setup()
        val activity = host.get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE, true)
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        val media = stage(video)
        media.play()
        val views = ArrayList<View>()
        activity.window.decorView.findViewsWithText(views, "Janela flutuante", View.FIND_VIEWS_WITH_TEXT)
        val button = views.single() as Button
        button.performClick()
        host.pause()
        video.pictureMode(true)
        assertFalse(button.isShown)
        assertFalse(video.view!!.useController)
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
        assertTrue(button.isShown)
        assertTrue(video.view!!.useController)
        assertEquals(13000L, media.currentPosition)
        media.release()
    }

    @Test fun anotherTitleReplacesTheViewOnTheStage() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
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
