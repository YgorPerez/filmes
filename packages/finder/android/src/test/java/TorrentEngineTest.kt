package cloud.temestudo.finder

import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The engine's HTTP API, answered by a local server standing in for rivulet-engine. */
class FakeEngine : EngineServer {
    val http = MockWebServer()
    val requests = mutableListOf<RecordedRequest>()
    var starts = 0
    var stops = 0
    var failStart = false
    var files = 3
    var create = 200
    /** Torrents nobody shares, by the letter their hash repeats. */
    var dead = ""
    /** Torrents that open and send no byte of their video, by the same letter. */
    var silent = ""
    /** The length of the video the engine tells, and whether nobody sends its end. */
    var length: Long? = null
    var endless = false
    /** How many more reads of a video go unanswered. */
    var late = 0
    var stats = """{"peers":12,"downloadSpeed":812345.6,"unique":30}"""

    init {
        http.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                synchronized(requests) { requests += request }
                val path = request.path!!
                return when {
                    path.endsWith("/create") -> MockResponse().setResponseCode(if (path[1] in dead) 504 else create).setBody(
                        JSONObject().put("files", JSONArray(List(files) { JSONObject().put("name", "f$it.mkv") }))
                            .put("guessedFileIdx", 1).toString()
                    )
                    path.endsWith("/remove") -> MockResponse()
                    path.endsWith("/stats.json") -> MockResponse().setBody(stats)
                    path.startsWith("/proxy/stream") -> relay(request)
                    path.matches(Regex("/[0-9a-f]{40}/\\d+")) ->
                        if (late-- > 0) MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE)
                        else if (path[1] in silent) MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.DISCONNECT_AFTER_REQUEST)
                        else if (endless && !request.getHeader("Range").orEmpty().startsWith("bytes=0-"))
                            MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE)
                        else MockResponse().setResponseCode(206).setBody("video")
                            .apply { length?.let { setHeader("Content-Range", "bytes 0-4/$it") } }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        http.start()
    }

    /** rivulet-engine's `/proxy/stream?d=`: the range asked, read from the link. */
    private fun relay(request: RecordedRequest): MockResponse {
        val link = request.requestUrl!!.queryParameter("d")!!
        val upstream = okhttp3.Request.Builder().url(link).apply {
            request.getHeader("Range")?.let { header("Range", it) }
        }.build()
        OkHttpClient().newCall(upstream).execute().use {
            return MockResponse().setResponseCode(it.code).setBody(okio.Buffer().write(it.body!!.bytes()))
                .apply { it.header("Content-Range")?.let { range -> setHeader("Content-Range", range) } }
        }
    }

    override fun start(): HttpUrl {
        if (failStart) throw java.io.IOException("no engine")
        starts++
        return http.url("/")
    }

    override fun stop() {
        stops++
    }

    fun paths() = synchronized(requests) { requests.map { it.method + " " + it.path } }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TorrentEngineTest {
    private val fake = FakeEngine()
    private val engine = TorrentEngine(fake, OkHttpClient())
    private val hash = "a".repeat(40)
    private val tracker = "udp://tracker.opentrackr.org:1337/announce"

    @After fun stop() = fake.http.shutdown()

    private fun torrent(index: Int? = 2) = JSONObject().put("infoHash", hash.uppercase())
        .put("fileIdx", index ?: JSONObject.NULL).put("trackers", JSONArray().put(tracker))

    @Test fun openingPassesTheAddonTrackersAndPlaysTheChosenFileFromTheLoopback() {
        val url = engine.open(torrent())
        assertEquals(fake.http.url("/$hash/2").toString(), url)
        val create = fake.requests.single()
        assertEquals("POST /$hash/create", create.method + " " + create.path)
        val body = JSONObject(create.body.readUtf8())
        assertEquals(hash, body.getJSONObject("torrent").getString("infoHash"))
        assertEquals(
            listOf("tracker:$tracker", "dht:$hash"),
            body.getJSONObject("peerSearch").getJSONArray("sources").let { s -> List(s.length()) { s.getString(it) } }
        )
        assertFalse(body.getBoolean("guessFileIdx"))
    }

    @Test fun aTorrentWithoutAFileIndexPlaysTheFileTheEngineGuesses() {
        assertTrue(engine.open(torrent(null)).endsWith("/$hash/1"))
        assertTrue(JSONObject(fake.requests.single().body.readUtf8()).getBoolean("guessFileIdx"))
    }

    @Test fun closingTheLastTorrentRemovesItAndStopsTheEngine() {
        val other = "b".repeat(40)
        engine.open(torrent())
        engine.open(JSONObject().put("infoHash", other).put("fileIdx", 0))
        assertEquals(1, fake.starts)
        engine.close(hash)
        assertEquals(0, fake.stops)
        engine.close(other)
        engine.close(other)
        assertEquals(1, fake.stops)
        assertEquals(listOf("GET /$hash/remove", "GET /$other/remove"), fake.paths().filter { it.endsWith("remove") })
        // The next viewing starts the engine again.
        engine.open(torrent())
        assertEquals(2, fake.starts)
    }

    @Test fun aPlayerOnScreenKeepsTheEngineUpBetweenTorrents() {
        val viewing = engine.stay(1)
        engine.open(torrent())
        engine.close(hash)
        engine.open(torrent())
        engine.close(hash)
        assertEquals(1, fake.starts)
        assertEquals(0, fake.stops)
        engine.close(viewing)
        assertEquals(1, fake.stops)
        assertEquals(2, fake.paths().count { it.endsWith("remove") })
    }

    @Test fun aTorrentThatSendsNoVideoIsUnavailable() {
        val url = engine.open(torrent())
        engine.bothEnds(url)
        assertEquals("bytes=0-65535", fake.requests.last().getHeader("Range"))
        fake.silent = "a"
        assertThrows(TorrentUnavailable::class.java) { engine.bothEnds(url) }
    }

    /** #2780: the player reads the index at the end before it shows anything. */
    @Test fun aTorrentThatSendsOnlyTheStartOfItsVideoIsUnavailable() {
        val impatient = TorrentEngine(fake, OkHttpClient(), silentMs = 200)
        val url = impatient.open(torrent())
        fake.length = 1_000_000
        impatient.bothEnds(url)
        fun ranges() = fake.requests.mapNotNull { it.getHeader("Range") }
        assertEquals(listOf("bytes=0-65535", "bytes=934464-999999"), ranges())
        fake.endless = true
        assertThrows(TorrentUnavailable::class.java) { impatient.bothEnds(url) }
        // The start, once read, is not asked for again.
        assertEquals(2, ranges().count { it == "bytes=0-65535" })
    }

    @Test fun aTorrentOnItsWayIsWaitedForLongerThanASilentOne() {
        val impatient = TorrentEngine(fake, OkHttpClient(), silentMs = 200)
        val url = impatient.open(torrent())
        fake.late = 2
        impatient.bothEnds(url)
        assertEquals(3, fake.paths().count { it == "GET /$hash/2" })
        fake.late = 2
        fake.stats = """{"peers":1,"downloadSpeed":0}"""
        assertThrows(TorrentQuiet::class.java) { impatient.bothEnds(url) }
        assertEquals(4, fake.paths().count { it == "GET /$hash/2" })
        fake.late = 2
        fake.stats = """{"peers":0,"downloadSpeed":0}"""
        assertFalse(assertThrows(TorrentUnavailable::class.java) { impatient.bothEnds(url) } is TorrentQuiet)
    }

    @Test fun aTorrentWithoutMetadataOrTheFileIsUnavailableAndNothingStaysOpen() {
        fake.create = 504
        assertThrows(TorrentUnavailable::class.java) { engine.open(torrent()) }
        fake.create = 200
        assertThrows(TorrentUnavailable::class.java) { engine.open(torrent(7)) }
        assertEquals(2, fake.stops)
        assertTrue(fake.paths().contains("GET /$hash/remove"))
    }

    @Test fun anEngineThatDoesNotStartIsNotATorrentProblem() {
        fake.failStart = true
        assertThrows(EngineUnavailable::class.java) { engine.open(torrent()) }
        assertTrue(fake.requests.isEmpty())
    }

    @Test fun onlyAnInfoHashOpens() {
        assertThrows(IllegalArgumentException::class.java) {
            engine.open(JSONObject().put("infoHash", "../settings").put("fileIdx", 0))
        }
        assertEquals(0, fake.starts)
    }

    @Test fun aTorrentOpenSaysThePeersAndThroughputTheEngineSees() {
        engine.open(JSONObject().put("infoHash", hash.uppercase()).put("fileIdx", 0))
        assertEquals(TorrentObservation(12, 812345), engine.observe(hash))
        assertTrue(fake.paths().last() == "GET /$hash/stats.json")
        fake.stats = "{}"
        assertNull(engine.observe(hash))
        engine.close(hash)
        // A torrent no longer open is not asked about.
        val asked = fake.paths().size
        assertNull(engine.observe(hash))
        assertEquals(asked, fake.paths().size)
    }
}
