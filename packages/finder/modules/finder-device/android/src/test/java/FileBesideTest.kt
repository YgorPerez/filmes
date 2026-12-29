package cloud.temestudo.finder

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.os.SystemClock
import android.view.Surface
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger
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
    /** Where the film is each time it is asked, for one that goes on by itself. */
    private var plays: () -> FilmPlace? = { film }
    private val surface = Surface(SurfaceTexture(0))
    private var beside: FileBeside? = null
    private val clock = FilmClock()

    @Before fun chip() = decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
    @After fun close() {
        beside?.cancel()
        said?.getOrNull()?.player?.player?.release()
        surface.release()
    }

    private fun file(name: String) = checkNotNull(javaClass.classLoader!!.getResource(name)).toExternalForm()

    private fun open(name: String = "keyframes.mkv", silentMs: Long = 60_000, slow: SlowTrial? = null,
                     from: DataSource.Factory = FileDataSource.Factory()): PlayerView {
        val view = titleView(activity, playback)
        stage.addView(view, 0, FrameLayout.LayoutParams(FileBeside.SIDE, FileBeside.SIDE))
        beside = FileBeside(playback, view, file(name), from, emptyList(), null, { plays() }, 60_000, silentMs, slow) { said = it }
        view.player?.setVideoSurface(surface)
        return view
    }

    private fun pass(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (said == null && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
            clock.passed()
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

    private fun now() = SystemClock.elapsedRealtime()

    /** A file whose host answers after eight seconds, then this one, that opens at once while the film goes on from 4.2 s. */
    private fun openAfterASlowOne(): PlayerView {
        val answers = CountDownLatch(1)
        val slow = titleView(activity, playback)
        stage.addView(slow)
        beside = FileBeside(playback, slow, file("keyframes.mkv"), {
            answers.await()
            FileDataSource()
        }, emptyList(), null, { film }, 60_000) { said = it }
        slow.player?.setVideoSurface(surface)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(8_000))
        answers.countDown()
        answer().player!!.player.release()
        said = null
        val began = now()
        plays = { FilmPlace(4_200 + now() - began, moving = true) }
        return open()
    }

    /** The slow one said nothing of this one: it was aimed ten seconds ahead, and its picture came at once. */
    @Test fun aFileReadyLongBeforeTheFilmGetsThereIsBroughtNearer() {
        val view = openAfterASlowOne()
        val first = view.player!!.currentPosition
        assertTrue("$first", first >= 14_000)
        val began = now()
        val ready = answer()
        val took = now() - began
        assertTrue("$took ms", took < 6_000)
        assertSame(view, ready.player?.view)
        assertEquals("Where the film is", plays()!!.at.toDouble(), ready.at!!.toDouble(), 400.0)
    }

    /** A film that outruns the picture is still followed as often as before. */
    @Test fun aFileBroughtNearerStillFollowsAFilmThatOutrunsIt() {
        val view = openAfterASlowOne()
        val first = view.player!!.currentPosition
        val end = System.currentTimeMillis() + 5_000
        while (view.player!!.currentPosition >= first && System.currentTimeMillis() < end) pass(10)
        for (at in listOf(10_000L, 14_000L)) {
            val began = now()
            plays = { FilmPlace(at, moving = true) }
            while (view.player!!.currentPosition <= at && now() - began < 5_000) pass(10)
            assertNull("At $at", said)
            assertTrue("At $at", view.player!!.currentPosition > at)
        }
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

    /** Not for want of room, which would have it opened once more in another way. */
    private fun ofAnotherLength(name: String) {
        val asked = mutableListOf<Long>()
        film = FilmPlace(5_000, moving = false)
        val view = open(name, slow = SlowTrial(FilmFirst(.5), { asked += it; true }) { 1f })
        pass(8_000)
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.WrongLength)
        assertTrue("$asked", asked.first() > 0)
        assertNull("Its view is gone", view.parent)
    }
    @Test fun aFileOfAnotherLengthDoesNotTakeTheSlowOnesPlace() = ofAnotherLength("keyframes.mkv")
    @Test fun aFileOfAnotherLengthThatHasNoRoomEitherIsOfAnotherLength() = ofAnotherLength("main10.mkv")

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
        ready.player!!.backstage!!.enter()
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

    /** What opens the file comes at once, and the rest at a ninth of what it plays, by the test's clock. */
    private inner class Dripping(private val file: DataSource) : DataSource by file {
        private var began = 0L
        private var given = 0
        override fun open(spec: DataSpec): Long {
            began = SystemClock.elapsedRealtime()
            return file.open(spec)
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            clock.until { given < 1_500 + (SystemClock.elapsedRealtime() - began) * 100 / 1_000 }
            return file.read(buffer, offset, minOf(length, 100)).also { given += it }
        }
    }

    /** In the place of a slow file (#4999), it shows its picture as any other once it proved that it keeps up. */
    @Test fun aFileThatKeepsUpTakesTheSlowOnesPlace() {
        film = FilmPlace(5_000, moving = false)
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        val view = open(slow = slow)
        val ready = answer()
        assertEquals(true, slow.keeps)
        assertEquals(5_000L, ready.at)
        assertSame(view, ready.player?.view)
    }

    @Test fun aFileThatDoesNotKeepUpSaysSo() {
        film = FilmPlace(5_000, moving = false)
        open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Dripping(FileDataSource()) })
        pass(25_000)
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.TooSlow)
    }

    /** Each source that is open, of a file that never ends. */
    private inner class Open(private val file: DataSource) : DataSource by file {
        override fun open(spec: DataSpec) = file.open(spec).also { open.incrementAndGet() }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            // The tracks are at the beginning, and what comes after them never arrives.
            clock.until { read.get() < 6_000 }
            return file.read(buffer, offset, minOf(length, 100)).also { read.addAndGet(it) }
        }
        override fun close() {
            file.close()
            open.decrementAndGet()
            clock.passed()
        }
    }
    private val open = AtomicInteger()
    private val read = AtomicInteger()

    private fun closes() {
        assertTrue("Its file is still open", clock.within(8_000) { open.get() == 0 })
    }

    /** What it holds stays for the next decoder only when there is one to come (#5004). */
    @Test fun aFileNobodyWaitsForAnyMoreIsClosed() {
        film = FilmPlace(5_000, moving = false)
        val view = open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Open(FileDataSource()) })
        pass(3_000)
        assertFalse(view.player!!.currentTracks.groups.isEmpty())
        assertEquals(1, open.get())
        beside!!.cancel()
        closes()
    }

    @Test fun aFileThatWasTooSlowIsClosed() {
        film = FilmPlace(5_000, moving = false)
        open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Open(FileDataSource()) })
        pass(25_000)
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.TooSlow)
        closes()
    }

    @Test fun whileTheFilmReadsFirstItHoldsASecondAndNoMore() {
        val first = FilmFirst(1.0)
        val backstage = Backstage(activity, SlowTrial(first) { 1f })
        assertTrue(backstage.reads(2_000_000, 0))
        // Nothing more came of the film in three seconds.
        for (now in 0L..3_500 step 500) first.look(now, now, 4_500 - now, stands = false)
        assertFalse(backstage.reads(2_000_000, 0))
        assertTrue("With nothing held and nothing read the player would take itself for broken", backstage.reads(500_000, 0))
        first.look(4_000, 4_000, 0, stands = true)
        assertTrue("Only this one helps a film that stands", backstage.reads(2_000_000, 0))
    }
}
