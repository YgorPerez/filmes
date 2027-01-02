package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.content.res.Configuration
import android.os.Looper
import android.provider.Settings
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import androidx.media3.ui.PlayerView
import cloud.temestudo.finder.device.BuildConfig
import java.io.File
import java.time.Duration
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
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
import org.robolectric.util.ReflectionHelpers

/** What the player tells of each playback start (#4327), on the phone, on Android TV and on a Fire TV. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlaybackStartsTest.Played::class])
class PlaybackStartsTest {
    @get:Rule val screens = Screens()

    /** A player the test moves by hand. */
    @Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
    class Played {
        companion object {
            lateinit var listener: Player.Listener
            var frames: VideoFrameMetadataListener? = null
            val analytics = mutableListOf<AnalyticsListener>()
            var reserve = 0L
            var position = 0L
            var state = Player.STATE_IDLE
            var tracks: Tracks = Tracks.EMPTY
            /** What of the player throws at who measures. */
            var breaks: String? = null
            private fun breaks(what: String) { if (breaks == what) throw IllegalStateException("https://private.test") }
        }
        @Implementation fun addListener(value: Player.Listener) { listener = value }
        @Implementation fun setVideoFrameMetadataListener(value: VideoFrameMetadataListener) { breaks("attaching"); frames = value }
        @Implementation fun clearVideoFrameMetadataListener(value: VideoFrameMetadataListener) { if (frames === value) frames = null }
        @Implementation fun addAnalyticsListener(value: AnalyticsListener) { analytics += value }
        @Implementation fun removeAnalyticsListener(value: AnalyticsListener) { breaks("closing"); analytics -= value }
        @Implementation fun prepare() = Unit
        @Implementation fun getTotalBufferedDuration() = reserve
        @Implementation fun getCurrentPosition() = position
        @Implementation fun getPlaybackState() = state
        @Implementation fun getPlayWhenReady() = true
        @Implementation fun getCurrentTracks(): Tracks {
            // The player's screen reads them too.
            if (Throwable().stackTrace.any { "PlaybackStarts" in it.className && "Test" !in it.className }) breaks("watching")
            return tracks
        }
        @Implementation fun getDuration() = 3_600_000L
    }

    class Screen : ViewingActivity() {
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { keeps(it) }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val store by lazy { FinderStore(this) { FailureReportTest.Screen.key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val req = chain.request()
                val said = if (req.url.encodedPath.endsWith("/desfecho")) okio.Buffer().also { req.body!!.writeTo(it) }.readUtf8() else "{}"
                JSONObject(said).optJSONObject("start")?.let(told::add)
                okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1).message("fixture")
                    .code(if (said != "{}") 204 else 503).body("".toResponseBody()).build()
            }.build(), store)
        }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
    }

    companion object {
        /** What the server was told, by every screen of a test. */
        val told = mutableListOf<JSONObject>()
        /** The thread that keeps and sends them. */
        var keeps: (Runnable) -> Unit = { it.run() }
    }

    @Before fun reset() {
        told.clear()
        Played.frames = null
        Played.analytics.clear()
        Played.reserve = 0L
        Played.position = 0
        Played.state = Player.STATE_IDLE
        Played.tracks = Tracks.EMPTY
        Played.breaks = null
        keeps = { it.run() }
    }

    private val episode = """,
        "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}"""
    private var more = ""
    /** The tap, two seconds before the player opens. */
    private var tap = "play"
    private val opened by lazy {
        val pressed = System.currentTimeMillis() - 2_000
        screens.open(Screen::class.java, Intent()
            .putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"chooser":"bruno"$more}""")
            .putExtra("start", """{"trigger":"$tap","pressed":$pressed}"""))
    }
    private val screen get() = opened.get()
    private val time = AnalyticsListener.EventTime(0, Timeline.EMPTY, 0, null, 0, Timeline.EMPTY, 0, null, 0, 0)

    private fun file(n: Int = 1) {
        screen.answer(JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("fileId", "$n".repeat(64))
            .put("linkId", "link-$n").put("sources", JSONArray("[1,2]")))
        idle(0)
        become(Player.STATE_READY)
        Played.listener.onRenderedFirstFrame()
    }
    private fun become(state: Int) {
        Played.state = state
        Played.listener.onPlaybackStateChanged(state)
        analytics { onPlaybackStateChanged(time, state) }
    }
    private fun analytics(say: AnalyticsListener.() -> Unit) = Played.analytics.toList().forEach(say)
    private fun idle(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun speaker() = analytics { onAudioPositionAdvancing(time, System.currentTimeMillis()) }
    private fun frame() {
        Played.frames?.onVideoFrameAboutToBeRendered(Played.position * 1000, System.nanoTime(), Format.Builder().build(), null)
    }
    private fun wait(seconds: Int) = repeat(seconds * 4) { idle(250) }
    /** The film runs: [picture] and [sound] say what of it does. */
    private fun run(seconds: Int, picture: Boolean = true, sound: Boolean = true) = repeat(seconds * 4) {
        if (picture) {
            Played.position += 250
            frame()
        }
        if (sound) openedPlayback!!.sounded = true
        idle(250)
    }
    private fun begins() {
        file()
        frame()
        speaker()
    }

    private fun events(report: JSONObject) = report.getJSONArray("events").let { all -> List(all.length()) { startEvent(all.getJSONObject(it)) } }
    private fun ids() = told.map { it.getString("id") }.distinct()
    /** What the server would keep of the only start. */
    private fun outcome(): StartOutcome {
        assertEquals(1, ids().size)
        return startOutcome(events(told.last()))
    }
    private fun trigger(report: JSONObject = told.last()) = (events(report).first() as StartEvent.Started).trigger
    private fun near(expected: Long, actual: Long?) = assertTrue("$actual, not $expected", actual != null && actual in expected - 300..expected + 600)
    private fun press(label: String) {
        screen.window.decorView.allViews.filterIsInstance<Button>().first { it.isShown && "${it.text}" == label }.performClick()
        idle(0)
    }

    private fun passes(mode: String) {
        screen
        wait(1)
        begins()
        run(12)
        val outcome = outcome()
        assertEquals(StartVerdict.PASSED, outcome.verdict)
        // From the tap, with the two seconds before the player.
        near(3_000, outcome.startMs)
        assertEquals(mode, told.last().getString("mode"))
        assertEquals("controlled", told.last().getString("sample"))
        val said = told.toString()
        for (secret in listOf("tt9000101", "bruno", "fixture", "link")) assertFalse(secret, secret in said)
        // Frame collection stops. Lightweight player events continue until exit.
        assertNull(Played.frames)
        run(5)
        analytics { onPlayWhenReadyChanged(time, false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        analytics { onPlayWhenReadyChanged(time, true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
        analytics { onIsPlayingChanged(time, true) }
        screen.finish()
        val entries = told.last().getJSONObject("timeline").getJSONArray("entries")
        val types = List(entries.length()) { entries.getJSONObject(it).getString("type") }
        val samples = types.indices.filter { types[it] == "conditions" }.map { entries.getJSONObject(it) }
        assertTrue(samples.size >= 12)
        assertEquals(0, samples.last().getInt("reserveMs"))
        assertEquals(JSONObject.NULL, samples.last().get("bytesPerSecond"))
        assertEquals(JSONObject.NULL, samples.last().get("audioAdvancing"))
        assertEquals(1, entries.getJSONObject(types.indexOf("requested")).getInt("file"))
        assertEquals("debrid", entries.getJSONObject(types.indexOf("effective")).getString("route"))
        assertEquals(listOf("pause", "resumed", "stall", "recovered", "left"), types.takeLast(5))
        assertEquals(StartVerdict.PASSED, outcome().verdict)
    }

    @Test fun onAPhone() = passes("phone")
    @Test @Config(qualifiers = "sw800dp-w1280dp-h800dp-land") fun aTabletIsAPhone() = passes("phone")
    @Test fun onAFireTv() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        passes("fire-tv")
    }
    @Test fun onAnAndroidTv() {
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(android.app.UiModeManager::class.java))
            .setCurrentModeType(Configuration.UI_MODE_TYPE_TELEVISION)
        passes("android-tv")
    }

    /** Measuring never stops a film (#4323). */
    private fun playsThough(part: String) {
        // The player has work of its own on that thread.
        if (part == "telling") keeps = {
            if (Throwable().stackTrace.any { call -> "InOrder" in call.className })
                throw java.util.concurrent.RejectedExecutionException("https://private.test")
            it.run()
        }
        else Played.breaks = part
        screen
        wait(1)
        begins()
        run(12)
        assertTrue(screen.window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().any { it.player != null })
        assertTrue(screen.window.decorView.allViews.filterIsInstance<Button>().none { it.isShown && "${it.text}" == "Tentar novamente" })
        assertFalse(screen.isFinishing)
        screen.finish()
        idle(0)
        val said = org.robolectric.shadows.ShadowLog.getLogsForTag("Finder").map { it.msg }.filter { "not measured" in it }
        assertTrue("$said", said.size <= 1 && said.none { "private" in it })
        if (part != "telling") assertEquals(
            if (part == "closing") StartVerdict.PASSED else StartVerdict.INCONCLUSIVE, outcome().verdict)
    }

    @Test fun theFilmPlaysThoughItsPlayerCannotBeWatched() = playsThough("attaching")
    @Test fun theFilmPlaysThoughLookingAtItBreaks() = playsThough("watching")
    @Test fun theFilmPlaysThoughNothingCanBeToldOfIt() = playsThough("telling")
    @Test fun theFilmPlaysThoughTheMeasuringCannotStop() = playsThough("closing")
    @Test fun theFilmPlaysThoughNobodyCanReadHowSheAskedForIt() {
        val broken = screens.open(Screen::class.java, Intent()
            .putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"chooser":"bruno"}""")
            .putExtra("start", "{")).get()
        idle(0)
        broken.answer(JSONObject().put("url", "https://fixture.test/1").put("next", 1).put("sources", JSONArray("[1]")))
        idle(0)
        assertTrue(broken.window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().any { it.player != null })
    }

    @Test fun nothingIsSentBeforeSomethingIsDecided() {
        screen
        wait(5)
        assertEquals(emptyList<JSONObject>(), told)
        // Late by one half second and more: an app the system closes now has said it.
        wait(3)
        assertEquals(StartVerdict.MISSED, outcome().verdict)
        begins()
        run(12)
        near(10_000, outcome().startMs)
        val events = events(told.last())
        val began = events.first().at + outcome().startMs!!
        assertTrue(events.any { it is StartEvent.Seen && it.at >= began + STEADY_MS })
        assertEquals(StartVerdict.MISSED, outcome().verdict)
    }

    @Test fun firstPositiveNetworkReadUsesTheIntentClock() {
        screen
        file()
        val source = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        val spec = androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY)
        val arrivals = openedPlayback!!.arrivals
        arrivals.onBytesTransferred(source, spec, true, 0)
        wait(1)
        val first = android.os.SystemClock.elapsedRealtime()
        arrivals.onBytesTransferred(source, spec, true, 1)
        wait(1)
        arrivals.onBytesTransferred(source, spec, true, 1)
        frame()
        speaker()
        run(12)
        assertEquals(first, events(told.last()).filterIsInstance<StartEvent.FirstByte>().single().at)
    }

    @Test fun decoderReadinessIsReportedOnceWithoutANameOrInventedBytes() {
        screen
        file()
        repeat(2) { analytics { onVideoDecoderInitialized(time, "private-decoder", android.os.SystemClock.elapsedRealtime(), 2L) } }
        frame()
        speaker()
        run(12)
        val observations = told.last().getJSONArray("events")
        val types = List(observations.length()) { observations.getJSONObject(it).getString("type") }
        assertEquals(1, types.count { it == "decoderReady" })
        assertFalse("firstByte" in types)
        assertFalse("private-decoder" in told.toString())
    }

    @Test fun aFirstFrameThatFreezesIsNoStart() {
        screen
        begins()
        run(1)
        run(12, picture = false, sound = false)
        val outcome = outcome()
        assertEquals(StartVerdict.MISSED, outcome.verdict)
        assertEquals(StartReason.STALLED, outcome.reason)
    }

    @Test fun aSingleFrameIsNoFilm() {
        screen
        file()
        frame()
        speaker()
        wait(8)
        assertEquals(StartVerdict.MISSED, outcome().verdict)
        assertNull(outcome().startMs)
    }

    @Test fun lateSoundIsWhenTheFilmStarts() {
        screen
        file()
        frame()
        run(3, sound = false)
        speaker()
        run(12)
        near(5_000, outcome().startMs)
        assertEquals(StartVerdict.PASSED, outcome().verdict)
    }

    /** No device says that a file without sound is heard, and the one that never says it is not guessed. */
    @Test fun aSilentFilmAndADeviceThatDoesNotSayAreToldApart() {
        Played.tracks = Tracks(listOf(Tracks.Group(TrackGroup(Format.Builder().setSampleMimeType("video/hevc").build()), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))))
        screen
        file()
        run(12, sound = false)
        assertEquals(StartSound.NONE, sounds().single())
        assertEquals(StartVerdict.PASSED, outcome().verdict)
    }

    @Test fun aSpeakerThatNeverSaysItPlaysIsUnknown() {
        screen
        file()
        run(14)
        assertEquals(StartSound.UNKNOWN, sounds().single())
        assertEquals(StartVerdict.INCONCLUSIVE, outcome().verdict)
    }
    private fun sounds() = events(told.last()).filterIsInstance<StartEvent.Sound>().map { it.state }

    @Test fun closedBeforeTheFilmIsCancelled() {
        screen
        wait(1)
        screen.finish()
        assertTrue(outcome().cancelled)
        assertEquals(StartVerdict.MISSED, outcome().verdict)
    }

    @Test fun aPauseWhileItIsWatchedIsHers() {
        screen
        begins()
        run(3)
        analytics { onPlayWhenReadyChanged(time, false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        wait(12)
        assertEquals(StartVerdict.INCONCLUSIVE, outcome().verdict)
        assertEquals(StartReason.PAUSED, outcome().reason)
    }

    @Test fun aSeekWhileItIsWatchedIsHers() {
        screen
        begins()
        run(3)
        screen.window.decorView.allViews.first { it.contentDescription == "Avançar 10 segundos" }.performClick()
        run(12)
        assertEquals(StartReason.SOUGHT, outcome().reason)
    }

    @Test fun aJumpOfThePlayerItselfIsNotHers() {
        screen
        begins()
        run(3)
        val place = Player.PositionInfo(null, 0, null, null, 0, Played.position, Played.position, -1, -1)
        analytics { onPositionDiscontinuity(time, place, place, Player.DISCONTINUITY_REASON_SEEK) }
        Played.position += 60_000
        run(12)
        assertEquals(StartVerdict.PASSED, outcome().verdict)
    }

    @Test fun aFileThatDoesNotPlayGoesOnToTheNextInTheSameStart() {
        screen
        file()
        val original = screen.trace.id
        Played.listener.onPlayerError(PlaybackException("https://private.test", null, PlaybackException.ERROR_CODE_DECODER_INIT_FAILED))
        idle(500)
        file(2)
        frame()
        speaker()
        run(12)
        val outcome = outcome()
        assertEquals(StartVerdict.PASSED, outcome.verdict)
        assertEquals(original, screen.trace.id)
        assertEquals(1, outcome.retries)
    }

    @Test fun aRetryKeepsThePreviousFilesFirstByte() {
        screen
        file()
        val player = screen.window.decorView.allViews.filterIsInstance<PlayerView>().first { it.player != null }.player as ExoPlayer
        val starts = ReflectionHelpers.getField<Lazy<PlaybackStarts>>(screen, "starts\$delegate").value
        val first = android.os.SystemClock.elapsedRealtime()
        openedPlayback!!.arrivals.onBytesTransferred(
            androidx.media3.datasource.ByteArrayDataSource(ByteArray(1)),
            androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY), true, 1,
        )
        starts.watch(player, TitlePlayback(null))
            frame()
            Played.position += 250
            frame()
            speaker()
        starts.left()
        assertEquals(1, outcome().retries)
        assertEquals(first, events(told.last()).filterIsInstance<StartEvent.FirstByte>().single().at)
    }

    /** The film's own player goes on to a file that waited in its memory, as with one decoder (#5003). */
    private fun changesInItsPlayer(still: Long): StartOutcome {
        screen
        begins()
        run(4)
        val player = screen.window.decorView.allViews.filterIsInstance<PlayerView>().first { it.player != null }.player as ExoPlayer
        ReflectionHelpers.getField<Lazy<PlaybackStarts>>(screen, "starts\$delegate").value.watch(player, openedPlayback!!)
        val place = Player.PositionInfo(null, 0, null, null, 0, Played.position, Played.position, -1, -1)
        analytics { onPositionDiscontinuity(time, place, place, Player.DISCONTINUITY_REASON_REMOVE) }
        become(Player.STATE_BUFFERING)
        idle(still)
        become(Player.STATE_READY)
        run(12)
        return outcome()
    }

    @Test fun anotherFileInTheSamePlayerIsTheSameStartWithNoStop() {
        val outcome = changesInItsPlayer(still = 250)
        assertEquals(StartVerdict.PASSED, outcome.verdict)
        assertEquals(1, outcome.retries)
    }

    @Test fun anotherFileWhosePictureIsLateIsAStop() {
        val outcome = changesInItsPlayer(still = 2_000)
        assertEquals(StartVerdict.MISSED, outcome.verdict)
        assertEquals(StartReason.STALLED, outcome.reason)
    }

    @Test fun askingAgainAfterItFailedIsAnotherStart() {
        screen
        val previous = screen.trace.id
        val nothing = JSONObject("""{"error":"network_offline","status":0}""")
        screen.answer(nothing)
        idle(0)
        assertEquals(StartVerdict.MISSED, outcome().verdict)
        press("Tentar novamente")
        begins()
        run(12)
        assertFalse(previous == screen.trace.id)
        assertEquals(2, ids().size)
        assertEquals(StartTrigger.REOPEN, trigger())
        assertEquals(BuildConfig.VERSION_CODE, told.last().getInt("version"))
        assertEquals(StartVerdict.PASSED, startOutcome(events(told.last())).verdict)
    }

    /** #4331: nothing plays by itself there, and the recording is hers to pick. */
    @Test fun onlyRecordingsLeftIsNoSourceAndHerPickIsAnotherStart() {
        screen
        screen.answer(JSONObject().put("error", "no_source").put("status", 404).put("cameraOnly", true)
            .put("sourceDetails", JSONArray().put(JSONObject().put("next", 1).put("fileId", "1".repeat(64))
                .put("release", "Farol.2026.1080p.CAM.mkv").put("resolution", 1080).put("camera", true))))
        idle(0)
        assertEquals(StartVerdict.MISSED, outcome().verdict)
        assertEquals(StartReason.NO_SOURCE, outcome().reason)
        wait(20)
        assertEquals(1, ids().size)
        screen.window.decorView.allViews.filterIsInstance<Button>().first { it.isShown && RECORDING in it.text }.performClick()
        idle(0)
        begins()
        run(12)
        assertEquals(2, ids().size)
        assertEquals(StartTrigger.FILE_CONFIRMED, trigger())
        val second = startOutcome(events(told.last()))
        assertEquals(StartVerdict.PASSED, second.verdict)
        near(0, second.startMs)
    }

    private fun timelineTypes(): List<String> {
        val entries = told.last().getJSONObject("timeline").getJSONArray("entries")
        return List(entries.length()) { entries.getJSONObject(it).getString("type") }
    }

    @Test fun aStallAfterJudgmentIsSavedWithoutClosingThePlayer() {
        screen
        begins()
        run(12)
        analytics { onIsPlayingChanged(time, true) }
        analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
        analytics { onIsPlayingChanged(time, true) }
        run(11)
        assertEquals(listOf("stall", "recovered"), timelineTypes().filter { it != "conditions" }.takeLast(2))
        val before = timelineTypes()
        run(11)
        assertTrue(timelineTypes().size > before.size)
        assertEquals(before, timelineTypes().take(before.size))
        assertTrue(timelineTypes().drop(before.size).all { it == "conditions" })
    }

    @Test fun riskJustAfterASummaryKeepsTheFourEarlierSecondsInOrder() {
        var now = 0L
        val starts = PlaybackStarts({ "phone" }, { true }, android.os.Handler(Looper.getMainLooper()),
            { now }, { report, _ -> told += report }, {})
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        Played.reserve = 30_000L
        starts.begin("fixture", StartIntent(StartTrigger.PLAY, now))
        starts.watch(player, TitlePlayback(null))
        repeat(15) { now += 1_000; starts.look() }
        Played.reserve = 0
        now += 1_000
        starts.look()
        starts.left()
        val entries = told.last().getJSONObject("timeline").getJSONArray("entries")
        val samples = List(entries.length()) { entries.getJSONObject(it) }.filter { it.getString("type") == "conditions" }
        assertEquals(listOf(1, 2, 3, 4, 5, 11, 12, 13, 14, 15, 16), samples.map { it.getInt("at") / 1000 })
        assertEquals(0, samples.last().getInt("reserveMs"))
    }

    @Test fun aQuietFilmIsSummedUpLessOftenAndKeepsItsStart() {
        val timeline = PlaybackTimeline(0, 0)
        val sampler = timeline.observeConditions(0)
        fun watch(seconds: IntRange, held: Long = 30_000) {
            for (second in seconds) sampler.observe(timeline, second * 1000L, false, false, held, null, second, second, true)
        }
        fun told() = timeline.snapshot().getJSONArray("entries").let { all -> List(all.length()) { all.getJSONObject(it) } }
        watch(1..200)
        watch(201..201, held = 0)
        watch(202..345)
        assertEquals(listOf(1, 2, 3, 4, 5, 15, 25, 35, 45, 55, 115, 175) + (197..206) + listOf(216, 226, 236, 246, 256, 316),
            told().map { it.getInt("at") / 1000 })
        watch(346..7200)
        assertEquals(1_000, told()[0].getInt("at"))
        assertFalse(told().any { it.getString("type") == "gap" })
    }

    @Test fun aFilmThatStandsForLongIsToldAsAQuietOneUntilItMoves() {
        val timeline = PlaybackTimeline(0, 0)
        val sampler = timeline.observeConditions(0)
        for (second in 1..640) {
            val stands = second in 21..620
            sampler.observe(timeline, second * 1000L, false, stands, if (stands) 0 else 30_000, null, second, second, true)
        }
        val told = timeline.snapshot().getJSONArray("entries").let { all -> List(all.length()) { all.getJSONObject(it).getInt("at") / 1000 } }
        assertEquals((21..55) + listOf(65, 75, 85, 95, 105, 165, 225, 285, 345, 405, 465, 525, 585) + (617..626) + 636,
            told.filter { it > 20 })
    }

    @Test fun pendingSamplesPrecedeCandidatesResumesAndErrors() {
        for (event in listOf("candidate", "resumed", "mediaError")) {
            val timeline = PlaybackTimeline(0, 0)
            val sampler = timeline.observeConditions(0)
            for (second in 1..15) sampler.observe(timeline, second * 1000L, false, false, 30_000, null, second, second, true)
            if (event == "candidate") timeline.request("private", "torrent", null, 15_500)
            else timeline.signal(event, 15_500)
            sampler.observe(timeline, 16_000, false, false, 0, null, 16, 16, true)
            val entries = timeline.snapshot().getJSONArray("entries")
            val all = List(entries.length()) { entries.getJSONObject(it) }
            assertEquals(listOf(11_000, 12_000, 13_000, 14_000, 15_000, 15_500, 16_000), all.takeLast(7).map { it.getInt("at") })
            assertEquals(event, all[all.lastIndex - 1].getString("type"))
            assertEquals((1..12).toList(), all.map { it.getInt("order") })
        }
    }

    @Test fun voiceChangeIncludesQuietLeadUpAndAnUnlabelledSubtitle() {
        var now = 0L
        val starts = PlaybackStarts({ "phone" }, { true }, android.os.Handler(Looper.getMainLooper()),
            { now }, { report, _ -> told += report }, {})
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        val playback = TitlePlayback(null)
        ReflectionHelpers.setField(playback, "caption", Format.Builder().setSampleMimeType("text/vtt").build())
        Played.reserve = 30_000L
        starts.begin("fixture", StartIntent(StartTrigger.PLAY, now))
        starts.watch(player, playback)
        repeat(23) { now += 1_000; starts.look() }
        starts.picked(true)
        playback.turnCaptionsOff()
        repeat(6) { now += 1_000; starts.look() }
        starts.left()
        val entries = told.last().getJSONObject("timeline").getJSONArray("entries")
        val samples = List(entries.length()) { entries.getJSONObject(it) }.filter { it.getString("type") == "conditions" }
        assertEquals(listOf(1, 2, 3, 4, 5, 15, 20, 21, 22, 23, 24, 25, 26, 27, 28),
            samples.map { it.getInt("at") / 1000 })
        assertTrue(samples.first().getBoolean("subtitles"))
        assertFalse(samples.last().getBoolean("subtitles"))
    }

    @Test fun audioFocusAndExplicitPauseShareOneInterruptionUntilBothClear() {
        screen
        begins()
        run(12)
        fun focus(held: Boolean) = analytics {
            onPlaybackSuppressionReasonChanged(time, if (held) Player.PLAYBACK_SUPPRESSION_REASON_NONE
                else Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS)
        }
        fun ready(play: Boolean) = analytics {
            onPlayWhenReadyChanged(time, play, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        }
        fun buffering() = analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
        fun plays() = analytics { onIsPlayingChanged(time, true) }
        plays()
        // A transient loss never changes playWhenReady.
        focus(false)
        buffering()
        focus(true)
        plays()
        // Focus returns while she still wants the film paused.
        focus(false)
        ready(false)
        focus(true)
        buffering()
        ready(true)
        plays()
        // She asks to play while another app still has the sound.
        ready(false)
        focus(false)
        ready(true)
        buffering()
        focus(true)
        plays()
        analytics { onPlaybackStateChanged(time, Player.STATE_ENDED) }
        assertEquals(listOf("pause", "resumed", "pause", "resumed", "pause", "resumed", "ended"),
            timelineTypes().dropWhile { it != "pause" })
        assertEquals(StartVerdict.PASSED, outcome().verdict)
    }

    @Test fun recoveryBelongsToOneStallAndRetriesCountEveryReopening() {
        val starts = PlaybackStarts({ "phone" }, { true }, android.os.Handler(Looper.getMainLooper()),
            { 1000L }, { report, _ -> told += report }, {})
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        fun play() {
            starts.begin("fixture", StartIntent(StartTrigger.PLAY, 1000L))
            starts.watch(player, TitlePlayback(null))
            frame()
            Played.position += 250
            frame()
            speaker()
            analytics { onIsPlayingChanged(time, true) }
        }
        fun stall(reopens: Int) {
            analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
            repeat(reopens) { starts.reopened() }
        }
        fun end() = analytics { onPlaybackStateChanged(time, Player.STATE_ENDED) }
        play()
        stall(0)
        analytics { onIsPlayingChanged(time, true) }
        stall(2)
        analytics { onIsPlayingChanged(time, true) }
        stall(1)
        analytics { onPlayWhenReadyChanged(time, false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        analytics { onPlayWhenReadyChanged(time, true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        analytics { onIsPlayingChanged(time, true) }
        stall(1)
        end()
        assertEquals(listOf("stall", "recovered", "stall", "recovering", "retry", "retry", "recovered",
            "stall", "recovering", "retry", "pause", "resumed", "stall", "recovering", "retry", "ended"),
            timelineTypes().dropWhile { it != "stall" })
        assertEquals(1, ids().size)
        play()
        starts.reopened()
        end()
        assertEquals(2, ids().size)
        assertEquals(listOf("retry", "ended"), timelineTypes().takeLast(2))
        assertFalse("recovering" in timelineTypes())
    }

    @Test fun bufferingForASeekIsNotAStall() {
        screen
        begins()
        run(12)
        analytics { onIsPlayingChanged(time, true) }
        ReflectionHelpers.getField<Lazy<PlaybackStarts>>(screen, "starts\$delegate").value.interrupted(StartInterruption.SEEK)
        analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
        analytics { onIsPlayingChanged(time, true) }
        analytics { onPlaybackStateChanged(time, Player.STATE_BUFFERING) }
        analytics { onIsPlayingChanged(time, true) }
        screen.finish()
        assertEquals(listOf("seek", "stall", "recovered", "left"), timelineTypes().takeLast(4))
    }

    private fun question(delay: Int = 0): String {
        screen
        val saved = mutableListOf<String>()
        StartOutbox(RuntimeEnvironment.getApplication()).send { saved += it.getJSONObject("start").getString("id"); 503 }
        wait(delay)
        screen.answer(JSONObject("""{"error":"no_source","status":404,"asks":{"message":"Em qual idioma?","languages":[{"code":"en","label":"Inglês"}]}}"""))
        idle(0)
        wait(20)
        if (delay == 0) assertEquals(emptyList<JSONObject>(), told)
        return saved.single()
    }

    @Test fun revocationWhileAskedLeavesNothingOfThePlay() {
        question()
        assertTrue(screen.store.revoke("fixture"))
        idle(0)
        assertTrue(screen.isFinishing)
        // The access ended, and its play with it: the next one finds none of it (#6262).
        StartOutbox(RuntimeEnvironment.getApplication()).send { told += it.getJSONObject("start"); 204 }
        assertEquals(emptyList<JSONObject>(), told)
    }

    @Test fun leavingAQuestionClosesTheOriginalPlay() {
        val original = question()
        screen.finish()
        assertEquals(listOf(original), ids())
        assertEquals(listOf("question", "cancelled", "left"), timelineTypes().takeLast(3))
        assertEquals(StartVerdict.INCONCLUSIVE, outcome().verdict)
    }

    @Test fun aLateQuestionKeepsTheSlowWaitAndTimesTheFilmFromTheAnswer() {
        val original = question(9)
        assertEquals(StartReason.SLOW, outcome().reason)
        press("Inglês")
        wait(1)
        begins()
        run(12)
        screen.finish()
        assertEquals(listOf(original), ids())
        assertEquals(StartVerdict.PASSED, outcome().verdict)
        near(1_000, outcome().startMs)
        val entries = told.last().getJSONObject("timeline").getJSONArray("entries")
        val types = timelineTypes()
        val originalWait = events(told.last()).takeWhile { it !is StartEvent.Lost }
        assertEquals(StartReason.SLOW, startOutcome(originalWait).reason)
        val question = entries.getJSONObject(types.indexOf("question")).getLong("at")
        val answer = entries.getJSONObject(types.lastIndexOf("started")).getLong("at")
        assertTrue(question > SlowStartWatch.SLOW_START_MS)
        near(20_000, answer - question)
        assertEquals("left", types.last())
    }

    @Test fun aQuestionBeforeTheFilmCountsFromHerAnswer() {
        val original = question()
        press("Inglês")
        wait(1)
        begins()
        run(12)
        near(1_000, outcome().startMs)
        assertEquals(StartTrigger.PLAY, trigger())
        assertEquals(listOf(original), ids())
        assertEquals(2, timelineTypes().count { it == "started" })
    }

    @Test fun thePlayerMadeAgainByAndroidGoesOnWithTheSameStart() {
        screen
        wait(1)
        opened.recreate()
        wait(1)
        begins()
        run(12)
        near(4_000, outcome().startMs)
        assertEquals(StartVerdict.PASSED, outcome().verdict)
        assertFalse(outcome().cancelled)
    }

    @Test fun whatTheSystemClosedIsToldOnceAtTheNextOpening() {
        screen
        wait(2)
        // No callback runs in an app that is killed: only the disk has it.
        val outbox = StartOutbox(RuntimeEnvironment.getApplication())
        val sent = mutableListOf<JSONObject>()
        repeat(2) { outbox.send { sent += it.getJSONObject("start"); 204 } }
        assertEquals(StartTrigger.PLAY, trigger(sent.single()))
    }

    /** The plays the next opening of the app says were cut off. */
    private fun cutOff() = mutableListOf<String>().also { ids ->
        repeat(2) { _ ->
            StartOutbox(RuntimeEnvironment.getApplication(), "next").send { said -> said.optJSONObject("cut")?.let { ids += it.getString("id") }; 204 }
        }
    }

    @Test fun aFilmTheSystemClosedIsCutOffAtTheNextOpening() {
        screen
        begins()
        run(12)
        assertEquals(ids(), cutOff())
    }

    @Test fun aFilmSheLeftIsNotCutOff() {
        screen
        begins()
        run(12)
        screen.finish()
        assertEquals(emptyList<String>(), cutOff())
    }

    @Test fun aFilmThatEndedIsNotCutOffWithItsPlayerStillOpen() {
        screen
        begins()
        run(12)
        analytics { onPlaybackStateChanged(time, Player.STATE_ENDED) }
        assertEquals(emptyList<String>(), cutOff())
    }

    @Test fun aFilmWhoseMeasuringBrokeIsNotCutOff() {
        Played.breaks = "watching"
        screen
        wait(1)
        begins()
        run(2)
        assertEquals(emptyList<String>(), cutOff())
    }

    @Test fun thePlayerMadeAgainByAndroidLeavesOneMarkAndItsEndTakesIt() {
        screen
        begins()
        run(12)
        opened.recreate()
        wait(1)
        screen.finish()
        assertEquals(emptyList<String>(), cutOff())
    }

    @Test fun eachWayOfAskingIsTold() {
        tap = "resume"
        screen
        begins()
        run(12)
        assertEquals(StartTrigger.RESUME, trigger())
        near(2_000, outcome().startMs)
    }

    @Test fun theNextEpisodeByItselfAndByHer() {
        for ((way, wait) in listOf(StartTrigger.COUNTDOWN_ENDED to 11, StartTrigger.WAIT_SKIPPED to 1, StartTrigger.PLAY to 0)) {
            var got: StartTrigger? = null
            val activity = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get()
            lateinit var next: NextEpisode
            next = NextEpisode(activity, android.os.Handler(Looper.getMainLooper())) {}
            next.show("T2E2", autoplay = wait > 0) { got = next.trigger }
            idle(wait * 1000L)
            if (got == null) next.start()
            assertEquals(way, got)
        }
    }

    @Test fun aTvToldSoIsATestRun() {
        val app = RuntimeEnvironment.getApplication()
        app.applicationInfo.flags = app.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE.inv()
        assertFalse(app.controlledStarts())
        Settings.Global.putInt(app.contentResolver, "finder_controlled_starts", 1)
        assertTrue(app.controlledStarts())
    }

    @Test fun aTapIsReadOnTheClockOfThePlayer() {
        val said = JSONObject("""{"trigger":"file-confirmed","pressed":7000}""")
        assertEquals(97_000, StartIntent.of(said, now = 100_000, date = 10_000)!!.at)
        // The date was set back, or hours ahead, between the two.
        for (date in listOf(1_000L, 9_000_000L)) assertEquals(100_000, StartIntent.of(said, now = 100_000, date = date)!!.at)
        assertNull(StartIntent.of(null))
        assertNull(StartIntent.of(JSONObject("""{"trigger":"other"}""")))
    }
}
