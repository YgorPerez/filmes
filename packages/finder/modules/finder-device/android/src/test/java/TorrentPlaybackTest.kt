package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.Player
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class TorrentPlaybackTest {
    companion object {
        val fake = FakeEngine()
        private val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        /** Whether the links and the engine have bytes for the subtitles' hash. */
        private var hashes = true
    }

    class TorrentPhone : ViewingActivity() {
        override val store by lazy {
            FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") }
        }
        override val downloads by lazy { PhoneDownloads(this, store, { true }, {}, { null }, { it.run() }) }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val torrentEngine by lazy { TorrentEngine(fake, OkHttpClient()) }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        internal val frames = FakeFrames()
        override val frameReaders: FrameReaders get() = frames
        override val thumbnailWorker = java.util.concurrent.Executor { it.run() }
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
            if (server != null) super.requestSource(body, done)
        }
        /** The server's answer to each action, when the test wants the real requests. */
        var server: ((String) -> JSONObject)? = null
        override val requests by lazy {
            FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                val answered = server!!(chain.request().url.pathSegments.last())
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200)
                    .message("OK").body(okhttp3.ResponseBody.create(null, answered.toString())).build()
            }.build(), store)
        }
        /** Reads the start of the file, as the subtitles' hash and the player do. */
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            if (!hashes) return FoundSubtitles(emptyList())
            val source = video!!.createDataSource()
            source.open(androidx.media3.datasource.DataSpec(android.net.Uri.parse(url), 0, 5))
            assertEquals("abcde", String(androidx.media3.datasource.DataSourceUtil.readToEnd(source)))
            source.close()
            return FoundSubtitles(emptyList())
        }
        /** What the race asks for, by file: answered at once with its torrent, as the resolver does. */
        val alternatives = mutableListOf<String>()
        /** The files asked of the Casa's debrid beside their torrents, and those it has ready. */
        val debrid = mutableListOf<String>()
        var ready = emptyMap<String, JSONObject>()
        var torrents = emptyMap<String, JSONObject>()
        override fun requestAlternative(body: JSONObject, cancel: RaceCancel?, done: (JSONObject) -> Unit) {
            // The addon that had still to answer never does.
            if (!body.has("expectedFile")) return
            val file = body.getString("expectedFile")
            if (body.optBoolean("readyDebrid")) {
                debrid += file
                return done(ready[file] ?: JSONObject().put("error", "no_source"))
            }
            alternatives += file
            // One that the test gives no answer for is still on its way.
            torrents[file]?.let(done)
        }
    }

    private var intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"]}""")
    @get:Rule val screens = Screens()
    private val controller by lazy { screens.open(TorrentPhone::class.java, intent) }
    private val phone by lazy { controller.get() }
    private val screen by lazy { phone.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup }
    private val video by lazy { screen.getChildAt(0) as PhoneVideo }

    @After fun reset() {
        hashes = true
        PlayerEvents.held = null
        PlayerEvents.at = null
        fake.create = 200
        fake.dead = ""
        fake.silent = ""
        fake.stats = """{"peers":12,"downloadSpeed":812345.6,"unique":30}"""
        synchronized(fake.requests) { fake.requests.clear() }
    }

    private fun torrent(letter: Char, next: Int) = JSONObject()
        .put("torrent", JSONObject().put("infoHash", letter.toString().repeat(40)).put("fileIdx", 2)
            .put("trackers", JSONArray().put("udp://tracker.opentrackr.org:1337/announce")))
        .put("next", next).put("sources", JSONArray().put(1).put(2))

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun playing(letter: Char) {
        val url = fake.url("/" + letter.toString().repeat(40) + "/2").toString()
        idle()
        // The engine's local URL is one more Media3 source.
        assertEquals(url, video.view!!.player!!.url)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    private fun removed() = fake.paths().filter { it.endsWith("/remove") }.map { it.split("/")[1].first() }

    @Test fun withoutDebridTheAppPlaysTheTorrentSwitchesSourceAndClosesItWhenPlaybackEnds() {
        val starts = fake.starts
        assertTrue(phone.asked.single().getBoolean("torrents"))
        // It starts with the player, before the resolver answers (#2794).
        assertEquals(starts + 1, fake.starts)
        phone.answer(torrent('a', 1))
        playing('a')
        for (start in listOf("Qualidade: ", "Ver todas as fontes"))
            screen.allViews.single { it.isShown && it.contentDescription?.startsWith(start) == true }.performClick()
        screen.allViews.filterIsInstance<SourceCardView>().single { it.isShown && it.contentDescription.startsWith("Fonte 2") }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, phone.asked.last().getInt("from"))
        phone.answer(torrent('b', 2))
        idle()
        // Ready beside the film, it takes its place (#3915).
        ready()
        playing('b')
        // The source left behind stops downloading and seeding once the new one plays.
        assertEquals(listOf('a'), removed())
        val stops = fake.stops
        controller.pause().stop().destroy()
        assertEquals(listOf('a', 'b'), removed())
        assertEquals(stops + 1, fake.stops)
        assertEquals(starts + 1, fake.starts)
    }

    @Test fun theLogSaysWhatTheTorrentInPlayNeedsAndGets() {
        fake.stats = """{"peers":12,"sending":4,"swarmSize":31,"downloadSpeed":812345.6,"downloaded":900,"files":[{"length":1},{"length":2},{"length":36000000000,"received":800}]}"""
        phone.answer(torrent('a', 1).put("fileId", "a".repeat(64)))
        playing('a')
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(12))
        val said = org.robolectric.shadows.ShadowLog.getLogsForTag("FinderOpening").map { it.msg }.filter { it.startsWith("torrent file of") }
        assertTrue("$said", said.isNotEmpty() && said.all { it.startsWith("torrent file of 36000 MB, ") && "4 of 12 peers send, 31 known" in it })
        controller.pause().stop().destroy()
    }

    @Test fun aTorrentWithoutPeersOrMetadataMovesToTheNextSource() {
        fake.create = 504
        phone.answer(torrent('c', 1))
        idle()
        assertEquals(2, phone.asked.size)
        assertEquals(1, phone.asked.last().getInt("from"))
        controller.pause().stop().destroy()
    }

    @Test fun twoDeadTorrentsGiveWayToTheThirdWithoutRepeatingEitherFile() {
        fake.create = 504
        for (n in 1..3) {
            if (n == 3) fake.create = 200
            phone.answer(torrent("abc"[n - 1], n).put("fileId", "file$n")
                .put("sources", JSONArray("[1,2,3]")).put("remaining", 3 - n))
            idle()
        }
        playing('c')
        assertEquals(3, phone.asked.size)
        assertEquals("""["file1","file2"]""", phone.asked.last().getJSONArray("failedFiles").toString())
        controller.pause().stop().destroy()
    }

    /** The first of six files is answered, each with its torrent, all of them on offer to the race. */
    private fun answerSix(debrid: Boolean = false) {
        val letters = "abcdef"
        val details = JSONArray(letters.mapIndexed { i, c ->
            JSONObject().put("next", i + 1).put("fileId", "file$c").put("torrent", torrent(c, i + 1).getJSONObject("torrent"))
        })
        phone.torrents = letters.mapIndexed { i, c ->
            "file$c" to torrent(c, i + 1).put("fileId", "file$c").put("remaining", 5)
                .put("sources", JSONArray((1..6).toList())).put("sourceDetails", details)
        }.toMap()
        phone.answer(phone.torrents.getValue("filea").apply { if (debrid) put("readyDebrid", true) })
        idle()
    }

    /** #3245: nobody shares any of them yet, and the Casa's Real-Debrid has the second one ready. */
    @Test fun aFileRealDebridHasReadyStartsBesideTheTorrents() {
        fake.dead = "abcdef"
        phone.ready = mapOf("fileb" to JSONObject().put("url", "https://cdn.example/b.mkv").put("next", 2)
            .put("fileId", "fileb").put("remaining", 4).put("sources", JSONArray((1..6).toList())))
        answerSix(debrid = true)
        assertEquals(listOf("filea", "fileb"), phone.debrid.take(2))
        assertTrue(video.view!!.player!!.url!!.contains("cdn.example"))
        assertEquals(1, phone.asked.size)
        controller.pause().stop().destroy()
    }

    @Test fun whatRealDebridDoesNotHaveReadyLeavesTheTorrentToPlay() {
        answerSix(debrid = true)
        playing('a')
        assertEquals(1, phone.asked.size)
        controller.pause().stop().destroy()
    }

    @Test fun aFirstTorrentNobodySharesDoesNotHoldBackTheOthersCheckedBesideIt() {
        assertTrue(phone.asked.single().getBoolean("check"))
        fake.dead = "abcd"
        answerSix()
        // Every file was checked from the start; only those someone shares were asked of the resolver.
        val checked = fake.paths().filter { it.endsWith("/create") }.map { it.split("/")[1].first() }
        assertEquals("abcdef".toList(), checked.distinct().sorted())
        assertEquals(listOf("filee", "filef"), phone.alternatives)
        assertEquals(1, phone.asked.size)
        playing('e')
        controller.pause().stop().destroy()
    }

    /**
     * #2819: the film goes on from a source that was ready all along. Paused, as every test that seeks
     * past the 20 s of a source that played well: a playing title has moved before it is ready, by as much
     * as the machine is slow, and the seek then falls short of them (#3014).
     */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun twoSourcesStayReadyForAsLongAsTheFilmPlaysAndTakeOverWhenItStops() {
        answerSix()
        playing('a')
        // The first of the race to open took nobody's place.
        assertNull(org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
        video.view!!.player!!.seekTo(20_000)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        assertTrue(removed().none { it in "abc" })
        PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("lost", null,
            androidx.media3.common.PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        playing('b')
        assertEquals(1, phone.asked.size)
        assertEquals(listOf('a'), removed().filter { it in "abc" })
        controller.pause().stop().destroy()
        assertTrue(removed().containsAll("abc".toList()))
    }

    /** The film stands for [seconds] while its torrent receives [rate] bytes a second; it needs a few thousand. */
    private fun stands(seconds: Int, rate: Long) = repeat(seconds) {
        received += rate
        fake.stats = """{"peers":12,"downloadSpeed":812345.6,"downloaded":$received,"files":[{},{},{"length":1000000,"received":$received}]}"""
        after(1)
    }
    private var received = 0L

    /** #5863: one that sends more than the film needs is not left at eight seconds for another that may send less. */
    @Test fun aTorrentThatCarriesTheFilmIsLeftLaterThanOneThatDoesNot() {
        answerSix()
        playing('a')
        val player = video.view!!.player!!.apply { settle() }
        assertTrue(player.duration > 0)
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        stands(12, 1_000_000)
        assertFalse('a' in removed())
        stands(5, 1_000_000)
        assertTrue('a' in removed())
        controller.pause().stop().destroy()
    }

    @Test fun aTorrentThatDoesNotCarryTheFilmIsLeftAtEightSeconds() {
        answerSix()
        playing('a')
        video.view!!.player!!.settle()
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        stands(10, 1)
        assertTrue('a' in removed())
        controller.pause().stop().destroy()
    }

    /** #4051: a stall with no backup ready retries the active torrent in place without closing it. */
    @Test fun aStallWithNoBackupReadyRetriesTheActiveTorrentInPlaceWithoutClosingIt() {
        fake.dead = "bcdef"
        answerSix()
        playing('a')
        video.view!!.player!!.settle()
        val url = video.view!!.player!!.url
        fake.stats = """{"peers":12,"downloadSpeed":0,"unique":30}"""
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        after(18)
        assertFalse("active torrent closed on first in-place stall retry", 'a' in removed())
        assertEquals(url, video.view!!.player!!.url)
        // A second stall without recovering closes the torrent and hands off to the race.
        after(18)
        assertTrue("active torrent not closed after repeated stall", 'a' in removed())
        controller.pause().stop().destroy()
    }

    /** #4048: a first stall on the last remaining torrent still retries in place before terminating playback. */
    @Test fun aStallOnTheLastTorrentRetriesInPlaceBeforeTerminating() {
        fake.create = 504
        phone.answer(torrent('a', 1).put("fileId", "file1").put("sources", JSONArray("[1,2]")).put("remaining", 1))
        idle()
        fake.create = 200
        phone.answer(torrent('b', 2).put("fileId", "file2").put("sources", JSONArray("[1,2]")).put("remaining", 0))
        playing('b')
        video.view!!.player!!.settle()
        val url = video.view!!.player!!.url
        fake.stats = """{"peers":12,"downloadSpeed":0,"unique":30}"""
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        after(18)
        assertFalse("last torrent closed on first in-place stall retry", 'b' in removed())
        assertEquals(url, video.view!!.player!!.url)
        // The only one left has its place for 2 minutes, with its torrent open (#6036), and then the play ends.
        after(90)
        assertEquals(url, video.view!!.player!!.url)
        assertFalse('b' in removed())
        after(40)
        assertNull(video.view?.player)
        assertTrue('b' in removed())
        controller.pause().stop().destroy()
    }

    /** #6036: the search closes the player, finds nothing, and the same torrent opens again where the film was. */
    @Test fun aTorrentThatStoppedOpensAgainAfterASearchThatFoundNothing() {
        phone.answer(torrent('a', 1).put("fileId", "file1").put("sources", JSONArray("[1,2]")).put("remaining", 1))
        playing('a')
        video.view!!.player!!.settle()
        fake.stats = """{"peers":12,"downloadSpeed":0,"unique":30}"""
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        val before = phone.asked.size
        for (second in 0 until 60) if (phone.asked.size == before) after(1)
        assertEquals("${removed()} ${fake.paths()}", before + 1, phone.asked.size)
        assertNull("The search closed the player", video.view?.player)
        val opened = fake.paths().count { it.endsWith("/create") }
        var held: JSONObject? = null
        for (step in 0 until 4) if (fake.paths().count { it.endsWith("/create") } == opened) {
            phone.answer(JSONObject().put("error", "no_source"))
            // The engine has not opened it, there is no player, and the phone still holds the film (#6050).
            fun waits() = phone.state().optJSONObject("loading")?.optJSONObject("held")
            waits()?.let { heard ->
                assertNull(video.view?.player)
                phone.receive(JSONObject(heard.toString()).put("type", "seek").put("position", 40_000))
                phone.receive(JSONObject(waits().toString()).put("type", "pause"))
                held = waits()
            }
            idle()
        }
        assertEquals(opened + 1, fake.paths().count { it.endsWith("/create") })
        assertTrue(video.view!!.player!!.url!!.contains("a".repeat(40)))
        assertEquals(40_000, held!!.getInt("position"))
        assertFalse(held!!.getBoolean("playing"))
        assertEquals(40_000L, openedPlayback!!.positionMs)
        assertFalse(video.view!!.player!!.playWhenReady)
        controller.pause().stop().destroy()
    }

    @Test fun aTorrentThatOpensButSendsNoVideoLosesToOneThatDoes() {
        fake.silent = "ab"
        answerSix()
        playing('c')
        assertEquals(1, phone.asked.size)
        assertTrue(removed().containsAll(listOf('a', 'b')))
        controller.pause().stop().destroy()
    }

    private fun onWifi() {
        val connectivity = phone.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork,
            org.robolectric.shadows.ShadowNetworkCapabilities.newInstance().also {
                shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI)
            })
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun onWifiTheTorrentThatPlayedWaitsForTheNextPlay() {
        onWifi()
        val stops = fake.stops
        phone.answer(torrent('a', 1))
        playing('a')
        video.view!!.player!!.seekTo(20_000)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        controller.pause().stop().destroy()
        assertTrue(removed().isEmpty())
        assertEquals(stops, fake.stops)
        phone.torrentEngine.dropWaiting(keepPlayed = false)
        assertEquals(listOf('a'), removed())
        assertEquals(stops + 1, fake.stops)
    }

    private fun film(next: Int = 1) = torrent('a', next).put("fileId", "a".repeat(64))
    /** What [playedTo] answers in its place. */
    private var kept: JSONObject? = null

    /** Plays the film to [at], with its bytes kept on the device as Media3 would, and leaves. */
    private fun playedTo(at: Long) {
        phone.answer(kept ?: film())
        playing('a')
        video.view!!.player!!.pause()
        video.view!!.player!!.seekTo(at)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        val kept = LastPlays.folder(app.cacheDir).listFiles()!!.single { it.name.endsWith(".json") }
        val url = fake.url("/" + "a".repeat(40) + "/2").toString()
        val source = VideoCache.phone(app, url, "", torrent = true,
            keptUnder = JSONObject(kept.readText()).getString("keptUnder")).createDataSource()
        source.open(androidx.media3.datasource.DataSpec(android.net.Uri.parse(url), 0, 5))
        androidx.media3.datasource.DataSourceUtil.readToEnd(source)
        source.close()
        controller.pause().stop().destroy()
        synchronized(fake.requests) { fake.requests.clear() }
    }

    private fun again(server: ((String) -> JSONObject)? = null, keepCache: Boolean = false, test: (TorrentPhone, () -> Player?) -> Unit) {
        val next = Robolectric.buildActivity(TorrentPhone::class.java, intent)
        next.get().server = server
        next.setup()
        idle()
        val stage = (next.get().findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup).getChildAt(0) as PhoneVideo
        test(next.get()) { stage.view?.player }
        next.pause().stop().destroy()
        if (!keepCache) VideoCache.clear(org.robolectric.RuntimeEnvironment.getApplication())
    }

    private val onDevice = "http://127.0.0.1:1/" + "a".repeat(40) + "/2"

    /** #2846: the picture does not wait for the server. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleThatPlayedStartsFromTheDeviceWhereItStoppedAndKeepsPlayingWhenTheServerAnswers() {
        playedTo(17_000)
        again { phone, player ->
            val first = player()!!
            assertEquals(onDevice, first.url)
            assertEquals(17_000L, first.currentPosition)
            // The server is asked meanwhile, and the engine opens the torrent after the first frame.
            assertEquals(1, phone.asked.size)
            assertFalse(fake.paths().any { it.endsWith("/create") })
            PlayerEvents.listener.onRenderedFirstFrame()
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            assertEquals(1, fake.paths().count { it.endsWith("/create") })
            phone.answer(film())
            idle()
            assertSame(first, player())
            assertEquals(1, phone.asked.size)
            val screen = phone.findViewById<ViewGroup>(android.R.id.content)
            screen.allViews.filterIsInstance<Button>().single { it.contentDescription == "Opções" }.performClick()
            assertEquals(1, screen.allViews.count { it.tag == "menu:Baixar" })
        }
    }

    private val link = "https://cdn.example/film.mkv"
    private fun debrid() = JSONObject().put("url", link).put("next", 1).put("fileId", "a".repeat(64))

    /** Plays the film from its Real-Debrid link to [at], and leaves. */
    private fun playedLinkTo(at: Long, answer: JSONObject = debrid(), listener: () -> Player.Listener = { PlayerEvents.listener }) {
        phone.answer(answer)
        idle()
        listener().onRenderedFirstFrame()
        listener().onPlaybackStateChanged(Player.STATE_READY)
        video.view!!.player!!.pause()
        video.view!!.player!!.seekTo(at)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        controller.pause().stop().destroy()
    }

    /** #2889: nor for a Real-Debrid link. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleThatPlayedFromALinkStartsFromItWhereItStoppedAndKeepsPlayingWhenTheServerAnswers() {
        playedLinkTo(17_000)
        again { phone, player ->
            val first = player()!!
            assertEquals(link, first.url)
            assertEquals(17_000L, first.currentPosition)
            assertEquals(1, phone.asked.size)
            PlayerEvents.listener.onRenderedFirstFrame()
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            phone.answer(debrid().put("url", "https://cdn.example/another-link.mkv"))
            idle()
            assertSame(first, player())
            assertEquals(1, phone.asked.size)
        }
    }

    /** What plays by itself in Portuguese, or in the original. */
    private fun profile(preferred: String) {
        hashes = false
        intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"$preferred","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
    }
    private fun listed(next: Int, file: String, vararg audio: String) =
        JSONObject().put("next", next).put("fileId", file.repeat(64)).put("resolution", 1080).put("audio", JSONArray(audio.toList()))
    private val hers get() = listed(2, "b", "pt-BR")
    /** The file that played, in English unless [audio] says another, in a list with [others]. */
    private fun JSONObject.among(vararg others: JSONObject, audio: List<String> = listOf("en")) = put("audio", JSONArray(audio))
        .put("originalAudio", JSONArray(listOf("en"))).put("sources", JSONArray(List(others.size + 1) { it + 1 }))
        .put("sourceDetails", JSONArray(listOf(listed(1, "a", *audio.toTypedArray())) + others))

    /** The server is asked, as for a last file that she did not pick, and what it says plays. */
    private fun asksFirst() = again { phone, player ->
        assertNull(player())
        val asked = phone.asked.single()
        assertEquals("a".repeat(64), asked.getString("preferredFile"))
        assertFalse(asked.has("pickedFile"))
        assertEquals("a press may have hers downloaded", true, asked.get("pressed"))
        phone.answer(JSONObject().put("advance", JSONObject().put("fileId", "b".repeat(64)).put("next", 2)
            .put("reason", "preparing").put("remaining", 0)))
        idle()
        assertNull("nor while hers is prepared", player())
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(LOOK_MS))
        assertEquals(2, phone.asked.size)
        phone.answer(debrid().put("url", "https://cdn.example/hers.mkv").put("fileId", "b".repeat(64)).put("next", 2)
            .put("audio", JSONArray(listOf("pt-BR"))))
        idle()
        assertEquals("https://cdn.example/hers.mkv", player()!!.file)
    }
    /** What it plays, which may come through the relay on this device. */
    private val Player.file get() = url.let { android.net.Uri.parse(it).takeIf { at -> at.path == "/proxy/stream" }?.getQueryParameter("d") ?: it }
    private fun startsAtOnce() = again { _, player ->
        assertEquals(link, player()!!.url)
        assertEquals(17_000L, player()!!.currentPosition)
    }

    /** #2705: English played by itself once, and hers may be there by now, or may be prepared. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileInAnotherLanguageStartsOnlyOnceTheServerWasAskedForHers() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers.put("toFetch", true)))
        asksFirst()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun norWhileAnotherFileNamesNoLanguage() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(listed(2, "b")))
        asksFirst()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun norWithNoListKept() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().put("audio", JSONArray(listOf("en"))))
        asksFirst()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun norWhileAnAddonHadStillToAnswer() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(listed(2, "b", "es")).put("more", true))
        asksFirst()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun norWhenSheAsksForTheOriginalAndItIsInAnother() {
        profile("original")
        playedLinkTo(17_000, debrid().among(hers).put("originalAudio", JSONArray(listOf("pt"))))
        asksFirst()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTorrentInAnotherLanguageWaitsForTheServerTooAndPlaysWithoutAnAnswer() {
        profile("pt-BR")
        kept = film().among(hers)
        playedTo(17_000)
        again { phone, player ->
            assertNull(player())
            assertEquals("a".repeat(64), phone.asked.single().getString("preferredFile"))
            phone.answer(JSONObject().put("error", "network_offline"))
            idle()
            assertEquals(onDevice, player()!!.url)
            assertEquals(17_000L, player()!!.currentPosition)
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun withNoAnswerTheFileInAnotherLanguagePlaysWhereItStopped() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers))
        again { phone, player ->
            assertNull(player())
            phone.answer(JSONObject().put("error", "network_timeout"))
            idle()
            assertEquals(link, player()!!.url)
            assertEquals(17_000L, player()!!.currentPosition)
        }
    }

    /** The server answered: from then on, nothing goes back to what was kept. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aSourceShePicksWithTheNetworkGoneLeavesTheFilmAsItIs() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers))
        again { phone, player ->
            phone.answer(debrid().among(hers).put("url", "https://cdn.example/hers.mkv").put("fileId", "b".repeat(64))
                .put("next", 2).put("audio", JSONArray(listOf("pt-BR"))))
            idle()
            PlayerEvents.listener.onRenderedFirstFrame()
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            val film = player()!!
            assertEquals("https://cdn.example/hers.mkv", film.file)
            val screen = phone.findViewById<ViewGroup>(android.R.id.content)
            fun tap(start: String) {
                val said = screen.allViews.filter { it.isClickable }.mapNotNull { it.contentDescription?.toString() }.toList()
                val at = requireNotNull(screen.allViews.firstOrNull { it.isClickable && it.contentDescription?.startsWith(start) == true }) { "$start in $said" }
                at.performClick()
                idle()
            }
            for (start in listOf("Qualidade: ", "Ver todas as fontes", "1080p, áudio em inglês")) tap(start)
            assertTrue(phone.asked.last().getBoolean("manual"))
            phone.answer(JSONObject().put("error", "network_offline"))
            idle()
            assertSame(film, player())
            assertEquals("https://cdn.example/hers.mkv", film.file)
            val told = screen.allViews.filterIsInstance<PickNotice>().single().text.toString()
            assertTrue(told, told.startsWith("Fonte 1 não abriu"))
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theOneShePickedStartsAtOnceInWhicheverLanguage() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers))
        phone.store.saveLastFile("bruno", "tt9000101", "a".repeat(64), picked = true)
        startsAtOnce()
    }

    /** The voice she picked in it is why she comes back to it, and no reason to ask the server first (#6156). */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun oneWithTheVoiceShePickedStartsAtOnce() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers))
        phone.store.saveLastFile("bruno", "tt9000101", "a".repeat(64), picked = true, voice = "en")
        startsAtOnce()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun oneInHerLanguageStartsAtOnce() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers, audio = listOf("en", "pt")))
        startsAtOnce()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun oneThatDoesNotSayItsLanguageStartsAtOnce() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(hers, audio = emptyList()))
        startsAtOnce()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theOnlyOneOfTheTitleStartsAtOnce() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among())
        startsAtOnce()
    }

    /** An episode of an anime (#4203): with subtitles its voice is the original, and films stay in Spanish. */
    private fun anime(mode: String, number: Int = 1) {
        hashes = false
        intent = Intent().putExtra("viewing", """{"film":"tt9050703","household":"home","attendees":["bruno"],
            "details":{"title":"Anime","anime":true},
            "episode":{"episode":"tt905073$number","season":1,"number":$number,"code":"T1E$number","title":"Dia $number"},
            "playbackProfile":{"preferredAudioLanguage":"es","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "animeAudio":"$mode","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun anAnimeWithSubtitlesWhoseLastPlayWasADubAsksForTheOriginalFirst() {
        anime("subtitled")
        playedLinkTo(17_000, debrid().among(listed(2, "b", "ja").put("toFetch", true)).put("originalAudio", JSONArray(listOf("ja"))))
        asksFirst()
    }

    private fun ownLink(mode: String, asks: String, mine: String) {
        anime(mode)
        playedLinkTo(17_000, debrid().among(listed(2, "b", "es"), audio = listOf(mine)).put("originalAudio", JSONArray(listOf("ja"))))
        anime(mode, number = 2)
        // Return to episode one on the same device, with its saved link still there.
        again(keepCache = true) { phone, player ->
            assertNull("the link is of the other episode", player())
            val asked = phone.asked.single()
            assertEquals("tt9050732", asked.getString("episodeId"))
            assertEquals(asks, asked.getString("audio"))
            assertFalse(asked.has("preferredFile"))
        }
        anime(mode)
        startsAtOnce()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun anEpisodeWithTheOriginalVoiceStartsFromItsOwnLinkAndTheNextOneAsks() = ownLink("subtitled", "original", "ja")

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aDubbedEpisodeStartsFromItsOwnLinkAndTheNextOneAsks() = ownLink("dubbed", "pt-BR", "pt-BR")

    /** #2846: what was kept says that nobody has hers. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun oneOfATitleWithNoneInHersStartsAtOnce() {
        profile("pt-BR")
        playedLinkTo(17_000, debrid().among(listed(2, "b", "es")))
        startsAtOnce()
    }

    /** "Só estes" on, with [list] as her languages. */
    private fun onlyHers(vararg list: String) {
        hashes = false
        intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"audioLanguages":${JSONArray(list.toList())},"onlyAudioLanguages":true,
            "preferredAudioLanguage":"${list.first()}","subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true}}""")
    }
    /** The player read the file's tracks, and their languages. */
    private fun tracks(vararg audio: String) {
        PlayerEvents.listener.onTracksChanged(androidx.media3.common.Tracks(audio.map {
            androidx.media3.common.Tracks.Group(androidx.media3.common.TrackGroup(it, androidx.media3.common.Format.Builder()
                .setSampleMimeType("audio/mp4a-latm").setLanguage(it).build()),
                false, intArrayOf(androidx.media3.common.C.FORMAT_HANDLED), booleanArrayOf(true))
        }))
        idle()
    }
    /** The file in English, the original, and another that says it too. */
    private val original get() = debrid().among(listed(2, "b", "en"))

    /** #5256: the file it remembers is hers, whether its tracks are read before the server's answer or after it. */
    private fun opensTheRemembered(answered: Boolean, vararg list: String) {
        onlyHers(*list)
        playedLinkTo(17_000, original)
        again(::answers) { phone, player ->
            val film = player()!!
            assertEquals(link, film.url)
            if (answered) confirmed(phone)
            tracks("en")
            assertSame(film, player())
            if (!answered) confirmed(phone)
            tracks("en")
            assertSame(film, player())
        }
    }
    private fun answers(action: String) = if (action == "resolver") original
        else JSONObject().put("position", 17_000).put("revisions", JSONArray("[2,5]"))
    /** The server's answer came, with her place: the play is like any other from here on. */
    private fun confirmed(phone: TorrentPhone) {
        phone.worker.runAll()
        idle()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theRememberedFileInTheOriginalStaysWhenItsTracksComeBeforeTheServer() = opensTheRemembered(false, "original")

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theRememberedFileInTheOriginalStaysWhenItsTracksComeAfterTheServer() = opensTheRemembered(true, "original")

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun soItDoesWithAnotherLanguageAfterTheOriginal() = opensTheRemembered(true, "original", "pt-BR")

    /** What it says is wrong: it has none of hers. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aRememberedFileThatLacksTheOriginalIsStillLeft() {
        onlyHers("original")
        playedLinkTo(17_000, original)
        again(::answers) { phone, player ->
            confirmed(phone)
            tracks("fr")
            assertNull(player())
            val left = phone.trace.steps().let { all -> List(all.length(), all::getJSONObject) }.single { it.getString("step") == LeftFile.STEP }
            assertEquals("wrong_language", left.getString("origin"))
            assertEquals("""["en"] ["en"] ["fr"]""", "${left.get("wanted")} ${left.get("advertised")} ${left.get("actual")}")
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun oneShePickedStaysWithNoOriginalToo() {
        onlyHers("original")
        playedLinkTo(17_000, original)
        phone.store.saveLastFile("bruno", "tt9000101", "a".repeat(64), picked = true)
        phone.store.setAside.add("a".repeat(64), listOf("en"))
        again(::answers) { phone, player ->
            val film = player()!!
            confirmed(phone)
            tracks("fr")
            assertSame(film, player())
        }
    }

    /** An earlier play read that it lacks the language this one looks for. */
    private fun setAside(vararg others: JSONObject) {
        playedLinkTo(17_000, debrid().among(*others))
        phone.store.setAside.add("a".repeat(64), listOf("en"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aRememberedFileSetAsideForTheOriginalDoesNotOpenFirst() = doesNotOpenFirst("original")

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun norOneSetAsideForALanguageSheNamed() = doesNotOpenFirst("en")

    private fun doesNotOpenFirst(preferred: String) {
        profile(preferred)
        setAside(listed(2, "b", "en"))
        again { phone, player ->
            assertNull(player())
            val asked = phone.asked.single()
            assertFalse(asked.has("preferredFile"))
            assertEquals("en", asked.getString("requestedAudio"))
            assertEquals("a".repeat(64), asked.getJSONArray("failedFiles").getString(0))
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun itStartsWhereItStoppedWhenTheServerDoesNotAnswer() {
        profile("original")
        setAside(listed(2, "b", "en"))
        again { phone, player ->
            assertNull(player())
            phone.answer(JSONObject().put("error", "network_timeout"))
            idle()
            assertEquals(link, player()!!.url)
            assertEquals(17_000L, player()!!.currentPosition)
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun itStartsAtOnceWhenNoOtherCanHaveTheLanguage() {
        profile("original")
        setAside(listed(2, "b", "es"))
        startsAtOnce()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun setAsideForAnotherLanguageItStartsAtOnce() {
        profile("original")
        playedLinkTo(17_000, original)
        phone.store.setAside.add("a".repeat(64), listOf("pt"))
        startsAtOnce()
    }

    /** #3653: what the device kept plays only when it is of the quality she picked for the title. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleThatStartsFromTheDeviceRespectsTheQualityShePicked() {
        val detail = JSONObject().put("next", 1).put("fileId", "a".repeat(64)).put("resolution", 720)
        playedLinkTo(17_000, debrid().put("sources", JSONArray("[1]")).put("sourceDetails", JSONArray().put(detail)))
        val kept = KeptQualities(org.robolectric.RuntimeEnvironment.getApplication())
        kept.keep("home", "bruno", "tt9000101", 720)
        again { phone, player ->
            assertEquals(link, player()!!.url)
            assertEquals(720, phone.asked.single().getInt("exactQuality"))
            assertEquals("a".repeat(64), phone.asked.single().getString("preferredFile"))
        }
        kept.keep("home", "bruno", "tt9000101", 1080)
        again { phone, player ->
            assertNull(player())
            assertEquals(1080, phone.asked.single().getInt("exactQuality"))
            assertFalse(phone.asked.single().has("preferredFile"))
        }
    }

    /** #3621: the bytes the device kept are plenty ahead, and say nothing of what the network carries. */
    @Config(shadows = [PausedTitle::class, EarlyUpgradeTest.Waiting::class])
    @Test fun aTitleThatStartedFromTheDeviceKeepsItsPicture() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        val network = app.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        fun detail(n: Int, file: String, height: Int) = JSONObject().put("next", n).put("fileId", file.repeat(64))
            .put("resolution", height).put("audio", JSONArray().put("en"))
        fun listed() = debrid().put("audio", JSONArray().put("en")).put("sources", JSONArray("[1,2]"))
            .put("sourceDetails", JSONArray(listOf(detail(1, "a", 480), detail(2, "b", 1080))))
        val events = { EarlyUpgradeTest.Waiting.listener }
        EarlyUpgradeTest.Waiting.ahead = 0
        playedLinkTo(17_000, listed(), events)
        EarlyUpgradeTest.Waiting.ahead = 50_000
        again({ if (it == "resolver") listed() else JSONObject().put("position", 17_000).put("revisions", JSONArray("[2,5]")) }) { phone, player ->
            phone.torrents = mapOf("b".repeat(64) to listed().put("next", 2).put("fileId", "b".repeat(64)).put("url", "https://cdn.example/higher.mkv"))
            val first = player()!!
            events().onRenderedFirstFrame()
            events().onPlaybackStateChanged(Player.STATE_READY)
            phone.worker.runAll()
            idle()
            repeat(5) {
                player()!!.settle()
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
            }
            assertSame(first, player())
            assertEquals(emptyList<String>(), phone.alternatives)
        }
    }

    /** #3612: Real-Debrid is not asked for the bytes the last play left. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleThatPlayedFromALinkStartsFromTheBytesTheDeviceKept() {
        val asked = java.util.Collections.synchronizedList(mutableListOf<String>())
        val host = okhttp3.mockwebserver.MockWebServer()
        host.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
            override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest): okhttp3.mockwebserver.MockResponse {
                asked += request.getHeader("Range").orEmpty()
                return okhttp3.mockwebserver.MockResponse().setResponseCode(206)
                    .setHeader("Content-Range", "bytes 0-7/8").setBody("abcdefgh")
            }
        }
        host.start()
        intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"original","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        fun from(path: String) = debrid().put("url", host.url(path).toString())
        phone.answer(from("/first.mkv"))
        idle()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        controller.pause().stop().destroy()
        assertTrue(asked.isNotEmpty())
        fun file() = LastPlays.folder(org.robolectric.RuntimeEnvironment.getApplication().cacheDir)
            .listFiles()!!.single { it.name.endsWith(".json") }
        val under = JSONObject(file().readText()).getString("keptUnder")
        asked.clear()
        fun server(action: String) = if (action == "resolver") from("/second.mkv")
            else JSONObject().put("position", 0).put("revisions", JSONArray("[2,5]"))
        again(::server) { phone, player ->
            assertEquals(host.url("/first.mkv").toString(), player()!!.url)
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            // Windows does not rename over a file, as Android does.
            assertTrue(file().delete())
            // The subtitles are looked up again, from the same bytes.
            phone.worker.runAll()
            idle()
            // One byte opens the way to what the device lacks (#3687).
            assertEquals(emptyList<String>(), asked.filter { it != "bytes=0-0" })
            val kept = JSONObject(file().readText())
            assertEquals(under, kept.getString("keptUnder"))
            assertEquals(host.url("/second.mkv").toString(), kept.getString("url"))
        }
        host.shutdown()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aKeptLinkThatNoLongerAnswersIsSearchedForAgain() {
        playedLinkTo(17_000)
        again { phone, player ->
            assertEquals(link, player()!!.url)
            PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException(
                "gone", null, androidx.media3.common.PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS))
            idle()
            assertNull(player())
            assertEquals(2, phone.asked.size)
        }
    }

    /** #4331: she did not pick this gravação de cinema, so it does not come back by itself. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aRecordingThatPlayedByItselfBeforeIsSearchedForAgain() {
        val file = JSONObject().put("next", 1).put("fileId", "a".repeat(64)).put("camera", true)
        playedLinkTo(17_000, debrid().put("sourceDetails", JSONArray().put(file)))
        again { phone, player ->
            assertNull(player())
            assertEquals(1, phone.asked.size)
        }
    }

    /** All that is known is that she chose it, or its language (#4323). */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aRecordingOnlyKnownAsPickedIsSearchedForAgain() {
        val file = JSONObject().put("next", 1).put("fileId", "a".repeat(64)).put("camera", true)
        playedLinkTo(17_000, debrid().put("sourceDetails", JSONArray().put(file)))
        FinderStore(org.robolectric.RuntimeEnvironment.getApplication()) { key }
            .saveLastFile("bruno", "tt9000101", "a".repeat(64), picked = true)
        again { phone, player ->
            assertNull(player())
            assertEquals(1, phone.asked.size)
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aRefusalFromTheServerStopsWhatTheDevicePlays() {
        playedTo(17_000)
        again { phone, player ->
            assertEquals(onDevice, player()!!.url)
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            phone.answer(JSONObject().put("error", "age_rating").put("status", 403))
            idle()
            assertNull(player())
        }
        // Nor does it start the next time.
        again { _, player -> assertNull(player()) }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun withoutTheBytesOrTheTorrentTheTitlePlaysAsOnAFirstTime() {
        playedTo(17_000)
        fake.create = 504
        again { phone, player ->
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(3))
            assertNull(player())
            assertEquals(JSONArray().put("a".repeat(64)).toString(), phone.asked.last().getJSONArray("failedFiles").toString())
            // The bytes went with the cache: nothing else starts by itself either.
            assertEquals(2, phone.asked.size)
        }
        again { phone, player ->
            assertNull(player())
            assertEquals(1, phone.asked.size)
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aPlaceAnotherDeviceLeftIsFollowedAndThisDevicesOwnIsNot() {
        playedTo(17_000)
        fun server(position: Int) = { action: String ->
            if (action == "resolver") film() else JSONObject().put("position", position).put("revisions", JSONArray("[2,5]"))
        }
        again(server(45_000)) { phone, player ->
            assertEquals(17_000L, player()!!.currentPosition)
            phone.worker.runAll()
            idle()
            assertEquals(45_000L, player()!!.currentPosition)
        }
    }

    @Test fun theNextEpisodeStartsFromTheTorrentTheLastOnePlayedFrom() {
        intent.putExtra("viewing", """{"film":"tt9000200","household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9000202","season":1,"number":2,"code":"T1E2","title":"Dois"}}""")
        phone.store.saveShowTorrent("bruno", "tt9000200", "c".repeat(40))
        fake.silent = "abdef"
        answerSix()
        // Asked for first, ahead of better ranked ones.
        assertEquals("filec", phone.alternatives.first())
        playing('c')
        controller.pause().stop().destroy()
    }

    private fun ready() {
        idle()
        video.view!!.player!!.settle()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    /** A D-pad step along the bar, towards the side with room (a saved position may resume at the end). */
    private fun scrubbed(): Boolean {
        val bar = screen.allViews.filterIsInstance<android.widget.SeekBar>().single { it.contentDescription == "Posição de reprodução" }
        bar.requestFocus()
        val key = if (bar.progress < bar.max) android.view.KeyEvent.KEYCODE_DPAD_RIGHT else android.view.KeyEvent.KEYCODE_DPAD_LEFT
        bar.onKeyDown(key, android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, key))
        return screen.allViews.filterIsInstance<android.widget.ImageView>().single { it.tag == "seek-thumbnail" }.isShown
    }

    private fun after(seconds: Long) = shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(seconds))

    @Test fun aTorrentsThumbnailsAreReadFromTheEngineOnceTheFilmIsAhead() {
        PlayerEvents.held = PlayerEvents.Held(19_000)
        phone.answer(torrent('d', 1))
        ready()
        after(30)
        assertTrue(phone.frames.opened.isEmpty())
        PlayerEvents.held = PlayerEvents.Held(20_000)
        after(1)
        assertEquals(listOf(fake.url("/" + "d".repeat(40) + "/2").toString()), phone.frames.opened)
        assertEquals(6, phone.frames.times.size)
        assertTrue(scrubbed())
        controller.pause().stop().destroy()
    }

    /** She jumps after the first frame: the film has nothing to play until the part she asked for comes. */
    @Test fun aJumpGivesTheNetworkBackToTheFilm() {
        PlayerEvents.held = PlayerEvents.Held(40_000)
        phone.answer(torrent('d', 1))
        phone.frames.onFrame = {
            PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
            after(1)
            phone.frames.onFrame = {}
        }
        ready()
        after(2)
        assertEquals(1, phone.frames.times.size)
        PlayerEvents.held = PlayerEvents.Held(5_000)
        after(2)
        assertEquals(1, phone.frames.times.size)
        PlayerEvents.held = PlayerEvents.Held(20_000)
        after(1)
        assertEquals(6, phone.frames.times.size)
        controller.pause().stop().destroy()
    }

    /** #3719: the engine counts all it gets of the torrent, and a thumbnail's bytes kept a stuck film on. */
    @Test fun aJumpEndsTheThumbnailBeingRead() {
        PlayerEvents.held = PlayerEvents.Held(40_000)
        phone.answer(torrent('d', 1))
        var ended = false
        phone.frames.onFrame = {
            fun at(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
            PlayerEvents.listener.onPositionDiscontinuity(at(2_000), at(30_000), Player.DISCONTINUITY_REASON_SEEK)
            ended = phone.frames.stop.cancelled
            phone.frames.onFrame = {}
        }
        ready()
        after(2)
        assertTrue(ended)
        controller.pause().stop().destroy()
    }

    /** Near the end, or with a file too heavy for the player's memory, 20 seconds ahead never come. */
    @Test fun aFilmThatHoldsAllItCanHasThumbnailsToo() {
        // A jump empties the player before it asks for more.
        PlayerEvents.held = PlayerEvents.Held(0, loading = false, state = Player.STATE_BUFFERING)
        phone.answer(torrent('d', 1))
        ready()
        after(1)
        assertTrue(phone.frames.opened.isEmpty())
        PlayerEvents.held = PlayerEvents.Held(6_000, loading = false)
        after(1)
        assertEquals(6, phone.frames.times.size)
        controller.pause().stop().destroy()
    }

    @Test fun aRealDebridLinksThumbnailsAreReadOnThisDeviceThroughTheEngine() {
        val link = "https://28.download.real-debrid.com/d/ABCDEF/Film.2026.mkv"
        phone.answer(JSONObject().put("url", link).put("next", 1).put("sources", JSONArray().put(1)))
        ready()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        // The engine relays the link (#1942): the frames come through it, like the video's bytes.
        val read = phone.frames.opened.single().toHttpUrlOrNull()!!
        assertEquals("/proxy/stream", read.encodedPath)
        assertEquals(link, read.queryParameter("d"))
        assertTrue(scrubbed())
        controller.pause().stop().destroy()
    }

    /** #3724: the new source has nothing to spare yet, and the bar is not empty. */
    @Test fun afterAChangeOfSourceTheBarStillHasItsThumbnails() {
        PlayerEvents.held = PlayerEvents.Held(40_000)
        phone.answer(torrent('d', 1))
        ready()
        after(1)
        assertEquals(6, phone.frames.times.size)
        PlayerEvents.held = PlayerEvents.Held(5_000)
        for (start in listOf("Qualidade: ", "Ver todas as fontes"))
            screen.allViews.single { it.isShown && it.contentDescription?.startsWith(start) == true }.performClick()
        screen.allViews.filterIsInstance<SourceCardView>().single { it.isShown && it.contentDescription.startsWith("Fonte 2") }.performClick()
        idle()
        phone.answer(torrent('b', 2))
        idle()
        ready()
        idle()
        ready()
        after(1)
        assertEquals(6, phone.frames.times.size)
        assertTrue(scrubbed())
        controller.pause().stop().destroy()
    }

    @Test fun theNextEpisodeShowsNoThumbnailOfTheLastOne() {
        intent.putExtra("viewing", """{"film":"tt9000200","household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9000202","season":1,"number":2,"code":"T1E2","title":"Dois"}}""")
        PlayerEvents.held = PlayerEvents.Held(40_000)
        phone.answer(torrent('d', 1).put("nextEpisode",
            JSONObject("""{"episode":"tt9000203","season":1,"number":3,"code":"T1E3","title":"Três"}""")))
        ready()
        after(1)
        assertTrue(scrubbed())
        PlayerEvents.held = PlayerEvents.Held(5_000)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        after(11)
        assertEquals("tt9000203", phone.asked.last().getString("episodeId"))
        phone.answer(torrent('b', 1))
        ready()
        after(1)
        assertFalse(scrubbed())
        controller.pause().stop().destroy()
    }
}
