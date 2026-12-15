package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.widget.MediaController
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PhoneVideoTest {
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
        video.replaceSource("file:///second.mp4", controls.currentPosition, controls.isPlaying)
        assertFalse(controls.isPlaying)
        assertEquals(13000, controls.currentPosition)
        controls.start()
        assertTrue(controls.isPlaying)
    }
}
