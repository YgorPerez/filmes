package cloud.temestudo.finder

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.view.Surface
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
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

/** The file that shows its picture beside the film (#4616), read by the real player from real files. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FileBesideTest {
    @get:Rule val decoders = Decoders()
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val stage = FrameLayout(activity)
    private val playback = TitlePlayback(null)
    private var said: Result<FileTrial.Ready>? = null
    private var film: FilmPlace? = FilmPlace(0, moving = false)
    private val surface = Surface(SurfaceTexture(0))
    private var beside: FileBeside? = null

    @Before fun chip() = decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
    @After fun close() {
        beside?.cancel()
        said?.getOrNull()?.player?.player?.release()
        surface.release()
    }

    private fun file(name: String) = checkNotNull(javaClass.classLoader!!.getResource(name)).toExternalForm()

    private fun open(name: String = "keyframes.mkv", silentMs: Long = 60_000): PlayerView {
        val view = titleView(activity, playback)
        stage.addView(view, 0, FrameLayout.LayoutParams(FileBeside.SIDE, FileBeside.SIDE))
        beside = FileBeside(playback, view, file(name), FileDataSource.Factory(), emptyList(), null, { film }, 60_000, silentMs) { said = it }
        view.player?.setVideoSurface(surface)
        return view
    }

    private fun pass(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (said == null && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
            Thread.sleep(5)
        }
    }

    private fun answer(): FileTrial.Ready {
        pass(8_000)
        return checkNotNull(said) { "It said nothing" }.getOrThrow()
    }

    @Test fun aPausedFilmChangesPictureWhereItStands() {
        film = FilmPlace(5_000, moving = false)
        val view = open()
        val ready = answer()
        assertEquals(5_000L, ready.at)
        assertSame(view, ready.player?.view)
        assertEquals(Player.STATE_READY, ready.player?.player?.playbackState)
        assertFalse("It waits for the title", ready.player!!.player.playWhenReady)
        assertSame("On the stage, with its picture", stage, view.parent)
    }

    // The whole pictures of this file are at 4 s, 8 s and so on: the other trial would wait for the one at 8 s.
    @Test fun aFilmThatPlaysChangesPictureAsItGetsThereWithNoWholePictureNear() {
        film = FilmPlace(4_200, moving = true)
        val view = open()
        pass(1_500)
        assertNull("The film is not there yet", said)
        val aim = view.player!!.currentPosition
        assertTrue("$aim", aim in 4_201..7_999)
        film = FilmPlace(aim - 20, moving = true)
        val ready = answer()
        assertEquals(aim, ready.at)
        assertNotNull(ready.player)
    }

    @Test fun aPictureThatWaitsForTheFilmIsNotLeftForBeingSlow() {
        film = FilmPlace(4_200, moving = true)
        val view = open(silentMs = 10_000)
        pass(1_500)
        val aim = view.player!!.currentPosition
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(12_000))
        assertNull("The film is not there yet", said)
        film = FilmPlace(aim - 20, moving = true)
        assertNotNull(answer().player)
    }

    @Test fun aFilmThatOutranItIsJoinedFurtherOn() {
        film = FilmPlace(4_200, moving = true)
        val view = open()
        pass(1_500)
        film = FilmPlace(12_000, moving = true)
        pass(1_500)
        assertNull("At the old place", said)
        assertTrue(view.player!!.currentPosition > 12_000)
    }

    @Test fun aFilmPausedMeanwhileIsJoinedWhereItStopped() {
        film = FilmPlace(4_200, moving = true)
        open()
        pass(1_500)
        film = FilmPlace(5_100, moving = false)
        // It may already have been there, but for less than the eye sees.
        assertEquals(5_100.0, answer().at!!.toDouble(), 50.0)
    }

    @Test fun withNoFilmLeftItIsGivenAtOnce() {
        film = FilmPlace(4_200, moving = true)
        open()
        pass(1_500)
        film = null
        assertNotNull(answer().player)
    }

    @Test fun aPictureTheChipDoesNotReadHasNoRoom() {
        val view = open("main10.mkv")
        pass(8_000)
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.NoRoom)
        assertNull("Its view is gone", view.parent)
    }

    /** As on a TV with 192 MB for each app, where the film holds 64 MB at most. */
    private fun openFar(megabytes: Int) {
        shadowOf(activity.getSystemService(ActivityManager::class.java)).setMemoryClass(192)
        film = FilmPlace(5_000, moving = false)
        val view = titleView(activity, playback)
        stage.addView(view, 0, FrameLayout.LayoutParams(FileBeside.SIDE, FileBeside.SIDE))
        val far = farPicture(megabytes)
        beside = FileBeside(playback, view, "https://fixture.test/far.mkv", { ByteArrayDataSource(far) }, emptyList(), null, { film }, 60_000) { said = it }
        view.player?.setVideoSurface(surface)
    }

    /** What came before the first picture it could begin from filled what it may hold, and it read no further. */
    @Test fun aFileReadsOnUntilThePictureItCanBeginFrom() {
        openFar(megabytes = 20)
        val ready = answer()
        assertEquals(5_000L, ready.at)
        assertEquals(Player.STATE_READY, ready.player?.player?.playbackState)
    }

    @Test fun aFileWhoseFirstPictureIsTooFarEndsAtOnceAndSaysSo() {
        openFar(megabytes = 40)
        pass(8_000)
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.TooFar)
    }

    @Test fun aLinkThatDoesNotOpenIsTheFilesFault() {
        val view = titleView(activity, playback)
        stage.addView(view)
        beside = FileBeside(playback, view, "/nowhere.mkv", FileDataSource.Factory(), emptyList(), null, { film }, 10_000) { said = it }
        pass(8_000)
        assertNotNull(said?.exceptionOrNull())
        assertFalse("$said", said?.exceptionOrNull() is FileBeside.NoRoom)
    }

    @Test fun whatTheFilmSaysOfItselfStaysUntilTheTitleIsTheOthers() {
        val own = titleView(activity, playback).createTitlePlayer(playback, file("keyframes.mkv"), FileDataSource.Factory())
        val before = Triple(playback.ahead, playback.cues, playback.subtitles)
        film = FilmPlace(5_000, moving = false)
        open()
        val ready = answer()
        assertEquals(before, Triple(playback.ahead, playback.cues, playback.subtitles))
        ready.player!!.backstage.enter()
        assertNotSame(before.first, playback.ahead)
        assertNotSame(before.second, playback.cues)
        own.release()
    }

    @Test fun onlySmallPicturesOfAChipThatReadsTwoFit() {
        fun of(width: Int, height: Int) = Format.Builder().setSampleMimeType("video/avc").setWidth(width).setHeight(height).build()
        assertTrue(SecondPicture.fits(activity, of(1920, 1080)))
        assertFalse("4K beside another broke the film", SecondPicture.fits(activity, of(3840, 1600)))
        assertFalse(SecondPicture.fits(activity, null))
        decoders.only("video/avc" to CodecProfileLevel.AVCProfileHigh)
        assertFalse("In software", SecondPicture.fits(activity, of(1280, 720)))
    }
}
