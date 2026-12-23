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
    /** Nobody is connected until the torrent is removed and opened again. */
    var lost = false
    var stats = """{"peers":12,"downloadSpeed":812345.6,"unique":30}"""

    /** The app's client, for which a read that goes unanswered has already run out of time: no test waits on the clock (#3027). */
    val client = OkHttpClient.Builder().addInterceptor { chain ->
        chain.proceed(chain.request()).also {
            if (it.header(UNANSWERED) != null) {
                it.close()
                throw java.io.InterruptedIOException("timeout")
            }
        }
    }.build()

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
                    path.endsWith("/remove") -> MockResponse().also { lost = false }
                    path.endsWith("/stats.json") -> MockResponse().setBody(if (lost) """{"peers":0,"downloadSpeed":0}""" else stats)
                    path.endsWith("/known.json") -> MockResponse().setBody("""{"metaInfo":"6465","peers":["203.0.113.7:6881"]}""")
                    path.startsWith("/proxy/stream") -> relay(request)
                    path.matches(Regex("/[0-9a-f]{40}/\\d+")) ->
                        if (late-- > 0) MockResponse().setHeader(UNANSWERED, true)
                        else if (path[1] in silent) MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.DISCONNECT_AFTER_REQUEST)
                        else if (endless && !request.getHeader("Range").orEmpty().startsWith("bytes=0-"))
                            MockResponse().setHeader(UNANSWERED, true)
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
        return url("/")
    }

    /** As the engine names itself: by number, which is how the app knows its files. */
    fun url(path: String) = http.url(path).newBuilder().host("127.0.0.1").build()

    override fun stop() {
        stops++
    }

    fun paths() = synchronized(requests) { requests.map { it.method + " " + it.path } }

    private companion object { const val UNANSWERED = "X-Unanswered" }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TorrentEngineTest {
    private val fake = FakeEngine()
    private val engine = TorrentEngine(fake, fake.client)
    private val hash = "a".repeat(40)
    private val tracker = "udp://tracker.opentrackr.org:1337/announce"

    @After fun stop() = fake.http.shutdown()

    private fun torrent(index: Int? = 2) = JSONObject().put("infoHash", hash.uppercase())
        .put("fileIdx", index ?: JSONObject.NULL).put("trackers", JSONArray().put(tracker))

    @Test fun openingPassesTheAddonTrackersAndPlaysTheChosenFileFromTheLoopback() {
        val url = engine.open(torrent())
        assertEquals(fake.url("/$hash/2").toString(), url)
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

    private val timers = mutableListOf<Pair<Long, () -> Unit>>()
    private val folder = java.nio.file.Files.createTempDirectory("known").toFile()
    private var today = 1_000_000_000_000L
    private val memory = TorrentMemory(folder) { today }
    private val waiting = TorrentEngine(fake, OkHttpClient(), memory = memory, later = { ms, run -> timers += ms to run })
    private fun other(letter: Char) = JSONObject().put("infoHash", letter.toString().repeat(40)).put("fileIdx", 0)
    private fun removed() = fake.paths().filter { it.endsWith("/remove") }.map { it.substringAfter("GET /").first() }

    @Test fun aTorrentThatPlayedWaitsTenMinutesForTheNextPlay() {
        waiting.open(torrent())
        waiting.rest(hash)
        assertEquals(0, fake.stops)
        assertTrue(removed().isEmpty())
        // The next play takes it, and the old wait no longer closes it.
        waiting.open(torrent())
        timers.single().second()
        assertTrue(removed().isEmpty())
        waiting.rest(hash)
        val (ms, run) = timers.last()
        assertEquals(600_000L, ms)
        run()
        assertEquals(listOf('a'), removed())
        assertEquals(1, fake.starts)
        assertEquals(1, fake.stops)
    }

    @Test fun onlyTheLastTorrentThatPlayedWaits() {
        waiting.open(torrent())
        waiting.open(other('b'))
        waiting.rest(hash)
        waiting.rest("b".repeat(40))
        assertEquals(listOf('a'), removed())
        waiting.dropWaiting(keepPlayed = false)
        assertEquals(listOf('a', 'b'), removed())
        assertEquals(1, fake.stops)
    }

    /** #2709: Home closes the player after the app left the screen, and a search may still be under way. */
    @Test fun nothingStartsToWaitWhileTheAppIsOffTheScreen() {
        waiting.open(torrent())
        waiting.open(other('b'))
        waiting.rest("b".repeat(40))
        waiting.onScreen(false)
        assertEquals(listOf('b'), removed())
        waiting.rest(hash)
        assertEquals(listOf('b', 'a'), removed())
        assertEquals(1, fake.stops)
        assertNull(waiting.warm(other('c')))
        assertEquals(1, fake.starts)
        waiting.onScreen(true)
        assertNotNull(waiting.warm(other('c')))
        assertEquals(2, fake.starts)
    }

    @Test fun aTorrentThatLostItsPeersWhileItWaitedStartsOver() {
        waiting.open(torrent())
        waiting.remember(hash, 2)
        waiting.rest(hash)
        synchronized(fake.requests) { fake.requests.clear() }
        waiting.open(torrent())
        assertTrue(removed().isEmpty())
        waiting.rest(hash)
        synchronized(fake.requests) { fake.requests.clear() }
        fake.lost = true
        assertEquals(fake.url("/$hash/2").toString(), waiting.open(torrent()))
        assertEquals(listOf('a'), removed())
        assertEquals(2, fake.paths().count { it == "POST /$hash/create" })
        assertEquals(0, fake.stops)
        // The title's page finds them again too, and it goes on waiting.
        waiting.rest(hash)
        fake.lost = true
        assertNotNull(waiting.warm(torrent()))
        assertEquals(listOf('a', 'a'), removed())
        assertEquals(0, fake.stops)
        waiting.dropWaiting(keepPlayed = false)
        assertEquals(1, fake.stops)
    }

    @Test fun aTorrentOpenedAheadIsThePlayersOnceItOpensIt() {
        assertEquals(fake.url("/$hash/2").toString(), waiting.warm(torrent()))
        assertNotNull(waiting.warm(other('b')))
        waiting.open(torrent())
        waiting.dropWaiting(keepPlayed = true)
        assertEquals(listOf('b'), removed())
        assertEquals(0, fake.stops)
        waiting.close(hash)
        assertEquals(1, fake.stops)
    }

    @Test fun aTorrentOpenedAheadThatNobodySharesLeavesNothingOpen() {
        fake.create = 504
        assertNull(waiting.warm(torrent()))
        assertEquals(listOf('a'), removed())
        assertEquals(1, fake.stops)
        fake.failStart = true
        assertNull(waiting.warm(torrent()))
    }

    @Test fun aTorrentThatPlayedOpensFromWhatItsLastPlayKept() {
        waiting.open(torrent())
        waiting.remember(hash, 2)
        waiting.close(hash)
        synchronized(fake.requests) { fake.requests.clear() }
        val url = waiting.open(torrent())
        // Its list of files first, so nobody has to be found to read it; then who was sending.
        assertEquals(listOf("POST /create", "POST /$hash/create", "GET /$hash/stats.json"), fake.paths())
        assertEquals("6465", JSONObject(fake.requests[0].body.readUtf8()).getString("blob"))
        assertTrue(fake.requests[1].body.readUtf8().contains("peer:203.0.113.7:6881"))
        // The player's own cache has the ends of the file that played.
        waiting.bothEnds(url)
        assertEquals(3, fake.paths().size)
        // A week later, or after it failed, it is a torrent like any other.
        today += 8 * 24 * 3_600_000L
        assertNull(memory.of(hash))
        waiting.remember(hash, 2)
        assertNotNull(memory.of(hash))
        waiting.forget(hash)
        assertNull(memory.of(hash))
    }

    @Test fun theMemoryKeepsTheNewestAndTheAddressesOfAMomentWithNobody() {
        for (i in 0..24) {
            today += 1_000
            memory.save("%040x".format(i), "6465", listOf("203.0.113.$i:1"), 0)
        }
        assertNull(memory.of("%040x".format(4)))
        val last = "%040x".format(24)
        memory.save(last, "6465", emptyList(), 3)
        assertEquals(listOf("203.0.113.24:1"), memory.of(last)!!.peers)
        assertEquals(setOf(0, 3), memory.of(last)!!.played)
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
        val url = engine.open(torrent())
        fake.length = 1_000_000
        engine.bothEnds(url)
        fun ranges() = fake.requests.mapNotNull { it.getHeader("Range") }
        assertEquals(listOf("bytes=0-65535", "bytes=934464-999999"), ranges())
        // One that takes over also gives the place where the video stopped (#2819).
        engine.bothEnds(url, at = 0.5)
        assertEquals("bytes=500000-565535", ranges().last())
        fake.endless = true
        assertThrows(TorrentUnavailable::class.java) { engine.bothEnds(url) }
        // The start, once read, is not asked for again.
        assertEquals(3, ranges().count { it == "bytes=0-65535" })
    }

    @Test fun aTorrentOnItsWayIsWaitedForLongerThanASilentOne() {
        val url = engine.open(torrent())
        fake.late = 2
        engine.bothEnds(url)
        assertEquals(3, fake.paths().count { it == "GET /$hash/2" })
        fake.late = 2
        fake.stats = """{"peers":1,"downloadSpeed":0}"""
        assertThrows(TorrentQuiet::class.java) { engine.bothEnds(url) }
        assertEquals(4, fake.paths().count { it == "GET /$hash/2" })
        fake.late = 2
        fake.stats = """{"peers":0,"downloadSpeed":0}"""
        assertFalse(assertThrows(TorrentUnavailable::class.java) { engine.bothEnds(url) } is TorrentQuiet)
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
