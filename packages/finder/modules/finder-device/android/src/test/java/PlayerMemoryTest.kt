package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.media.MediaCodecInfo.CodecProfileLevel
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Timeline
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource.MediaPeriodId
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.ui.PlayerView
import java.util.concurrent.atomic.AtomicLong
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val MB = 1024 * 1024
/** What a TV of the Casa gives each app, in MB. */
private const val HEAP = 192

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlayerMemoryTest {
    // Media3 keeps the decoders it found, so another class in this JVM may have found none (#4259).
    @get:Rule val decoders = Decoders()
    private val app = RuntimeEnvironment.getApplication()

    @Test fun thePlayerTakingOverWaitsForFourSecondsOnlyOnItsFirstStart() {
        val player = PlayerId("replacement")
        val ahead = VideoAhead(app, switching = true)
        ahead.onPrepared(player)
        fun starts(ms: Long, control: VideoAhead = ahead) = control.shouldStartPlayback(LoadControl.Parameters(player, Timeline.EMPTY,
            MediaPeriodId("film"), 0L, ms * 1000, 1f, true, false, C.TIME_UNSET, C.TIME_UNSET))
        assertFalse(starts(2_400))
        assertTrue(starts(4_000))
        assertTrue(starts(1_000))

        val small = VideoAhead(app, memory = C.DEFAULT_BUFFER_SEGMENT_SIZE, switching = true)
        small.onPrepared(player)
        val segment = small.allocator.allocate()
        assertTrue(starts(2_400, small))
        small.allocator.release(segment)
    }

    /** How many MB of a heavy film a player made by [make] holds, on a device that gives each app [heap] MB. */
    private fun held(heap: Int, make: PlayerView.() -> ExoPlayer): Long {
        shadowOf(app.getSystemService(ActivityManager::class.java)).setMemoryClass(heap)
        val film = HeavyFilm()
        val view = PlayerView(app)
        val media = view.make()
        try {
            media.setMediaSource(ProgressiveMediaSource.Factory({ Endless() }, ExtractorsFactory { arrayOf(film) })
                .createMediaSource(MediaItem.fromUri(Uri.EMPTY)))
            media.prepare()
            val deadline = System.nanoTime() + 15_000_000_000
            do media.settle() while ((film.read.get() == 0L || media.isLoading) && System.nanoTime() < deadline)
            assertNull(media.playerError)
            assertFalse("still reading after ${film.read.get() / MB} MB", media.isLoading)
            return film.read.get() / MB
        } finally {
            view.player = null
            media.release()
        }
    }

    private fun besideTheFilm(heap: Int, ready: Boolean) = held(heap) {
        createTitlePlayer(TitlePlayback(null), "https://fixture.test/film.mkv", { Endless() }, switching = false,
            backstage = Backstage(app).also { it.ready = ready })
    }

    /** Failure 474: the video ahead of her filled the TV's heap, and the next small text had no room. */
    @Test fun aHeavyFilmLeavesTheAppMostOfItsMemory() {
        val held = held(HEAP) { createTitlePlayer() }
        assertTrue("$held MB of $HEAP", held in 20..HEAP / 2)
    }

    /** What the file beside the film reads before its picture may be of no use to it, and Media3 keeps it (#4808). */
    @Test fun aFileBesideTheFilmReadsFurtherUntilItsPictureAndTheTwoLeaveHalfOfTheMemory() {
        decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
        val film = held(HEAP) { createTitlePlayer() }
        val file = besideTheFilm(HEAP, ready = false)
        assertTrue("$file MB", file in 30..34)
        assertTrue("$film and $file MB of $HEAP", film + file <= HEAP / 2 + 2)
        val ready = besideTheFilm(HEAP, ready = true)
        assertTrue("$ready MB", ready in 15..18)
    }
}

/** A video without end, 1 MB in each frame, that counts what the player took of it. */
private class HeavyFilm : Extractor {
    val read = AtomicLong()
    private lateinit var video: TrackOutput

    override fun sniff(input: ExtractorInput) = true
    override fun init(output: ExtractorOutput) {
        video = output.track(0, C.TRACK_TYPE_VIDEO)
        video.format(Format.Builder().setSampleMimeType(MimeTypes.VIDEO_H264).setWidth(1920).setHeight(1080).build())
        output.endTracks()
        output.seekMap(SeekMap.Unseekable(C.TIME_UNSET))
    }
    override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
        var left = MB
        while (left > 0) left -= video.sampleData(input, left, false)
        video.sampleMetadata(read.getAndAdd(MB.toLong()) / MB * 40_000, C.BUFFER_FLAG_KEY_FRAME, MB, 0, null)
        return Extractor.RESULT_CONTINUE
    }
    override fun seek(position: Long, timeUs: Long) = Unit
    override fun release() = Unit
}

private class Endless : BaseDataSource(false) {
    override fun open(spec: DataSpec) = C.LENGTH_UNSET.toLong()
    override fun read(buffer: ByteArray, offset: Int, length: Int) = length
    override fun getUri(): Uri = Uri.EMPTY
    override fun close() = Unit
}
