package cloud.temestudo.finder

import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SourceWarmupTest {
    private val fake = FakeEngine()
    private val engine = TorrentEngine(fake, OkHttpClient(), later = { _, _ -> })
    private val asked = mutableListOf<JSONObject>()
    private var list: JSONObject? = null
    /** Runs a search only when the test says so. */
    private val jobs = ArrayDeque<Runnable>()
    private var stops = 0
    /** What she does while the resolver looks. */
    private var meanwhile = {}
    private val warmup = SourceWarmup(engine, FinderStore(RuntimeEnvironment.getApplication()), { jobs += it }, { JSONObject() }, { stops++ }) {
        asked += it
        meanwhile()
        list
    }

    @After fun stop() = fake.http.shutdown()

    private fun run() { while (jobs.isNotEmpty()) jobs.removeFirst().run() }

    private fun file(letter: Char, next: Int, audio: String, torrent: Boolean = true) = JSONObject()
        .put("fileId", "file$letter").put("next", next).put("resolution", 1080).put("audio", JSONArray().put(audio))
        .apply { if (torrent) put("torrent", JSONObject().put("infoHash", "$letter".repeat(40)).put("fileIdx", 1)) }

    private fun answer(vararg files: JSONObject) = JSONObject()
        .put("sources", JSONArray(files.map { it.getInt("next") })).put("sourceDetails", JSONArray(files.toList()))

    private fun viewing(film: String = "tt9000102") = JSONObject("""{"household":"home","film":"$film","attendees":["bruno"],
        "chooser":"bruno","playbackProfile":{"preferredAudioLanguage":"de"}}""")

    private fun created() = fake.paths().filter { it.endsWith("/create") }.map { it.removePrefix("POST /").first() }
    private fun removed() = fake.paths().filter { it.endsWith("/remove") }.map { it.removePrefix("GET /").first() }

    @Test fun theTorrentsThePlayWouldTryFirstWaitConnected() {
        list = answer(file('a', 1, "en"), file('b', 2, "de"), file('c', 3, "de"), file('d', 4, "de"))
        warmup.prepare(viewing())
        run()
        val body = asked.single()
        assertTrue(body.getBoolean("list"))
        assertEquals("de", body.getString("requestedAudio"))
        assertEquals(listOf('b', 'c', 'd'), created())
        // The start of the two best is read already.
        assertEquals(listOf('b', 'c'), fake.paths().filter { it.matches(Regex("GET /[a-f]{40}/1")) }.map { it[5] })
        assertTrue(removed().isEmpty())
    }

    @Test fun leavingThePageClosesThem() {
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        warmup.leave()
        run()
        assertEquals(listOf('b'), removed())
        assertEquals(1, fake.stops)
    }

    @Test fun leavingThePageDuringTheSearchStopsIt() {
        list = answer(file('b', 1, "de"))
        meanwhile = { warmup.leave() }
        warmup.prepare(viewing())
        run()
        assertEquals(1, stops)
        assertTrue(created().isEmpty())
    }

    @Test fun anotherTitleKeepsOnlyWhatItSharesWithTheLast() {
        list = answer(file('b', 1, "de"), file('c', 2, "de"))
        warmup.prepare(viewing())
        run()
        list = answer(file('c', 1, "de"), file('d', 2, "de"))
        warmup.prepare(viewing("tt9000200"))
        run()
        assertEquals(listOf('b'), removed())
        assertEquals(0, fake.stops)
    }

    @Test fun thePlayTakesOverWhatIsOnItsWay() {
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        warmup.handOver()
        run()
        assertTrue(created().isEmpty())
        assertTrue(removed().isEmpty())
    }

    @Test fun aFileOfRealDebridInTheLeadNeedsNoTorrent() {
        list = answer(file('a', 1, "de", torrent = false), file('b', 2, "de"))
        warmup.prepare(viewing())
        run()
        assertTrue(created().isEmpty())
        assertEquals(0, fake.starts)
    }
}
