package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.content.Intent
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.view.Surface
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import androidx.media3.ui.PlayerView
import java.io.File
import java.time.Duration
import java.util.concurrent.CountDownLatch
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import org.junit.After
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadows.ShadowLog
import org.robolectric.util.ReflectionHelpers

/** Opens the title's own file, paused. */
@Implements(TitlePlayback::class)
class PausedFile {
    @RealObject lateinit var real: TitlePlayback
    @Implementation fun open(media: Player, url: String, subtitles: List<ExternalSubtitle>) {
        real.adopt(url, subtitles)
        media.setMediaItem(MediaItem.fromUri(url), real.positionMs)
        media.playWhenReady = false
    }
}

/** On a device with room for two pictures, a quality she picks is on the screen with no wait (#4616). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedFile::class])
class SecondPictureTest {
    @get:Rule val screens = Screens()
    @get:Rule val decoders = Decoders()
    private val surfaces = mutableListOf<Surface>()

    private val file = File(checkNotNull(javaClass.classLoader!!.getResource("keyframes.mkv")).toURI()).readBytes()
    /** The paths the host takes a request for and never answers. */
    private val silent = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    /** The paths the host answers only once told to. */
    private val late = java.util.concurrent.ConcurrentHashMap<String, CountDownLatch>()
    /** The paths of the files that are not the usual one. */
    private val others = java.util.concurrent.ConcurrentHashMap<String, ByteArray>()
    /** Each request the host got: its path, and the bytes it asked for. */
    private val seen = java.util.concurrent.ConcurrentLinkedQueue<Pair<String?, String?>>()
    /** Those of the player: the thumbnails of the title in play read their own blocks. */
    private fun requests(path: String) = seen.filter { it.first == path }.map { it.second } - "bytes=0-131071"
    /** How many times [player] began to read its file, from the host or from what the device keeps of it. */
    private fun readings(player: Player) = intArrayOf(0).also {
        (player as ExoPlayer).addAnalyticsListener(object : AnalyticsListener {
            override fun onLoadStarted(time: AnalyticsListener.EventTime, load: LoadEventInfo, media: MediaLoadData) { it[0]++ }
        })
    }
    /** The files' host, on this machine: it gives the film from the byte it is asked for. */
    private val host = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                seen += request.path to request.getHeader("Range")
                if (request.path in silent) return MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
                late[request.path]?.await()
                val file = others[request.path] ?: file
                val from = request.getHeader("Range")?.removePrefix("bytes=")?.substringBefore('-')?.toIntOrNull() ?: 0
                return MockResponse().setResponseCode(206).setHeader("Accept-Ranges", "bytes")
                    .setHeader("Content-Range", "bytes $from-${file.size - 1}/${file.size}")
                    .setBody(Buffer().write(file, from, file.size - from))
            }
        }
    }
    @After fun close() = host.shutdown()

    private fun id(n: Int) = "$n".repeat(64)
    private fun source(n: Int, heights: List<Int> = listOf(1080, 480)) = JSONObject().put("url", host.url("/$n.mkv").toString()).put("next", n).put("fileId", id(n))
        .put("audio", JSONArray().put("de")).put("sources", JSONArray(heights.indices.map { it + 1 }))
        .put("sourceDetails", JSONArray(heights.mapIndexed { i, height ->
            JSONObject().put("next", i + 1).put("fileId", id(i + 1)).put("resolution", height).put("audio", JSONArray().put("de"))
        }))

    private fun ViewingActivity.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun ViewingActivity.pictures() = screen().allViews.filterIsInstance<PlayerView>().toList()
    private fun ViewingActivity.quality() =
        screen().allViews.filterIsInstance<Button>().first { it.contentDescription?.startsWith("Qualidade: ") == true }

    /** Until [what], in steps of [ms] of the test's clock, giving each player a surface as a screen would. The clock stands
     * still while [reads] loads its file, so the film does not go on by how busy the machine is. */
    private fun ViewingActivity.until(step: String, ms: Long = 10, reads: ExoPlayer? = null, what: () -> Boolean) {
        val given = mutableSetOf<Player>()
        val end = System.currentTimeMillis() + 10_000
        while (!what()) {
            assertTrue("$step: ${pictures().map { it.player?.playbackState to it.player?.playerError }}", System.currentTimeMillis() < end)
            pictures().mapNotNull { it.player }.filter(given::add).forEach {
                it.setVideoSurface(Surface(SurfaceTexture(0)).also(surfaces::add))
            }
            reads?.let { shadowOf(it.playbackLooper).idle() }
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(if (reads?.isLoading == true) 0 else ms))
            Thread.sleep(5)
        }
    }

    /** The film is in 1080p, 5 s in, with files of [heights] in its list. */
    private fun watching(tv: Boolean, heights: List<Int> = listOf(1080, 480), twoPictures: Boolean = true,
                         player: Class<out PickOverTheFilmTest.Searching> = PickOverTheFilmTest.Searching::class.java): PickOverTheFilmTest.Searching {
        decoders.have(twoPictures, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(player, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.answer(source(1, heights))
        viewing.until("it opens") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        val film = viewing.pictures().single()
        film.player!!.seekTo(5_000)
        viewing.until("the film jumps") { film.player!!.playbackState == Player.STATE_READY }
        return viewing
    }

    private fun ViewingActivity.picks(label: String) {
        quality().performClick()
        idle()
        screen().allViews.first { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.contains(label) }.performClick()
        idle()
    }

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun changes(tv: Boolean) {
        val viewing = watching(tv)
        val film = viewing.pictures().single()
        viewing.picks("480p")
        viewing.answer(source(2))
        idle()
        val (next) = viewing.pictures().filter { it !== film }
        assertEquals("Too small to see", FileBeside.SIDE, next.layoutParams.width)
        assertNotNull("The film goes on", film.player)
        viewing.turnsTo(next, film)
        surfaces.forEach(Surface::release)
    }

    private fun ViewingActivity.turnsTo(next: PlayerView, film: PlayerView) {
        until("the picture changes") { pictures() == listOf(next) }
        assertNull("The film's player is gone", film.player)
        assertEquals(ViewGroup.LayoutParams.MATCH_PARENT, next.layoutParams.width)
        assertEquals(Player.STATE_READY, next.player!!.playbackState)
        assertEquals(5_000L, next.player!!.currentPosition)
    }

    /** She picked 480p, whose first file gives nothing: how long until the server is asked for the next. */
    private fun PickOverTheFilmTest.Searching.leavesAfter(answer: JSONObject): Long {
        silent += "/2.mkv"
        picks("480p")
        return waits(answer)
    }

    private fun PickOverTheFilmTest.Searching.waits(answer: JSONObject): Long {
        val before = asked.size
        answer(answer)
        idle()
        var waited = 0L
        while (asked.size == before && waited < 70_000) {
            idle(500)
            waited += 500
        }
        return waited
    }

    /** Plays torrents too, each with bytes that are no video. */
    class Sharing : PickOverTheFilmTest.Searching() {
        init { searching = true }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
    }

    @Test fun theReasonNamesTheKindOfSourceAndNotTheFile() {
        val heights = listOf(1080, 480, 480, 480)
        val viewing = watching(tv = true, heights, player = Sharing::class.java)
        silent += "/3.mkv"
        assertEquals(10_000L, viewing.leavesAfter(source(2, heights).put("linkId", "RD2")))
        assertEquals(10_000L, viewing.waits(source(3, heights)))
        val asked = viewing.asked.size
        viewing.answer(source(4, heights).apply { remove("url") }
            .put("torrent", JSONObject().put("infoHash", "4".repeat(40)).put("fileIdx", 0)))
        viewing.until("the torrent is left") { viewing.asked.size > asked }
        viewing.answer(JSONObject().put("error", "no_source"))
        // Nothing else is left: the link of the first, which the engine relayed, is read directly, and is silent too.
        idle(21_000)
        val steps = viewing.sent.first { it.getString("code") != "reported" }.getJSONArray("steps")
        val left = List(steps.length(), steps::getJSONObject).filter { it.getString("step") == "pick" }
        assertEquals(listOf("debrid", "link", "torrent", "debrid"), left.map { it.getString("route") })
        assertEquals(listOf("media_stalled", "media_stalled"), left.take(2).map { it.getString("reason") })
        assertEquals(setOf("step", "reason", "route", "ago"), left.flatMap { it.keys().asSequence() }.toSet())
        // The device's own log says it too, with how long it took: a pick that ends well sends no report.
        val said = ShadowLog.getLogsForTag("FinderOpening").map { it.msg }.filter { it.startsWith("pick left") }
        val lines = listOf("debrid, media_stalled, in 100\\d\\d", "link, media_stalled, in 100\\d\\d", "torrent, media_\\w+, in \\d+",
            "debrid, media_stalled, in 200\\d\\d")
        assertTrue("$said", said.size == lines.size && said.zip(lines).all { (line, like) -> Regex("pick left $like ms").matches(line) })
    }

    /** The others listed are the one in play, which ends the pick, and one that nothing here plays. */
    @Test fun theLastFileThatMayTakeOverKeepsItsTime() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val last = source(2, heights)
        last.getJSONArray("sourceDetails").getJSONObject(2).put("unplayable", true)
        assertEquals(20_000L, viewing.leavesAfter(last))
    }

    @Test fun withOneDecoderAFileKeepsItsTime() {
        val heights = listOf(1080, 480, 480)
        assertEquals(20_000L, watching(tv = true, heights, twoPictures = false).leavesAfter(source(2, heights)))
    }

    /** Its link by the app's engine gives nothing, and the same link read directly is not one more wait. */
    @Test fun aSilentFileOfTheEnginesRelayIsNotTriedAgain() {
        val heights = listOf(1080, 480, 480)
        val relayed = source(2, heights).put("relay", "d".repeat(40)).put("direct", host.url("/1.mkv").toString())
        assertEquals(10_000L, watching(tv = true, heights).leavesAfter(relayed))
    }

    /** She picked 480p, whose only file gave nothing by the engine's relay. */
    private fun silentRelay(): PickOverTheFilmTest.Searching {
        val heights = listOf(1080, 480, 480)
        val relayed = source(2, heights).put("relay", "d".repeat(40)).put("direct", host.url("/22.mkv").toString())
        return watching(tv = true, heights).also { assertEquals(10_000L, it.leavesAfter(relayed)) }
    }

    /** More of the same bytes by its other link would end the same way. */
    @Test fun aFileWhoseFirstPictureIsTooFarGivesWayAndItsOtherLinkIsNotRead() {
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(ActivityManager::class.java)).setMemoryClass(192)
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        others["/2.mkv"] = farPicture(megabytes = 40)
        viewing.picks("480p")
        val asked = viewing.asked.size
        val far = source(2, heights).put("relay", "d".repeat(40)).put("direct", host.url("/22.mkv").toString())
        // The last that may take over, so it is not left for being silent.
        far.getJSONArray("sourceDetails").getJSONObject(2).put("unplayable", true)
        viewing.answer(far)
        viewing.until("the file is left") { viewing.asked.size > asked }
        assertEquals("The film stays", listOf(film), viewing.pictures())
        val said = ShadowLog.getLogsForTag("FinderOpening").map { it.msg }.filter { it.startsWith("pick left") }
        assertTrue("$said", said.single().contains("media_too_far"))
    }

    @Test fun theLinkOfASilentRelayIsReadDirectlyOnceNothingElseIsLeft() {
        val viewing = silentRelay()
        val film = viewing.pictures().single()
        val asked = viewing.asked.size
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        viewing.turnsTo(viewing.pictures().single { it !== film }, film)
        assertEquals(asked, viewing.asked.size)
        surfaces.forEach(Surface::release)
    }

    @Test fun theLinkOfASilentRelayIsReadDirectlyOnlyOnce() {
        val viewing = silentRelay()
        val film = viewing.pictures().single()
        silent += "/22.mkv"
        val asked = viewing.asked.size
        viewing.answer(JSONObject().put("error", "no_source"))
        idle(19_000)
        assertEquals("The last one has the time of a last file", 2, viewing.pictures().size)
        idle(2_000)
        assertEquals(listOf(film), viewing.pictures())
        idle(5_000)
        assertEquals(listOf(film), viewing.pictures())
        assertEquals(asked, viewing.asked.size)
    }

    @Test fun theLinkOfASilentRelayIsNotReadAfterTheMinute() {
        val viewing = silentRelay()
        val film = viewing.pictures().single()
        idle(51_000)
        assertEquals(listOf(film), viewing.pictures())
        viewing.answer(JSONObject().put("error", "no_source"))
        idle(1_000)
        assertEquals(listOf(film), viewing.pictures())
    }

    /** The server may give the same file by a link that opens. */
    @Test fun aKeptLinkThatGivesNothingIsAskedForAgainAndItsFileDidNotFail() {
        val viewing = watching(tv = true)
        val film = viewing.pictures().single()
        viewing.picks("480p")
        viewing.answer(source(2))
        idle()
        viewing.turnsTo(viewing.pictures().single { it !== film }, film)
        idle(1_000)
        silent += "/1.mkv"
        val asked = viewing.asked.size
        viewing.picks("1080p")
        idle(9_500)
        assertEquals(asked, viewing.asked.size)
        idle(1_000)
        assertEquals(asked + 1, viewing.asked.size)
        assertEquals("[]", viewing.asked.last().getJSONArray("failedFiles").toString())
        surfaces.forEach(Surface::release)
    }

    @Test fun aSourcePickedByHandIsWaitedFor() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        silent += "/2.mkv"
        viewing.quality().performClick()
        idle()
        viewing.screen().allViews.first { it.isShown && it.contentDescription?.startsWith("Ver todas as fontes") == true }.performClick()
        idle()
        viewing.screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
        idle()
        viewing.answer(source(2, heights))
        idle(58_000)
        assertEquals("Still beside the film", 2, viewing.pictures().size)
        idle(3_000)
        assertEquals(listOf(film), viewing.pictures())
    }

    /** The second decoder fails late: the way of one decoder starts then, with all of its own time. */
    @Test @Config(shadows = [PausedFile::class, PlayerEvents::class])
    fun aFileWithNoRoomBesideTheFilmStartsItsTimeAgain() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        silent += "/2.mkv"
        viewing.picks("480p")
        val before = viewing.asked.size
        viewing.answer(source(2, heights))
        idle(8_000)
        PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("full", null,
            androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED))
        idle(19_000)
        assertEquals(before, viewing.asked.size)
        idle(2_000)
        assertEquals(before + 1, viewing.asked.size)
    }

    @Test fun aSilentFileBesideTheFilmGivesWayInTenSeconds() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        val player = film.player
        assertEquals(10_000L, viewing.leavesAfter(source(2, heights)))
        assertEquals("""["${id(2)}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertSame("The film keeps its picture and sound", player, film.player)
        assertEquals("and its place", 5_000L, player!!.currentPosition)
        viewing.answer(source(3, heights))
        idle()
        viewing.turnsTo(viewing.pictures().single { it !== film }, film)
        surfaces.forEach(Surface::release)
    }

    /** Reported failure 67: the file waited at another place than the one where the film's decoder broke. */
    private fun goesOnFromWhereTheFilmBroke(tv: Boolean) {
        val viewing = watching(tv)
        val film = viewing.pictures().single()
        val answers = CountDownLatch(1)
        late["/2.mkv"] = answers
        viewing.picks("480p")
        viewing.answer(source(2))
        idle()
        val next = viewing.pictures().single { it !== film }
        film.player!!.seekTo(12_000)
        viewing.until("the film jumps") { film.player!!.playbackState == Player.STATE_READY }
        (film.player as ExoPlayer).createMessage { _, _ ->
            throw ExoPlaybackException.createForUnexpected(RuntimeException("The decoder broke"), PlaybackException.ERROR_CODE_DECODING_FAILED)
        }.send()
        viewing.until("the film is gone") { film.player == null }
        assertEquals("The file waits where the film was", 5_000L, next.player!!.currentPosition)
        answers.countDown()
        viewing.until("the file takes over") {
            next.layoutParams.width == ViewGroup.LayoutParams.MATCH_PARENT && next.player?.playbackState == Player.STATE_READY
        }
        assertEquals(12_000L, next.player!!.currentPosition)
        idle(1_000)
        assertFalse("${viewing.sent}", viewing.sent.any { it.getString("code") == "seek_elsewhere" })
        surfaces.forEach(Surface::release)
    }

    @Test fun onTheTvAFilmThatBreaksGoesOnFromItsPlaceInTheFileBeside() = goesOnFromWhereTheFilmBroke(tv = true)
    @Test fun onThePhoneAFilmThatBreaksGoesOnFromItsPlaceInTheFileBeside() = goesOnFromWhereTheFilmBroke(tv = false)

    /** The decoder of [player] breaks, and [then] once it did. */
    private fun ViewingActivity.breaks(player: Player, then: () -> Unit = {}) {
        var broke = false
        player.addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                broke = true
                then()
            }
        })
        (player as ExoPlayer).createMessage { _, _ ->
            throw ExoPlaybackException.createForUnexpected(RuntimeException("The decoder broke"), PlaybackException.ERROR_CODE_DECODING_FAILED)
        }.send()
        until("the decoder broke", ms = 1) { broke }
    }

    /** She picked 480p as the film goes on, and that file shows its picture beside it, ahead of the film. */
    private fun waitsAhead(tv: Boolean): Triple<PickOverTheFilmTest.Searching, PlayerView, PlayerView> {
        val viewing = watching(tv)
        val film = viewing.pictures().single()
        film.player!!.playWhenReady = true
        // It waits a second ahead, whatever the file of the test before this one took.
        ReflectionHelpers.setStaticField(FileBeside::class.java, "usualMs", 600L)
        viewing.picks("480p")
        viewing.answer(source(2))
        idle()
        val next = viewing.pictures().single { it !== film }
        var pictured = false
        next.player!!.addListener(object : Player.Listener { override fun onRenderedFirstFrame() { pictured = true } })
        viewing.until("the picture beside the film", ms = 1, reads = next.player as ExoPlayer) { pictured && next.player!!.playbackState == Player.STATE_READY }
        assertTrue("${next.player!!.currentPosition}", next.player!!.currentPosition > film.player!!.currentPosition + 200)
        return Triple(viewing, film, next)
    }

    private fun ViewingActivity.noRoom() = trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
        .filter { it.getString("step") == "pick" && it.getString("reason") == "no_room" }.map { it.optString("origin") }

    /** #4967: the film goes on, and the change ends with one decoder from what the file already held (#5004). */
    private fun endsWithOneDecoder(tv: Boolean) {
        val (viewing, film, next) = waitsAhead(tv)
        val asked = requests("/2.mkv")
        val again = readings(next.player!!)
        var before = 0L
        viewing.breaks(next.player!!) { before = checkNotNull(film.player) { "The film goes on" }.currentPosition }
        viewing.until("the file takes over") {
            film.player?.let { before = it.currentPosition }
            next.layoutParams.width == ViewGroup.LayoutParams.MATCH_PARENT && next.player?.playbackState == Player.STATE_READY
        }
        assertEquals("From the film's place", before.toDouble(), next.player!!.currentPosition.toDouble(), 400.0)
        assertEquals("It is not read again", asked, requests("/2.mkv"))
        assertEquals("Nor from the device", 0, again[0])
        viewing.until("the film's view goes") { viewing.pictures() == listOf(next) }
        assertEquals(listOf("media_decoding_failed"), viewing.noRoom())
        assertEquals("Nothing is blamed", emptyList<JSONObject>(), viewing.sent)
        surfaces.forEach(Surface::release)
    }

    @Test fun onTheTvAChangeWhoseSecondDecoderBreaksEndsWithOne() = endsWithOneDecoder(tv = true)
    @Test fun onThePhoneAChangeWhoseSecondDecoderBreaksEndsWithOne() = endsWithOneDecoder(tv = false)

    /** The film's decoder breaks as the file waits ahead of it: that one goes back to the film's place, in what it holds. */
    @Test fun aFilmWhoseDecoderBreaksGoesOnInTheFileBesideWithNothingReadAgain() {
        val (viewing, film, next) = waitsAhead(tv = true)
        val asked = requests("/2.mkv")
        val again = readings(next.player!!)
        val player = film.player!!
        viewing.breaks(player)
        viewing.until("the film is gone") { film.player == null }
        val place = player.currentPosition
        viewing.until("the file takes over") {
            next.layoutParams.width == ViewGroup.LayoutParams.MATCH_PARENT && next.player?.playbackState == Player.STATE_READY
        }
        assertEquals(place.toDouble(), next.player!!.currentPosition.toDouble(), 400.0)
        assertEquals("It is not read again", asked, requests("/2.mkv"))
        assertEquals("Nor from the device", 0, again[0])
        assertEquals(listOf("media_decoding_failed"), viewing.noRoom())
        // The film's file did nothing wrong: she may go back to it by the link it has.
        val before = viewing.asked.size
        viewing.until("it is said") { "mudando" !in viewing.quality().contentDescription }
        viewing.picks("1080p")
        viewing.until("the film's file is back") { viewing.pictures().singleOrNull()?.player?.reads == host.url("/1.mkv").toString() }
        assertEquals("The server is not asked for another", before, viewing.asked.size)
        surfaces.forEach(Surface::release)
    }

    /** Both decoders break, one after the other: what the file holds is still there for the film's last point. */
    @Test fun withBothDecodersBrokenTheFileGoesOnFromTheFilmsLastPoint() {
        val (viewing, film, next) = waitsAhead(tv = true)
        val asked = requests("/2.mkv")
        val again = readings(next.player!!)
        val player = film.player!!
        // The film's right after it: nothing took over yet.
        viewing.breaks(next.player!!) { viewing.breaks(player) }
        viewing.until("the film is gone") { film.player == null }
        val place = player.currentPosition
        viewing.until("the file takes over") {
            next.layoutParams.width == ViewGroup.LayoutParams.MATCH_PARENT && next.player?.playbackState == Player.STATE_READY
        }
        assertEquals(place.toDouble(), next.player!!.currentPosition.toDouble(), 400.0)
        assertEquals("It is not read again", asked, requests("/2.mkv"))
        assertEquals("Nor from the device", 0, again[0])
        surfaces.forEach(Surface::release)
    }

    @Test fun anotherPickAfterTheSecondDecoderBrokeLetsTheFileGo() {
        val (viewing, film, next) = waitsAhead(tv = true)
        val held = next.player as ExoPlayer
        viewing.breaks(held) {
            // Beside a film that stands still, the file waits a moment before it takes over.
            film.player!!.playWhenReady = false
            viewing.picks("1080p")
        }
        viewing.until("its view goes") { viewing.pictures() == listOf(film) }
        viewing.until("its player goes") { !held.playbackLooper.thread.isAlive }
        assertNotNull(film.player)
        assertEquals(host.url("/1.mkv").toString(), film.player!!.reads)
        surfaces.forEach(Surface::release)
    }

    @Test fun theTvTurnsToThePictureThatIsReady() = changes(tv = true)
    @Test fun thePhoneTurnsToThePictureThatIsReady() = changes(tv = false)

    private val Player.reads get() = currentMediaItem?.localConfiguration?.uri.toString()

    /** With one decoder the film's own player goes on with the file, which waited in memory (#5003). */
    private fun changesAlone(tv: Boolean) {
        val viewing = watching(tv, twoPictures = false)
        val film = viewing.pictures().single()
        val player = film.player!!
        viewing.picks("480p")
        viewing.answer(source(2))
        idle()
        assertEquals("No other picture on the stage", listOf(film), viewing.pictures())
        viewing.until("the player turns to it") { player.reads == host.url("/2.mkv").toString() && player.playbackState == Player.STATE_READY }
        assertSame(player, viewing.pictures().single().player)
        assertEquals(5_000L, player.currentPosition)
        viewing.until("it is said") { "mudando" !in viewing.quality().contentDescription }
        assertFalse(player.playWhenReady)
        surfaces.forEach(Surface::release)
    }

    @Test fun onTheTvOneDecoderGoesOnWithTheFileInMemory() = changesAlone(tv = true)
    @Test fun onThePhoneOneDecoderGoesOnWithTheFileInMemory() = changesAlone(tv = false)

    @Test fun aFileThatDoesNotOpenInMemoryLeavesTheFilmAndTheNextOneIsTried() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights, twoPictures = false)
        val player = viewing.pictures().single().player!!
        others["/2.mkv"] = ByteArray(2_000)
        viewing.picks("480p")
        val asked = viewing.asked.size
        viewing.answer(source(2, heights))
        viewing.until("the next is asked for") { viewing.asked.size > asked }
        assertEquals(host.url("/1.mkv").toString(), player.reads)
        assertEquals(5_000L, player.currentPosition)
        viewing.answer(source(3, heights))
        viewing.until("the player turns to it") { player.reads == host.url("/3.mkv").toString() && player.playbackState == Player.STATE_READY }
        assertEquals(5_000L, player.currentPosition)
    }

    /** The one player goes from file to file, and what listened to the film before hears no more. */
    @Test fun oneChangeAfterAnotherKeepsThePlayerAndThePlace() {
        val viewing = watching(tv = true, twoPictures = false)
        val player = viewing.pictures().single().player!!
        for ((label, n) in listOf("480p" to 2, "1080p" to 1, "480p" to 2)) {
            viewing.picks(label)
            // One that played already has its link.
            if (viewing.asked.size > 0 && n == 2 && player.reads != host.url("/2.mkv").toString()) runCatching { viewing.answer(source(n)) }
            viewing.until("$label plays") { player.reads == host.url("/$n.mkv").toString() && player.playbackState == Player.STATE_READY }
            viewing.until("$label is said") { "mudando" !in viewing.quality().contentDescription }
            assertEquals(5_000L, player.currentPosition)
        }
        assertEquals(1, viewing.pictures().size)
    }

    @Test fun anotherPickMeanwhileIsTheOneThatPlays() {
        val heights = listOf(1080, 480, 360)
        val viewing = watching(tv = true, heights, twoPictures = false)
        val player = viewing.pictures().single().player!!
        silent += "/2.mkv"
        viewing.picks("480p")
        viewing.answer(source(2, heights))
        idle(200)
        viewing.picks("360p")
        viewing.answer(source(3, heights))
        viewing.until("the player turns to it") { player.reads == host.url("/3.mkv").toString() && player.playbackState == Player.STATE_READY }
        assertEquals(5_000L, player.currentPosition)
        assertEquals(1, viewing.pictures().size)
    }

    @Test fun closingWhileAFileWaitsInMemoryLetsItGo() {
        val viewing = watching(tv = true, twoPictures = false)
        val player = viewing.pictures().single().player!!
        silent += "/2.mkv"
        viewing.picks("480p")
        viewing.answer(source(2))
        idle(200)
        viewing.finish()
        idle(1_000)
        assertNotEquals(host.url("/2.mkv").toString(), player.reads)
    }

    @Test fun aDeviceShortOfMemoryKeepsNoFileInIt() {
        val viewing = watching(tv = true, twoPictures = false)
        shadowOf(viewing.getSystemService(ActivityManager::class.java)).setIsLowRamDevice(true)
        val before = viewing.pictures().single().player!!
        viewing.picks("480p")
        viewing.answer(source(2))
        viewing.until("another player opens it") { viewing.pictures().singleOrNull()?.player.let { it != null && it !== before && it.playbackState == Player.STATE_READY } }
        assertEquals(5_000L, viewing.pictures().single().player!!.currentPosition)
    }
}
