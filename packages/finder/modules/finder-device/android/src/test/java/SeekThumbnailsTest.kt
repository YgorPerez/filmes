package cloud.temestudo.finder

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.MediaExtractorCompat
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.Mp4Muxer
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Frames of a plain colour, one per time asked; [failing] reads fail. */
internal class FakeFrames(var failing: Boolean = false) : FrameReaders {
    val opened = mutableListOf<String>()
    val times = mutableListOf<Long>()
    var closed = 0
    var onFrame = {}
    /** Tells one file's frames from another's. */
    var green = 0

    /** What ends the reads of the file opened last. */
    lateinit var stop: RaceCancel

    override fun open(url: String, stop: RaceCancel): FrameReader {
        opened += url
        this.stop = stop
        return object : FrameReader {
            override fun frame(atMs: Long, width: Int): Bitmap? {
                times += atMs
                onFrame()
                if (failing || stop.cancelled) throw IOException("no bytes")
                return Bitmap.createBitmap(width, width * 9 / 16, Bitmap.Config.ARGB_8888).apply {
                    eraseColor(Color.rgb((atMs / 1000).toInt() % 256, green, 0))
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

    /** The kinds of failure told, null for a file with no frame there. */
    private val told = mutableListOf<String?>()

    private fun thumbnails(frames: FakeFrames, keep: Int = 20) =
        SeekThumbnails(folder.root, frames, { it.run() }, keep, failed = { told += it?.kind() })

    /** Starts them with the film far enough ahead. */
    private fun SeekThumbnails.read(identity: String, url: String, durationMs: Long, title: String = FILM) {
        start(title, identity, url, durationMs)
        pace(true, 0)
    }

    @Test fun aFilmGetsAFrameEveryTenSecondsCoarseFirstTakenMidSpan() {
        val frames = FakeFrames()
        val thumbs = thumbnails(frames)
        thumbs.read("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 160_000)
        assertEquals(listOf("http://127.0.0.1:4000/aaaa/2"), frames.opened)
        assertEquals(16, frames.times.size)
        assertEquals(listOf(5_000L, 85_000L, 45_000L, 125_000L), frames.times.take(4))
        assertEquals(1, frames.closed)
    }

    @Test fun scrubbingShowsTheFrameAtOrBeforeThePoint() {
        val thumbs = thumbnails(FakeFrames())
        assertNull(thumbs.frameAt(30_000))
        thumbs.read("link:/d/X/Film.mkv", "https://28.download.real-debrid.com/d/X/Film.mkv", 95_000)
        // Frame 3 stands for 30–40 s and was taken at 35 s.
        // Each frame is red by the second it was taken at, give or take the JPEG.
        fun second(ms: Long) = Color.red(thumbs.frameAt(ms)!!.getPixel(8, 8))
        assertEquals(35.0, second(39_999).toDouble(), 3.0)
        assertEquals(5.0, second(0).toDouble(), 3.0)
        assertEquals(85.0, second(94_000).toDouble(), 3.0)
    }

    @Test fun stripKeepsTheLandingFrameInTheMiddleEvenAtEitherEnd() {
        val frames = FakeFrames()
        val thumbs = thumbnails(frames)
        thumbs.read("film", "film", 60_000)
        val reads = frames.times.toList()
        fun strip(at: Long) = thumbs.stripAt(at).map { it?.let { frame -> (Color.red(frame.getPixel(8, 8)) / 10) } }
        assertEquals(listOf(null, null, 0, 1, 2), strip(0))
        assertEquals(listOf(1, 2, 3, 4, 5), strip(39_999))
        assertEquals(listOf(3, 4, 5, null, null), strip(60_000))
        assertEquals(reads, frames.times)
    }

    @Test fun theSameFileIsReadOnceAndKeptForTheNextViewing() {
        val first = FakeFrames()
        thumbnails(first).read("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 60_000)
        val again = FakeFrames()
        val thumbs = thumbnails(again)
        thumbs.read("torrent:aaaa/2", "http://127.0.0.1:5000/aaaa/2", 60_000)
        assertTrue(again.times.isEmpty())
        assertNotNull(thumbs.frameAt(20_000))
    }

    @Test fun aFrameWaitsUntilTheFilmIsAheadAndTheRestWhileItIsNot() {
        val frames = FakeFrames()
        val thumbs = thumbnails(frames)
        frames.onFrame = { if (frames.times.size == 2) thumbs.pace(false, 1_000) }
        thumbs.start(FILM, "torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 160_000)
        thumbs.pace(false, 0)
        assertTrue(frames.opened.isEmpty())
        thumbs.pace(true, 500)
        // The film fell behind on the second one: the rest waits, with the file still open.
        assertEquals(listOf(5_000L, 85_000L), frames.times)
        thumbs.pace(false, 1_500)
        assertEquals(2, frames.times.size)
        assertNotNull(thumbs.frameAt(0))
        assertEquals(listOf(null, null, thumbs.frameAt(0), thumbs.frameAt(80_000), null), thumbs.stripAt(39_999))
        assertEquals(listOf(5_000L, 85_000L), frames.times)
        thumbs.pace(true, 2_000)
        assertEquals(listOf(5_000L, 85_000L, 45_000L, 125_000L), frames.times.take(4))
        assertEquals(16, frames.times.size)
        assertEquals(1, frames.opened.size)
        assertEquals(1, frames.closed)
    }

    @Test fun framesASlowSourceFailedAreReadLater() {
        val frames = FakeFrames(failing = true)
        val thumbs = thumbnails(frames)
        thumbs.start(FILM, "link:/d/X/Film.mkv", "https://host/d/X/Film.mkv", 160_000)
        // Five reads fail over some minutes: more than once ended the thumbnails for good.
        var now = 0L
        while (frames.times.size < 5 && now < 600_000) thumbs.pace(true, now).also { now += 500 }
        assertEquals(5, frames.times.size)
        assertTrue("it hammered the source: $now ms", now > 60_000)
        assertEquals("once, not at each try", listOf("ioexception"), told)
        assertNull(thumbs.frameAt(10_000))
        frames.failing = false
        repeat(600) { thumbs.pace(true, now).also { now += 500 } }
        for (at in 0 until 160_000L step 10_000) assertEquals(at / 1000 + 5.0, Color.red(thumbs.frameAt(at)!!.getPixel(8, 8)).toDouble(), 3.0)
        assertEquals(frames.opened.size, frames.closed)
    }

    /** The bytes a thumbnail brings would pass for the film's: a torrent's engine counts them together. */
    @Test fun aJumpLeavesTheFrameBeingReadForLater() {
        val frames = FakeFrames()
        val thumbs = thumbnails(frames)
        frames.onFrame = { if (frames.times.size == 2) thumbs.jumped() }
        thumbs.read("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 160_000)
        assertEquals(listOf(5_000L, 85_000L), frames.times)
        assertEquals(1, frames.closed)
        thumbs.pace(false, 500)
        assertEquals(2, frames.times.size)
        // It did not fail: it is the next one, with no rest.
        thumbs.pace(true, 1_000)
        assertEquals(listOf(5_000L, 85_000L, 85_000L, 45_000L), frames.times.take(4))
        assertEquals(17, frames.times.size)
        assertEquals(2, frames.closed)
        assertEquals(emptyList<String?>(), told)
    }

    @Test fun aJumpEndsAReadTheSourceDoesNotAnswer() {
        MockWebServer().use { server ->
            val stop = RaceCancel()
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    stop.cancel()
                    return MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
                }
            }
            val patient = OkHttpClient.Builder().readTimeout(0, TimeUnit.SECONDS).build()
            val source = RangeSource(server.url("/film.mkv").toString(), patient, stop)
            val read = CompletableFuture.supplyAsync { source.readAt(0, ByteArray(10), 0, 10) }
            assertEquals(-1, read.get(20, TimeUnit.SECONDS))
            assertNull("nothing failed", source.lost)
        }
    }

    @Test fun aFileThatNeverGivesAFrameIsGivenUp() {
        val frames = FakeFrames(failing = true)
        val thumbs = thumbnails(frames)
        thumbs.start(FILM, "link:/d/X/Film.mkv", "https://host/d/X/Film.mkv", 600_000)
        for (now in 0..7_200_000L step 500) thumbs.pace(true, now)
        assertEquals(10, frames.times.size)
        assertEquals(10, frames.closed)
    }

    @Test fun stoppingLeavesTheRestUnread() {
        val frames = FakeFrames()
        val queued = mutableListOf<Runnable>()
        val thumbs = SeekThumbnails(folder.root, frames, { queued += it })
        thumbs.start(FILM, "torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 600_000)
        thumbs.pace(true, 0)
        thumbs.stop()
        queued.forEach { it.run() }
        assertTrue(frames.times.size <= 1)
        assertNull(thumbs.frameAt(10_000))
    }

    @Test fun onlyTheNewestFilesKeepTheirFrames() {
        val thumbs = thumbnails(FakeFrames(), keep = 2)
        for (name in listOf("a", "b", "c")) thumbs.read("link:/$name", "https://host/$name", 20_000)
        assertEquals(2, folder.root.listFiles()!!.count { it.isDirectory })
    }

    /** A film with every frame of its first file read, now playing from another that lasts [durationMs]. */
    private fun changed(frames: FakeFrames, durationMs: Long, title: String = FILM) = thumbnails(frames).also {
        it.read("torrent:aaaa/2", "http://127.0.0.1:4000/aaaa/2", 7_200_000)
        it.stop()
        frames.times.clear()
        frames.green = 200
        it.start(title, "link:/d/X/Film.mkv", "https://host/d/X/Film.mkv", durationMs)
    }

    private fun SeekThumbnails.green(ms: Long) = Color.green(frameAt(ms)!!.getPixel(8, 8))

    /** #3724: the source changed, and the film is not far enough ahead for a frame yet. */
    @Test fun anotherFileOfTheSameCutShowsTheFramesSheAlreadyHad() {
        for (duration in listOf(7_198_000L, 7_200_000L, 7_202_000L)) {
            val frames = FakeFrames()
            val thumbs = changed(frames, duration)
            assertTrue(frames.times.isEmpty())
            for (at in listOf(0L, 1_800_000L, 7_190_000L)) assertNotNull("$duration at $at", thumbs.frameAt(at))
            folder.root.listFiles()!!.forEach { it.deleteRecursively() }
        }
    }

    @Test fun theNewFilesFramesTakeThePlaceOfTheOldOnesAsTheyArrive() {
        val frames = FakeFrames()
        val thumbs = changed(frames, 7_201_000)
        frames.onFrame = { if (frames.times.size == 2) thumbs.pace(false, 1_000) }
        thumbs.pace(true, 0)
        assertEquals(2, frames.times.size)
        // The start and the middle are the new file's; what lies between still comes from the old one.
        assertTrue(thumbs.green(10_000) > 150)
        assertTrue(thumbs.green(frames.times[1]) > 150)
        assertTrue(thumbs.green(1_800_000) < 50)
        assertTrue(thumbs.green(7_190_000) < 50)
        thumbs.pace(true, 2_000)
        for (at in 0..7_200_000L step 300_000) assertTrue("at $at", thumbs.green(at) > 150)
    }

    @Test fun theFramesOutliveASecondChange() {
        val frames = FakeFrames()
        val thumbs = changed(frames, 7_201_000)
        thumbs.start(FILM, "link:/d/Y/Film.mkv", "https://host/d/Y/Film.mkv", 7_200_500)
        assertTrue(thumbs.green(1_800_000) < 50)
    }

    @Test fun aFileOfAnotherDurationShowsNoneOfTheOldFrames() {
        for (duration in listOf(7_197_000L, 7_203_000L)) {
            val thumbs = changed(FakeFrames(), duration)
            assertNull(thumbs.frameAt(1_800_000))
            // And they are gone: the first cut's next file does not bring them back.
            thumbs.start(FILM, "link:/d/Y/Film.mkv", "https://host/d/Y/Film.mkv", 7_200_000)
            assertNull(thumbs.frameAt(1_800_000))
        }
    }

    @Test fun anotherTitleOfTheSameDurationShowsNoneOfTheOldFrames() {
        assertNull(changed(FakeFrames(), 7_200_000, title = "tt9000102").frameAt(1_800_000))
    }

    @Test fun eachFileKeepsOnlyItsOwnFramesOnTheDevice() {
        val frames = FakeFrames()
        changed(frames, 7_201_000).pace(true, 0)
        assertEquals(119, frames.times.size)
        val again = FakeFrames()
        val first = thumbnails(again)
        first.start(FILM, "torrent:aaaa/2", "http://127.0.0.1:5000/aaaa/2", 7_200_000)
        for (at in listOf(0L, 1_800_000L, 7_190_000L)) assertTrue(first.green(at) < 50)
        val second = thumbnails(again)
        second.start(FILM, "link:/d/X/Film.mkv", "https://host/d/X/Film.mkv", 7_201_000)
        for (at in listOf(0L, 1_800_000L, 7_190_000L)) assertTrue(second.green(at) > 150)
    }

    private val film = SeekThumbnailsTest::class.java.classLoader!!.getResourceAsStream("embedded-en.mkv")!!.readBytes()

    /** The film over HTTP by ranges, until it is [gone]. */
    private fun serve(server: MockWebServer, bytes: ByteArray, gone: () -> Boolean = { false }): String {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (gone()) return MockResponse().setResponseCode(502)
                val (start, end) = request.getHeader("Range")!!.removePrefix("bytes=").split("-").map(String::toInt)
                val part = bytes.copyOfRange(start, minOf(end + 1, bytes.size))
                return MockResponse().setResponseCode(206).setBody(Buffer().write(part))
                    .setHeader("Content-Range", "bytes $start-${start + part.size - 1}/${bytes.size}")
            }
        }
        return server.url("/film.mkv").toString()
    }

    /** A film whose key frame at 10 s is far past the first bytes read. */
    private fun longFilm(width: Int? = null, height: Int = 0): ByteArray {
        val file = File(folder.root, "long.mp4")
        val short = File(folder.root, "short.mkv").apply { writeBytes(film) }
        val extractor = MediaExtractorCompat(DefaultExtractorsFactory(), FileDataSource.Factory())
        extractor.setDataSource(Uri.fromFile(short), 0)
        val video = MediaFormatUtil.createFormatFromMediaFormat(extractor.getTrackFormat(0)).let {
            if (width == null) it else it.buildUpon().setWidth(width).setHeight(height).build()
        }
        extractor.release()
        Mp4Muxer.Builder(FileOutputStream(file)).build().use { muxer ->
            val track = muxer.addTrack(video)
            for (second in listOf(0L, 10L)) {
                val sample = byteArrayOf(0, 0, 0, 1, 0x65) + ByteArray(400_000) { 1 }
                muxer.writeSampleData(track, ByteBuffer.wrap(sample), BufferInfo(second * 1_000_000, sample.size, C.BUFFER_FLAG_KEY_FRAME))
            }
        }
        return file.readBytes()
    }

    /** What the device is given to decode: the samples of the file's only track. */
    private fun samples(file: File): List<Pair<Int, ByteArray>> {
        val extractor = MediaExtractorCompat(DefaultExtractorsFactory(), FileDataSource.Factory())
        try {
            extractor.setDataSource(Uri.fromFile(file), 0)
            assertEquals(1, extractor.trackCount)
            assertEquals("video/avc", extractor.getTrackFormat(0).getString(MediaFormat.KEY_MIME))
            extractor.selectTrack(0)
            return buildList {
                while (extractor.sampleTime >= 0) {
                    val bytes = ByteBuffer.allocate(extractor.sampleSize.toInt())
                    extractor.readSampleData(bytes, 0)
                    add(extractor.sampleFlags to bytes.array())
                    extractor.advance()
                }
            }
        } finally {
            extractor.release()
        }
    }

    /** #3410: the device decodes a whole local file with one key frame, never the film's own source. */
    @Test fun theDeviceIsGivenOneKeyFrameInAFileOfItsOwn() {
        val given = mutableListOf<File>()
        val decoded = mutableListOf<List<Pair<Int, ByteArray>>>()
        val readers = KeyFrameReaders { file, width ->
            given += file
            decoded += samples(file)
            Bitmap.createBitmap(width, 180, Bitmap.Config.ARGB_8888)
        }
        val download = File(folder.root, "50% #1.mkv").apply { writeBytes(film) }
        MockWebServer().use { server ->
            // Android local paths start with '/' and keep literal '%' and '#' even on a Windows test host.
            for (source in listOf(download.toURI().path, serve(server, film))) {
                readers.open(source, RaceCancel()).use { assertEquals(320, it.frame(0, 320)!!.width) }
            }
        }
        for (file in decoded) {
            assertEquals(1, file.size)
            assertEquals(MediaExtractor.SAMPLE_FLAG_SYNC, file[0].first and MediaExtractor.SAMPLE_FLAG_SYNC)
        }
        assertArrayEquals(decoded[0][0].second, decoded[1][0].second)
        assertTrue(given.none { it.exists() })
    }

    /** #3719: a TV that plays a 4K film refuses a second decoder of a file that says it is above 1080p. */
    @Test fun aFrameTheDeviceRefusesIsSaidToBeSmaller() {
        fun size(file: File): Pair<Int, Int> {
            val extractor = MediaExtractorCompat(DefaultExtractorsFactory(), FileDataSource.Factory())
            try {
                extractor.setDataSource(Uri.fromFile(file), 0)
                val format = extractor.getTrackFormat(0)
                return format.getInteger(MediaFormat.KEY_WIDTH) to format.getInteger(MediaFormat.KEY_HEIGHT)
            } finally {
                extractor.release()
            }
        }
        val asked = mutableListOf<Pair<Int, Int>>()
        val frames = mutableListOf<ByteArray>()
        val readers = KeyFrameReaders { file, width ->
            val size = size(file)
            asked += size
            frames += samples(file)[0].second
            if (size.first > 1920) null else Bitmap.createBitmap(width, 180, Bitmap.Config.ARGB_8888)
        }
        val film = File(folder.root, "4k.mp4").apply { writeBytes(longFilm(3840, 1608)) }
        readers.open(film.toURI().path, RaceCancel()).use { reader ->
            assertNotNull(reader.frame(0, 320))
            // The next one does not ask for what was refused.
            assertNotNull(reader.frame(10_000, 320))
        }
        assertEquals(listOf(3840 to 1608, 1920 to 804, 1920 to 804), asked)
        assertArrayEquals(frames[0], frames[1])
    }

    /** #3410: the end of the reading ends the work too, whether the player closed or the source was lost. */
    @Test fun aSourceThatGoesAwayGivesTheDeviceNothing() {
        for (closed in listOf(true, false)) MockWebServer().use { server ->
            var over = false
            val readers = KeyFrameReaders { _, _ -> throw AssertionError("nothing to decode") }
            val url = serve(server, longFilm()) { over && !closed }
            val stop = RaceCancel()
            readers.open(url, stop).use { reader ->
                over = true
                if (closed) stop.cancel()
                val before = server.requestCount
                repeat(3) {
                    if (closed) assertNull(reader.frame(10_000, 320))
                    else assertEquals(502, assertThrows(NoRange::class.java) { reader.frame(10_000, 320) }.status())
                }
                assertTrue(server.requestCount <= before + 1)
            }
            assertThrows(IOException::class.java) { readers.open(url, stop) }
        }
    }

    /** #2709: Android killed the app in the background, its retriever still waiting for bytes nobody would send. */
    @Test fun onceStoppedOrOutOfReachTheFileEnds() {
        val film = ByteArray(300_000) { (it % 251).toByte() }
        var gone = false
        MockWebServer().use { server ->
            val url = serve(server, film) { gone }
            val stop = RaceCancel()
            fun RangeSource.read(at: Int, size: Int = 1_000) = ByteArray(size).let { it.copyOf(maxOf(0, readAt(at.toLong(), it, 0, size))) }
            val source = RangeSource(url, OkHttpClient(), stop)
            assertEquals(300_000L, source.size)
            assertArrayEquals(film.copyOfRange(5, 1_005), source.read(5))
            assertArrayEquals(film.copyOfRange(299_900, 300_000), source.read(299_900))
            assertEquals(-1, source.readAt(300_000, ByteArray(10), 0, 10))
            // The first and the last block, each once.
            assertEquals(2, server.requestCount)
            stop.cancel()
            assertEquals(-1, source.readAt(5, ByteArray(10), 0, 10))
            assertEquals(-1, source.readAt(140_000, ByteArray(10), 0, 10))
            assertEquals(2, server.requestCount)

            val lost = RangeSource(url, OkHttpClient(), RaceCancel())
            lost.read(0)
            gone = true
            repeat(3) { assertEquals(-1, lost.readAt(140_000, ByteArray(10), 0, 10)) }
            assertEquals(4, server.requestCount)
        }
    }

    /** #3725: Real-Debrid's host promises the whole range past the end of the file, where a film's index is, and closes each time. */
    @Test fun theEndOfAFileIsReadFromAHostThatPromisesMore() {
        val film = ByteArray(300_000) { (it % 251).toByte() }
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val (start, end) = request.getHeader("Range")!!.removePrefix("bytes=").split("-").map(String::toInt)
                    return MockResponse().setResponseCode(206).setSocketPolicy(SocketPolicy.DISCONNECT_AT_END)
                        .setBody(Buffer().write(film.copyOfRange(start, minOf(end + 1, film.size))))
                        .setHeader("Content-Length", end + 1 - start).setHeader("Content-Range", "bytes $start-$end/${film.size}")
                }
            }
            val source = RangeSource(server.url("/film.mkv").toString(), OkHttpClient(), RaceCancel())
            assertEquals(300_000L, source.size)
            val end = ByteArray(1_000)
            assertEquals(100, source.readAt(299_900, end, 0, 1_000))
            assertArrayEquals(film.copyOfRange(299_900, 300_000), end.copyOf(100))
            assertNull(source.lost)
        }
    }

    /** #3725: a 4K key frame has megabytes, and each request costs that host a second or more. */
    @Test fun aReadingThatGoesOnAsksForMoreAtOnce() {
        val film = ByteArray(3_000_000) { (it % 251).toByte() }
        MockWebServer().use { server ->
            val source = RangeSource(serve(server, film), OkHttpClient(), RaceCancel())
            source.size
            val frame = ByteArray(2_000_000)
            var read = 0
            while (read < frame.size) read += source.readAt(500_000L + read, frame, read, frame.size - read)
            assertArrayEquals(film.copyOfRange(500_000, 2_500_000), frame)
            assertTrue("${server.requestCount} requests", server.requestCount <= 4)
        }
    }

    /** #3725: the link leads to the same place each time; once that place refuses, the link leads to another. */
    @Test fun aLinkIsFollowedOnceUntilThePlaceItLedToRefuses() {
        val film = ByteArray(3_000_000) { (it % 251).toByte() }
        MockWebServer().use { link -> MockWebServer().use { host ->
            var gone = false
            val place = serve(host, film) { gone.also { gone = false } }
            link.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest) = MockResponse().setResponseCode(302).setHeader("Location", place)
            }
            val source = RangeSource(link.url("/d/film").toString(), OkHttpClient(), RaceCancel())
            fun byteAt(at: Int) = ByteArray(1).also { assertEquals(1, source.readAt(at.toLong(), it, 0, 1)) }[0]
            for (at in listOf(0, 1_000_000, 2_000_000)) assertEquals(film[at], byteAt(at))
            assertEquals(1, link.requestCount)
            gone = true
            assertEquals(film[2_900_000], byteAt(2_900_000))
            assertEquals(2, link.requestCount)
            assertNull(source.lost)
        } }
    }

    @Test fun aReplayIsReadFromTheEngineOnceItOpened() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(206).setBody("film").setHeader("Content-Range", "bytes 0-3/4"))
            EngineAddress("a".repeat(40), 2).use { address ->
                address.give(server.url("/film").toString())
                assertEquals(4L, RangeSource(address.url, OkHttpClient(), RaceCancel()).size)
            }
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

private const val FILM = "tt9000101"
