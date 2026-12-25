package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.DataSourceUtil
import androidx.media3.datasource.DataSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** What opens a Real-Debrid file (#3235), against a host that answers ranges as it does. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class OpeningBytesTest {
    private val app = RuntimeEnvironment.getApplication()
    private val film = ByteArray(5 * MB) { ((it * 7 + (it shr 9)) and 255).toByte() }
    private val asked = java.util.Collections.synchronizedList(mutableListOf<String>())
    private var tag: String? = "\"film\""
    /** Asked for ahead of an answer: the next one only comes once these did. */
    private var together = CountDownLatch(0)
    private var refuses: (String) -> Boolean = { false }
    private val host = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val range = request.getHeader("Range")
                asked += request.method + " " + range
                together.countDown()
                if (!together.await(5, TimeUnit.SECONDS)) return MockResponse().setResponseCode(503)
                val head = MockResponse().apply { tag?.let { setHeader("ETag", it) } }
                if (range == null) return head.setHeader("Content-Length", film.size)
                if (refuses(range)) return MockResponse().setResponseCode(503)
                val (a, b) = Regex("bytes=(\\d*)-(\\d*)").matchEntire(range)!!.destructured
                val from = if (a.isEmpty()) film.size - b.toInt() else a.toInt()
                val to = if (a.isEmpty() || b.isEmpty()) film.size - 1 else minOf(b.toInt(), film.size - 1)
                return head.setResponseCode(206).setHeader("Content-Range", "bytes $from-$to/${film.size}")
                    .setBody(okio.Buffer().write(film, from, to - from + 1))
            }
        }
        start()
    }
    private val link get() = host.url("/d/FILE/film.mkv").toString()

    @After fun close() {
        host.shutdown()
        VideoCache.clear(app)
    }

    private fun phone(budget: Long = 64L * MB) =
        VideoCache.phone(app, link, "viewer/film", budget, opening = OpeningBytes(OkHttpClient(), link))
    private fun tv() = VideoCache.opened(app, link, link, OpeningBytes(OkHttpClient(), link))

    private fun part(video: VideoCache.Phone, from: Int, size: Int): ByteArray {
        val source = video.createDataSource()
        source.open(DataSpec(Uri.parse(link), from.toLong(), size.toLong()))
        return try { DataSourceUtil.readToEnd(source) } finally { source.close() }
    }

    private fun assertBytes(from: Int, size: Int, read: ByteArray) =
        assertArrayEquals(film.copyOfRange(from, from + size), read)

    @Test fun bothEndsAreAskedForAtOnceAndTheHashAndThePlayerReadThemFromMemory() {
        for (video in listOf(::phone, ::tv)) {
            asked.clear()
            // Neither end is answered before the other was asked for.
            together = CountDownLatch(2)
            val opened = if (video == ::phone) phone() else tv()

            assertEquals(film.size.toLong(), fileHash(OkHttpClient(), link, opened).second)
            assertBytes(0, MB, part(opened, 0, MB))
            // The index near the end, then the start again.
            assertBytes(film.size - MB, MB, part(opened, film.size - MB, MB))
            assertBytes(0, 1000, part(opened, 0, 1000))

            assertEquals(setOf("GET bytes=0-${2 * MB - 1}", "GET bytes=-65536",
                "GET bytes=${4 * MB}-${film.size - 65536 - 1}"), asked.toSet())
            assertEquals(3, asked.size)
        }
    }

    @Test fun theMiddleComesFromTheLinkAndAReadGoesPastTheStartIntoIt() {
        val video = tv()
        assertBytes(3 * MB, 1000, part(video, 3 * MB, 1000))
        assertTrue("GET bytes=${3 * MB}-${3 * MB + 999}" in asked)
        assertBytes(0, 4 * MB, part(video, 0, 4 * MB))
        assertTrue("GET bytes=${2 * MB}-${4 * MB - 1}" in asked)
    }

    @Test fun anEndThatDoesNotComeIsReadAsBefore() {
        refuses = { it == "bytes=-65536" || it == "bytes=0-${2 * MB - 1}" }
        val video = phone()
        assertBytes(0, 1000, part(video, 0, 1000))
        assertBytes(film.size - 1000, 1000, part(video, film.size - 1000, 1000))
        assertEquals(1, asked.count { it.startsWith("HEAD") })
    }

    @Test fun aLinkWithoutAStrongTagIsPlayedAndNotKept() {
        tag = null
        val video = phone()
        assertBytes(0, 1000, part(video, 0, 1000))
        assertEquals("none", video.did)
        assertEquals(film.size.toLong(), video.length())
    }

    @Test fun aReadThatIsGivenUpDoesNotWaitForTheHost() {
        together = CountDownLatch(100)
        val video = tv()
        var thrown: Throwable? = null
        val reader = Thread { thrown = runCatching { part(video, 0, 1000) }.exceptionOrNull() }.apply { start() }
        reader.interrupt()
        reader.join(4000)
        assertFalse(reader.isAlive)
        assertTrue(thrown is java.io.InterruptedIOException)
        repeat(100) { together.countDown() }
    }

    private companion object { const val MB = 1024 * 1024 }
}
