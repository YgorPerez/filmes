package cloud.temestudo.finder

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import java.io.File
import java.io.IOException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowMediaMetadataRetriever
import org.robolectric.shadows.util.DataSource

/** Frames of a plain colour, one per time asked; [failing] reads fail. */
internal class FakeFrames(var failing: Boolean = false) : FrameReaders {
    val opened = mutableListOf<String>()
    val times = mutableListOf<Long>()
    var closed = 0

    override fun open(url: String): FrameReader {
        opened += url
        return object : FrameReader {
            override fun frame(atMs: Long, width: Int): Bitmap? {
                times += atMs
                if (failing) throw IOException("no bytes")
                return Bitmap.createBitmap(width, width * 9 / 16, Bitmap.Config.ARGB_8888).apply {
                    eraseColor(Color.rgb((atMs / 1000).toInt() % 256, 0, 0))
                }
            }

            override fun close() {
                closed++
            }
        }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SeekThumbnailsTest {
    @get:Rule val folder = TemporaryFolder()

    private fun thumbnails(frames: FakeFrames, keep: Int = 20) =
        SeekThumbnails(folder.root, frames, { it.run() }, keep)

    @Test fun aFilmGetsAFrameEveryTenSecondsCoarseFirstTakenMidSpan() {
        val frames = FakeFrames()
        val thumbs = thumbnails(frames)
        thumbs.start("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 160_000)
        assertEquals(listOf("http://127.0.0.1:4000/aaaa/2"), frames.opened)
        assertEquals(16, frames.times.size)
        assertEquals(listOf(5_000L, 85_000L, 45_000L, 125_000L), frames.times.take(4))
        assertEquals(1, frames.closed)
    }

    @Test fun scrubbingShowsTheFrameAtOrBeforeThePoint() {
        val thumbs = thumbnails(FakeFrames())
        assertNull(thumbs.frameAt(30_000))
        thumbs.start("link:/d/X/Film.mkv", "https://28.download.real-debrid.com/d/X/Film.mkv", 95_000)
        // Frame 3 stands for 30–40 s and was taken at 35 s.
        // Each frame is red by the second it was taken at, give or take the JPEG.
        fun second(ms: Long) = Color.red(thumbs.frameAt(ms)!!.getPixel(8, 8))
        assertEquals(35.0, second(39_999).toDouble(), 3.0)
        assertEquals(5.0, second(0).toDouble(), 3.0)
        assertEquals(85.0, second(94_000).toDouble(), 3.0)
    }

    @Test fun theSameFileIsReadOnceAndKeptForTheNextViewing() {
        val first = FakeFrames()
        thumbnails(first).start("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 60_000)
        val again = FakeFrames()
        val thumbs = thumbnails(again)
        thumbs.start("torrent:aaaa/2", "http://127.0.0.1:5000/aaaa/2", 60_000)
        assertTrue(again.times.isEmpty())
        assertNotNull(thumbs.frameAt(20_000))
    }

    @Test fun aSourceThatFailsIsGivenUpAfterThreeFrames() {
        val frames = FakeFrames(failing = true)
        val thumbs = thumbnails(frames)
        thumbs.start("link:/d/X/Film.mkv", "https://host/d/X/Film.mkv", 600_000)
        assertEquals(3, frames.times.size)
        assertNull(thumbs.frameAt(10_000))
        assertEquals(1, frames.closed)
    }

    @Test fun stoppingLeavesTheRestUnread() {
        val frames = FakeFrames()
        val queued = mutableListOf<Runnable>()
        val thumbs = SeekThumbnails(folder.root, frames, { queued += it })
        thumbs.start("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 600_000)
        thumbs.stop()
        queued.forEach { it.run() }
        assertTrue(frames.times.size <= 1)
        assertNull(thumbs.frameAt(10_000))
    }

    @Test fun onlyTheNewestFilesKeepTheirFrames() {
        val thumbs = thumbnails(FakeFrames(), keep = 2)
        for (name in listOf("a", "b", "c")) thumbs.start("link:/$name", "https://host/$name", 20_000)
        assertEquals(2, folder.root.listFiles()!!.count { it.isDirectory })
    }

    @Test fun theDevicesRetrieverReadsALinkAndScalesItsFrame() {
        val link = "https://28.download.real-debrid.com/d/X/Film.mkv"
        val frame = Bitmap.createBitmap(1920, 1080, Bitmap.Config.ARGB_8888)
        ShadowMediaMetadataRetriever.addScaledFrame(DataSource.toDataSource(link, emptyMap()), 35_000_000L,
            320, 180, Bitmap.createScaledBitmap(frame, 320, 180, false))
        RetrieverReaders.open(link).use { reader ->
            val read = reader.frame(35_000, 320)!!
            assertEquals(320, read.width)
            assertEquals(180, read.height)
        }
    }

    @Test fun aDownloadedFileIsNamedByItsPath() {
        val file = File(folder.root, "film.mp4")
        assertEquals("file:" + file.path, thumbnailIdentity(null, file.path))
        assertEquals("torrent:" + "a".repeat(40) + "/2",
            thumbnailIdentity("a".repeat(40), "http://127.0.0.1:4000/" + "a".repeat(40) + "/2"))
        assertEquals("link:/d/X/Film.mkv", thumbnailIdentity(null, "https://41.download.real-debrid.com/d/X/Film.mkv?t=2"))
    }
}
