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
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.ExoPlayer
import java.io.File
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.time.Duration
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

/** The file that waits in memory for the film's own player (#5003), read by the real player from real files. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FileInMemoryTest {
    @get:Rule val decoders = Decoders()
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val playback = TitlePlayback(null)
    private val view = titleView(activity, playback)
    private val surface = Surface(SurfaceTexture(0))
    private lateinit var player: ExoPlayer
    private var said: Result<FileTrial.Ready>? = null
    private var plays: () -> FilmPlace? = { FilmPlace(5_000, moving = false) }
    private var waiting: FileInMemory? = null
    private val clock = FilmClock()

    private val Player.reads get() = currentMediaItem?.localConfiguration?.uri.toString()

    private fun file(name: String) = checkNotNull(javaClass.classLoader!!.getResource(name)).toExternalForm()

    /** The film in play, whose place the test says. */
    @Before fun film() {
        decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
        shadowOf(activity.getSystemService(ActivityManager::class.java)).setMemoryClass(192)
        FrameLayout(activity).addView(view)
        player = view.createTitlePlayer(playback, file("keyframes.mkv"), FileDataSource.Factory())
        player.setVideoSurface(surface)
        playback.restore(5_000, false)
        playback.open(player, file("keyframes.mkv"))
        player.prepare()
        until("the film") { player.playbackState == Player.STATE_READY }
    }

    @After fun close() {
        waiting?.cancel()
        player.release()
        surface.release()
    }

    private fun pass(ms: Long, what: () -> Boolean = { said != null }): Boolean {
        val end = System.currentTimeMillis() + ms
        while (!what() && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
            clock.passed()
            // The real player reads on threads of its own.
            Thread.sleep(5)
        }
        return what()
    }
    /** However slow the machine is: the file has its limit by the test's clock, and by then it says something. */
    private fun ends(what: () -> Boolean = { said != null }) {
        val from = SystemClock.elapsedRealtime()
        while (!what() && SystemClock.elapsedRealtime() - from < 70_000) pass(10, what)
    }
    private fun until(step: String, what: () -> Boolean) {
        ends(what)
        assertTrue("$step: $said ${player.playerError}", what())
    }

    /** The film goes on from [at] by the test's clock. */
    private fun goesOnFrom(at: Long) {
        val began = SystemClock.elapsedRealtime()
        plays = { FilmPlace(at + SystemClock.elapsedRealtime() - began, moving = true) }
    }

    private fun open(url: String = "https://fixture.test/next.mkv", subtitles: List<ExternalSubtitle> = emptyList(), limitMs: Long = 60_000, slow: SlowTrial? = null,
                     from: DataSource.Factory = DataSource.Factory { ByteArrayDataSource(subtitleInTheIndex()) }) =
        FileInMemory(playback, view, player, url, from, subtitles, null, { plays() }, limitMs, slow) { said = it }.also { waiting = it }

    private fun answer(): FileTrial.Ready {
        ends()
        return checkNotNull(said) { "It said nothing" }.getOrThrow()
    }

    private fun FileTrial.Ready.goesOn(at: Long): Int {
        val held = player!!
        playback.restore(at.toInt(), false)
        held.memory!!.take(waiting = false)
        until("it goes on") { held.player.playbackState == Player.STATE_READY }
        return held.player.totalBufferedDuration.toInt()
    }

    /** The torrent engine, whose piece comes [afterMs] from now: until then each read ends as Media3's own client ends it, with no byte in 8 s. */
    private fun pieceComes(afterMs: Long): DataSource.Factory {
        val comes = SystemClock.elapsedRealtime() + afterMs
        return DataSource.Factory {
            val bytes = ByteArrayDataSource(subtitleInTheIndex())
            object : DataSource by bytes {
                override fun open(spec: DataSpec): Long {
                    val until = SystemClock.elapsedRealtime() + 8_000
                    while (SystemClock.elapsedRealtime() < comes) {
                        if (SystemClock.elapsedRealtime() >= until) throw HttpDataSource.HttpDataSourceException.createForIOException(
                            SocketTimeoutException(), spec, HttpDataSource.HttpDataSourceException.TYPE_READ)
                        try { Thread.sleep(2) } catch (_: InterruptedException) { throw InterruptedIOException() }
                    }
                    return bytes.open(spec)
                }
            }
        }
    }
    private val torrent = "http://127.0.0.1:40000/${"c".repeat(40)}/0"

    /** Reported failure 1924: a torrent picked by hand was left before its minute, for a piece still on its way. */
    @Test fun aTorrentWhosePieceIsOnItsWayHasItsWholeTime() {
        open(torrent, from = pieceComes(50_000))
        assertNotNull(answer().player)
    }

    @Test fun aTorrentThatSendsNothingIsLeftAsItsTimeEnds() {
        val began = SystemClock.elapsedRealtime()
        open(torrent, from = pieceComes(200_000))
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileTrial.Stuck)
        assertTrue(SystemClock.elapsedRealtime() - began in 60_000..62_000)
    }

    @Test fun aLinkWhoseHostIsSilentIsTriedAsManyTimesAsBefore() {
        open(from = pieceComes(50_000))
        ends()
        assertEquals(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT, (said?.exceptionOrNull() as? PlaybackException)?.errorCode)
    }

    @Test fun aPlayingFilmWaitsForOriginalAudioOnTheNextFile() {
        open()
        val held = answer().player!!
        playback.restore(5_000, true)
        held.player.playWhenReady = true
        held.memory!!.take(waiting = true)
        until("the next file is ready") { held.player.playbackState == Player.STATE_READY }
        assertFalse(held.player.playWhenReady)
        assertTrue(playback.playWhenReady)
    }

    @Test fun thePlayerOfAPausedFilmGoesOnWithTheFileAtItsPlace() {
        open()
        val ready = answer()
        assertSame("No second player", player, ready.player!!.player)
        assertNotEquals("The film is still there", "https://fixture.test/next.mkv", player.reads)
        val held = ready.goesOn(5_000)
        assertEquals("https://fixture.test/next.mkv", player.reads)
        assertEquals(5_000L, player.currentPosition)
        assertTrue("$held ms", held >= 4_000)
    }

    /** The lines and the fonts are each file's own, and the player is the same. */
    @Test fun theDrawnSubtitlesAreThoseOfTheFileItGoesOnWith() {
        plays = { FilmPlace(1_000, moving = false) }
        open("https://fixture.test/styled.mkv", from = DataSource.Factory { ByteArrayDataSource(File("../../../../../frontend/e2e/styled.mkv").readBytes()) })
        answer().goesOn(1_000)
        assertNull(playback.overlay)
        val drawn = player.currentTracks.groups.single { it.type == C.TRACK_TYPE_TEXT }
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .setOverrideForType(TrackSelectionOverride(drawn.mediaTrackGroup, 0)).build()
        until("they are drawn") { playback.overlay != null }
        assertEquals(setOf("square.ttf"), playback.file!!.styled!!.fonts.keys.toSet())
    }

    /** The host is asked once for the seconds held, though the player took them from another place than they began. */
    @Test fun whatIsHeldIsNotReadAgain() {
        goesOnFrom(5_800)
        val asked = AtomicInteger()
        open(from = {
            val real = ByteArrayDataSource(subtitleInTheIndex())
            object : DataSource by real {
                override fun open(spec: DataSpec) = real.open(spec).also { asked.incrementAndGet() }
            }
        })
        val ready = answer()
        val before = asked.get()
        ready.goesOn(plays()!!.at)
        assertEquals(before, asked.get())
    }

    @Test fun aFilmThatPlaysIsNotMadeToWaitForAWholePictureFarAhead() {
        goesOnFrom(400)
        val began = SystemClock.elapsedRealtime()
        open()
        answer()
        val took = SystemClock.elapsedRealtime() - began
        assertTrue("$took ms: the next whole picture is five seconds away", took < 4_000)
    }

    /** The film gets to the whole picture at 6 s meanwhile: the decoder has nothing to take before it. */
    @Test fun aWholePictureThatIsNearIsWaitedFor() {
        goesOnFrom(4_500)
        open()
        answer()
        assertTrue("${plays()}", plays()!!.at in 6_000..7_500)
    }

    @Test fun aFilmThatJumpedIsJoinedWhereItWent() {
        goesOnFrom(1_000)
        open()
        pass(100)
        plays = { FilmPlace(13_000, moving = false) }
        answer().goesOn(13_000)
        assertEquals(13_000L, player.currentPosition)
    }

    @Test fun aLinkThatDoesNotOpenLeavesTheFilmAsItWas() {
        open("/nowhere.mkv", from = FileDataSource.Factory())
        ends()
        val error = said?.exceptionOrNull()
        assertTrue("$said", error is PlaybackException && error.errorCode in 2000..2999)
        assertEquals(Player.STATE_READY, player.playbackState)
        assertNull(player.playerError)
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    @Test fun aFileThatGivesNothingIsLeftInItsTime() {
        val never = java.util.concurrent.CountDownLatch(1)
        open(limitMs = 2_000, from = { never.await(); ByteArrayDataSource(ByteArray(0)) })
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileTrial.Stuck)
        never.countDown()
    }

    /** What it holds before the picture is of no use, and is all it may hold: a third of the app's memory is the film's, and half of that its own. */
    @Test fun aFileThatDoesNotFitSaysThereIsNoRoomAndLeavesTheMemoryToTheFilm() {
        val control = playback.file!!.control
        val before = control.allocator.totalBytesAllocated
        var most = 0
        open(from = { ByteArrayDataSource(farPicture(megabytes = 40)) })
        ends { most = maxOf(most, control.allocator.totalBytesAllocated); said != null }
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.NoRoom)
        assertTrue("$most", most <= 96 * 1024 * 1024)
        until("its memory is given back") { control.allocator.totalBytesAllocated <= before }
        assertEquals(Player.STATE_READY, player.playbackState)
    }

    @Test fun aChangeThatIsCancelledSaysNothingAndLeavesTheFilm() {
        val control = playback.file!!.control
        val before = control.allocator.totalBytesAllocated
        val file = open()
        pass(100)
        file.cancel()
        pass(1_000)
        assertNull(said)
        until("its memory is given back") { control.allocator.totalBytesAllocated <= before }
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    private fun words(id: String, language: String): ExternalSubtitle {
        val text = java.io.File.createTempFile("text", ".vtt").apply { writeText("WEBVTT\n\n00:04.000 --> 00:09.000\nOi\n") }
        return ExternalSubtitle(id, text.toURI().toString(), language, SubtitleOrigin.HASH)
    }

    /** The next file, and the subtitles beside it from this machine. */
    private val withWords = DataSource.Factory {
        object : DataSource {
            private var real: DataSource = ByteArrayDataSource(subtitleInTheIndex())
            override fun addTransferListener(listener: TransferListener) = Unit
            override fun open(spec: DataSpec): Long {
                real = if (spec.uri.scheme == "file") FileDataSource() else ByteArrayDataSource(subtitleInTheIndex())
                return real.open(spec)
            }
            override fun read(buffer: ByteArray, offset: Int, length: Int) = real.read(buffer, offset, length)
            override fun getUri() = real.uri
            override fun close() = real.close()
        }
    }

    @Test fun theSubtitleSheChoseIsStillOn() {
        playback.askCaptions("pt")
        open(subtitles = listOf(words("hers", "pt")), from = withWords)
        answer().goesOn(5_000)
        val on = player.currentTracks.groups.single { it.type == C.TRACK_TYPE_TEXT && it.isSelected }
        assertEquals("pt", on.getTrackFormat(0).language)
        assertTrue("${on.getTrackFormat(0).id}", on.getTrackFormat(0).id!!.endsWith("hers"))
    }

    /** What she turns to while the file waits is what goes on with it. */
    @Test fun theSubtitleSheTurnedToMeanwhileIsTheOneThatGoesOn() {
        val both = listOf("pt", "en").map { words(it, it) }
        fun on() = player.currentTracks.groups.singleOrNull { it.type == C.TRACK_TYPE_TEXT && it.isSelected }?.getTrackFormat(0)
        playback.askCaptions("pt")
        playback.open(player, file("keyframes.mkv"), both)
        until("the film's subtitles") { player.currentTracks.groups.count { it.type == C.TRACK_TYPE_TEXT } == 2 }
        playback.selectTracks(player, player.currentTracks)
        until("the film shows hers") { on()?.language == "pt" }
        open(subtitles = both, from = withWords)
        val ready = answer()
        val english = player.currentTracks.groups.single { it.type == C.TRACK_TYPE_TEXT && it.getTrackFormat(0).language == "en" }
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(english.mediaTrackGroup, 0)).build()
        until("the film shows the other") { on()?.language == "en" }
        ready.goesOn(5_000)
        assertEquals("https://fixture.test/next.mkv", player.reads)
        assertEquals("en", on()?.language)
        assertEquals(5_000L, player.currentPosition)
    }

    /** It arrives slower than the film plays, and has whole pictures close together, as a 4K one: it has to begin far enough ahead to hold enough as the film gets there. */
    @Test fun aFileSlowerThanTheFilmBeginsFarEnoughAhead() {
        goesOnFrom(400)
        open(from = {
            val film = checkNotNull(javaClass.classLoader!!.getResource("close-keyframes.mkv")).readBytes()
            val real = ByteArrayDataSource(film)
            object : DataSource by real {
                private var began = 0L
                private var given = 0
                override fun open(spec: DataSpec) = real.open(spec).also { began = SystemClock.elapsedRealtime(); given = if (spec.position == 0L) -1_500 else 0 }
                override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                    clock.until { given < 100 + (SystemClock.elapsedRealtime() - began) * film.size * 6 / 10 / 30_000 }
                    return real.read(buffer, offset, minOf(length, 100)).also { given += it }
                }
            }
        })
        ends()
        val place = plays()!!.at
        assertTrue("$place: the end of the file is no proof", place < 20_000)
        answer().goesOn(place)
        assertEquals("https://fixture.test/next.mkv", player.reads)
    }

    /** In the place of a slow file (#4999), it goes on once it proved that it keeps up. */
    @Test fun aFileThatKeepsUpTakesTheSlowOnesPlace() {
        val slow = SlowTrial(FilmFirst(.5)) { 1f }
        open(slow = slow)
        answer().goesOn(5_000)
        assertEquals(true, slow.keeps)
        assertEquals("https://fixture.test/next.mkv", player.reads)
    }

    @Test fun aFileOfAnotherLengthLeavesTheSlowOneInPlay() {
        val asked = mutableListOf<Long>()
        open(slow = SlowTrial(FilmFirst(.5), { asked += it; true }) { 1f })
        ends()
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.WrongLength)
        assertTrue("$asked", asked.first() in 10_000..60_000)
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    /** It holds enough from the whole picture at 6 s, and the film is a little over two seconds before that as the pick's time ends. */
    private fun waitsAhead(): FileInMemory {
        goesOnFrom(3_600)
        val file = open()
        until("It is coming") { said != null || file.hurry() }
        assertNull("The film is not there yet", said)
        pass(300)
        assertNull("$said", said)
        assertEquals("The film goes on", file("keyframes.mkv"), player.reads)
        return file
    }

    @Test fun aReadyFileTakesOverAsTheFilmGetsThereThoughTheTimeIsUp() {
        val file = waitsAhead()
        assertTrue("Asked again it says the same", file.hurry())
        val ready = answer()
        assertSame("It is not opened again", player, ready.player?.player)
        assertTrue("${plays()}", plays()!!.at in 6_000..7_500)
        ready.goesOn(plays()!!.at)
        assertEquals("https://fixture.test/next.mkv", player.reads)
    }

    @Test fun aFilmPausedAfterTheTimeIsUpChangesWhereItStands() {
        waitsAhead()
        plays = { FilmPlace(4_500, moving = false) }
        val began = SystemClock.elapsedRealtime()
        answer().goesOn(4_500)
        assertTrue(SystemClock.elapsedRealtime() - began < 4_000)
        assertEquals(4_500L, player.currentPosition)
    }

    /** It would be there in six seconds more, and the wait was for two. */
    @Test fun aFilmThatJumpsBackAfterTheTimeIsUpStaysOnItsFile() {
        waitsAhead()
        goesOnFrom(100)
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileTrial.Stuck)
        assertEquals(Player.STATE_READY, player.playbackState)
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    @Test fun aFilmThatBreaksAfterTheTimeIsUpLeavesTheFileToItsOwnPlayer() {
        waitsAhead()
        plays = { null }
        ends()
        assertTrue("$said", said?.exceptionOrNull() is FileBeside.NoRoom)
    }

    /** What it holds is of another place, and is not opened again there with the film closed. */
    @Test fun aFilmThatIsPausedElsewhereAsTheTimeEndsStaysOnItsFile() {
        goesOnFrom(3_600)
        val file = open()
        pass(150)
        plays = { FilmPlace(1_000, moving = false) }
        assertFalse(file.hurry())
        assertNull("$said", said)
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    @Test fun aFileThatIsNotReadyAsTheTimeEndsLeavesTheFilm() {
        val never = java.util.concurrent.CountDownLatch(1)
        goesOnFrom(3_600)
        val file = open(from = { never.await(); ByteArrayDataSource(ByteArray(0)) })
        pass(150)
        assertFalse(file.hurry())
        assertNull("$said", said)
        assertEquals(file("keyframes.mkv"), player.reads)
        never.countDown()
    }

    /** What opens the file comes at once, and the rest far slower than it plays. */
    @Test fun aFileThatDoesNotKeepUpLeavesTheSlowOneInPlay() {
        val began = SystemClock.elapsedRealtime()
        val given = AtomicInteger()
        open(slow = SlowTrial(FilmFirst(.5)) { 1f }, from = {
            val real = ByteArrayDataSource(subtitleInTheIndex())
            object : DataSource by real {
                override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                    clock.until { given.get() < 1_500 + (SystemClock.elapsedRealtime() - began) / 10 }
                    return real.read(buffer, offset, minOf(length, 100)).also { given.addAndGet(it) }
                }
            }
        })
        ends()
        assertTrue("$said", said?.exceptionOrNull() is SlowTrial.TooSlow)
        assertEquals(file("keyframes.mkv"), player.reads)
    }
}
