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
    private var sample = "abcdefgh"

    @Before fun serve() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (expired) return MockResponse().setResponseCode(403)
                val media = if (version == 1) sample else sample.uppercase()
                val response = MockResponse().setHeader("ETag", if (weak) "W/\"weak\"" else "\"v$version\"")
                if (request.path?.startsWith("/film.mp4") == false) response.removeHeader("ETag")
                if (request.method == "HEAD") return response.setHeader("Content-Length", media.length)
                val range = request.getHeader("Range")!!
                reads.add(range)
                val (start, end) = range.removePrefix("bytes=").split("-").map(String::toInt)
                return response.setResponseCode(206).setHeader("Content-Range", "bytes $start-$end/${media.length}")
                    .setBody(media.substring(start, end + 1))
            }
        }
    }

    @After fun close() {
        server.shutdown()
        VideoCache.clear(app)
    }

    private fun read(size: Long = 4, scope: String = "viewer/film", budget: Long = 1024,
                     torrent: String? = null, engine: MockWebServer = server): String {
        val url = if (torrent != null) "http://127.0.0.1:${engine.port}/$torrent"
            else server.url("/film.mp4?sig=${server.requestCount}").toString()
        val source = VideoCache.phone(app, url, scope, budget, torrent = torrent != null).createDataSource()
        try {
            source.open(DataSpec(Uri.parse(url), 0, size))
            return String(DataSourceUtil.readToEnd(source))
        } finally {
            source.close()
        }
    }

    private val file = "a".repeat(40) + "/2"

    @Test fun subtitleHashAndPlaybackShareRangesAcrossRestarts() {
        sample = "a".repeat(65536) + "b".repeat(65536) + "c".repeat(65536)
        val budget = 1024L * 1024
        for (torrent in listOf(false, true)) {
            fun hash(): Pair<String, Long> {
                val url = if (torrent) "http://127.0.0.1:${server.port}/$file"
                    else server.url("/film.mp4?sig=${server.requestCount}").toString()
                val video = VideoCache.phone(app, url, "viewer/film", budget, torrent = torrent)
                return fileHash(okhttp3.OkHttpClient(), url, video)
            }
            reads.clear()
            val expected = "98989898989b8000" to 196608L
            assertEquals(expected, hash())
            VideoCache.release()
            assertEquals(expected, hash())
            assertEquals(listOf("bytes=0-65535", "bytes=131072-196607"), reads)
            assertEquals(sample, read(196608, budget = budget, torrent = if (torrent) file else null))
            assertEquals(listOf("bytes=0-65535", "bytes=131072-196607", "bytes=65536-131071"), reads)
        }
    }

    @Test fun torrentReopensOnANewPortAndFetchesOnlyTheMissingTail() {
        assertEquals("abcd", read(torrent = file))
        VideoCache.release()
        MockWebServer().use { restarted ->
            restarted.dispatcher = server.dispatcher
            assertEquals("abcd", read(torrent = file, engine = restarted))
            assertEquals(0, restarted.requestCount)
            assertEquals("abcdefgh", read(8, torrent = file, engine = restarted))
            assertEquals(listOf("bytes=0-3", "bytes=4-7"), reads)
        }
    }

    @Test fun whatTheDeviceKeptPlaysBeforeTheEngineIsUpAndTheRestWaitsForIt() {
        assertEquals("abcd", read(torrent = file))
        val key = VideoCache.phone(app, "http://127.0.0.1:${server.port}/$file", "viewer/film", 1024, torrent = true).key
        VideoCache.release()
        EngineAddress("a".repeat(40), 2).use { address ->
            fun part(start: Long, size: Long): String {
                val source = VideoCache.phone(app, address.url, "", 1024, torrent = true, keptUnder = key).createDataSource()
                source.open(DataSpec(Uri.parse(address.url), start, size))
                return try { String(DataSourceUtil.readToEnd(source)) } finally { source.close() }
            }
            assertEquals("abcd", part(0, 4))
            assertEquals(1, reads.size)
            val rest = java.util.concurrent.CompletableFuture.supplyAsync { part(0, 8) }
            address.give("http://127.0.0.1:${server.port}/$file")
            assertEquals("abcdefgh", rest.get(5, java.util.concurrent.TimeUnit.SECONDS))
            assertEquals(listOf("bytes=0-3", "bytes=4-7"), reads)
        }
        // The real address reads the same bytes.
        assertEquals("abcdefgh", read(8, torrent = file))
        assertEquals(2, reads.size)
    }

    @Test fun aLongPlayPushesOutItsOwnMiddleBeforeTheStart() {
        val url = "http://127.0.0.1:${server.port}/$file"
        val tail = 5 * 1024 * 1024
        sample = "abcd" + "m".repeat(tail)
        fun part(start: Long, size: Long) {
            val source = VideoCache.phone(app, url, "viewer/film", 8, torrent = true).createDataSource()
            source.open(DataSpec(Uri.parse(url), start, size))
            DataSourceUtil.readToEnd(source)
            source.close()
        }
        part(0, 4)
        for (start in listOf(100L, 200L, 300L)) part(start, 4)
        reads.clear()
        part(300, 4)
        part(0, 4)
        assertEquals(emptyList<String>(), reads)
        part(100, 4)
        assertEquals(listOf("bytes=100-103"), reads)
    }

    @Test fun theFilmOnScreenKeepsReadingWhenTheDeviceHasLessRoom() {
        val url = "http://127.0.0.1:${server.port}/$file"
        val film = VideoCache.phone(app, url, "viewer/film", 1024, torrent = true)
        fun part(start: Long): String {
            val source = film.createDataSource()
            source.open(DataSpec(Uri.parse(url), start, 4))
            return try { String(DataSourceUtil.readToEnd(source)) } finally { source.close() }
        }
        assertEquals("abcd", part(0))
        // Another source opens after the film took some of the free space.
        assertEquals("abcd", read(scope = "viewer/other", budget = 512, torrent = "b".repeat(40) + "/2"))
        assertEquals("efgh", part(4))
        reads.clear()
        assertEquals("abcd", part(0))
        assertEquals(emptyList<String>(), reads)
    }

    @Test fun lessRoomDropsWhatWasReadLongestAgo() {
        assertEquals("abcd", read(scope = "viewer/old", torrent = file))
        assertEquals("abcd", read(scope = "viewer/new", torrent = file, budget = 4))
        reads.clear()
        assertEquals("abcd", read(scope = "viewer/new", torrent = file, budget = 4))
        assertEquals(emptyList<String>(), reads)
        assertEquals("abcd", read(scope = "viewer/old", torrent = file, budget = 4))
        assertEquals(1, reads.size)
    }

    @Test fun smallReadsComeFromMemoryAndNothingIsLostBetweenThemAndLargeOnes() {
        sample = (0 until 20_000).joinToString("") { ('a' + it % 23).toString() }
        var disk = 0
        val under = androidx.media3.datasource.DefaultHttpDataSource.Factory()
        val source = BufferedReads {
            val http = under.createDataSource()
            object : androidx.media3.datasource.DataSource by http {
                override fun read(buffer: ByteArray, offset: Int, length: Int) = http.read(buffer, offset, length).also { disk++ }
            }
        }.createDataSource()
        source.open(DataSpec(Uri.parse(server.url("/film.mp4").toString()), 0, 20_000))
        val got = StringBuilder()
        val part = ByteArray(5_000)
        while (true) {
            val n = source.read(part, 0, if (got.length < 6_000) 2 else part.size)
            if (n < 0) break
            got.append(String(part, 0, n))
        }
        source.close()
        assertEquals(sample, got.toString())
        assertTrue("$disk reads", disk < 100)
    }

    @Test fun aFinishedTitleIsForgottenAndAWeekOldOneToo() {
        var now = System.currentTimeMillis()
        val plays = LastPlays(LastPlays.folder(app.cacheDir)) { now }
        plays.save("one", org.json.JSONObject().put("fileId", "f"))
        assertNull(plays.of("one"))
        plays.moved("one", 5000, 4000, 250)
        val kept = plays.of("one")!!
        assertEquals("5000 4000 250", "${kept.position} ${kept.synced} ${kept.delay}")
        now += 8 * 24 * 3_600_000L
        assertNull(plays.of("one"))
        plays.save("one", org.json.JSONObject())
        plays.forget("one")
        plays.moved("one", 9000, 9000, null)
        assertNull(plays.of("one"))
    }

    @Test fun torrentFilesAndViewersDoNotShareBytes() {
        read(torrent = file)
        version++
        assertEquals("ABCD", read(torrent = file, scope = "another/film"))
        assertEquals("ABCD", read(torrent = file, scope = "viewer/episode"))
        assertEquals("ABCD", read(torrent = "a".repeat(40) + "/3"))
        assertEquals("ABCD", read(torrent = "b".repeat(40) + "/2"))
        assertEquals(5, reads.size)
    }

    @Test fun damagedTorrentBytesAreReplacedAfterRestart() {
        read(torrent = file)
        VideoCache.release()
        File(app.cacheDir, "video").walk().single { it.extension == "exo" }.writeText("oops")
        assertEquals("abcd", read(torrent = file))
        assertEquals("abcd", read(torrent = file))
        assertEquals(2, reads.size)
    }

    @Test fun aNewCorruptPieceDropsWhatWasKeptOfItsFileAlone() {
        val other = "a".repeat(40) + "/3"
        fun told(bad: Int) = VideoCache.checked("http://127.0.0.1:${server.port}/$file", bad)
        read(torrent = file)
        read(torrent = other)
        told(0)
        read(torrent = file)
        assertEquals(2, reads.size)
        told(1)
        read(torrent = file)
        read(torrent = other)
        assertEquals(3, reads.size)
        // The same count again is the same piece.
        told(1)
        read(torrent = file)
        assertEquals(3, reads.size)
        told(2)
        read(torrent = file)
        assertEquals(4, reads.size)
    }

    @Test fun directAndTorrentRangesCompeteForSpaceAndClearTogetherWithoutRemovingDownloads() {
        val downloads = DownloadStore(app)
        val film = Download("bruno", "Bruno", "tt9000102", "Sal e Ferrugem", 720)
        downloads.Pending(film) { true }.use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        fun direct() = read(budget = 8)
        fun torrent() = read(budget = 8, torrent = file)
        direct()
        torrent()
        read(budget = 8, scope = "another/film")
        torrent()
        assertEquals(3, reads.size)
        direct()
        assertEquals(4, reads.size)
        VideoCache.configure(app, org.json.JSONObject().put("clear", true))
        direct()
        torrent()
        assertEquals(6, reads.size)
        assertEquals("clip", DownloadStore(app).file(film.person, film.id)!!.readText())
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
