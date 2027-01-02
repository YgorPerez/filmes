package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSourceUtil
import androidx.media3.datasource.DataSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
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
    private val paths = java.util.Collections.synchronizedList(mutableListOf<String>())
    private var tag: String? = "\"film\""
    /** Asked for ahead of an answer: the next one only comes once these did. */
    private var together = CountDownLatch(0)
    private var answer: (Int) -> MockResponse? = { null }
    private var refuses: (String) -> Boolean = { false }
    /** As Real-Debrid answers (#3626): from where the range starts to the end of the file, and the end of a range is not read. */
    private var goesOn = false
    /** The address the link led to answers no more. */
    @Volatile private var gone = false
    /** How many requests the connection of the last one had served. */
    @Volatile private var connection = 0
    private val host = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val range = request.getHeader("Range")
                asked += request.method + " " + range
                paths += request.path.orEmpty()
                if (request.path.orEmpty().startsWith("/moved"))
                    return MockResponse().setResponseCode(302).setHeader("Location", if (gone) "/d/NEWER/film.mkv" else "/d/FILE/film.mkv")
                if (gone && request.path == "/d/FILE/film.mkv") return MockResponse().setResponseCode(404)
                connection = request.sequenceNumber
                together.countDown()
                if (!together.await(5, TimeUnit.SECONDS)) return MockResponse().setResponseCode(503)
                val head = MockResponse().apply { tag?.let { setHeader("ETag", it) } }
                if (range == null) return head.setHeader("Content-Length", film.size)
                if (refuses(range)) return MockResponse().setResponseCode(503)
                val (a, b) = Regex("bytes=(\\d*)-(\\d*)").matchEntire(range)!!.destructured
                val from = if (a.isEmpty()) (if (goesOn) 0 else film.size - b.toInt()) else a.toInt()
                answer(from)?.let { return it }
                if (from >= film.size) return MockResponse().setResponseCode(416).setHeader("Content-Range", "bytes */${film.size}")
                val to = if (goesOn || a.isEmpty() || b.isEmpty()) film.size - 1 else minOf(b.toInt(), film.size - 1)
                return head.setResponseCode(206).setHeader("Content-Range", "bytes $from-$to/${film.size}")
                    .setBody(okio.Buffer().write(film, from, to - from + 1))
                    // What nobody asked for comes late.
                    .apply { if (goesOn) throttleBody(2L * MB, 3, TimeUnit.SECONDS) }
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
        return try {
            source.open(DataSpec(Uri.parse(link), from.toLong(), size.toLong()))
            DataSourceUtil.readToEnd(source)
        } finally { source.close() }
    }

    private fun assertBytes(from: Int, size: Int, read: ByteArray) =
        assertArrayEquals(film.copyOfRange(from, from + size), read)

    @Test fun aFailedLengthWriteReportsOnceAndLeavesTheLinkReadable() {
        VideoCache.keeps(app, "missing")
        androidx.media3.database.StandaloneDatabaseProvider(app).use { provider ->
            val db = provider.writableDatabase
            val table = db.rawQuery("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%CacheIndex%'", null).use {
                assertTrue(it.moveToFirst())
                it.getString(0)
            }
            db.execSQL("CREATE TRIGGER reject_length BEFORE INSERT ON $table BEGIN SELECT RAISE(ABORT, 'private link'); END")
            val trace = PlaybackTrace()
            val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, fileId = "file",
                opening = OpeningBytes(OkHttpClient(), link), trace = trace)
            assertEquals(film.size.toLong(), video.length())
            assertBytes(0, 1000, part(video, 0, 1000))
            assertBytes(3 * MB, 1000, part(video, 3 * MB, 1000))
            assertEquals("none", video.did)
            val steps = trace.steps()
            assertEquals(1, steps.length())
            val step = steps.getJSONObject(0)
            assertEquals("cache_metadata", step.getString("step"))
            assertEquals("cache_exception", step.getString("reason"))
            assertEquals(setOf("step", "reason", "ago"), step.keys().asSequence().toSet())
        }
    }

    @Test fun aDisabledCacheLeavesNoFailureStep() {
        val trace = PlaybackTrace()
        val video = VideoCache.phone(app, link, "viewer/film", 0, fileId = "file",
            opening = OpeningBytes(OkHttpClient(), link), trace = trace)
        assertBytes(0, 1000, part(video, 0, 1000))
        assertEquals("none", video.did)
        assertEquals(0, trace.steps().length())
    }

    @Test fun aReadThroughTheCachedTailEndsWithoutReopeningTheLink() {
        tag = null
        val trace = PlaybackTrace()
        val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, fileId = "file",
            opening = OpeningBytes(OkHttpClient(), link), trace = trace)
        val source = video.createDataSource()
        try {
            val last = film.size - 1000
            assertBytes(last, 1000, part(video, last, 1000))
            assertEquals(1000L, source.open(DataSpec(Uri.parse(link), last.toLong(), C.LENGTH_UNSET.toLong())))
            assertBytes(last, 1000, DataSourceUtil.readToEnd(source))
            assertEquals(C.RESULT_END_OF_INPUT, source.read(ByteArray(1), 0, 1))
        } finally { source.close() }
        assertEquals(0, trace.steps().length())
        assertFalse("GET bytes=${film.size}-" in asked)
    }

    @Test fun onlyTheKnownEndOfANamedFileIsEndOfInput() {
        val middle = 3 * MB
        answer = { from ->
            when (from) {
                middle -> MockResponse().setResponseCode(416)
                middle + 1 -> MockResponse().setResponseCode(416).setHeader("Content-Range", "bytes */bad")
                middle + 2 -> MockResponse().setResponseCode(200)
                else -> null
            }
        }
        val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, fileId = "file",
            opening = OpeningBytes(OkHttpClient(), link))
        val source = video.createDataSource()
        try {
            assertEquals(0L, source.open(DataSpec(Uri.parse(link), film.size.toLong(), C.LENGTH_UNSET.toLong())))
            assertEquals(C.RESULT_END_OF_INPUT, source.read(ByteArray(1), 0, 1))
        } finally { source.close() }
        assertThrows(java.io.IOException::class.java) { part(video, film.size + 1, 1) }
        for (from in middle..middle + 2) {
            val error = assertThrows(androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException::class.java) {
                part(video, from, 1)
            }
            assertEquals(416, error.responseCode)
        }
    }

    @Test fun bothEndsAreAskedForOnceAndTheHashAndThePlayerReadThemFromMemory() {
        for (video in listOf(::phone, ::tv)) {
            asked.clear()
            val opened = if (video == ::phone) phone() else tv()

            assertEquals(film.size.toLong(), fileHash(OkHttpClient(), link, opened).second)
            assertBytes(0, MB, part(opened, 0, MB))
            // The index near the end, then the start again.
            assertBytes(film.size - MB, MB, part(opened, film.size - MB, MB))
            assertBytes(0, 1000, part(opened, 0, 1000))

            assertEquals(setOf("GET bytes=0-${2 * MB - 1}", "GET bytes=${film.size - 65536}-${film.size - 1}",
                "GET bytes=${4 * MB}-${film.size - 65536 - 1}"), asked.toSet())
            assertEquals(3, asked.size)
        }
    }

    @Test(timeout = 20_000) fun aHostThatGoesOnPastTheRangeGivesBothEndsAllTheSame() {
        goesOn = true
        tag = null
        val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, opening = OpeningBytes(OkHttpClient(), link), fileId = "file")
        val (hash, size) = fileHash(OkHttpClient(), link, video)
        assertEquals(film.size.toLong(), size)
        assertBytes(0, MB, part(video, 0, MB))
        assertBytes(film.size - MB, MB, part(video, film.size - MB, MB))
        assertEquals(3, asked.size)
        // Kept for the next play.
        assertEquals("answered", video.did)
        assertTrue(VideoCache.keeps(app, video.key!!))

        // Read from the link alone, it is the same file.
        assertEquals(hash to size, fileHash(OkHttpClient(), link))
    }

    /** #3640: Real-Debrid gives the size with the link. */
    @Test fun withTheSizeKnownBothEndsAreAskedForBeforeAnyAnswer() {
        together = CountDownLatch(3)
        val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, fileId = "file",
            opening = OpeningBytes(OkHttpClient(), link, film.size.toLong()))
        assertEquals(film.size.toLong(), fileHash(OkHttpClient(), link, video).second)
        assertBytes(film.size - MB, MB, part(video, film.size - MB, MB))
        assertEquals(3, asked.size)
    }

    /** #5304: asked for beside a slow film, they wait while it has little left. */
    @Test fun theFilmReadsBeforeTheFirstBytesOfAnother() {
        val waits = java.util.concurrent.atomic.AtomicBoolean(true)
        val opening = OpeningBytes(OkHttpClient(), link, film.size.toLong(), waits = waits::get)
        // The host answered, and nothing of it is taken.
        assertNotNull(opening.file())
        Thread.sleep(300)
        assertEquals(0, opening.came)
        waits.set(false)
        val video = VideoCache.opened(app, link, link, opening)
        assertBytes(0, 1000, part(video, 0, 1000))
        assertTrue(opening.came > 0)
    }

    @Test fun aFileThatIsLetGoAsksForNothingMore() {
        MockWebServer().use { silent ->
            silent.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest) =
                    MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE)
            }
            silent.start()
            val opening = OpeningBytes(LinkSource.client, silent.url("/silent").toString(), film.size.toLong())
            silent.takeRequest(5, TimeUnit.SECONDS)
            val began = System.nanoTime()
            opening.cancel()
            assertNull(opening.file())
            assertTrue((System.nanoTime() - began) / 1_000_000 < 3_000)
        }
    }

    /** #5304: on the TCL a host said nothing of one file for ten seconds. Another file of the same host opens meanwhile. */
    @Test fun aSilentFileKeepsNoOtherOfItsHostWaiting() {
        MockWebServer().use { same ->
            same.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    if (request.path != "/good") return MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE)
                    val (from, to) = Regex("bytes=(\\d+)-(\\d+)").matchEntire(request.getHeader("Range")!!)!!.destructured
                    return MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes $from-$to/${film.size}")
                        .setBody(okio.Buffer().write(film, from.toInt(), to.toInt() - from.toInt() + 1))
                }
            }
            same.start()
            repeat(2) { OpeningBytes(LinkSource.client, same.url("/silent$it").toString(), film.size.toLong()) }
            val address = same.url("/good").toString()
            val began = System.nanoTime()
            val video = VideoCache.opened(app, address, address, OpeningBytes(LinkSource.client, address, film.size.toLong()))
            val source = video.createDataSource()
            source.open(DataSpec(Uri.parse(address), film.size - 1000L, 1000))
            assertArrayEquals(film.copyOfRange(film.size - 1000, film.size), DataSourceUtil.readToEnd(source))
            source.close()
            val took = (System.nanoTime() - began) / 1_000_000
            assertTrue("$took ms", took < 5_000)
        }
    }

    /** #3687: the index of an 82 GB film starts before its last 1 MB. */
    @Test fun theEndAskedForGrowsWithTheFile() {
        val size = 82_000_000_000
        val ranges = java.util.Collections.synchronizedList(mutableListOf<Long>())
        MockWebServer().use { far ->
            far.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val (from, to) = Regex("bytes=(\\d+)-(\\d+)").matchEntire(request.getHeader("Range")!!)!!.destructured
                    ranges += from.toLong()
                    return MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes $from-$to/$size")
                        .setBody(okio.Buffer().write(ByteArray((to.toLong() - from.toLong() + 1).toInt())))
                }
            }
            far.start()
            val address = far.url("/film.mkv").toString()
            val video = VideoCache.phone(app, address, "viewer/far", 64L * MB, fileId = "far", opening = OpeningBytes(OkHttpClient(), address, size))
            val source = video.createDataSource()
            source.open(DataSpec(Uri.parse(address), size - 3L * MB, 1000))
            try { assertEquals(1000, DataSourceUtil.readToEnd(source).size) } finally { source.close() }
            assertFalse(ranges.contains(size - 3L * MB))
            assertEquals(3, ranges.size)
        }
    }

    @Test fun aWrongSizeIsNotBelieved() {
        val expected = fileHash(OkHttpClient(), link)
        for (said in listOf(film.size - 1000L, film.size + 9L * MB)) {
            val video = VideoCache.phone(app, link, "viewer/$said", 64L * MB, fileId = "file",
                opening = OpeningBytes(OkHttpClient(), link, said))
            assertEquals(expected, fileHash(OkHttpClient(), link, video))
            assertBytes(film.size - MB, MB, part(video, film.size - MB, MB))
        }
    }

    /** #3640: a new connection to a host this far takes longer than the answer. */
    @Test fun thePlayerReadsOnAConnectionThatIsAlreadyOpen() {
        val video = VideoCache.phone(app, link, "viewer/film", 64L * MB, fileId = "file",
            opening = OpeningBytes(LiveSocket.http, link, film.size.toLong()))
        assertBytes(0, 2 * MB, part(video, 0, 2 * MB))
        assertBytes(film.size - MB, MB, part(video, film.size - MB, MB))
        assertBytes(3 * MB, 1000, part(video, 3 * MB, 1000))
        assertTrue(connection > 0)
        val failure = assertThrows(androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException::class.java) {
            refuses = { true }
            part(video, 2 * MB + 5, 1000)
        }
        assertEquals(503, failure.responseCode)
    }

    @Test fun theMiddleComesFromTheLinkAndAReadGoesPastTheStartIntoIt() {
        val video = tv()
        assertBytes(3 * MB, 1000, part(video, 3 * MB, 1000))
        assertTrue("GET bytes=${3 * MB}-${3 * MB + 999}" in asked)
        assertBytes(0, 4 * MB, part(video, 0, 4 * MB))
        assertTrue("GET bytes=${2 * MB}-${4 * MB - 1}" in asked)
    }

    /** What the opening heard is the answer: the same link is not asked again (#3916). */
    @Test fun aLinkThatIsGoneIsAskedForOnce() {
        gone = true
        val error = assertThrows(java.io.IOException::class.java) { part(tv(), 0, 1000) }
        assertEquals(404, generateSequence<Throwable>(error) { it.cause }
            .filterIsInstance<androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException>().first().responseCode)
        assertEquals(listOf("GET bytes=0-${2 * MB - 1}"), asked)
    }

    @Test fun anEndThatDoesNotComeIsReadAsBefore() {
        refuses = { it == "bytes=0-${2 * MB - 1}" }
        val video = phone()
        assertBytes(0, 1000, part(video, 0, 1000))
        assertBytes(film.size - 1000, 1000, part(video, film.size - 1000, 1000))
        assertEquals(1, asked.count { it.startsWith("HEAD") })
    }

    /** A link that sends the device to another address gives its ends and is kept as any other. */
    @Test fun aLinkThatRedirectsGivesBothEndsAndIsKept() {
        tag = null
        val moved = host.url("/moved/film.mkv").toString()
        val video = VideoCache.phone(app, moved, "viewer/film", 64L * MB, fileId = "file",
            opening = OpeningBytes(LinkSource.client, moved, film.size.toLong()))
        fun part(from: Int, size: Int): ByteArray {
            val source = video.createDataSource()
            source.open(DataSpec(Uri.parse(moved), from.toLong(), size.toLong()))
            return try { DataSourceUtil.readToEnd(source) } finally { source.close() }
        }
        assertBytes(0, MB, part(0, MB))
        assertBytes(film.size - MB, MB, part(film.size - MB, MB))
        assertEquals("answered", video.did)
        assertTrue(VideoCache.keeps(app, video.key!!))
        // The next read goes straight to where the link led, and back to the link when that address ends.
        assertEquals(3, paths.count { it.startsWith("/moved") })
        assertBytes(3 * MB, 1000, part(3 * MB, 1000))
        assertEquals(3, paths.count { it.startsWith("/moved") })
        gone = true
        assertBytes(3 * MB + 5000, 1000, part(3 * MB + 5000, 1000))
        assertEquals(4, paths.count { it.startsWith("/moved") })
    }

    @Test fun aLinkWithoutAStrongTagIsPlayedAndNotKept() {
        tag = null
        val video = phone()
        assertBytes(0, 1000, part(video, 0, 1000))
        assertEquals("none", video.did)
        assertEquals(film.size.toLong(), video.length())
    }

    /** #3612: as Real-Debrid answers, with no tag. */
    @Test fun aFileTheServerNamesIsKeptAndPlaysAgainWithoutTheHost() {
        tag = null
        val first = VideoCache.phone(app, link, "viewer/film", 64L * MB, opening = OpeningBytes(OkHttpClient(), link), fileId = "file")
        assertBytes(0, 3 * MB, part(first, 0, 3 * MB))
        assertBytes(film.size - MB, MB, part(first, film.size - MB, MB))
        assertEquals("answered", first.did)
        assertFalse(asked.any { it.startsWith("HEAD") })
        VideoCache.release()
        asked.clear()

        LinkSource.client.connectionPool.evictAll()
        val again = VideoCache.phone(app, link, "", 64L * MB, keptUnder = first.key)
        assertTrue(VideoCache.keeps(app, first.key!!))
        assertBytes(0, 3 * MB, part(again, 0, 3 * MB))
        assertBytes(film.size - MB, MB, part(again, film.size - MB, MB))
        assertEquals(film.size.toLong(), again.length())
        // One byte, for the connection to be open when the kept ones end.
        val ahead = "GET bytes=0-0"
        val until = System.currentTimeMillis() + 5000
        fun waiting() = asked.isEmpty() || LinkSource.client.connectionPool.idleConnectionCount() == 0
        while (waiting() && System.currentTimeMillis() < until) Thread.yield()
        assertEquals(listOf(ahead), asked)
        // Only what it lacks is asked for, of the newest link.
        again.link = host.url("/d/NEWER/film.mkv").toString()
        assertBytes(3 * MB, 1000, part(again, 3 * MB, 1000))
        assertEquals(listOf(ahead, "GET bytes=${3 * MB}-${3 * MB + 999}"), asked)
        assertTrue(connection > 0)
        assertEquals("/d/NEWER/film.mkv", paths.last())
    }

    @Test fun anotherFileBehindTheLinkIsNotTakenForTheKeptOne() {
        val first = VideoCache.phone(app, link, "viewer/film", 64L * MB, opening = OpeningBytes(OkHttpClient(), link), fileId = "file")
        part(first, 0, 1000)
        val other = VideoCache.phone(app, link, "", 64L * MB, keptUnder = first.key!!.replaceBefore('/', "${film.size + 1}"))
        assertThrows(java.io.IOException::class.java) { part(other, 3 * MB, 1000) }
    }

    @Test fun losingBeforeTheFirstSizeCannotLaunchTailRequests() = abandon(known = false)

    @Test fun losingWithKnownSizeCancelsAllThreeRanges() = abandon(known = true)

    private fun abandon(known: Boolean) {
        val count = if (known) 3 else 1
        val calls = java.util.concurrent.CopyOnWriteArrayList<okhttp3.Call>()
        val held = CountDownLatch(count)
        val release = CountDownLatch(1)
        val idle = CountDownLatch(1)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val range = chain.request().header("Range")!!
            val start = range.substringAfter('=').substringBefore('-').toLong()
            val reply = okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(206).message("Partial").header("Content-Range", "bytes $start-$start/${film.size}")
                .body(byteArrayOf(1).toResponseBody()).build()
            calls += chain.call()
            held.countDown()
            release.await()
            reply
        }.build()
        client.dispatcher.idleCallback = Runnable { idle.countDown() }
        val reads = RaceCancel()
        val loser = OpeningBytes(client, link, film.size.toLong().takeIf { known }, reads)
        val winner = tv()
        try {
            assertTrue(held.await(5, TimeUnit.SECONDS))
            reads.cancel()
            assertTrue(calls.all { it.isCanceled() })
        } finally { release.countDown() }
        assertTrue(idle.await(5, TimeUnit.SECONDS))
        assertEquals(count, calls.size)
        assertThrows(java.io.InterruptedIOException::class.java) { loser.file() }
        // A cancelled reader cannot fall through to the network even when no opening bytes arrived.
        val failed = VideoCache.opened(app, link, link, loser)
        assertThrows(java.io.InterruptedIOException::class.java) { part(failed, 0, 1) }
        assertTrue(asked.size <= 3)
        assertBytes(0, 1000, part(winner, 0, 1000))
        assertEquals(film.size.toLong(), fileHash(OkHttpClient(), link, winner).second)
    }

    @Test fun cancellationDuringTheHashSkipsTheTailAndSubtitleLookup() {
        val reads = RaceCancel()
        val calls = mutableListOf<okhttp3.Call>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            calls += chain.call()
            reads.cancel()
            throw java.io.IOException("cancelled")
        }.build()
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val store = FinderStore(app) { key }.also { it.pair("fixture.grant") }
        val result = findSubtitles(FinderRequests(client, store), client, "fixture.grant",
            org.json.JSONObject().put("film", "tt9000102"), link, "pt-BR", reads = reads)
        assertTrue(result.subtitles.isEmpty())
        assertTrue(calls.single().isCanceled())
        assertTrue(asked.isEmpty())
    }

    @Test fun aRefusedOpeningCannotFallThroughToTheHostAfterCancellation() {
        refuses = { true }
        val opening = OpeningBytes(OkHttpClient(), link)
        assertNull(opening.file())
        val video = VideoCache.opened(app, link, link, opening)
        opening.reads.cancel()
        assertThrows(java.io.InterruptedIOException::class.java) { part(video, 0, 10) }
        assertEquals(1, asked.size)
    }

    @Test fun losingWhileReadingPastAPartialOpeningCancelsTheActiveHostCall() {
        val opening = OpeningBytes(OkHttpClient(), link)
        val calls = mutableListOf<okhttp3.Call>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            calls += chain.call()
            opening.reads.cancel()
            throw java.io.IOException("cancelled")
        }.build()
        val source = opening.over(androidx.media3.datasource.DataSource.Factory {
            LinkSource(client, opening.reads)
        }).createDataSource()
        try {
            assertThrows(java.io.IOException::class.java) {
                source.open(DataSpec(Uri.parse(link), 3L * MB, 100L))
            }
            assertTrue(calls.single().isCanceled())
        } finally { source.close() }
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
