package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.net.NetworkCapabilities
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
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
import org.robolectric.shadow.api.Shadow.directlyOn
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.shadows.ShadowToast
import java.time.Duration

/** A play that began in a lower quality moves to a higher one by itself, once, soon after it starts (#3251). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, EarlyUpgradeTest.Waiting::class])
class EarlyUpgradeTest {
    @get:Rule val screens = Screens()

    /** Hands over the activity's listener, and waits for bytes that do not come when told to. */
    @Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
    class Waiting {
        companion object {
            lateinit var listener: Player.Listener
            var episodeTracks: Tracks? = null
            var stuck = false
            var wantsPlay = true
            var ahead = 50_000L
        }
        @RealObject lateinit var real: ExoPlayer
        @Implementation fun addListener(value: Player.Listener) { listener = value }
        @Implementation fun getPlaybackState(): Int = if (stuck) Player.STATE_BUFFERING else directlyOn(real, IMPL, "getPlaybackState")
        @Implementation fun getCurrentTracks(): Tracks = episodeTracks ?: directlyOn(real, IMPL, "getCurrentTracks")
        @Implementation fun getVideoFormat(): Format? = episodeTracks?.groups?.first()?.let { group ->
            group.getTrackFormat((0 until group.length).first { group.isTrackSelected(it) })
        } ?: directlyOn(real, IMPL, "getVideoFormat")
        @Implementation fun getTotalBufferedDuration(): Long = ahead
        // PausedTitle freezes the decoder clock. Both watch and stops simulate a viewer pressing play.
        @Implementation fun getPlayWhenReady() = wantsPlay
    }

    class Viewing : ViewingActivity() {
        internal var window: SimulatedWindow? = SimulatedWindow()
        internal override fun renderedChange(ready: FileTrial.Ready) = window?.check(true) ?: super.renderedChange(ready)

        // The test window is independent of Robolectric's small default display.
        var output = 3840 to 2160
        override fun outputSize() = output
        override val requests by lazy { offline(store) }
        internal val readsByUrl = mutableMapOf<String, RaceCancel>()
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            if (reads != null) readsByUrl[url] = reads
            return FoundSubtitles(emptyList())
        }
        override val torrentEngine by lazy { if (torrents) TorrentEngine(engine, OkHttpClient()) else null }
        override var torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
        var holdPreview: (() -> Unit)? = null
        var previewAt: Long? = null
        var previewVoice: String? = "de"
        /** The languages after it, of a file read in memory: none of its tracks is selected yet. */
        var previewOthers = emptyList<String>()
        /** The better file keeps up at once: BetterFileOverTheFilmTest has how it gets ready (#5442). */
        override fun betterTrial(done: (Result<FileTrial.Ready>) -> Unit, start: () -> Trial): Trial? {
            holdPreview?.let { it(); return null }
            val tracks = previewVoice?.let { first ->
                val voices = listOf(first) + previewOthers
                Tracks(voices.mapIndexed { index, voice ->
                    val format = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(voice).build()
                    Tracks.Group(TrackGroup("$index", format), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(previewOthers.isEmpty()))
                })
            } ?: Tracks.EMPTY
            done(Result.success(FileTrial.Ready(tracks, previewAt)))
            return null
        }
        /** What is got ready beside the video, by file, and its answer. */
        val beside = linkedMapOf<String, (JSONObject) -> Unit>()
        internal val stops = mutableListOf<RaceCancel>()
        val probes = mutableListOf<JSONObject>()
        /** What is asked of the list alone, and its answer. */
        val lists = mutableListOf<Pair<JSONObject, (JSONObject) -> Unit>>()
        override fun requestAlternative(body: JSONObject, cancel: RaceCancel?, done: (JSONObject) -> Unit) {
            if (body.optBoolean("list")) lists += JSONObject(body.toString()) to done
            else {
                cancel?.let { stops += it }
                probes += body
                beside[body.getString("expectedFile")] = done
            }
        }
    }

    private companion object {
        const val IMPL = "androidx.media3.exoplayer.ExoPlayerImpl"
        val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val engine = FakeEngine()
        /** Whether the device has the engine, which then relays a link too. */
        var torrents = false
    }

    private data class File(val n: Int, val height: Int, val audio: String = "de", val torrent: Boolean = false,
                            /** Its second voice. */ val also: String? = null) {
        val voices get() = JSONArray(listOfNotNull(audio, also))
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
        fun detail() = JSONObject().put("next", n).put("fileId", id).put("resolution", height).put("audio", voices)
            .also { if (torrent) it.put("torrent", hash()) }
        fun hash() = JSONObject().put("infoHash", "$n".repeat(40)).put("fileIdx", 2).put("trackers", JSONArray())
    }

    private var files = emptyList<File>()
    private fun answer(file: File) = JSONObject().put("next", file.n).put("fileId", file.id).put("audio", file.voices)
        .put("sources", JSONArray(files.map { it.n })).put("sourceDetails", JSONArray(files.map { it.detail() }))
        .also { if (file.torrent) it.put("torrent", file.hash()) else it.put("url", file.url) }

    private val connectivity get() = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
    private fun connected(transport: Int) = shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork,
        ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(transport) })

    @Before fun onWifi() {
        torrents = false
        synchronized(engine.requests) { engine.requests.clear() }
        connected(NetworkCapabilities.TRANSPORT_WIFI)
    }
    @After fun reset() {
        Waiting.episodeTracks = null
        Waiting.stuck = false
        Waiting.wantsPlay = true
        Waiting.ahead = 50_000L
        engine.stats = """{"peers":12,"downloadSpeed":812345.6,"unique":30}"""
    }

    /** The first of [listed] plays, as the resolver answers it. */
    private var title = "tt9000101"
    private fun playing(vararg listed: File, tv: Boolean = true, cap: Int = 2160, original: String? = null, episode: Boolean = false,
                        asks: String = "de", remembers: Int? = null): Viewing {
        files = listed.toList()
        remembers?.let { KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", title, it) }
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode) """"episode":{"episode":"tt9050713","season":2,"number":1,"code":"T2E1","title":"Winter"},""" else ""
        val viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing", """{"film":"$title",$item"household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"$asks","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "maxResolution":$cap,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        if (!tv) viewing.output = 1920 to 1080
        val first = answer(listed[0])
        if (original != null) first.put("originalAudio", JSONArray().put(original))
        // Start in Full HD before the slower add-on lists a separate UHD file.
        if (episode) first.put("more", true).put("sources", JSONArray().put(listed[0].n))
            .put("sourceDetails", JSONArray().put(listed[0].detail()))
        viewing.answer(first)
        idle()
        plays()
        if (episode) {
            viewing.lists.single().second(JSONObject().put("sources", JSONArray(files.map { it.n }))
                .put("sourceDetails", JSONArray(files.map { it.detail() })))
            idle()
        }
        return viewing
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun plays() {
        Waiting.listener.onRenderedFirstFrame()
        Waiting.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun fails() {
        Waiting.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
    }
    private fun Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    /** [seconds] of video go by. */
    private fun Viewing.watch(seconds: Int) = repeat(seconds) {
        player().seekTo(player().currentPosition + 1000)
        // A seek still on its way counts as a stall.
        player().settle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
    }
    private fun Viewing.gotReady(file: File) {
        beside.getValue(file.id)(answer(file))
        idle()
    }
    private fun Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun Viewing.quality(label: String) {
        openQuality()
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun Viewing.openQuality() = tap { it.contentDescription?.startsWith("Qualidade: ") == true }
    private fun Viewing.sources() {
        openQuality()
        tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
    }

    private val hd = File(1, 720)
    private val fullHd = File(1, 1080)
    private val fourK = File(2, 2160)

    private fun improvingEpisode(hdAvailable: Boolean = false, tv: Boolean = true, small: Boolean = false,
                                 episode: Boolean = true): Pair<Viewing, TrackGroup> {
        val viewing = playing(fullHd, fourK, original = "de", episode = episode, tv = tv)
        val player = viewing.player()
        fun picture(width: Int, height: Int) = Format.Builder().setSampleMimeType("video/avc")
            .setWidth(width).setHeight(height).setAverageBitrate(height * 1000).build()
        val pictures = mutableListOf(picture(1920, 1080), picture(3840, 2160),
            picture(7680, 4320), picture(2560, 1440).buildUpon().setCodecs("avc1.640033").build())
        if (hdAvailable) pictures += picture(1280, 720)
        val video = TrackGroup(*pictures.toTypedArray())
        val sound = TrackGroup(Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("de").build())
        Waiting.episodeTracks = Tracks(listOf(
            Tracks.Group(video, true, IntArray(video.length) { C.FORMAT_HANDLED }, BooleanArray(video.length) { it == 0 }),
            Tracks.Group(sound, false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))))
        if (small) viewing.output = 1280 to 720
        Waiting.wantsPlay = false
        viewing.watch(2)
        assertNull(player.trackSelectionParameters.overrides[video])
        Waiting.wantsPlay = true
        viewing.watch(2)
        assertEquals(fullHd.url, player.url)
        assertEquals(4000L, player.currentPosition)
        assertTrue(viewing.beside.isEmpty())
        return viewing to video
    }

    @Test fun repeatedDrainsRequireLongerRecoveryInsideTheSameVideoGroup() {
        val (viewing, video) = improvingEpisode(hdAvailable = true)
        val player = viewing.player()
        fun tracks() = player.trackSelectionParameters.overrides[video]?.trackIndices
        viewing.watch(11)
        for (seconds in listOf(4, 8, 16)) {
            Waiting.ahead = 12_000
            viewing.watch(1)
            assertEquals(listOf(4), tracks())
            Waiting.ahead = 24_000
            if (seconds == 8) {
                viewing.watch(3)
                viewing.jump(21_000)
            }
            viewing.watch(seconds)
            assertEquals(listOf(4), tracks())
            viewing.watch(1)
            assertEquals(listOf(0, 1, 4), tracks())
        }
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun aMoviePinsItsCurrentPictureWhenOriginalSpeechIsNoLongerConfirmed() {
        val (viewing, video) = improvingEpisode(hdAvailable = true, episode = false)
        val player = viewing.player()
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        val commentary = TrackGroup(Format.Builder().setSampleMimeType("audio/mp4a-latm")
            .setLanguage("de").setRoleFlags(C.ROLE_FLAG_COMMENTARY).build())
        Waiting.episodeTracks = Tracks(listOf(checkNotNull(Waiting.episodeTracks).groups.first(),
            Tracks.Group(commentary, false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))))
        viewing.watch(1)
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
        assertSame(player, viewing.player())
    }

    @Test fun aDrainOnAnOutputBelowEveryTrackRelievesUhdWithFullHd() {
        val (viewing, video) = improvingEpisode()
        val player = viewing.player()
        val sound = checkNotNull(Waiting.episodeTracks).groups.last()
        Waiting.episodeTracks = Tracks(listOf(Tracks.Group(video, true,
            IntArray(video.length) { C.FORMAT_HANDLED }, BooleanArray(video.length) { it == 1 }), sound))
        viewing.output = 1280 to 720
        viewing.watch(1)
        Waiting.ahead = 12_000
        viewing.watch(1)
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
    }

    @Test fun aLateResizeDropsFullHdAndAnExternalOutputRestoresUhdWithoutRestarting() {
        val (viewing, video) = improvingEpisode(hdAvailable = true)
        val player = viewing.player()
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.watch(30)
        viewing.output = 1280 to 720
        viewing.watch(1)
        assertEquals(listOf(4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.output = 2560 to 1440
        viewing.watch(1)
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
        assertEquals(36_000L, player.currentPosition)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun aSmallWindowCanStartWithOnlyOneCompatibleLowerRendition() {
        val (viewing, video) = improvingEpisode(hdAvailable = true, small = true)
        assertEquals(listOf(4), viewing.player().trackSelectionParameters.overrides[video]?.trackIndices)
    }

    @Test fun anExternalDisplayCanFirstEnableUhdAfterThirtySeconds() {
        val (viewing, video) = improvingEpisode(tv = false)
        val player = viewing.player()
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.watch(30)
        viewing.output = 2560 to 1440
        viewing.watch(1)
        assertEquals(listOf(0, 1), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.output = 1280 to 720
        viewing.watch(1)
        // There is no compatible HD rendition in this group.
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
    }

    @Test fun anEpisodeCanImproveOnlyInsideItsAdaptiveVideoGroup() {
        val (viewing, video) = improvingEpisode(hdAvailable = true)
        val player = viewing.player()
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        Waiting.wantsPlay = false
        Waiting.listener.onPlayWhenReadyChanged(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
        Waiting.wantsPlay = true
        Waiting.listener.onPlayWhenReadyChanged(true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        viewing.watch(1)
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.output = 1280 to 720
        viewing.watch(1)
        assertEquals(listOf(4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
        assertEquals(6000L, player.currentPosition)
    }

    @Test fun aSeekStillLetsTheEpisodeFollowASmallerWindow() {
        val (viewing, video) = improvingEpisode(hdAvailable = true)
        val player = viewing.player()
        viewing.jump(20_000L)
        assertEquals(listOf(0), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.output = 1280 to 720
        viewing.watch(1)
        assertEquals(listOf(4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
        assertEquals(21_000L, player.currentPosition)
    }

    @Test fun resizingAndPausingLeaveANewerManualEpisodeSelectionAlone() {
        val (viewing, video) = improvingEpisode(hdAvailable = true)
        val player = viewing.player()
        assertEquals(listOf(0, 1, 4), player.trackSelectionParameters.overrides[video]?.trackIndices)
        viewing.jump(20_000L)
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(video, 1)).build()
        viewing.output = 1280 to 720
        viewing.watch(1)
        assertEquals(listOf(1), player.trackSelectionParameters.overrides[video]?.trackIndices)
        Waiting.wantsPlay = false
        Waiting.listener.onPlayWhenReadyChanged(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        assertEquals(listOf(1), player.trackSelectionParameters.overrides[video]?.trackIndices)
    }

    @Test fun aBetterFilePreparedAtAnOldSceneLeavesTheFilmPlaying() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(7)
        viewing.previewAt = 1_000L
        viewing.gotReady(fourK)
        viewing.watch(1)
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(8_000L, viewing.player().currentPosition)
        val steps = viewing.trace.steps()
        assertTrue(List(steps.length(), steps::getJSONObject).any {
            it.optString("step") == "better" && it.optString("reason") == "media_too_far"
        })
    }

    @Test fun aListingAloneDoesNotConfirmTheOriginalVoiceOfABetterFile() {
        val viewing = playing(fullHd, fourK, original = "de")
        viewing.previewVoice = null
        viewing.watch(7)
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(7_000L, viewing.player().currentPosition)
    }

    @Test fun anUpgradeNeedsDecodedEvidence() = rejectedWindow(null)
    @Test fun anUpgradeNeedsAlignedSpeech() = rejectedWindow("shifted")
    @Test fun anUpgradeNeedsAlignedCaptions() = rejectedWindow("captions")

    private fun rejectedWindow(key: String?) {
        val viewing = playing(fullHd, fourK, original = "de")
        viewing.window = key?.let { SimulatedWindow().apply { this.key = it } }
        viewing.watch(7)
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun anUpgradeNeedsAnIdentifiedAudioTrack() {
        val viewing = playing(fullHd, fourK, original = "de")
        viewing.previewVoice = "und"
        viewing.watch(7)
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun aDubbedFilmStaysOnItsFile() {
        val viewing = playing(fullHd, fourK, original = "ja")
        viewing.watch(7)
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
    }

    /** The film plays an English dub, and [others] come after it in a better file that was read in memory. */
    private fun dubbed(others: List<String>): Viewing {
        val better = File(2, 2160, "en")
        val viewing = playing(File(1, 1080, "en"), better, original = "de")
        viewing.previewVoice = "en"
        viewing.previewOthers = others
        viewing.watch(7)
        viewing.gotReady(better)
        return viewing
    }

    /** Her list puts the original first: the file would play that one (#5879). */
    @Test fun aDubbedFilmStaysWithAFileThatWouldPlayTheOriginal() = assertEquals(fullHd.url, dubbed(listOf("de")).player().url)

    @Test fun aDubbedFilmStaysEvenWithTheSameDub() = assertEquals(fullHd.url, dubbed(listOf("ja")).player().url)

    @Test fun aTvThatBeganInFullHdMovesTo4KWhereItIs() {
        val viewing = playing(fullHd, fourK, File(3, 2160))
        viewing.watch(7)
        val title = openedPlayback
        viewing.gotReady(fourK)
        assertEquals(fourK.url, viewing.player().url)
        assertEquals(7_000, viewing.player().currentPosition)
        // The title's own state goes on: the tracks she chose are in it.
        assertSame(title, openedPlayback)
        plays()
        assertEquals("Tocando: Fonte 2 · 4K", ShadowToast.getTextOfLatestToast())
        assertEquals(1, viewing.asked.size)
    }

    private fun changes() = org.robolectric.shadows.ShadowLog.getLogsForTag("FinderOpening").map { it.msg }
        .filter { it.startsWith("step file_change") }.map { it.split(", ")[1] }

    @Test fun theLogSaysThatTheFileWasLeftForABetterPicture() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(7)
        viewing.gotReady(fourK)
        assertEquals(listOf("better_picture"), changes())
        // It gives no picture, and the first one plays again: that one was not in play to be left.
        fails()
        plays()
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(listOf("better_picture"), changes())
    }

    @Test fun theLogSaysWhatBrokeAFileInPlay() {
        playing(fullHd)
        fails()
        assertEquals(listOf("media_io_unspecified"), changes())
    }

    @Test fun itMovesOnlyOnce() {
        val viewing = playing(hd, File(2, 1080), File(3, 2160))
        repeat(10) {
            Waiting.ahead += 1000
            viewing.watch(1)
        }
        viewing.gotReady(files[1])
        plays()
        val before = viewing.beside.size
        viewing.watch(5)
        assertEquals(files[1].url, viewing.player().url)
        assertEquals(before, viewing.beside.size)
    }

    @Test @Config(sdk = [29], qualifiers = "w1920dp-h1080dp-land-mdpi")
    fun aSplitWindowUsesTheWholeDisplayAsItsScaleReference() {
        val intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","subtitleLanguage":"pt","maxResolution":2160,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, intent).get()
        val stage = viewing.window.decorView.allViews.filterIsInstance<PhoneVideo>().single()
        assertEquals(1920, requireNotNull(stage.display).mode.physicalWidth)
        val metrics = viewing.resources.displayMetrics
        val original = android.util.DisplayMetrics().apply { setTo(metrics) }
        try {
            // In split screen the activity resources describe only its own window.
            metrics.widthPixels = 960
            metrics.heightPixels = 540
            stage.layout(0, 0, 960, 540)
            assertEquals(960 to 540, viewing.outputSize())
        } finally {
            metrics.setTo(original)
        }
    }

    @Test fun automaticAlternativesFollowTheActiveOutput() {
        val path = "output-resolution-golden.json"
        val file = listOf("../../../$path", "packages/finder/$path").map { java.io.File(it) }.first { it.exists() }
        val examples = JSONArray(file.readText())
        val copies = listOf(480, 720, 1080, 2160).mapIndexed { index, height -> File(index + 2, height) }
        val listed = JSONObject().put("sources", JSONArray(copies.map { it.n }))
            .put("sourceDetails", JSONArray(copies.map { it.detail() }))
        repeat(examples.length()) { index ->
            val row = examples.getJSONArray(index)
            val output = outputResolution(row.getInt(0), row.getInt(1))
            val expected = row.getInt(2).takeIf { it > 0 } ?: 1080
            val eligible = betterSources(listed, 1, 360, upgradeCeiling("phone", 2160, output), "de", emptySet(), null)
            assertEquals(expected, eligible.first().getInt("resolution"))
        }
    }

    @Test fun aPhoneOnALargerOutputCanImproveWithoutReopening() {
        val viewing = playing(fullHd, fourK, tv = false, original = "de")
        val player = viewing.player()
        viewing.watch(1)
        assertTrue(viewing.beside.isEmpty())
        viewing.output = 2560 to 1440
        viewing.watch(1)
        assertEquals(setOf(fourK.id), viewing.beside.keys)
        viewing.output = 1280 to 720
        viewing.gotReady(fourK)
        assertSame(player, viewing.player())
        assertEquals(fullHd.url, player.url)
    }

    @Test fun aPhoneInFullHdStays() {
        val viewing = playing(fullHd, fourK, tv = false)
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun aPhoneThatBeganLowerMovesToFullHd() {
        val viewing = playing(hd, fourK, File(3, 1080), tv = false)
        viewing.watch(1)
        assertEquals(setOf(files[2].id), viewing.beside.keys)
        viewing.gotReady(files[2])
        viewing.watch(1)
        assertEquals(files[2].url, viewing.player().url)
    }

    @Test fun aSecondComparisonNeedsSustainedDeliveryAndBothYieldToAFallingReserve() {
        val viewing = playing(fullHd, fourK, File(3, 2160))
        viewing.watch(1)
        assertEquals(setOf(fourK.id), viewing.beside.keys)
        repeat(10) {
            Waiting.ahead += 1000
            viewing.watch(1)
        }
        assertEquals(2, viewing.beside.size)
        Waiting.ahead -= 2000
        viewing.watch(1)
        assertEquals(2, viewing.stops.count { it.cancelled })
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun anUnknownNetworkDoesNotStartComparisons() {
        connected(NetworkCapabilities.TRANSPORT_BLUETOOTH)
        val viewing = playing(hd, File(2, 1080), tv = false)
        viewing.watch(2)
        assertTrue(viewing.probes.isEmpty())
    }

    @Test fun aSeekAndAPauseRetirePendingComparisons() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(2)
        val old = viewing.beside.getValue(fourK.id)
        viewing.jump(40_000)
        assertTrue(viewing.stops.single().cancelled)
        viewing.watch(2)
        Waiting.wantsPlay = false
        Waiting.listener.onPlayWhenReadyChanged(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        assertTrue(viewing.stops.last().cancelled)
        old(answer(fourK))
        viewing.gotReady(fourK)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun mobileSwitchBeforeTheFailurePreventsDispatchingTheNextComparison() {
        val viewing = playing(fullHd, fourK, File(3, 2160))
        viewing.watch(1)
        val pending = viewing.beside.getValue(fourK.id)
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        pending(JSONObject().put("error", "no_source"))
        idle()
        assertEquals(1, viewing.probes.size)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun mobileSwitchCancelsTheWinningOpeningBeforeItsSizeIsKnown() {
        okhttp3.mockwebserver.MockWebServer().use { host ->
            host.enqueue(okhttp3.mockwebserver.MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE))
            val url = host.url("/upgrade").toString()
            val viewing = playing(fullHd, fourK)
            viewing.watch(1)
            var previewed = false
            viewing.holdPreview = { previewed = true }
            viewing.beside.getValue(fourK.id)(answer(fourK).put("url", url))
            idle()
            assertTrue(previewed)
            assertNotNull(host.takeRequest(5, java.util.concurrent.TimeUnit.SECONDS))
            val opening = LinkSource.client.dispatcher.runningCalls().single { it.request().url.toString() == url }
            connected(NetworkCapabilities.TRANSPORT_CELLULAR)
            viewing.watch(1)
            assertTrue(opening.isCanceled())
            assertTrue(viewing.readsByUrl.getValue(url).cancelled)
            assertFalse(viewing.readsByUrl.getValue(fullHd.url).cancelled)
            assertEquals(fullHd.url, viewing.player().url)
        }
    }

    @Test fun mobileSwitchLeavesTheIndependentlyPreparedRescueAvailable() {
        val viewing = playing(fullHd, fourK, File(3, 1080))
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        fails()
        viewing.gotReady(files[2])
        plays()
        connected(NetworkCapabilities.TRANSPORT_WIFI)
        viewing.gotReady(fourK)
        var previewed = false
        viewing.holdPreview = { previewed = true }
        viewing.watch(1)
        assertTrue(previewed)
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        viewing.watch(1)
        assertFalse(viewing.readsByUrl.getValue(fourK.url).cancelled)
        assertEquals(files[2].url, viewing.player().url)
    }

    @Test fun mobileSwitchAfterTakeoverKeepsReadingTheWinner() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(1)
        viewing.gotReady(fourK)
        plays()
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        viewing.watch(1)
        assertFalse(viewing.readsByUrl.getValue(fourK.url).cancelled)
        assertEquals(fourK.url, viewing.player().url)
    }

    @Test fun onMobileDataNothingIsLookedFor() {
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        val viewing = playing(fullHd, fourK)
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
    }

    /** The network is read when it moves: she left the Wi-Fi with the better one on its way. */
    @Test fun leavingTheWifiBeforeItIsReadyKeepsTheVideo() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(1)
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        viewing.watch(1)
        assertTrue(viewing.stops.single().cancelled)
        viewing.gotReady(fourK)
        viewing.watch(2)
        assertEquals(fullHd.url, viewing.player().url)
    }

    @Test fun upgradesRemainAvailableAfterThirtySeconds() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(30)
        viewing.gotReady(fourK)
        viewing.watch(2)
        assertEquals(fourK.url, viewing.player().url)
    }

    /** What counts is the video she watched: she jumps ahead, and it is still the start of the play. */
    @Test fun aSeekIsNotVideoWatched() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(2)
        viewing.player().seekTo(50_000)
        viewing.watch(1)
        viewing.gotReady(fourK)
        viewing.watch(1)
        assertEquals(fourK.url, viewing.player().url)
    }

    @Test fun theProfilesLimitHolds() {
        val viewing = playing(fullHd, fourK, cap = 1080)
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun aFileInAnotherLanguageIsNotBetter() {
        val viewing = playing(fullHd, File(2, 2160, "en"))
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun aSourceShePickedStays() {
        val viewing = playing(hd, fullHd.copy(n = 2), File(3, 2160))
        viewing.sources()
        viewing.tap { it is SourceCardView && it.contentDescription.startsWith("1080p") }
        viewing.answer(answer(files[1]))
        idle()
        plays()
        viewing.beside.clear()
        viewing.watch(5)
        assertEquals(files[1].url, viewing.player().url)
        assertTrue(viewing.beside.isEmpty())
    }

    /** #3653: the phone in 1080p goes to the 4K she asks for, above what it moves to by itself. */
    @Test fun aHigherQualityShePicksIsAskedForOnce() {
        val viewing = playing(fullHd, fourK, tv = false)
        viewing.quality("4K")
        assertEquals(2, viewing.asked.size)
        assertEquals(2160, viewing.asked.last().getInt("exactQuality"))
        viewing.answer(answer(fourK))
        idle()
        plays()
        // Asked and answered: once more changes nothing.
        viewing.quality("4K")
        assertEquals(2, viewing.asked.size)
        assertTrue(viewing.lists.isEmpty())
    }

    @Test fun theQualityThatPlaysAlreadyKeepsTheVideoAndStopsTheMove() {
        val viewing = playing(hd, fullHd.copy(n = 2), cap = 1080)
        viewing.watch(1)
        viewing.quality("720p")
        assertEquals(1, viewing.asked.size)
        viewing.gotReady(files[1])
        viewing.watch(2)
        assertEquals(hd.url, viewing.player().url)
    }

    /** #3359: the server numbers the files by the choice too, so the list is asked for again and the video plays on. */
    @Test fun theQualityThatPlaysAlreadyGivesTheListItsNewNumbers() {
        val viewing = playing(fourK.copy(n = 1), fullHd.copy(n = 2))
        viewing.quality("4K")
        assertEquals(1, viewing.asked.size)
        val (request, answered) = viewing.lists.single()
        assertEquals(2160, request.getInt("exactQuality"))
        assertEquals(viewing.asked.single().getString("play"), request.getString("play"))
        answered(JSONObject().put("sources", JSONArray("[4,7]")).put("sourceDetails",
            JSONArray(listOf(files[0].detail().put("next", 4), files[1].detail().put("next", 7)))))
        idle()
        viewing.sources()
        viewing.tap { it is SourceCardView && it.contentDescription.startsWith("1080p") }
        assertEquals(6, viewing.asked.last().getInt("from"))
        assertEquals(files[0].url, viewing.player().url)
    }

    @Test fun aSourceIsAskedForByItsFileWhenTheNewNumbersDoNotCome() {
        val viewing = playing(fourK.copy(n = 1), fullHd.copy(n = 2))
        viewing.quality("4K")
        viewing.lists.single().second(JSONObject().put("error", "network_error"))
        idle()
        viewing.sources()
        viewing.tap { it is SourceCardView && it.contentDescription.startsWith("1080p") }
        assertEquals(files[1].id, viewing.asked.last().getString("expectedFile"))
        // In the order of her quality it has another number.
        viewing.answer(answer(files[1]).put("next", 1))
        idle()
        plays()
        assertEquals(files[1].url, viewing.player().url)
    }

    /** #3653: the 4K it moved to by itself is hers once she picks 4K, and is not taken back for the one before. */
    @Test fun aMoveShePicksIsNoLongerOnTrial() {
        val viewing = playing(fullHd, fourK, File(3, 2160))
        viewing.watch(4)
        viewing.gotReady(fourK)
        plays()
        viewing.quality("4K")
        assertEquals(1, viewing.asked.size)
        // While a list is still to come, a single file is raced and not asked of the resolver's own step.
        viewing.lists.single().second(JSONObject().put("sources", JSONArray(files.map { it.n }))
            .put("sourceDetails", JSONArray(files.map { it.detail() })))
        idle()
        repeat(2) {
            viewing.stops(2_000)
            viewing.watch(1)
        }
        assertEquals(fourK.url, viewing.player().url)
        fails()
        // The other 4K goes before the 1080p it came from.
        assertEquals(2, viewing.asked.size)
        val asked = viewing.asked.last()
        assertEquals(2160, asked.getInt("exactQuality"))
        assertEquals("""["${fourK.id}"]""", asked.getJSONArray("failedFiles").toString())
        viewing.answer(answer(files[2]))
        idle()
        plays()
        assertEquals(files[2].url, viewing.player().url)
    }

    @Test fun oneThatDoesNotOpenGivesTheVideoBack() {
        val viewing = playing(fullHd, fourK, File(3, 2160))
        viewing.watch(4)
        viewing.gotReady(fourK)
        assertEquals(fourK.url, viewing.player().url)
        ShadowToast.reset()
        fails()
        plays()
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(4_000, viewing.player().currentPosition)
        // She asked for nothing: nothing is said, and it is not tried again.
        assertNull(ShadowToast.getTextOfLatestToast())
        val before = viewing.beside.size
        viewing.watch(5)
        assertEquals(before, viewing.beside.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun oneThatNeverStartsGivesTheVideoBack() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(4)
        viewing.gotReady(fourK)
        assertEquals(fourK.url, viewing.player().url)
        // What it loads while opening counts as progress, and would start the wait again (#3360).
        viewing.player().settle()
        Waiting.stuck = true
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(9))
        Waiting.stuck = false
        plays()
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(4_000, viewing.player().currentPosition)
        assertEquals(1, viewing.asked.size)
    }

    /** #3243: the 1080p won the race while the 4K was still on its way. */
    @Test fun theOneStillPreparingBesideTheWinnerTakesOver() {
        val viewing = playing(File(1, 1080), File(2, 2160), File(3, 1080))
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        fails()
        viewing.gotReady(files[2])
        plays()
        connected(NetworkCapabilities.TRANSPORT_WIFI)
        assertEquals(files[2].url, viewing.player().url)
        viewing.gotReady(files[1])
        viewing.watch(1)
        assertEquals(files[1].url, viewing.player().url)
        plays()
        // The 1080p waits beside it: a 4K that stops gives the video back with no new search.
        fails()
        plays()
        assertEquals(files[2].url, viewing.player().url)
        assertEquals(1, viewing.asked.size)
    }

    /** #3245: the bytes read before it plays do not say whether a torrent keeps up with a heavier film. */
    @Test fun aHigherTorrentIsNotLookedForNorTakesOver() {
        torrents = true
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        val viewing = playing(File(1, 1080), fourK.copy(torrent = true), File(3, 1080))
        // The relay of a link fails, then the link itself.
        fails()
        fails()
        idle()
        viewing.gotReady(files[2])
        plays()
        val playing = viewing.player().url
        viewing.gotReady(files[1])
        viewing.beside.clear()
        connected(NetworkCapabilities.TRANSPORT_WIFI)
        viewing.watch(10)
        assertEquals(playing, viewing.player().url)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun nothingIsLookedForUntilTwentySecondsWaitAhead() {
        Waiting.ahead = UPGRADE_AHEAD_MS - 1
        val viewing = playing(fullHd, fourK)
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
        Waiting.ahead = UPGRADE_AHEAD_MS
        viewing.watch(1)
        viewing.gotReady(fourK)
        assertEquals(fourK.url, viewing.player().url)
    }

    /** The video stands still for [ms], with the player waiting for bytes. */
    private fun Viewing.stops(ms: Long) {
        player().settle()
        Waiting.stuck = true
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
        Waiting.stuck = false
    }

    @Test fun aFilmThatStoppedOnceKeepsItsQuality() {
        Waiting.ahead = 0
        val viewing = playing(fullHd, fourK)
        viewing.watch(1)
        viewing.stops(1_000)
        Waiting.ahead = 50_000
        viewing.watch(10)
        assertTrue(viewing.beside.isEmpty())
        assertEquals(fullHd.url, viewing.player().url)
    }

    /** The 1080p of a link plays, another waits beside it, and she jumps to a part it does not have. */
    private fun jumped(): Viewing {
        val viewing = playing(File(1, 1080), File(2, 1080), File(3, 1080))
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        fails()
        viewing.gotReady(files[2])
        plays()
        viewing.gotReady(files[1])
        viewing.watch(2)
        viewing.jump(30_000)
        return viewing
    }

    private fun Viewing.jump(to: Long) {
        val from = player().currentPosition
        player().seekTo(to)
        player().settle()
        fun at(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
        Waiting.listener.onPositionDiscontinuity(at(from), at(to), Player.DISCONTINUITY_REASON_SEEK)
    }

    /** The player waits for [seconds] while the network sends it [bytes] in each. */
    private fun waits(seconds: Int, bytes: Int) {
        Waiting.stuck = true
        val source = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        val spec = androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY)
        repeat(seconds) {
            openedPlayback!!.arrivals.onBytesTransferred(source, spec, true, bytes)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        }
        Waiting.stuck = false
    }

    /** #3720: a link that still sends what she jumped to keeps its place, and each jump has its own time. */
    @Test fun aJumpKeepsALinkThatStillSends() {
        val viewing = jumped()
        val playing = viewing.player().url
        waits(17, bytes = 100_000)
        assertEquals(playing, viewing.player().url)
        viewing.jump(50_000)
        waits(17, bytes = 100_000)
        assertEquals(playing, viewing.player().url)
        waits(5, bytes = 100_000)
        assertNotEquals(playing, viewing.player().url)
    }

    @Test fun aLinkThatSendsNothingAfterAJumpGivesWayAtEightSeconds() {
        val viewing = jumped()
        val playing = viewing.player().url
        waits(6, bytes = 0)
        assertEquals(playing, viewing.player().url)
        waits(4, bytes = 0)
        assertNotEquals(playing, viewing.player().url)
    }

    /** She picked Fonte 2, which leaves none ready beside it, and jumps to a part it does not have. */
    private fun pickedAndJumped(): Viewing {
        val viewing = playing(File(1, 1080), File(2, 1080), File(3, 1080))
        viewing.sources()
        viewing.screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.elementAt(1).performClick()
        idle()
        viewing.answer(answer(files[1]))
        idle()
        // Ready beside the film, it takes its place (#3915).
        plays()
        plays()
        viewing.beside.clear()
        viewing.watch(2)
        viewing.jump(30_000)
        return viewing
    }

    /** Requests for any file since the one she picked. */
    private fun Viewing.lookedFor() = asked.size - 2 + beside.size

    @Test fun aSourceShePickedKeepsItsPlaceAfterAJumpWhileItSends() {
        val viewing = pickedAndJumped()
        waits(20, bytes = 100_000)
        assertEquals(files[1].url, viewing.player().url)
        assertEquals(0, viewing.lookedFor())
    }

    /** With none ready to take over, the wait is the one of before, not the eight seconds: the same file again, then others. */
    @Test fun aSourceShePickedThatSendsNothingAfterAJumpGivesWayAsBefore() {
        val viewing = pickedAndJumped()
        waits(10, bytes = 0)
        assertEquals(files[1].url, viewing.player().url)
        assertEquals(0, viewing.lookedFor())
        waits(35, bytes = 0)
        assertTrue(viewing.lookedFor() > 0)
    }

    @Test fun oneThatStopsInItsFirstMinuteGivesTheVideoBack() {
        val viewing = playing(fullHd, fourK)
        viewing.watch(4)
        viewing.gotReady(fourK)
        plays()
        viewing.watch(5)
        assertEquals(fourK.url, viewing.player().url)
        viewing.stops(2_000)
        viewing.watch(2)
        assertEquals(fourK.url, viewing.player().url)
        val original = viewing.readsByUrl.getValue(fullHd.url)
        assertFalse(original.cancelled)
        viewing.stops(2_000)
        plays()
        assertFalse(original.cancelled)
        assertTrue(viewing.readsByUrl.getValue(fourK.url).cancelled)
        assertEquals(fullHd.url, viewing.player().url)
        assertEquals(11_000, viewing.player().currentPosition)
        viewing.beside.clear()
        viewing.watch(5)
        assertTrue(viewing.beside.isEmpty())
    }

    @Test fun waitsThatFinishBetweenTransportSamplesStillRescueTheOriginal() {
        val a = File(1, 1080, "en")
        val b = File(2, 1080, "en")
        val viewing = playing(a, b, original = "en")
        viewing.watch(2)
        val clock = shadowOf(Looper.getMainLooper())
        repeat(20) { i ->
            clock.idleFor(Duration.ofMillis(50))
            Waiting.stuck = true
            Waiting.listener.onPlaybackStateChanged(Player.STATE_BUFFERING)
            clock.idleFor(Duration.ofMillis(400))
            Waiting.stuck = false
            Waiting.listener.onPlaybackStateChanged(Player.STATE_READY)
            clock.idleFor(Duration.ofMillis(50))
            if (i == 8) viewing.gotReady(b)
            if (i < 19) assertEquals(a.url, viewing.player().url)
        }
        clock.idleFor(Duration.ofMillis(500))
        assertEquals(1, viewing.probes.size)
        assertEquals(b.url, viewing.player().url)
        assertEquals(2000L, viewing.player().currentPosition)
    }

    /** Redmi #191. A resumes at 19.6 s and every 5.6 s after that. */
    @Test fun directLinkRecoversFromTheShortStopsMeasuredOnThePhone() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val viewing = playing(a, b, tv = false)
        val title = openedPlayback!!
        title.askCaptions("pt-BR")
        viewing.watch(17)
        assertTrue(viewing.beside.isEmpty())
        fun advance(ms: Long) {
            viewing.player().seekTo(viewing.player().currentPosition + ms)
            viewing.player().settle()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
        }
        advance(330)
        viewing.stops(2270)
        assertTrue(viewing.beside.isEmpty())
        for (wait in listOf(2730L, 2530L, 2600L)) {
            advance(1500)
            advance(4100 - wait)
            viewing.stops(wait)
            if (wait == 2730L) viewing.gotReady(b)
            if (wait != 2600L) assertEquals(a.url, viewing.player().url)
        }
        assertEquals(b.url, viewing.player().url)
        assertEquals(26_270L, viewing.player().currentPosition)
        plays()
        viewing.watch(2)
        assertEquals(28_270L, viewing.player().currentPosition)
        assertSame(title, openedPlayback)
        assertEquals("pt-BR", title.askedCaption)
    }

    @Test fun directLinkKeepsFixedQualityAfterSameQualityFails() {
        val a = File(1, 1080)
        val same = File(2, 1080)
        val lower = File(3, 720)
        val viewing = playing(a, same, lower, original = "de")
        viewing.watch(2)
        viewing.quality("1080p")
        viewing.stops(3500)
        viewing.beside.getValue(same.id)(JSONObject().put("error", "no_source"))
        idle()
        assertEquals(1, viewing.probes.size)
        assertEquals(a.url, viewing.player().url)
    }

    /** The rescue of a file that keeps stopping, with 1080p remembered from another play (#5985). */
    @Test fun aRescuedFilmKeepsTheDubSheHears() = rescues(listOf("de", "ja", "de"), gives = 3)
    @Test fun aRescuedEpisodeKeepsTheDubSheHears() = rescues(listOf("de", "ja", "de"), gives = 3, episode = true)
    @Test fun aRescuedFilmPlaysTheOriginalWithNoGermanLeft() = rescues(listOf("de", "ja"), gives = 2, tells = true)
    @Test fun aRescuedEpisodePlaysTheOriginalWithNoGermanLeft() = rescues(listOf("de", "ja"), gives = 2, episode = true, tells = true)
    @Test fun aRescuedFilmGoesFromADubToTheOriginalOfAProfileThatAsksForIt() = rescues(listOf("en", "en", "ja"), gives = 3, asks = "original")

    private fun rescues(voices: List<String>, gives: Int, episode: Boolean = false, asks: String = "de", tells: Boolean = false) {
        val listed = voices.mapIndexed { at, voice -> File(at + 1, 1080, voice) }
        val viewing = playing(*listed.toTypedArray(), original = "ja", episode = episode, asks = asks, remembers = 1080)
        assertEquals(listed[0].url, viewing.player().url)
        viewing.watch(2)
        viewing.stops(3500)
        val next = listed[gives - 1]
        assertEquals(next.id, viewing.probes.single().getString("expectedFile"))
        assertEquals(next.audio, viewing.probes.single().getString("requestedAudio"))
        viewing.gotReady(next)
        viewing.stops(5000)
        assertEquals(next.url, viewing.player().url)
        org.robolectric.shadows.ShadowToast.reset()
        plays()
        assertEquals(tells, org.robolectric.shadows.ShadowToast.showedToast("Nenhuma fonte abriu em alemão. Tocando em japonês."))
    }

    /** The rescue's part of the table in ExactQualityTest: how the voice is known, for both kinds of profile, films and episodes. */
    @Test fun theVoiceAfterARescue() {
        val wrong = mutableListOf<String>()
        var case = 0
        for (known in listOf("only voice", "selected track", "her pick")) for (asks in listOf("de", "original"))
            for (episode in listOf(false, true)) for (dubLeft in listOf(true, false)) {
                // What one play learns of its files is kept by title.
                title = "tt90600${10 + case++}"
                val hears = if (asks == "de") "de" else "en"
                val film = File(1, 1080, hears, also = "ja".takeIf { known != "only voice" })
                val original = File(2, 1080, "ja")
                val dub = File(3, 1080, hears)
                val listed = listOfNotNull(film, original, dub.takeIf { dubLeft })
                val keeps = asks == "de" || known == "her pick"
                val expected = if (keeps && dubLeft) dub else original
                val viewing = playing(*listed.toTypedArray(), original = "ja", episode = episode, asks = asks, remembers = 1080)
                // The dub of a profile on the original opens once no original did.
                for (step in 0 until 4) {
                    if (viewing.playingUrl() != null) break
                    val voice = viewing.asked.last().optString("requestedAudio")
                    viewing.answer(if (voice.isEmpty() || voice in film.voices.strings()) answer(film).put("originalAudio", JSONArray().put("ja")) else JSONObject().put("error", "no_source"))
                    idle()
                    if (viewing.playingUrl() != null) plays()
                }
                if (film.also != null) Waiting.episodeTracks = Tracks(film.voices.strings().mapIndexed { n, voice ->
                    Tracks.Group(TrackGroup("$n", Format.Builder().setId("$n").setSampleMimeType("audio/mp4a-latm").setLanguage(voice).build()),
                        false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(n == 0))
                }).also(Waiting.listener::onTracksChanged)
                if (known == "her pick") {
                    viewing.tap { it.contentDescription == "Voz" }
                    viewing.tap { it is Button && it.text.lines().first().removePrefix("✓  ") == if (hears == "de") "Alemão" else "Inglês" }
                }
                viewing.watch(2)
                for (step in 0 until 12) {
                    if (viewing.playingUrl() != film.url) break
                    viewing.stops(1500)
                    for ((file, done) in viewing.beside.toList()) {
                        viewing.beside -= file
                        done(answer(listed.single { it.id == file }))
                        idle()
                    }
                }
                Waiting.stuck = false
                Waiting.episodeTracks = null
                for (step in 0 until 4) {
                    if (viewing.playingUrl() != null) break
                    val out = viewing.asked.last().optJSONArray("failedFiles").strings()
                    val voice = viewing.asked.last().optString("requestedAudio")
                    viewing.answer(listed.firstOrNull { it.id !in out && (voice.isEmpty() || voice in it.voices.strings()) }?.let(::answer) ?: JSONObject().put("error", "no_source"))
                    idle()
                }
                ShadowToast.reset()
                plays()
                val name = "$known, profile on $asks, ${if (episode) "episode" else "film"}, ${if (dubLeft) "a dub left" else "no dub left"}"
                if (viewing.playingUrl() != expected.url) wrong += "$name: ${viewing.playingUrl()}, not ${expected.url}"
                val told = ShadowToast.showedToast("Nenhuma fonte abriu em ${if (asks == "de") "alemão" else "inglês"}. Tocando em japonês.")
                if (told != (keeps && !dubLeft)) wrong += "$name: ${ShadowToast.getTextOfLatestToast()}"
                screens.close(viewing)
            }
        assertEquals("", wrong.joinToString("\n"))
    }
    private fun Viewing.playingUrl() = screen().allViews.filterIsInstance<PlayerView>().singleOrNull()?.player?.url

    @Test fun aRescueLeavesTheGermanOf720pToTheSearchBeforeTheOriginal() {
        val viewing = playing(File(1, 1080), File(2, 1080, "ja"), File(3, 720), original = "ja", remembers = 1080)
        viewing.watch(2)
        viewing.stops(3500)
        assertTrue(viewing.probes.isEmpty())
    }

    @Test fun directLinkReaches720WithinThreeProbesDespiteThreeBroken1080Alternatives() {
        val a = File(1, 1080, "en")
        val broken = (2..4).map { File(it, 1080, "en") }
        val lower = File(5, 720, "en")
        val viewing = playing(a, *broken.toTypedArray(), lower, original = "en")
        viewing.watch(2)
        viewing.stops(3500)
        for (file in broken.take(2)) {
            viewing.beside.getValue(file.id)(JSONObject().put("error", "no_source"))
            idle()
        }
        assertEquals(lower.id, viewing.probes.last().getString("expectedFile"))
        viewing.gotReady(lower)
        viewing.stops(5000)
        assertEquals(lower.url, viewing.player().url)
        assertEquals(3, viewing.probes.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun directLinkTriesTheSameQualityInTheOriginalBeforeSteppingDown() {
        val a = File(1, 1080, "en")
        val lower = File(2, 720, "en")
        val same = File(3, 1080, "en")
        val viewing = playing(a, lower, same, original = "en")
        viewing.watch(2)
        viewing.stops(3500)
        val first = viewing.probes.single()
        assertEquals(same.id, first.getString("expectedFile"))
        assertEquals("en", first.getString("requestedAudio"))
        viewing.gotReady(same.copy(audio = "pt"))
        viewing.gotReady(lower)
        viewing.stops(5000)
        assertEquals(lower.url, viewing.player().url)
        assertEquals(2, viewing.probes.size)
    }

    @Test fun directLinkRejectsADubEvenWhenTheListStillSaysEnglish() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val viewing = playing(a, b)
        viewing.watch(2)
        viewing.stops(3500)
        viewing.gotReady(b.copy(audio = "pt"))
        viewing.stops(6000)
        assertEquals(a.url, viewing.player().url)
        viewing.stops(25_000)
        assertEquals(2, viewing.asked.size)
        viewing.answer(answer(b.copy(audio = "pt")))
        idle()
        assertFalse(viewing.screen().allViews.filterIsInstance<PlayerView>().any { it.player?.url == b.url })
    }

    @Test fun directLinkContinuesAtEightSecondsWithCaptionsOffAndDoesNotBounceBack() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val viewing = playing(a, b)
        val title = openedPlayback!!
        title.turnCaptionsOff()
        viewing.watch(16)
        viewing.stops(3500)
        assertEquals(1, viewing.probes.single().getInt("from"))
        viewing.gotReady(b)
        viewing.stops(4000)
        assertEquals(a.url, viewing.player().url)
        // The transport samples every 500 ms plus the time spent refreshing controls.
        // Its last sample before 8 s on this clock has counted 7,725 ms.
        viewing.stops(500)
        assertEquals(a.url, viewing.player().url)
        viewing.stops(500)
        assertEquals(b.url, viewing.player().url)
        assertEquals(16_000L, viewing.player().currentPosition)
        plays()
        viewing.watch(2)
        assertEquals(18_000L, viewing.player().currentPosition)
        assertEquals("off", openedPlayback!!.subtitleChoice)
        repeat(5) {
            viewing.stops(2500)
            viewing.watch(3)
        }
        assertEquals(b.url, viewing.player().url)
        assertEquals(1, viewing.probes.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun directLinkIgnoresAProbeCancelledByASeek() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val viewing = playing(a, b)
        viewing.watch(2)
        viewing.stops(3500)
        val old = viewing.beside.getValue(b.id)
        viewing.jump(30_000)
        old(answer(b))
        viewing.watch(22)
        viewing.stops(9000)
        assertEquals(a.url, viewing.player().url)
        assertEquals(2, viewing.probes.size)
    }

    @Test fun directLinkSkipsAContradictedListingAndTriesTheNextOriginal() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val c = File(3, 720, "en")
        val viewing = playing(a, b, c)
        viewing.watch(2)
        viewing.stops(3500)
        viewing.gotReady(b.copy(audio = "pt"))
        viewing.gotReady(c)
        viewing.stops(5000)
        assertEquals(c.url, viewing.player().url)
        assertEquals(2000L, viewing.player().currentPosition)
    }

    @Test fun directLinkIgnoresJitterAndCancelsPendingWorkWhenPausedOrClosed() {
        val a = File(1, 1080, "en")
        val b = File(2, 720, "en")
        val viewing = playing(a, b, tv = false)
        viewing.watch(2)
        viewing.stops(670)
        viewing.watch(2)
        assertTrue(viewing.probes.isEmpty())
        viewing.stops(3500)
        val pending = viewing.beside.getValue(b.id)
        Waiting.wantsPlay = false
        viewing.stops(20_000)
        pending(answer(b))
        Waiting.wantsPlay = true
        viewing.watch(1)
        viewing.stops(9000)
        assertEquals(a.url, viewing.player().url)
        assertEquals(2, viewing.probes.size)
        val title = openedPlayback
        viewing.finish()
        viewing.gotReady(b)
        assertSame(title, openedPlayback)
        assertEquals(0L, openedAt)
        assertTrue(viewing.isFinishing)
    }

    @Test fun directLinkLimitsFailedProbesEvenWhenTheShortStopsContinue() {
        val a = File(1, 1080, "en")
        val alternatives = (2..5).map { File(it, 720, "en") }
        val viewing = playing(a, *alternatives.toTypedArray())
        viewing.watch(2)
        viewing.stops(3500)
        for (file in alternatives.take(3)) {
            viewing.beside.getValue(file.id)(JSONObject().put("error", "no_source"))
            idle()
        }
        repeat(9) {
            viewing.watch(3)
            viewing.stops(2500)
        }
        assertEquals(a.url, viewing.player().url)
        assertEquals(3, viewing.probes.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun directLinkAloneKeepsAdvancingThroughShortStops() {
        val a = File(1, 1080, "en")
        val viewing = playing(a)
        viewing.watch(2)
        repeat(9) {
            viewing.stops(2500)
            viewing.watch(3)
        }
        assertEquals(a.url, viewing.player().url)
        assertEquals(29_000L, viewing.player().currentPosition)
        assertTrue(viewing.probes.isEmpty())
        assertEquals(1, viewing.asked.size)
    }

    @Test fun directLinkWithoutAnotherOriginalRejectsADubAfterTheSingleRetry() {
        val a = File(1, 1080, "en")
        val dub = File(2, 720, "pt")
        val viewing = playing(a, dub, original = "en")
        viewing.watch(2)
        viewing.stops(17_000)
        assertTrue(viewing.probes.isEmpty())
        assertEquals(1, viewing.asked.size)
        viewing.stops(17_000)
        assertEquals(2, viewing.asked.size)
        assertEquals("en", viewing.asked.last().getString("requestedAudio"))
        viewing.answer(answer(dub))
        idle()
        assertFalse(viewing.screen().allViews.filterIsInstance<PlayerView>().any { it.player?.url == dub.url })
    }

    /** #3243: the others that raced wait beside the one that plays; it stops often, never for long. */
    @Test fun aFilmThatKeepsStoppingGoesOnFromTheOneThatIsReady() {
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        val viewing = playing(File(1, 1080), File(2, 1080), File(3, 1080))
        fails()
        viewing.gotReady(files[2])
        plays()
        viewing.gotReady(files[1])
        viewing.watch(1)
        assertEquals(files[2].url, viewing.player().url)
        repeat(3) {
            viewing.stops(3_000)
            viewing.watch(1)
        }
        idle()
        assertEquals(files[1].url, viewing.player().url)
    }

    /** The same in a remembered quality of a title made in another language: the one ready speaks what she hears (#5985). */
    @Test fun aFilmInARememberedQualityGoesOnFromTheSameDubThatIsReady() {
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        val viewing = playing(File(1, 1080), File(2, 1080), File(3, 1080), original = "ja", remembers = 1080)
        fails()
        viewing.gotReady(files[2])
        plays()
        viewing.gotReady(files[1])
        viewing.watch(1)
        assertEquals(files[2].url, viewing.player().url)
        repeat(3) {
            viewing.stops(3_000)
            viewing.watch(1)
        }
        idle()
        assertEquals(files[1].url, viewing.player().url)
    }

    /** #4051: on Wi-Fi with a 4K profile, a 4K P2P torrent sustaining >= 16 Mbps upgrades from 1080p and reverts on stall. */
    @Test fun aFastFourKTorrentTakesOverFromFullHdAndRevertsOnEarlyStall() {
        torrents = true
        engine.stats = """{"peers":12,"downloadSpeed":2500000,"unique":30}"""
        val viewing = playing(fullHd, fourK.copy(torrent = true))
        val before = viewing.player().url
        viewing.watch(4)
        viewing.gotReady(files[1])
        idle()
        assertEquals(engine.url("/" + "2".repeat(40) + "/2").toString(), viewing.player().url)
        plays()
        viewing.watch(5)
        viewing.stops(2_000)
        viewing.watch(2)
        viewing.stops(2_000)
        plays()
        assertEquals(before, viewing.player().url)
    }

    /** #4051: a 4K P2P torrent below 16 Mbps (2,000,000 B/s) does not take over from 1080p. */
    @Test fun aSlowFourKTorrentDoesNotTakeOverFromFullHd() {
        torrents = true
        engine.stats = """{"peers":12,"downloadSpeed":1999999,"unique":30}"""
        val viewing = playing(fullHd, fourK.copy(torrent = true))
        val before = viewing.player().url
        viewing.watch(4)
        viewing.gotReady(files[1])
        idle()
        assertEquals(before, viewing.player().url)
    }

    /** #4048: a 4K P2P candidate opened via raceBeside stays open while ramping up and upgrades once >= 16 Mbps. */
    @Test fun aRaceBesideFourKTorrentRampingUpAboveSixteenMbpsUpgradesCleanly() {
        torrents = true
        engine.stats = """{"peers":12,"downloadSpeed":500000,"unique":30}"""
        val viewing = playing(fullHd, fourK.copy(torrent = true))
        val before = viewing.player().url
        viewing.watch(4)
        viewing.gotReady(files[1])
        idle()
        assertEquals(before, viewing.player().url)
        assertFalse("4K candidate closed on first low throughput reading",
            engine.paths().any { it == "/${"2".repeat(40)}/remove" })
        engine.stats = """{"peers":12,"downloadSpeed":2500000,"unique":30}"""
        viewing.watch(1)
        idle()
        assertEquals(engine.url("/" + "2".repeat(40) + "/2").toString(), viewing.player().url)
    }

    /** #4048: upgrading from a 1080p P2P torrent to a 4K P2P torrent via raceBeside keeps the 1080p open and reverts on early stall. */
    @Test fun aFastFourKTorrentTakesOverFromFullHdTorrentAndRevertsOnEarlyStall() {
        torrents = true
        engine.stats = """{"peers":12,"downloadSpeed":2500000,"unique":30}"""
        val first = fullHd.copy(torrent = true)
        val second = fourK.copy(torrent = true)
        files = listOf(first)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9000101","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        // First addon delivers only the 1080p P2P torrent; a slower addon later adds the 4K P2P torrent.
        viewing.answer(answer(first).put("more", true))
        idle()
        viewing.beside.getValue(first.id)(answer(first).put("more", true))
        idle()
        plays()
        val before = viewing.player().url
        assertEquals(engine.url("/" + "1".repeat(40) + "/2").toString(), before)
        files = listOf(first, second)
        viewing.lists.single().second(JSONObject().put("sources", JSONArray("[1,2]"))
            .put("sourceDetails", JSONArray(listOf(first.detail(), second.detail()))))
        idle()
        viewing.watch(4)
        viewing.gotReady(second)
        idle()
        assertEquals(engine.url("/" + "2".repeat(40) + "/2").toString(), viewing.player().url)
        plays()
        assertFalse("1080p P2P source closed before early-stall revert window ended",
            engine.paths().any { it == "/${"1".repeat(40)}/remove" })
        viewing.watch(5)
        viewing.stops(2_000)
        viewing.watch(2)
        viewing.stops(2_000)
        plays()
        assertEquals(before, viewing.player().url)
    }

    @Test fun pausingDiscardsThePendingTorrentSpeedWithoutLosingTheRescue() = interruptedSpeedCheck {
        Waiting.wantsPlay = false
        Waiting.listener.onPlayWhenReadyChanged(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
    }

    @Test fun seekingDiscardsThePendingTorrentSpeedWithoutLosingTheRescue() = interruptedSpeedCheck { jump(10_000) }

    private fun interruptedSpeedCheck(interrupt: Viewing.() -> Unit) {
        val viewing = readyTorrentBesideWinner()
        val before = viewing.player().url
        Waiting.ahead = UPGRADE_AHEAD_MS
        val pending = mutableListOf<Runnable>()
        val worker = viewing.torrentWorker
        viewing.torrentWorker = java.util.concurrent.Executor { pending.add(it) }
        viewing.watch(2)
        assertTrue(pending.isNotEmpty())
        viewing.interrupt()
        viewing.torrentWorker = worker
        pending.forEach { it.run() }
        idle()
        val upgrade = engine.url("/" + "2".repeat(40) + "/2").toString()
        assertEquals(before, viewing.player().url)
        assertFalse(engine.paths().contains("/${"2".repeat(40)}/remove"))
        Waiting.wantsPlay = true
        viewing.watch(2)
        assertEquals(upgrade, viewing.player().url)
    }

    /** #4051: a 4K P2P torrent already ready in the background race takes over on wired/Wi-Fi once >= 16 Mbps. */
    @Test fun aFastFourKTorrentBesideTheWinnerTakesOverOnWired() {
        val viewing = readyTorrentBesideWinner()
        viewing.watch(2)
        idle()
        assertEquals(engine.url("/" + "2".repeat(40) + "/2").toString(), viewing.player().url)
    }

    private fun readyTorrentBesideWinner(): Viewing {
        torrents = true
        connected(NetworkCapabilities.TRANSPORT_CELLULAR)
        val viewing = playing(File(1, 1080), fourK.copy(torrent = true), File(3, 1080))
        fails()
        fails()
        idle()
        viewing.gotReady(files[2])
        plays()
        viewing.gotReady(files[1])
        engine.stats = """{"peers":12,"downloadSpeed":2000000,"unique":30}"""
        connected(NetworkCapabilities.TRANSPORT_ETHERNET)
        return viewing
    }

    @Test fun betterSourcesIncludesFourKTorrentsOnlyWhenAllowed() {
        val listed = JSONObject().put("sources", JSONArray("[1,2,3]")).put("sourceDetails", JSONArray(listOf(
            hd.detail(), File(2, 1080, torrent = true).detail(), File(3, 2160, torrent = true).detail())))
        fun ids(ceiling: Int, allowTorrents: Boolean) =
            betterSources(listed, 1, 720, ceiling, "de", emptySet(), null, torrents = allowTorrents).map { it.getInt("next") }
        assertEquals(emptyList<Int>(), ids(2160, allowTorrents = false))
        assertEquals(listOf(3), ids(2160, allowTorrents = true))
        assertEquals(emptyList<Int>(), ids(1080, allowTorrents = true))
    }

    /** #5442: the 110 GB of the TV that received at most 63 Mb/s. */
    @Test fun aFileTheNetworkDoesNotCarryIsNotTaken() {
        val film = 7_200_000L
        fun fits(gb: Long, mbps: Long, length: Long = film) = fitsNetwork(JSONObject().put("size", gb * 1_000_000_000), length, mbps * 125_000)
        assertFalse(fits(110, 63))
        // 22 Mb/s, and 28 with room to spare.
        assertTrue(fits(20, 35))
        assertFalse(fits(20, 25))
        // Nobody knows what it needs, or what comes: it gets ready beside the film, and shows it.
        assertTrue(fits(0, 1) && fits(110, 63, length = 0) && fits(110, 0))
        // Peers send through the same network (#5593).
        assertFalse(fitsNetwork(JSONObject().put("size", 110_000_000_000).put("torrent", JSONObject()), film, 1))
    }

    /** #5593: on 48 Mb/s, for a film of two hours. */
    @Test fun aTorrentTheNetworkDoesNotCarryHasItsTurnAfterThoseThatFit() {
        fun file(gb: Long, torrent: Boolean) =
            JSONObject().put("size", gb * 1_000_000_000).apply { if (torrent) put("torrent", JSONObject()) }
        val heavy = file(110, torrent = true)
        val light = file(20, torrent = true)
        val link = file(110, torrent = false)
        fun of(vararg files: JSONObject, best: Long = 6_000_000) = carried(files.toList(), 7_200_000, best)
        assertEquals(listOf(light) to listOf(link), of(heavy, link, light))
        assertEquals(listOf(heavy) to listOf(link), of(heavy, link))
        // Nothing measured: the order does not change.
        assertEquals(listOf(heavy, link, light) to emptyList<JSONObject>(), of(heavy, link, light, best = 0))
        assertTrue(isHeavyTorrent(file(110, torrent = true).put("fits", false)))
        assertFalse(isHeavyTorrent(heavy) || isHeavyTorrent(file(110, torrent = false).put("fits", false)))
    }

    @Test fun theBestSecondIsMeasuredAndARestIsNot() {
        val arrivals = Arrivals()
        val source = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        val spec = androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY)
        fun comes(bytes: Int, everyMs: Long, times: Int) = repeat(times) {
            org.robolectric.shadows.ShadowSystemClock.advanceBy(Duration.ofMillis(everyMs))
            arrivals.onBytesTransferred(source, spec, true, bytes)
        }
        comes(100_000, everyMs = 100, times = 30)
        assertEquals(1_000_000, arrivals.best)
        // The player holds enough, and reads a little now and then.
        comes(100_000, everyMs = 5_000, times = 5)
        assertEquals(1_000_000, arrivals.best)
    }

    /** #5014 */
    @Test fun aPictureTheDeviceCannotShowIsNotBetter() {
        val listed = JSONObject().put("sources", JSONArray("[1,2]")).put("sourceDetails", JSONArray(listOf(
            fullHd.detail(), File(2, 2160).detail().put("unshown", true))))
        assertEquals(emptyList<JSONObject>(), betterSources(listed, 1, 1080, 2160, "de", emptySet(), null))
    }

    @Test fun aCodecTheDeviceDoesNotDecodeIsNotBetter() {
        val listed = JSONObject().put("sources", JSONArray("[1,2,3]")).put("sourceDetails", JSONArray(listOf(
            fullHd.detail(), fourK.detail().put("codec", "AV1"), File(3, 2160).detail().put("codec", "HEVC"))))
        fun better(video: String?) = betterSources(listed, 1, 1080, 2160, "de", emptySet(), video?.let(::JSONArray)).map { it.getInt("next") }
        assertEquals(listOf(3), better("""["H.264","HEVC"]"""))
        assertEquals(listOf(2, 3), better(null))
    }
}
