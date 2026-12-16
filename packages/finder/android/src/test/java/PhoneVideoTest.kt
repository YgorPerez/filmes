package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Looper
import android.media.MediaPlayer
import org.json.JSONObject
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
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PhoneVideoTest {
    private fun source(height: Int) = JSONObject("""{
        "url":"file:///$height.mp4","resolution":$height,"qualities":[1080,480]
    }""")

    @Test fun floatingPauseAndCompletionSaveProgressAcrossQualityChanges() {
        val activity = Robolectric.buildActivity(Phone::class.java).setup().get()
        val saved = mutableListOf<Pair<Boolean, Int?>>()
        lateinit var video: PhoneVideo
        video = PhoneVideo(activity) { saved.add(it to video.resultPosition) }
        activity.setContentView(video.screen {})
        val media = shadowOf(video)
        video.prepare(source(1080), 12000) { fail() }
        fun rendition(height: Int): MediaPlayer {
            val url = source(height).getString("url")
            ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(url), ShadowMediaPlayer.MediaInfo(60000, 0))
            return MediaPlayer().apply { setDataSource(url); prepare() }
        }
        val first = rendition(1080)
        media.onPreparedListener.onPrepared(first)
        shadowOf(first).invokeSeekCompleteListener()
        video.seekTo(17000)
        video.prepare(source(480), 0) { fail() }
        val second = rendition(480)
        media.onPreparedListener.onPrepared(second)
        video.pictureMode(true)
        // The replacement can still report zero before its initial seek finishes.
        video.seekTo(0)
        video.pause()
        assertEquals(false to 17000, saved.last())
        video.seekTo(19000)
        shadowOf(second).invokeSeekCompleteListener()
        assertEquals(false to 19000, saved.last())
        video.start()
        media.onCompletionListener.onCompletion(second)
        assertEquals(true to 0, saved.last())
        video.pictureMode(false)
        first.release()
        second.release()
    }

    @Test fun delayedQualityResponsesExpireOnCompletionReplayAndSourceReplacement() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        val media = shadowOf(video)
        video.prepare(source(1080), 0) { fail() }
        media.onPreparedListener.onPrepared(MediaPlayer())
        val target = requireNotNull(video.switchTarget)
        video.pause()
        assertEquals(target, video.switchTarget)
        media.onCompletionListener.onCompletion(MediaPlayer())
        assertNull(video.switchTarget)
        assertEquals(0, video.resultPosition)
        video.start()
        val replay = requireNotNull(video.switchTarget)
        assertNotEquals(target, replay)
        video.prepare(source(480), 0) { fail() }
        assertNull(video.switchTarget)
        media.onPreparedListener.onPrepared(MediaPlayer())
        assertNotEquals(replay, video.switchTarget)
    }

    @Test fun replayAfterCompletionSavesThePausedPositionAndUnlocksQuality() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        video.prepare(source(1080), 0) { fail() }
        val media = shadowOf(video)
        media.onPreparedListener.onPrepared(MediaPlayer())
        video.pause()
        media.onCompletionListener.onCompletion(MediaPlayer())
        assertEquals(0, video.resultPosition)
        assertFalse(video.canSwitch)
        video.start()
        video.seekTo(13000)
        video.pause()
        assertEquals(13000, video.resultPosition)
        assertTrue(video.canSwitch)
    }

    @Test fun aFailedReplacementRestoresPausedAndPlayingSourcesAndAllowsRetry() {
        for (playing in listOf(false, true)) {
            val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
            val video = PhoneVideo(activity)
            activity.setContentView(video.screen {})
            val media = shadowOf(video)
            video.prepare(source(1080), 0) { fail("Unexpected terminal error") }
            media.onPreparedListener.onPrepared(MediaPlayer())
            video.seekTo(13000)
            if (!playing) video.pause()
            video.prepare(source(480), 0) { fail("The old source is still available") }
            assertTrue(media.onErrorListener.onError(MediaPlayer(), 1, 0))
            assertEquals("file:///1080.mp4", media.videoPath)
            media.onPreparedListener.onPrepared(MediaPlayer())
            assertEquals(playing, video.isPlaying)
            assertEquals(13000, video.currentPosition)
            assertEquals(1080, video.resolution)
            assertTrue(video.canSwitch)
            video.prepare(source(480), 0) { fail() }
            media.onPreparedListener.onPrepared(MediaPlayer())
            assertEquals(480, video.resolution)
            assertEquals(13000, video.currentPosition)
        }
    }

    @Test fun backDuringPreparationReturnsTheLastWorkingPositionAndQuality() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        video.prepare(source(1080), 0) { fail() }
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        video.seekTo(13000)
        video.prepare(source(480), 0) { fail() }
        video.seekTo(0)
        assertEquals(13000, video.resultPosition)
        assertEquals(1080, video.resolution)
    }

    @Test fun aFailedRestoreStopsAfterOneAttemptAndKeepsTheReturnPosition() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        val media = shadowOf(video)
        video.prepare(source(1080), 13000) { fail() }
        media.onPreparedListener.onPrepared(MediaPlayer())
        // A switch before the initial seek completes must not roll back to zero.
        video.seekTo(0)
        video.pause()
        var failures = 0
        video.prepare(source(480), 0) { failures++ }
        media.onErrorListener.onError(MediaPlayer(), 1, 0)
        assertEquals(0, failures)
        assertFalse(video.isPlaying)
        assertEquals(13000, video.currentPosition)
        assertEquals(13000, video.resultPosition)
        media.onErrorListener.onError(MediaPlayer(), 1, 0)
        assertEquals(1, failures)
        assertEquals(13000, video.resultPosition)
    }

    @Test fun floatingActionTracksPreparationAndCompletionWithoutATap() {
        val activity = Robolectric.buildActivity(Phone::class.java).setup().get()
        val video = PhoneVideo(activity)
        activity.setContentView(video.screen {})
        video.prepare(source(1080), 0) { fail() }
        // Model VideoView deferring the requested start until after onPrepared.
        video.pause()
        video.pictureMode(true)
        val media = shadowOf(video)
        media.onPreparedListener.onPrepared(MediaPlayer())
        video.start()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Pausar", activity.params.actions.single().title)
        video.pause()
        media.onCompletionListener.onCompletion(MediaPlayer())
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Reproduzir", activity.params.actions.single().title)
    }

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
        val saved = mutableListOf<Boolean>()
        val video = PhoneVideo(activity) { saved.add(it) }
        activity.setContentView(video)
        video.setVideoPath("file:///fixture.mp4")
        val controls: MediaController.MediaPlayerControl = video
        controls.start()
        controls.seekTo(13000)
        controls.pause()
        assertFalse(controls.isPlaying)
        assertEquals(listOf(false), saved)
        assertEquals(13000, controls.currentPosition)
        video.replaceSource("file:///second.mp4", controls.currentPosition, controls.isPlaying)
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
        screen.findViewsWithText(views, "Opções", View.FIND_VIEWS_WITH_TEXT)
        views.single().performClick()
        val panel = ShadowAlertDialog.getLatestAlertDialog().listView
        assertEquals("Qualidade · 1080p", panel.adapter.getItem(0))
        panel.performItemClick(null, 0, 0)
        shadowOf(Looper.getMainLooper()).idle()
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
