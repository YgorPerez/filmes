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
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.ExoPlayer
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
            Thread.sleep(5)
        }
        return what()
    }
    private fun until(step: String, what: () -> Boolean) = assertTrue("$step: $said ${player.playerError}", pass(8_000, what))

    /** The film goes on from [at] by the test's clock. */
    private fun goesOnFrom(at: Long) {
        val began = SystemClock.elapsedRealtime()
        plays = { FilmPlace(at + SystemClock.elapsedRealtime() - began, moving = true) }
    }

    private fun open(url: String = "https://fixture.test/next.mkv", subtitles: List<ExternalSubtitle> = emptyList(), limitMs: Long = 60_000,
                     from: DataSource.Factory = DataSource.Factory { ByteArrayDataSource(subtitleInTheIndex()) }) =
        FileInMemory(playback, view, player, url, from, subtitles, null, { plays() }, limitMs) { said = it }.also { waiting = it }

    private fun answer(): FileTrial.Ready {
        pass(8_000)
        return checkNotNull(said) { "It said nothing" }.getOrThrow()
    }

    private fun FileTrial.Ready.goesOn(at: Long): Int {
        val held = player!!
        playback.restore(at.toInt(), false)
        held.memory!!.take()
        until("it goes on") { held.player.playbackState == Player.STATE_READY }
        return held.player.totalBufferedDuration.toInt()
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
        goesOnFrom(1_000)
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
        pass(20_000)
        val error = said?.exceptionOrNull()
        assertTrue("$said", error is PlaybackException && error.errorCode in 2000..2999)
        assertEquals(Player.STATE_READY, player.playbackState)
        assertNull(player.playerError)
        assertEquals(file("keyframes.mkv"), player.reads)
    }

    @Test fun aFileThatGivesNothingIsLeftInItsTime() {
        val never = java.util.concurrent.CountDownLatch(1)
        open(limitMs = 2_000, from = { never.await(); ByteArrayDataSource(ByteArray(0)) })
        pass(8_000)
        assertTrue("$said", said?.exceptionOrNull() is FileTrial.Stuck)
        never.countDown()
    }

    /** What it holds before the picture is of no use, and is all it may hold: a third of the app's memory is the film's, and half of that its own. */
    @Test fun aFileThatDoesNotFitSaysThereIsNoRoomAndLeavesTheMemoryToTheFilm() {
        val control = playback.file!!.control
        val before = control.allocator.totalBytesAllocated
        var most = 0
        open(from = { ByteArrayDataSource(farPicture(megabytes = 40)) })
        pass(8_000) { most = maxOf(most, control.allocator.totalBytesAllocated); said != null }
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

    @Test fun theSubtitleSheChoseIsStillOn() {
        playback.askCaptions("pt")
        val text = java.io.File.createTempFile("text", ".vtt").apply { writeText("WEBVTT\n\n00:04.000 --> 00:09.000\nOi\n") }
        open(subtitles = listOf(ExternalSubtitle("hers", text.toURI().toString(), "pt", SubtitleOrigin.HASH)),
            from = { object : DataSource {
                private var real: DataSource = ByteArrayDataSource(subtitleInTheIndex())
                override fun addTransferListener(listener: androidx.media3.datasource.TransferListener) = Unit
                override fun open(spec: DataSpec): Long {
                    real = if (spec.uri.scheme == "file") FileDataSource() else ByteArrayDataSource(subtitleInTheIndex())
                    return real.open(spec)
                }
                override fun read(buffer: ByteArray, offset: Int, length: Int) = real.read(buffer, offset, length)
                override fun getUri() = real.uri
                override fun close() = real.close()
            } })
        answer().goesOn(5_000)
        val on = player.currentTracks.groups.single { it.type == C.TRACK_TYPE_TEXT && it.isSelected }
        assertEquals("pt", on.getTrackFormat(0).language)
        assertTrue("${on.getTrackFormat(0).id}", on.getTrackFormat(0).id!!.endsWith("hers"))
    }
}
