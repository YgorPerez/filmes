package cloud.temestudo.finder

import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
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
    private var wifi = true
    /** What she does while the resolver looks. */
    private var meanwhile = {}
    /** What the server was asked to look at files for, and what happens while it does. */
    private val looks = mutableListOf<JSONObject>()
    private var duringLook = {}
    /** The looks that were told to end. */
    private var ended = 0
    private val warmup = SourceWarmup(engine, FinderStore(RuntimeEnvironment.getApplication()), { jobs += it }, { JSONObject() }, { wifi }, { stops++ },
        { body, cancel -> looks += body; cancel.onCancel { ended++ }; duringLook() }, { "home" }) {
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

    @Test fun rememberedUhdKeepsCompatibleHdInTheEpisodeRaceOnly() {
        val data = answer(file('a', 1, "de").put("resolution", 2160), file('b', 2, "en"), file('c', 3, "de"))
        val files = raceCandidates(data, null, emptySet(), 2160, "de")
        val uhd = AskedQuality(2160, listOf("de"))
        fun candidates(tap: Long?) = raceTier(files, uhd, tap).map { it.getInt("next") }
        assertEquals(listOf(1), candidates(null))
        assertEquals(listOf(1, 3), candidates(0L))
    }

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
        // The server would read a phone that does not say as an old app, and rank the highest first (#3359).
        assertFalse(body.getBoolean("pickedQuality"))
        assertEquals("de", body.getString("requestedAudio"))
        assertEquals(listOf('b', 'c', 'd'), created())
        // The start of the two best is read already.
        assertEquals(listOf('b', 'c'), fake.paths().filter { it.matches(Regex("GET /[a-f]{40}/1")) }.map { it[5] })
        assertTrue(removed().isEmpty())
    }

    /** #5448: the list prepared before the tap has the order of the play. */
    @Test fun whatTheNetworkBringsGoesWithTheSearch() {
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        NetworkSpeeds(RuntimeEnvironment.getApplication()).saw("home", "a", 5_000_000)
        warmup.prepare(viewing())
        run()
        assertFalse(asked[0].has("networkSpeed"))
        assertEquals(5_000_000L, asked[1].getLong("networkSpeed"))
    }

    /** #5448: her last file does not lead when the network carries another, unless she picked it. */
    @Test fun aLastFileTooHeavyForTheNetworkWaitsForItsTurn() {
        fun order(chosen: Boolean, vararg fits: Boolean?) =
            raceCandidates(answer(*fits.mapIndexed { i, fit -> file('a' + i, i + 1, "de").apply { fit?.let { put("fits", it) } } }.toTypedArray()),
                null, emptySet(), 0, "de", "file" + ('a' + fits.size - 1), chosen = chosen).map { it.getString("fileId").last() }
        assertEquals(listOf('a', 'b', 'c'), order(false, true, false, false))
        assertEquals(listOf('c', 'a', 'b'), order(true, true, false, false))
        assertEquals(listOf('c', 'a', 'b'), order(false, true, true, true))
        assertEquals("nobody knows", listOf('c', 'a', 'b'), order(false, null, null, null))
        assertEquals("none fits", listOf('c', 'a', 'b'), order(false, false, false, false))
    }

    /** #4865: an earlier play read their tracks, and the next one leaves them for last too. */
    @Test fun aFileKnownToLackTheLanguageDoesNotWait() {
        SetAsideFiles(RuntimeEnvironment.getApplication()).add("fileb", listOf("de"))
        list = answer(file('b', 1, "de"), file('c', 2, "de"))
        warmup.prepare(viewing())
        run()
        assertEquals(listOf('c'), created())
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing("tt9000200"))
        run()
        assertEquals(listOf('c', 'b'), created())
    }

    /** #5014: the server marks what this device has no decoder for. */
    @Test fun aTorrentThisDeviceCannotShowDoesNotWaitWhileAnotherIsLeft() {
        list = answer(file('b', 1, "de").put("unshown", true), file('c', 2, "de"))
        warmup.prepare(viewing())
        run()
        assertEquals(listOf('c'), created())
        list = answer(file('b', 1, "de").put("unshown", true))
        warmup.prepare(viewing("tt9000200"))
        run()
        assertEquals("nothing else is left", listOf('c', 'b'), created())
    }

    /** #4864: with "Só estes" and an original nobody knows, only one that lacks every one of hers. */
    @Test fun aFileKnownToHaveNoneOfHersDoesNotWait() {
        SetAsideFiles(RuntimeEnvironment.getApplication()).run {
            add("fileb", listOf("de", "en"))
            add("filec", listOf("en"))
        }
        list = answer(file('b', 1, "de"), file('c', 2, "de"))
        warmup.prepare(viewing().put("playbackProfile", JSONObject("""{"preferredAudioLanguage":"original",
            "audioLanguages":["original","de","en"],"onlyAudioLanguages":true}""")))
        run()
        assertEquals(listOf('c'), created())
    }

    /** #3653: the play asks for the quality she keeps, so what waits is of that one. */
    @Test fun theQualitySheKeepsIsLookedForHereToo() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9000102", 720)
        list = answer(file('b', 1, "de"), file('c', 2, "de"))
        warmup.prepare(viewing())
        run()
        warmup.prepare(viewing("tt9000200"))
        run()
        assertEquals(720, asked[0].getInt("exactQuality"))
        assertFalse(asked[1].has("exactQuality"))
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

    /** #3844: the server reads it first, and the play starts there. */
    @Test fun oneThatNamesNoLanguageInTheLeadNeedsNoTorrentEither() {
        list = answer(file('a', 1, "", torrent = false), file('b', 2, "de"))
        warmup.prepare(viewing())
        run()
        assertTrue(created().isEmpty())
        assertEquals(0, fake.starts)
    }

    /** #5015: the server looks at the files, and this device asks for no byte of video before Assistir, on Wi-Fi or mobile data. */
    @Test fun theServerLooksAtTheFilesAndTheDeviceAsksForNoVideo() {
        list = answer(file('a', 1, "de", torrent = false), file('b', 2, "de"))
        for (network in listOf(true, false)) {
            wifi = network
            warmup.prepare(viewing())
            run()
            val body = looks.single()
            looks.clear()
            assertEquals("de", body.getString("requestedAudio"))
            assertEquals("tt9000102", body.getString("film"))
            assertFalse(body.has("list"))
            assertTrue(fake.paths().isEmpty())
            assertEquals(0, fake.starts)
        }
        assertEquals(2, asked.size)
    }

    @Test fun theLookGoesByHerLastFileAsThePlayDoes() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        val last = "a".repeat(64)
        device.saveLastFile("bruno", "tt9000102", last, true)
        list = answer(file('a', 1, "de", torrent = false))
        SourceWarmup(engine, device, { jobs += it }, { JSONObject() }, { wifi }, look = { body, _ -> looks += body }) { list }.prepare(viewing())
        run()
        val body = looks.single()
        assertEquals(last, body.getString("preferredFile"))
        assertTrue(body.getBoolean("pickedFile"))
        assertFalse(body.has("requestedAudio"))
    }

    /** The play starts in the voice she picked in it before, and so does what gets ready for it (#6156). */
    @Test fun theLookAsksForTheVoiceShePickedInTheTitle() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        device.saveLastFile("bruno", "tt9000102", "a".repeat(64), true, voice = "it")
        list = answer(file('a', 1, "it", torrent = false))
        val lists = mutableListOf<JSONObject>()
        SourceWarmup(engine, device, { jobs += it }, { JSONObject() }, { wifi }, look = { body, _ -> looks += body }) { lists += it; list }.prepare(viewing())
        run()
        assertEquals("it", lists.first().getString("requestedAudio"))
        val body = looks.single()
        assertEquals("a".repeat(64), body.getString("preferredFile"))
        assertEquals("it", body.getString("audio"))
        assertFalse(body.has("requestedAudio"))
    }

    /** The next episode goes on in the voice of this one, whatever was picked in it before (#6167). */
    @Test fun theLookAsksForTheVoiceTheViewingGoesOnIn() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        device.saveLastFile("bruno", "tt9000102", "a".repeat(64), true, voice = "it")
        list = answer(file('a', 1, "fr", torrent = false))
        val lists = mutableListOf<JSONObject>()
        SourceWarmup(engine, device, { jobs += it }, { JSONObject() }, { wifi }) { lists += it; list }.prepare(viewing().put("voice", "fr"))
        run()
        assertEquals("fr", lists.first().getString("requestedAudio"))
    }

    /** Anime with a voice of its own, and a play the browser hands over, do not start in it, nor does what gets ready. */
    @Test fun whereThePlayRecallsNoVoiceNeitherDoesTheLook() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        device.saveLastFile("bruno", "tt9000102", "a".repeat(64), true, voice = "it")
        list = answer(file('a', 1, "it", torrent = false))
        fun asks(change: JSONObject.() -> Unit): String {
            val lists = mutableListOf<JSONObject>()
            SourceWarmup(engine, device, { jobs += it }, { JSONObject() }, { wifi }) { lists += it; list }.prepare(viewing().apply(change))
            run()
            return lists.first().getString("requestedAudio")
        }
        fun JSONObject.anime(mode: String) {
            put("details", JSONObject().put("id", "tt9000102").put("anime", true))
            getJSONObject("playbackProfile").put("animeAudio", mode)
        }
        assertEquals("de", asks { anime("dubbed") })
        assertEquals("de", asks { anime("subtitled") })
        assertEquals("it", asks { anime("") })
        assertEquals("de", asks { put("resume", JSONObject().put("position", 1)) })
    }

    @Test fun leavingThePageStopsTheLook() {
        list = answer(file('a', 1, "de", torrent = false))
        duringLook = { warmup.leave() }
        warmup.prepare(viewing())
        run()
        assertEquals(1, looks.size)
        assertEquals(1, ended)
    }

    @Test fun leavingThePageBeforeTheLookAsksForNone() {
        list = answer(file('a', 1, "de", torrent = false))
        meanwhile = { warmup.leave() }
        warmup.prepare(viewing())
        run()
        assertTrue(looks.isEmpty())
    }

    /** The play asks for its own file, and the server has nothing else to do for it. */
    @Test fun theTapStopsTheLook() {
        list = answer(file('a', 1, "de", torrent = false))
        duringLook = { warmup.handOver() }
        warmup.prepare(viewing())
        run()
        assertEquals(1, looks.size)
        assertEquals(1, ended)
        // Once it is over there is nothing to stop.
        duringLook = {}
        warmup.prepare(viewing())
        run()
        warmup.handOver()
        assertEquals(1, ended)
        // The list and the torrents on their way go on.
        assertEquals(0, stops)
    }

    /** Between the start of the look and its request, there is no request to cancel yet. */
    @Test fun aLookThatEndsBeforeItsRequestBeginsAsksForNothing() {
        var asked = 0
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            // As the network does, which a cancelled call never reaches.
            if (chain.call().isCanceled()) throw java.io.IOException("Canceled")
            asked++
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK")
                .body("{}".toResponseBody()).build()
        }.build()
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        val requests = FinderRequests(client, device)
        list = answer(file('a', 1, "de", torrent = false))
        for (ends in listOf(SourceWarmup::handOver, SourceWarmup::leave, null)) {
            lateinit var page: SourceWarmup
            page = SourceWarmup(engine, device, { jobs += it }, { JSONObject() }, { wifi }, requests::cancelResolution,
                look = { body, cancel -> ends?.invoke(page); requests.lookAhead("fixture.grant", body, cancel) }) { list }
            page.prepare(viewing())
            run()
            assertEquals(if (ends == null) 1 else 0, asked)
        }
    }

    private fun change(toWifi: Boolean) {
        wifi = toWifi
        warmup.networkChanged()
    }

    /** Mobile data (#3244): the list is all the title page asks for. */
    @Test fun onMobileDataOnlyTheListIsAsked() {
        wifi = false
        list = answer(file('b', 1, "de"), file('c', 2, "de"))
        warmup.prepare(viewing())
        run()
        assertTrue(asked.single().getBoolean("list"))
        assertTrue(fake.paths().isEmpty())
        assertEquals(0, fake.starts)
    }

    @Test fun aTapOnMobileDataLeavesTheListOnItsWay() {
        wifi = false
        list = answer(file('b', 1, "de"))
        meanwhile = { warmup.handOver() }
        warmup.prepare(viewing())
        run()
        assertEquals(0, stops)
        assertEquals(1, asked.size)
        assertEquals(0, fake.starts)
    }

    @Test fun wifiReachedOnThePageConnectsTheTorrents() {
        wifi = false
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        change(toWifi = true)
        run()
        assertEquals(listOf('b'), created())
    }

    @Test fun wifiReachedDuringTheListConnectsEachTorrentOnce() {
        wifi = false
        list = answer(file('b', 1, "de"))
        meanwhile = { meanwhile = {}; change(toWifi = true) }
        warmup.prepare(viewing())
        run()
        assertEquals(listOf('b'), created())
        assertTrue(removed().isEmpty())
    }

    @Test fun mobileDataOnThePageClosesTheTorrentsAndKeepsAList() {
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        change(toWifi = false)
        run()
        assertEquals(listOf('b'), removed())
        assertEquals(1, fake.stops)
        assertEquals(listOf('b'), created())
        assertEquals(2, asked.size)
    }

    @Test fun wifiLostDuringTheListConnectsNothing() {
        list = answer(file('b', 1, "de"))
        meanwhile = { wifi = false }
        warmup.prepare(viewing())
        run()
        assertEquals(0, fake.starts)
    }

    @Test fun theSameNetworkAsksNothingAgain() {
        wifi = false
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        change(toWifi = false)
        run()
        assertEquals(1, asked.size)
    }

    /** After the tap the play goes by its own rules; after the page, nobody waits. */
    @Test fun aNetworkThatChangesAfterTheTapOrThePageTouchesNothing() {
        list = answer(file('b', 1, "de"))
        warmup.prepare(viewing())
        run()
        warmup.handOver()
        change(toWifi = false)
        run()
        assertTrue(removed().isEmpty())
        warmup.leave()
        change(toWifi = true)
        run()
        assertEquals(1, asked.size)
    }

    /** The play's request does not queue behind the list's: here the list only comes after the play's answer. */
    @Test fun thePlayIsAnsweredWhileTheListIsStillOnItsWay() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(RuntimeEnvironment.getApplication()) { key }
        device.pair("fixture.grant")
        device.rememberLocks("fixture.grant", "fixture.grant",
            JSONObject("""{"household":"home","profiles":[{"person":"bruno","membership":"one"}]}"""))
        val listed = java.util.concurrent.CountDownLatch(1)
        val played = java.util.concurrent.CountDownLatch(1)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val body = okio.Buffer().also { chain.request().body!!.writeTo(it) }.readUtf8()
            if (JSONObject(body).optBoolean("list")) {
                listed.countDown()
                check(played.await(30, java.util.concurrent.TimeUnit.SECONDS)) { "The play waited for the list" }
            }
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK")
                .body(answer(file('b', 1, "de")).toString().toResponseBody()).build()
        }.build()
        val requests = FinderRequests(client, device)
        val lists = java.util.concurrent.Executors.newSingleThreadExecutor()
        var early: JSONObject? = null
        val page = SourceWarmup(engine, device, lists, { JSONObject() }, { false }, requests::cancelResolution) { body ->
            requests.resolve("fixture.grant", body).also { early = it }
        }
        page.prepare(viewing())
        assertTrue(listed.await(30, java.util.concurrent.TimeUnit.SECONDS))
        page.handOver()
        val play = JSONObject(viewing().toString()).put("step", true)
        assertEquals("[1]", requests.resolve("fixture.grant", play).getJSONArray("sources").toString())
        assertNull(early)
        played.countDown()
        lists.shutdown()
        assertTrue(lists.awaitTermination(30, java.util.concurrent.TimeUnit.SECONDS))
        assertNotNull(early)
        assertEquals(0, fake.starts)
    }
}
