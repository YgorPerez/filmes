package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DataSourceUtil
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ReplayTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val server = MockWebServer()
    private val reads = mutableListOf<String>()
    private var version = 1
    private var expired = false
    private var weak = false

    @Before fun serve() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (expired) return MockResponse().setResponseCode(403)
                val media = if (version == 1) "abcdefgh" else "ABCDEFGH"
                val response = MockResponse().setHeader("ETag", if (weak) "W/\"weak\"" else "\"v$version\"")
                if (request.method == "HEAD") return response.setHeader("Content-Length", 8)
                val range = request.getHeader("Range")!!
                reads.add(range)
                val (start, end) = range.removePrefix("bytes=").split("-").map(String::toInt)
                return response.setResponseCode(206).setHeader("Content-Range", "bytes $start-$end/8")
                    .setBody(media.substring(start, end + 1))
            }
        }
    }

    @After fun close() {
        server.shutdown()
        VideoCache.clear(app)
    }

    private fun read(size: Long = 4, scope: String = "viewer/film", budget: Long = 1024): String {
        val url = server.url("/film.mp4?sig=${server.requestCount}").toString()
        val source = VideoCache.direct(app, url, scope, budget).createDataSource()
        try {
            source.open(DataSpec(Uri.parse(url), 0, size))
            return String(DataSourceUtil.readToEnd(source))
        } finally {
            source.close()
        }
    }

    @Test fun renewedLinkReadsOnlyMissingBytesAfterRestart() {
        assertEquals("abcd", read())
        assertEquals("abcd", read())
        VideoCache.release()
        assertEquals("abcdefgh", read(8))
        assertEquals(listOf("bytes=0-3", "bytes=4-7"), reads)
    }

    @Test fun accountEpisodeRenditionAndExpiryCannotExposeOldBytes() {
        read()
        read(scope = "another/film")
        read(scope = "viewer/episode")
        version++
        assertEquals("ABCD", read())
        assertEquals(4, reads.size)
        expired = true
        assertThrows(IOException::class.java) { read() }
    }

    @Test fun weakValidatorsCannotAuthorizeRangeReuse() {
        weak = true
        assertEquals("abcd", read())
        assertEquals("abcd", read())
        assertEquals(2, reads.size)
    }

    @Test fun aPhoneUpgradingFromFourGigabytesIsCappedAtOne() {
        app.getSharedPreferences("video-cache", 0).edit().putInt("limit", 4096).apply()
        assertEquals(1024, VideoCache.configure(app, org.json.JSONObject()).getInt("limit"))
        assertThrows(IllegalArgumentException::class.java) {
            VideoCache.configure(app, org.json.JSONObject().put("limit", 2048))
        }
    }

    @Test fun damagedSpanIsFetchedAgain() {
        read()
        VideoCache.release()
        File(app.cacheDir, "video").walk().single { it.extension == "exo" }.writeText("oops")
        assertEquals("abcd", read())
        assertEquals(2, reads.size)
    }

    @Test fun oldestRangesGoFirstAndClearingRemovesTheRest() {
        fun play(id: String) = read(scope = id, budget = 8)
        play("one")
        play("two")
        play("three")
        play("two")
        assertEquals(3, reads.size)
        play("one")
        assertEquals(4, reads.size)
        VideoCache.configure(app, org.json.JSONObject().put("clear", true))
        play("one")
        assertEquals(5, reads.size)
    }
}
