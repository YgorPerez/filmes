package cloud.temestudo.finder

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Handler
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
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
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
        while (said == null && System.currentTimeMillis() < end) step()
    }
    private fun step() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
        clock.passed()
        Thread.sleep(5)
    }
    /** However slow the machine is: the file has 60 s by the test's clock, and by then it says something. */
    private fun ends(what: () -> Boolean = { said != null }) {
        val from = now()
        while (!what() && now() - from < 70_000) step()
    }
    /** The same, for [what] comes before the file says anything. */
    private fun until(step: String, what: () -> Boolean) {
        ends { said != null || what() }
        assertNull(step, said)
        assertTrue(step, what())
    }
    private fun opens() = until("It opens, and the film is not there yet") { beside!!.opened }

    private fun answer(): FileTrial.Ready {
        ends()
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
        opens()
        val aim = view.player!!.currentPosition
        assertTrue("$aim", aim in 4_201..7_999)
        film = FilmPlace(aim - 20, moving = true)
        val ready = answer()
        assertEquals(aim, ready.at)
        assertNotNull(ready.player)
    }

    /** The film broke behind the place this one waits at: its player may look at what it holds before it is sent back (#5403). */
    @Test fun aJumpBackToTheFilmsPlaceReadsNothingAgain() {
        film = FilmPlace(5_000, moving = true)
        open()
        opens()
        film = null
        val shown = answer().player!!
        val player = shown.player
        assertTrue("${player.currentPosition}", player.currentPosition in 5_100..7_999)
        player.settle()
        var reads = 0
        player.addAnalyticsListener(object : AnalyticsListener {
            override fun onLoadStarted(time: AnalyticsListener.EventTime, load: LoadEventInfo, media: MediaLoadData) { reads++ }
        })
        // Its thread is late: what it does each second while paused is due before the jump.
        val late = CountDownLatch(1)
        Handler(player.playbackLooper).post { late.await() }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1_100))
        player.seekTo(5_000)
        shown.backstage!!.enter(player)
        late.countDown()
        player.settle()
        ends { player.playbackState == Player.STATE_READY }
        assertEquals(5_000L, player.currentPosition)
        assertEquals(0, reads)
    }

    @Test fun aPictureThatWaitsForTheFilmIsNotLeftForBeingSlow() {
        film = FilmPlace(4_200, moving = true)
        val view = open(silentMs = 10_000)
        opens()
        val aim = view.player!!.currentPosition
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(12_000))
        assertNull("The film is not there yet", said)
        film = FilmPlace(aim - 20, moving = true)
        assertNotNull(answer().player)
    }

    /** The host's last word on a link (#5304): asked three times more, it cost the film four seconds of the turn of the next file. */
    @Test fun aLinkItsHostRefusedForGoodIsLeftAtOnce() {
        for (status in listOf(404, 410)) {
            said = null
            var asked = 0
            val began = now()
            open(from = {
                object : DataSource by FileDataSource() {
                    override fun open(spec: androidx.media3.datasource.DataSpec): Long {
                        asked++
                        throw androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException(status, null, null, emptyMap(), spec, ByteArray(0))
                    }
                }
            })
            ends()
            assertEquals(status, mediaStatus(said!!.exceptionOrNull()))
            assertEquals("Asked once", 1, asked)
            assertTrue("${now() - began} ms", now() - began < 1_000)
        }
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
        opens()
        film = FilmPlace(12_000, moving = true)
        until("At the film's new place") { view.player!!.currentPosition > 12_000 }
    }

    @Test fun aFilmPausedMeanwhileIsJoinedWhereItStopped() {
        film = FilmPlace(4_200, moving = true)
        open()
        opens()
        film = FilmPlace(5_100, moving = false)
        // It may already have been there, but for less than the eye sees.
        assertEquals(5_100.0, answer().at!!.toDouble(), 50.0)
    }

    @Test fun withNoFilmLeftItIsGivenAtOnce() {
        film = FilmPlace(4_200, moving = true)
        open()
        opens()
        film = null
        assertNotNull(answer().player)
    }

    @Test fun aPictureTheChipDoesNotReadHasNoRoom() {
        val view = open("main10.mkv")
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.NoRoom)
        assertNull("Its view is gone", view.parent)
    }

    /** Not for want of room, which would have it opened once more in another way. */
    private fun ofAnotherLength(name: String) {
        val asked = mutableListOf<Long>()
        film = FilmPlace(5_000, moving = false)
        val view = open(name, slow = SlowTrial(FilmFirst(.5), { asked += it; true }) { 1f })
        ends()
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
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.TooFar)
    }

    @Test fun aLinkThatDoesNotOpenIsTheFilesFault() {
        val view = titleView(activity, playback)
        stage.addView(view)
        beside = FileBeside(playback, view, "/nowhere.mkv", FileDataSource.Factory(), emptyList(), null, { film }, 10_000) { said = it }
        ends()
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
        ready.player!!.backstage!!.enter(ready.player!!.player)
        assertNotSame(before.first, playback.ahead)
        assertNotSame(before.second, playback.cues)
        own.release()
    }

    @Test fun uhdNeedsCapacityForBothFormatsInEitherDirection() {
        fun format(width: Int, height: Int) = Format.Builder().setSampleMimeType("video/hevc")
            .setWidth(width).setHeight(height).setFrameRate(30f).build()
        val hd = format(1920, 1080)
        val uhd = format(3840, 2160)
        fun fits(a: Format, b: Format, instances: Int = 2, free: Long = 2048L shl 20, fps: Int = 60) =
            SecondPicture.pair(a, b, instances, free) { w, h, rate -> w == 3840 && h == 2160 && rate <= fps }
        assertTrue(fits(hd, uhd))
        assertTrue(fits(uhd, hd))
        assertFalse(fits(hd, uhd, instances = 1))
        assertFalse(fits(uhd, hd, free = 128L shl 20))
        assertFalse(fits(hd, uhd, fps = 30))
        assertFalse(fits(hd, uhd.buildUpon().setFrameRate(-1f).build()))
        assertFalse(fits(uhd, hd.buildUpon().setSampleMimeType("video/avc").build()))
        assertNull(SecondPicture.uhd(activity, hd, null, 2160))
        assertNull(SecondPicture.uhd(activity, hd, "chip", 1080))
        org.robolectric.shadows.ShadowBuild.setManufacturer("TCL")
        assertNull(SecondPicture.uhd(activity, hd, "chip", 2160))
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

    @Test fun aComparisonCannotWriteToTheAudioOutputBeforeHandoff() {
        val backstage = Backstage(activity)
        var writes = 0
        val output = object : androidx.media3.exoplayer.audio.ForwardingAudioSink(
            androidx.media3.exoplayer.audio.DefaultAudioSink.Builder(activity).build()
        ) {
            override fun handleBuffer(buffer: java.nio.ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
                writes++
                return true
            }
        }
        val sink = HeldSink(output, backstage)
        val bytes = java.nio.ByteBuffer.allocateDirect(64)
        assertFalse(sink.handleBuffer(bytes, 0, 1))
        assertEquals(0, writes)
        val player = ExoPlayer.Builder(activity).build()
        try {
            backstage.enter(player)
            assertTrue(sink.handleBuffer(bytes, 0, 1))
            assertEquals(1, writes)
        } finally {
            player.release()
            sink.release()
        }
    }

    @Test fun onlyTheRenderedSilentPlayerCarriesTheWindowToTheHandoff() {
        film = FilmPlace(1_000, moving = true)
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        var preview: FileBeside.Shown? = null
        var cancel: RaceCancel? = null
        slow.compare = { shown, stop ->
            assertFalse(shown.player.playWhenReady)
            assertFalse(shown.backstage!!.live)
            preview = shown
            cancel = stop
            shown.proof = { SimulatedWindow().check(true) }
        }
        val view = open(slow = slow)
        opens()
        val aim = view.player!!.currentPosition
        assertNotNull(preview)
        val began = now()
        plays = { FilmPlace(1_000 + now() - began, moving = true) }
        val ready = answer()
        assertTrue(plays()!!.at in aim..aim + 16)
        assertSame(preview, ready.player)
        assertEquals("aligned", ready.player!!.proof?.invoke())
        assertFalse(ready.player!!.player.playWhenReady)
        assertTrue(cancel!!.cancelled)
        assertNull(slow.compare)
    }

    @Test fun aProvenPictureWaitsForTheMovingFilmInsteadOfStartingItsTrialAgain() {
        film = FilmPlace(5_000, moving = true)
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        val view = open(slow = slow)
        slow.stop()
        opens()
        val aim = view.player!!.currentPosition
        // The Redmi had 1,534 ms to go when the first fresh reading qualified the file (#5569).
        film = FilmPlace(aim - 1_534, moving = true)
        slow.look(4_000, full = false)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(2_000))
        slow.look(6_500, full = false)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
        assertNull(said)
        assertEquals(true, slow.keeps)
        film = FilmPlace(aim - 20, moving = true)
        assertEquals(aim, answer().at)
    }

    /** On the TCL a file that was ready waited there until the film stopped (#5886). */
    @Test fun aProvenPictureTakesOverWhileTheFilmReadsFirst() {
        film = FilmPlace(5_000, moving = true)
        val first = FilmFirst(1.0)
        val slow = SlowTrial(first) { 1f }
        val view = open(slow = slow)
        slow.stop()
        opens()
        val aim = view.player!!.currentPosition
        film = FilmPlace(aim - 1_500, moving = true)
        for (held in listOf(1_000L, 4_000L, 7_000L)) {
            slow.look(held, full = false)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
        }
        assertNull(slow.keeps)
        for (now in 0L..3_500 step 500) first.look(now, now, 4_500 - now, stands = false)
        assertTrue(slow.waits)
        slow.look(7_000, full = false)
        film = FilmPlace(aim - 20, moving = true)
        assertEquals(aim, answer().at)
    }

    @Test fun aMovingFilmDoesNotOutrunTheNextPictureWhileItProvesItsPaceAgain() {
        film = FilmPlace(1_000, moving = true)
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        val view = open(slow = slow)
        slow.stop()
        opens()
        val passed = view.player!!.currentPosition + 800
        film = FilmPlace(passed, moving = true)
        slow.look(4_000, full = false)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(2_000))
        slow.look(6_500, full = false)
        until("The film overtook the first picture") { view.player!!.currentPosition > passed }
        assertNull(slow.keeps)
        val next = view.player!!.currentPosition
        slow.look(4_000, full = false)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(2_250))
        film = FilmPlace(passed + 2_250, moving = true)
        slow.look(6_800, full = false)
        assertTrue("The next picture at $next is already behind the film at ${film!!.at}", next >= film!!.at - 400)
        film = FilmPlace(next, moving = true)
        assertEquals(next, answer().at)
        assertEquals(3_750L, slow.left)
    }

    @Test fun aFileThatDoesNotKeepUpSaysSo() {
        film = FilmPlace(5_000, moving = false)
        open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Dripping(FileDataSource()) })
        ends()
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.TooSlow)
    }

    /**
     * Each source that is open, of a file of which nothing [after] that byte arrives but its index, at the end. It is by
     * place and not by how much was read: what the player reads ahead before it goes to the film's place is not always the
     * same, most of all in the first test of a process (#5401).
     */
    private inner class Open(private val file: DataSource, private val after: Long = 11_500) : DataSource by file {
        private var at = 0L
        override fun open(spec: DataSpec) = file.open(spec).also {
            at = spec.position
            open.incrementAndGet()
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            clock.until { at !in after until INDEX }
            return file.read(buffer, offset, minOf(length, 100)).also { at += it }
        }
        override fun close() {
            file.close()
            open.decrementAndGet()
            clock.passed()
        }
    }
    private val open = AtomicInteger()

    private fun closes() {
        assertTrue("Its file is still open", clock.within(8_000) { open.get() == 0 })
    }

    /** What it holds stays for the next decoder only when there is one to come (#5004). */
    @Test fun aFileNobodyWaitsForAnyMoreIsClosed() {
        film = FilmPlace(5_000, moving = false)
        val view = open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Open(FileDataSource()) })
        until("Some of it arrives") { view.player!!.totalBufferedDuration > 0 }
        assertEquals(1, open.get())
        beside!!.cancel()
        closes()
    }

    @Test fun aFileThatWasTooSlowIsClosed() {
        film = FilmPlace(5_000, moving = false)
        open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Open(FileDataSource()) })
        ends()
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.TooSlow)
        closes()
    }

    /** It says its tracks, and nothing of the film's place comes: with no pace to look at, it has the time of a silent file. */
    @Test fun aFileThatOpensAndGivesNothingIsClosedInItsTime() {
        film = FilmPlace(5_000, moving = false)
        val began = now()
        val view = open(silentMs = 10_000, slow = SlowTrial(FilmFirst(.5)) { 1f }, from = { Open(FileDataSource(), after = 6_000) })
        until("It says its tracks") { !view.player!!.currentTracks.groups.isEmpty() }
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.Silent)
        assertEquals(10_000.0, (now() - began).toDouble(), 100.0)
        closes()
    }

    /** On the TCL one was left as its host, seven seconds late, had it arrive well (#5304). */
    @Test fun aFileThatArrivesWellHasMoreTimeForItsPicture() {
        film = FilmPlace(5_000, moving = false)
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        val view = open(silentMs = 10_000, slow = slow, from = { Open(FileDataSource(), after = 6_000) })
        until("It says its tracks") { !view.player!!.currentTracks.groups.isEmpty() }
        slow.look(0, full = false)
        slow.look(30_000, full = false)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(12_000))
        assertNull(said)
    }

    @Test fun whileTheFilmReadsFirstItHoldsASecondAndNoMore() {
        val first = FilmFirst(1.0)
        val backstage = Backstage(activity, SlowTrial(first) { 1f })
        assertTrue(backstage.reads(2_000_000, 0))
        // Nothing more came of the film in three seconds.
        for (now in 0L..3_500 step 500) first.look(now, now, 4_500 - now, stands = false)
        assertFalse(backstage.reads(2_000_000, 0))
        assertTrue("With nothing held and nothing read the player would take itself for broken", backstage.reads(500_000, 0))
        assertFalse("A partial picture cannot consume the whole player budget", backstage.reads(500_000, 16 * 1024 * 1024))
        first.look(4_000, 4_000, 0, stands = true)
        assertTrue("Only this one helps a film that stands", backstage.reads(2_000_000, 0))
    }

    private companion object {
        /** Where the index of keyframes.mkv begins; the film's place, 5 s, is at the byte 6 423. */
        const val INDEX = 38_000L
    }
}
