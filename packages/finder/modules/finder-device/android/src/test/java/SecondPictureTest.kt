package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.AlertDialog
import android.app.Application
import android.content.Intent
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.view.Surface
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.core.widget.doAfterTextChanged
import androidx.media3.common.C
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
import org.robolectric.shadows.ShadowAlertDialog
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
    /** The same film with voices in German and English, and subtitles in Portuguese and English. */
    private val languages = File(checkNotNull(javaClass.classLoader!!.getResource("languages.mkv")).toURI()).readBytes()
    /** The same film with a picture 240 lines tall, as the second file is listed. */
    private val small = file.copyOf().also { bytes ->
        val size = listOf(0xb0, 0x81, 0x20, 0xba, 0x81, 0x20).map { it.toByte() }
        val at = (0..bytes.size - size.size).first { from -> size.indices.all { bytes[from + it] == size[it] } }
        bytes[at + size.lastIndex] = 0xf0.toByte()
    }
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

    /** The second file's quality, in the open panel. */
    private fun ViewingActivity.row() = screen().allViews.filterIsInstance<Button>()
        .first { (it.tag as? String)?.startsWith("quality:") == true && it.text.contains("240p") }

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
                         player: Class<out PickOverTheFilmTest.Searching> = PickOverTheFilmTest.Searching::class.java,
                         start: JSONObject = source(1, heights)): PickOverTheFilmTest.Searching {
        decoders.have(twoPictures, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(player, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.answer(start)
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

    /** The one at this place of all the sources. */
    private fun ViewingActivity.picksSource(at: Int) {
        quality().performClick()
        idle()
        screen().allViews.first { it.isShown && it.contentDescription?.startsWith("Ver todas as fontes") == true }.performClick()
        idle()
        screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[at - 1].performClick()
        idle()
    }

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun changes(tv: Boolean) {
        // The second file is 240 lines tall, as it is listed.
        val heights = listOf(1080, 240)
        others["/2.mkv"] = small
        val viewing = watching(tv, heights)
        val film = viewing.pictures().single()
        viewing.quality().performClick()
        idle()
        assertTrue(viewing.row().text.endsWith("a confirmar"))
        viewing.row().performClick()
        viewing.answer(source(2, heights))
        idle()
        val (next) = viewing.pictures().filter { it !== film }
        assertEquals("Too small to see", FileBeside.SIDE, next.layoutParams.width)
        assertNotNull("The film goes on", film.player)
        viewing.turnsTo(next, film)
        // The picture it showed beside the film counts (#4672).
        viewing.quality().performClick()
        idle()
        assertTrue(viewing.row().text.toString(), viewing.row().text.endsWith("já tocou"))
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
        // Robolectric can advance the clock inside idle too. Keep the samples 500 ms apart on the handler's clock.
        val started = android.os.SystemClock.uptimeMillis()
        var waited = 0L
        while (asked.size == before && waited < 70_000) {
            waited += 500
            idle((started + waited - android.os.SystemClock.uptimeMillis()).coerceAtLeast(0))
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

    private fun JSONObject.listed(n: Int) = getJSONArray("sourceDetails").getJSONObject(n - 1)
    private fun JSONObject.inEnglish(vararg files: Int) = apply { files.forEach { listed(it).put("audio", JSONArray().put("en")) } }
    private val nothing get() = JSONObject().put("error", "no_source")
    private fun ViewingActivity.said() = screen().allViews.filterIsInstance<PickNotice>().single().takeIf { it.isShown }?.text?.toString()

    /** What may take the place of the film goes by the order of the languages, and not by the height alone (#4669): over a
     * film in hers, one of 480p in another language never does. */
    @Test fun aFileInAnotherLanguageIsNoneThatWaitsOverAFilmInHers() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        assertEquals(20_000L, viewing.leavesAfter(source(2, heights).inEnglish(3)))
    }

    /** Even the preferred audio cannot make a higher file eligible without consent (#5589). */
    @Test fun aHigherFileInHersDoesNotShortenTheFixedQualityTrial() {
        val heights = listOf(1080, 480, 720)
        val viewing = watching(tv = true, heights, start = source(1, heights).inEnglish(1).put("audio", JSONArray().put("en")))
        assertEquals(20_000L, viewing.leavesAfter(source(2, heights).inEnglish(1)))
    }

    @Test fun aFileIsNotLeftSoonerForOneThatHasToBeDownloaded() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        assertEquals(20_000L, viewing.leavesAfter(source(2, heights).apply { listed(3).put("toFetch", true) }))
    }

    /** The debrid's download is waited for past the minute, and the file has its time from when it is there. */
    @Test fun aDownloadThatIsWaitedForHasNoneOfTheTenSeconds() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        silent += "/2.mkv"
        viewing.picks("480p")
        val preparing = source(2, heights).apply {
            remove("url")
            listed(2).put("toFetch", true)
            put("advance", JSONObject().put("fileId", id(2)).put("next", 2).put("reason", "preparing").put("remaining", 0))
        }
        repeat(8) {
            val before = viewing.asked.size
            viewing.answer(preparing)
            idle(LOOK_MS)
            assertEquals("look $it", before + 1, viewing.asked.size)
            assertEquals(listOf(film), viewing.pictures())
        }
        assertEquals(10_000L, viewing.waits(source(2, heights)))
        assertEquals("""["${id(2)}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.answer(source(3, heights))
        idle()
        viewing.turnsTo(viewing.pictures().single { it !== film }, film)
        surfaces.forEach(Surface::release)
    }

    /** It was slow, and nothing refused it: its quality stays in the list, and another pick asks for it again (#4672). */
    @Test fun aSilentFileIsOnlySetAside() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        assertEquals(20_000L, viewing.leavesAfter(source(2, heights).apply { listed(3).put("resolution", 360) }))
        viewing.answer(nothing)
        idle()
        assertEquals("480p não abriu. Continua em 1080p.", viewing.said())
        val offer = ShadowAlertDialog.getLatestAlertDialog()
        assertTrue(offer.isShowing)
        offer.getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
        idle()
        // What comes after the end opens nothing.
        viewing.answer(source(3, heights))
        idle(1_000)
        assertEquals(listOf(film), viewing.pictures())
        val before = viewing.asked.size
        viewing.picks("480p")
        assertEquals(before + 1, viewing.asked.size)
        assertEquals(480, viewing.asked.last().getInt("exactQuality"))
        assertEquals("[]", viewing.asked.last().getJSONArray("failedFiles").toString())
    }

    @Test fun aSilentRelayThatPlaysDirectlyIsLeftOutOfNothing() {
        val viewing = silentRelay()
        val film = viewing.pictures().single()
        viewing.answer(nothing)
        idle()
        viewing.turnsTo(viewing.pictures().single { it !== film }, film)
        idle(1_000)
        silent += "/1.mkv"
        val asked = viewing.asked.size
        viewing.picks("1080p")
        idle(21_000)
        assertTrue(viewing.asked.size > asked)
        assertEquals("[]", viewing.asked[asked].getJSONArray("failedFiles").toString())
        surfaces.forEach(Surface::release)
    }

    @Test fun whyADownloadWasNotWaitedForIsSaidAfterTheLastFileWasRead() {
        val viewing = silentRelay()
        val film = viewing.pictures().single()
        silent += "/22.mkv"
        viewing.answer(source(3, listOf(1080, 480, 480)).apply { remove("url") }
            .put("advance", JSONObject().put("fileId", id(3)).put("next", 3).put("reason", "preparing").put("remaining", 0).put("unknown", true)))
        idle(19_000)
        assertEquals("The link is read first", 2, viewing.pictures().size)
        idle(2_000)
        assertEquals(listOf(film), viewing.pictures())
        assertEquals("$UNKNOWN_PREPARATION 480p não abriu. Continua em 1080p.", viewing.said())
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
        // READY can still describe the position before the initial seek. Drain
        // the paused player before the other file chooses its first keyframe.
        val player = film.player!!
        player.settle()
        assertEquals(5_000L, player.currentPosition)
        player.playWhenReady = true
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
        // keyframes.mkv has a keyframe every four seconds. A seek before
        // the first buffered keyframe would legitimately read the file again.
        assertEquals(film.player!!.currentPosition / 4_000, next.player!!.currentPosition / 4_000)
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

    /** The film goes on to 12 s, playing if it [plays], and its decoder breaks there. */
    private fun ViewingActivity.breaks(film: PlayerView, plays: Boolean = false) {
        val player = film.player as ExoPlayer
        player.seekTo(12_000)
        until("the film jumps") { player.playbackState == Player.STATE_READY }
        player.playWhenReady = plays
        player.createMessage { _, _ ->
            throw ExoPlaybackException.createForUnexpected(RuntimeException("The decoder broke"), PlaybackException.ERROR_CODE_DECODING_FAILED)
        }.send()
        until("the film is gone") { film.player == null }
    }

    /** All that the notice over the film says from here on; nothing is the notice gone. */
    private fun ViewingActivity.notices() = mutableListOf<String>().also { told ->
        screen().allViews.filterIsInstance<PickNotice>().single().doAfterTextChanged { told += "$it" }
    }

    private fun ViewingActivity.texts() = screen().allViews.filterIsInstance<TextView>().filter { it.isShown }.map { "${it.text}" }.toList()

    private fun ViewingActivity.option(row: String, label: String) {
        screen().allViews.filterIsInstance<Button>().single { it.contentDescription == "Opções" }.performClick()
        screen().allViews.single { it.isShown && it.tag == "menu:$row" }.performClick()
        screen().allViews.filterIsInstance<Button>().single { it.isShown && it.text == label }.performClick()
        screen().allViews.filterIsInstance<Button>().singleOrNull { it.isShown && it.contentDescription == "Fechar" }?.performClick()
        idle()
    }

    /** The tracks that play, by language: not the ones that a play of hers starts with by itself, German and Portuguese. */
    private fun PlayerView.chosen() = listOf(C.TRACK_TYPE_AUDIO, C.TRACK_TYPE_TEXT).map { type ->
        player!!.currentTracks.groups.filter { it.type == type && it.isSelected }.map { it.getTrackFormat(0).language }
    }

    private fun ViewingActivity.track(panel: String, language: String) {
        fun android.view.View.said(text: String) = allViews.first { it.isShown && it.contentDescription?.startsWith(text) == true }
        screen().said(panel).performClick()
        idle()
        // The TV has shortcuts of the same names under the panel (#3954).
        screen().allViews.filterIsInstance<PlayerPanel>().single().said(language).performClick()
        idle()
        screen().allViews.filterIsInstance<Button>().singleOrNull { it.isShown && it.contentDescription == "Fechar" }?.performClick()
        idle()
    }

    /** The answer says both languages of [languages]. */
    private fun JSONObject.inBoth() = apply {
        put("audio", JSONArray(listOf("de", "en")))
        for (n in 1..2) listed(n).put("audio", JSONArray(listOf("de", "en")))
    }

    /** As it was: the place, playing or paused, the speed, the voice and the subtitle; and one change. */
    private fun entersAsTheFilmWas(tv: Boolean, plays: Boolean, twoPictures: Boolean) {
        for (n in 1..2) others["/$n.mkv"] = languages
        val viewing = watching(tv, twoPictures = twoPictures, start = source(1).inBoth())
        val film = viewing.pictures().single()
        assertEquals(listOf(listOf("de"), listOf("pt")), film.chosen())
        viewing.track("Voz", "Inglês")
        viewing.track("Legenda", "Inglês")
        assertEquals(listOf(listOf("en"), listOf("en")), film.chosen())
        viewing.option("Velocidade", "1,5×")
        val told = viewing.notices()
        val answers = CountDownLatch(1)
        late["/2.mkv"] = answers
        viewing.picks("480p")
        val asked = viewing.asked.size
        viewing.answer(source(2).inBoth())
        idle()
        assertEquals(if (twoPictures) 2 else 1, viewing.pictures().size)
        // Read the decoder's last position and the replacement's seek before it starts moving at 1.5x.
        var stoppedAt: Long? = null
        var resumedAt: Long? = null
        if (plays) {
            val original = film.player!!
            original.addListener(object : Player.Listener {
                override fun onPlayerErrorChanged(error: PlaybackException?) {
                    if (error != null) stoppedAt = original.currentPosition
                }
            })
            viewing.pictures().single { it !== film }.player!!.addListener(object : Player.Listener {
                override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                    if (reason == Player.DISCONTINUITY_REASON_SEEK) resumedAt = new.positionMs
                }
            })
        }
        viewing.breaks(film, plays)
        answers.countDown()
        viewing.until("the file takes over") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        val player = viewing.pictures().single().player!!
        assertEquals(host.url("/2.mkv").toString(), player.currentMediaItem!!.localConfiguration!!.uri.toString())
        if (plays) {
            val from = checkNotNull(stoppedAt)
            assertTrue("The film reached the requested position", from >= 12_000L)
            assertEquals("The replacement seeks to the point of failure", from, resumedAt)
        } else assertEquals(12_000L, player.currentPosition)
        // [PausedFile] opens a file of its own paused.
        if (twoPictures) assertEquals(plays, player.playWhenReady)
        assertEquals(1.5f, player.playbackParameters.speed)
        assertEquals(listOf(listOf("en"), listOf("en")), viewing.pictures().single().chosen())
        assertEquals("Nothing else is looked for", asked, viewing.asked.size)
        assertEquals(listOf("Mudando para 480p…", ""), told)
        surfaces.forEach(Surface::release)
    }

    @Test fun onTheTvTheFileEntersPlayingAsTheFilmThatBroke() = entersAsTheFilmWas(tv = true, plays = true, twoPictures = true)
    @Test fun onTheTvTheFileEntersPausedAsTheFilmThatBroke() = entersAsTheFilmWas(tv = true, plays = false, twoPictures = true)
    @Test fun onThePhoneTheFileEntersPlayingAsTheFilmThatBroke() = entersAsTheFilmWas(tv = false, plays = true, twoPictures = true)
    @Test fun onThePhoneTheFileEntersPausedAsTheFilmThatBroke() = entersAsTheFilmWas(tv = false, plays = false, twoPictures = true)
    @Test fun withOneDecoderTheFileOpensWhereTheFilmBroke() = entersAsTheFilmWas(tv = true, plays = false, twoPictures = false)

    /** The film broke, and the download that she waits for goes on: it is said on the screen of the title, past the minute,
     * and the file opens where the film stopped (#4669). */
    private fun aDownloadGoesOnWithoutTheFilm(tv: Boolean) {
        val heights = listOf(1080, 480)
        val viewing = watching(tv, heights)
        val film = viewing.pictures().single()
        viewing.picks("480p")
        val preparing = source(2, heights).apply {
            remove("url")
            listed(2).put("toFetch", true)
            put("advance", JSONObject().put("fileId", id(2)).put("next", 2).put("reason", "preparing").put("remaining", 0))
        }
        fun looks() {
            val before = viewing.asked.size
            viewing.answer(preparing)
            idle(LOOK_MS)
            assertEquals(before + 1, viewing.asked.size)
        }
        looks()
        viewing.breaks(film)
        repeat(8) { looks() }
        assertEquals(480, viewing.asked.last().getInt("exactQuality"))
        assertEquals("""["${id(1)}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertTrue("${viewing.texts()}", preparingNote(WaitsOver.STARTS) in viewing.texts())
        viewing.answer(source(2, heights))
        viewing.until("the file opens") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        val player = viewing.pictures().single().player!!
        assertEquals(host.url("/2.mkv").toString(), player.currentMediaItem!!.localConfiguration!!.uri.toString())
        assertEquals(12_000L, player.currentPosition)
        surfaces.forEach(Surface::release)
    }

    @Test fun onTheTvADownloadGoesOnWithoutTheFilmAndOpensWhereItStopped() = aDownloadGoesOnWithoutTheFilm(tv = true)
    @Test fun onThePhoneADownloadGoesOnWithoutTheFilmAndOpensWhereItStopped() = aDownloadGoesOnWithoutTheFilm(tv = false)

    /** The 10 s of a file with no picture (#4808) go on when the film breaks, and the next one opens where it stopped. */
    @Test fun aSilentFileGivesWayInTenSecondsWithoutTheFilmToo() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        silent += "/2.mkv"
        viewing.picks("480p")
        val asked = viewing.asked.size
        viewing.answer(source(2, heights))
        idle(5_000)
        viewing.breaks(film)
        assertEquals(asked, viewing.asked.size)
        idle(5_500)
        assertEquals(asked + 1, viewing.asked.size)
        viewing.answer(source(3, heights))
        viewing.until("the next one opens") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        assertEquals(12_000L, viewing.pictures().single().player!!.currentPosition)
        surfaces.forEach(Surface::release)
    }

    /** The minute of the pick ends with no answer: with no film to keep, the title's other files have their turn there. */
    @Test fun theMinuteOfAPickEndsWithoutTheFilmToo() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights)
        val film = viewing.pictures().single()
        viewing.picks("480p")
        val asked = viewing.asked.size
        val late = viewing.answer
        idle(5_000)
        viewing.breaks(film)
        idle(50_000)
        assertEquals(asked, viewing.asked.size)
        idle(5_500)
        assertEquals(asked + 1, viewing.asked.size)
        // The answer to the pick that ended opens nothing.
        late(source(2, heights))
        idle(1_000)
        assertEquals(emptyList<PlayerView>(), viewing.pictures())
        viewing.answer(source(3, heights))
        viewing.until("another one opens") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        val player = viewing.pictures().single().player!!
        assertEquals(host.url("/3.mkv").toString(), player.currentMediaItem!!.localConfiguration!!.uri.toString())
        assertEquals(12_000L, player.currentPosition)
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

    /** What waited in the film's player goes with it (#4998): the file opens as the title at once, and not beside no film. */
    @Test fun aFilmThatBreaksWithAFileInMemoryOpensItAtOnce() {
        val viewing = watching(tv = true, twoPictures = false)
        val film = viewing.pictures().single()
        val answers = CountDownLatch(1)
        late["/2.mkv"] = answers
        viewing.picks("480p")
        val asked = viewing.asked.size
        viewing.answer(source(2))
        idle(200)
        viewing.breaks(film)
        val at = android.os.SystemClock.elapsedRealtime()
        idle()
        val player = viewing.pictures().single().player!!
        assertTrue(android.os.SystemClock.elapsedRealtime() - at < 100)
        assertEquals(host.url("/2.mkv").toString(), player.reads)
        assertEquals("Its link is not asked for again", asked, viewing.asked.size)
        answers.countDown()
        viewing.until("it plays") { player.playbackState == Player.STATE_READY }
        assertEquals(12_000L, player.currentPosition)
    }

    /** It does not open in the place of the film: the next one has its turn, though she chose this one by hand. */
    @Test fun aFileInMemoryThatDoesNotOpenAfterTheFilmBrokeLeavesTheTurnToTheNext() {
        val heights = listOf(1080, 480, 480)
        val viewing = watching(tv = true, heights, twoPictures = false)
        val film = viewing.pictures().single()
        val answers = CountDownLatch(1)
        late["/2.mkv"] = answers
        others["/2.mkv"] = ByteArray(2_000)
        viewing.picksSource(2)
        val asked = viewing.asked.size
        viewing.answer(source(2, heights))
        idle(200)
        viewing.breaks(film)
        answers.countDown()
        viewing.until("the next is asked for") { viewing.asked.size > asked }
        viewing.answer(source(3, heights))
        viewing.until("it plays") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        assertEquals(host.url("/3.mkv").toString(), viewing.pictures().single().player!!.reads)
    }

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
