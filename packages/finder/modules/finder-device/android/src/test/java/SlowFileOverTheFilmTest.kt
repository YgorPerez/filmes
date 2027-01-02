package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.common.Timeline
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import androidx.media3.ui.PlayerView
import java.time.Duration
import java.util.concurrent.FutureTask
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
import org.robolectric.annotation.RealObject
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowLog
import org.robolectric.util.ReflectionHelpers

/** Every player's film arrives at the pace of its file and plays, by the test's clock. */
@Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
class PacedPlayer {
    companion object {
        /** Seconds of film that arrive a second, by file. */
        val rates = mutableMapOf<String?, Double>()
        /** When the host of a file sends its first bytes, by the test's clock: it was asked for them as its link came. */
        val wakes = mutableMapOf<String?, Long>()
        /** How long a file is, when it is not as long as the film. */
        val lasts = mutableMapOf<String?, Long>()
        val players = mutableListOf<PacedPlayer>()
        /** How long a film stood still while it was to play. */
        var stood = 0L
        /** The longest that no picture moved, whichever player had it: a file that loads in the film's place counts too. */
        var still = 0L
        private var movedAt = 0L
        /** For how long a picture moved, in any player. */
        var moving = 0L
        var concurrent = 0
        /** While another file reads too, the first film gets this much of its pace. */
        var shared = 1.0
        /** Whether something else than a player reads, too. */
        var others = { false }
        /** How many bytes a second of the first film has, for whoever counts what came. */
        var second = 0
        private val stream = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        private val spec = androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY)
        /** For how long the first film plays before its picture moves. */
        var dark = 0L
        var spoken = "de"
        /** The tag of the audio track, by file, when it is not that. */
        val tags = mutableMapOf<String?, String>()
        /** The other voices of a file, which it does not play in. */
        val alsoIn = mutableMapOf<String?, String>()
        /** Every file says that it has a picture too, as a device with a second decoder needs to open one beside. */
        var pictured = false
        const val FILM_MS = 7_200_000L
        const val START_MS = 4_000L
        private val ASKING = PlayerId("asking")
        fun of(player: Player) = players.last { it.real === player }
        fun reset() {
            rates.clear()
            wakes.clear()
            lasts.clear()
            players.clear()
            stood = 0
            still = 0
            movedAt = 0
            moving = 0
            concurrent = 0
            second = 0
            spoken = "de"
            tags.clear()
            alsoIn.clear()
            dark = 0
            shared = 1.0
            others = { false }
            pictured = false
            silenceUs = 60_000_000
        }
    }
    @RealObject lateinit var real: ExoPlayer
    private val listeners = mutableListOf<Player.Listener>()
    /** Whoever measures how the film starts. */
    private val analytics = mutableListOf<AnalyticsListener>()
    private var frames: VideoFrameMetadataListener? = null
    private var ran = 0L
    @Implementation fun addAnalyticsListener(value: AnalyticsListener) { analytics += value }
    @Implementation fun removeAnalyticsListener(value: AnalyticsListener) { analytics -= value }
    @Implementation fun setVideoFrameMetadataListener(value: VideoFrameMetadataListener) { frames = value }
    @Implementation fun clearVideoFrameMetadataListener(value: VideoFrameMetadataListener) { if (frames === value) frames = null }
    private val time = AnalyticsListener.EventTime(0, Timeline.EMPTY, 0, null, 0, Timeline.EMPTY, 0, null, 0, 0)
    private var toldPlaying = false
    /** As Media3 does: only a change is said, and only to who listens by then. */
    private fun tellPlaying() {
        val now = !gone && !halted && state == Player.STATE_READY && plays
        if (now == toldPlaying) return
        toldPlaying = now
        analytics.toList().forEach { it.onIsPlayingChanged(time, now) }
    }
    private fun tellState() {
        analytics.toList().forEach { it.onPlaybackStateChanged(time, state) }
        tellPlaying()
    }
    private fun shows(ms: Long) {
        ran += ms
        // A film shows more than one frame in each look.
        if (this !== players.first() || ran > dark) for (place in listOf(at - ms / 2.0, at))
            frames?.onVideoFrameAboutToBeRendered((place * 1000).toLong(), System.nanoTime(), Format.Builder().build(), null)
        // The test clock can play seconds before Media3 writes its first audio buffer.
        openedPlayback!!.sounded = true
        analytics.toList().forEach { it.onAudioPositionAdvancing(time, System.currentTimeMillis()) }
    }
    private var file: String? = null
    /** It is a whole player beside the film, and not a reader with no decoder. */
    val beside get() = pictured && real.rendererCount > 2
    private var at = 0.0
    var held = 0.0
    private var last = 0L
    var state = Player.STATE_IDLE
    var plays = false
    var gone = false
        private set
    /** It holds all it may. */
    var full = false
    var ends = FILM_MS
    private var loads = false
    /** What the own load control of a file that gets ready beside the film says of what is held. */
    private fun reads(): Boolean {
        if (real.playWhenReady || this === players.first()) return true
        val control = ReflectionHelpers.getField<LoadControl>(ReflectionHelpers.getField(real, "internalPlayer"), "loadControl")
        // The control belongs to the player's thread, where the player leaves it once the address does not open. It is asked
        // there too, and under another name, so neither undoes what the other told it (#5060).
        val asked = FutureTask {
            control.onPrepared(ASKING)
            control.shouldContinueLoading(LoadControl.Parameters(ASKING, Timeline.EMPTY, MediaSource.MediaPeriodId(Any()),
                (at * 1000).toLong(), (held * 1000).toLong(), 1f, false, false, C.TIME_UNSET, C.TIME_UNSET))
                .also { control.onStopped(ASKING) }
        }
        check(Handler(real.playbackLooper).post(asked)) { "The player is gone" }
        return asked.get()
    }

    @Implementation fun addListener(value: Player.Listener) {
        if (listeners.isEmpty()) players += this
        listeners += value
    }
    /** The file beside the film is not opened by the title, which [SilentTitle] stands in for: it is silence here too. */
    @Implementation fun setMediaSource(source: MediaSource, place: Long) {
        val item = source.mediaItem.localConfiguration
        val heard = if (item == null || item.tag != null) source else silent(item.uri.toString())
        Shadow.directlyOn<Unit>(real, "androidx.media3.exoplayer.ExoPlayerImpl", "setMediaSource",
            ReflectionHelpers.ClassParameter.from(MediaSource::class.java, heard),
            ReflectionHelpers.ClassParameter.from(Long::class.javaPrimitiveType, place))
    }
    val opened get() = real.url
    /** It stopped or broke, and asks for nothing until it is prepared again. */
    private var halted = false
    /** When it was prepared again. */
    val again = mutableListOf<Long>()
    @Implementation fun stop() {
        halted = true
        held = 0.0
        state = Player.STATE_IDLE
        itself<Unit>("stop")
    }
    @Implementation fun prepare() {
        if (halted) {
            again += SystemClock.elapsedRealtime()
            state = Player.STATE_BUFFERING
            last = SystemClock.elapsedRealtime()
        }
        halted = false
        itself<Unit>("prepare")
    }
    /** The film goes on until now. */
    fun pass() {
        val now = SystemClock.elapsedRealtime()
        val url = opened?.takeUnless { gone || halted } ?: return
        if (url != file) {
            file = url
            lasts[url]?.let { ends = it }
            at = itself<Long>("getCurrentPosition").toDouble()
            held = 0.0
            last = now
            state = Player.STATE_BUFFERING
            tellState()
        }
        val ms = now - last
        last = now
        val rate = (rates[url] ?: 0.0) * if (this === players.first() && (others() || players.any { it !== this && it.loads })) shared else 1.0
        loads = !full && at + held < ends && url in rates && now >= (wakes[url] ?: 0) && reads()
        val came = if (loads) minOf(rate * ms, ends - at - held) else 0.0
        if (second > 0 && plays && real.playWhenReady && real === players.lastOrNull { it.plays && it.real.playWhenReady }?.real)
            openedPlayback!!.arrivals.onBytesTransferred(stream, spec, true, (came * second / 1000).toInt())
        val moved = if (state == Player.STATE_READY && plays && real.playWhenReady) minOf(ms.toDouble(), held + came) else 0.0
        // One that ran dry stands until it holds enough again, too.
        if ((state == Player.STATE_READY || ran > 0) && plays && moved < ms) stood += ms - moved.toLong()
        at += moved
        held += came - moved
        if (moved > 0) {
            if (movedAt > 0) still = maxOf(still, now - moved.toLong() - movedAt)
            movedAt = now
            moving += moved.toLong()
            concurrent = maxOf(concurrent, players.count { !it.gone && it.plays && !it.halted })
            shows(moved.toLong())
        }
        val next = if (held >= START_MS || state == Player.STATE_READY && held > 0 || at + held >= ends) Player.STATE_READY else Player.STATE_BUFFERING
        if (next == state) return
        state = next
        tellState()
        listeners.toList().forEach { it.onPlaybackStateChanged(next) }
        // A film with no picture gives way for that.
        if (next == Player.STATE_READY) listeners.toList().forEach { it.onRenderedFirstFrame() }
    }
    fun jump(place: Long) {
        val from = real.currentPosition
        go(place)
        fun info(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, C.INDEX_UNSET, C.INDEX_UNSET)
        listeners.toList().forEach { it.onPositionDiscontinuity(info(from), info(place), Player.DISCONTINUITY_REASON_SEEK) }
    }
    private fun go(place: Long) {
        at = place.toDouble()
        held = 0.0
        if (state == Player.STATE_READY) state = Player.STATE_BUFFERING
    }
    /** The film comes to its end. */
    fun finishes() = listeners.toList().forEach { it.onPlaybackStateChanged(Player.STATE_ENDED) }
    fun tracks(tracks: Tracks) = listeners.toList().forEach { it.onTracksChanged(tracks) }
    fun breaks() = fails(PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
    fun fails(code: Int, cause: Throwable? = null) {
        halted = true
        held = 0.0
        state = Player.STATE_IDLE
        listeners.toList().forEach { it.onPlayerError(PlaybackException("broke", cause, code)) }
    }
    /** The host of the file answers with [status]. */
    fun answers(status: Int) = fails(PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
        androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException(status, null, null, emptyMap(), spec, ByteArray(0)))

    @Implementation fun release() {
        gone = true
        loads = false
        itself<Unit>("release")
    }
    @Implementation fun seekTo(index: Int, place: Long, command: Int, again: Boolean) = go(place)
    @Implementation fun getCurrentTracks() = audioTracks(tags[opened] ?: spoken, alsoIn[opened])
    fun audioTracks(tag: String, also: String? = null) = Tracks(listOfNotNull(tag, also).mapIndexed { n, voice ->
        val audio = Format.Builder().setId("$n").setSampleMimeType("audio/mp4a-latm").setLanguage(voice).build()
        Tracks.Group(TrackGroup("$n", audio), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(n == 0))
    } + listOfNotNull(Format.Builder().setId("v").setSampleMimeType("video/avc").setWidth(1920).setHeight(1080).build().takeIf { pictured }?.let {
        Tracks.Group(TrackGroup("v", it), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))
    }))
    @Implementation fun getTotalBufferedDuration() = held.toLong()
    @Implementation fun getBufferedPosition() = (at + held).toLong()
    @Implementation fun getCurrentPosition() = if (file == null) itself("getCurrentPosition") else at.toLong()
    @Implementation fun isLoading() = !full && at + held < ends
    @Implementation fun getPlaybackState() = state
    @Implementation fun getPlayWhenReady() = plays
    @Implementation fun setPlayWhenReady(value: Boolean) {
        if (plays == value) return
        plays = value
        analytics.toList().forEach { it.onPlayWhenReadyChanged(time, value, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }
        tellPlaying()
    }
    @Implementation fun getDuration() = ends
    private fun <T> itself(method: String): T =
        Shadow.directlyOn(real, "androidx.media3.exoplayer.ExoPlayerImpl", method)
}

/** A file that arrives slower than it plays gives way to another before the film stops (#4999). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class SlowFileOverTheFilmTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val audio: String = "de", val torrent: Boolean = false, val camera: Boolean = false,
                       /** Its second voice. */ val also: String? = null) {
        val id = "$n".repeat(64).take(64)
        val url = "https://fixture.test/$n"
        /** Empty: nothing says which language it has. */
        fun spoken() = JSONArray(listOfNotNull(audio, also).filter { it.isNotEmpty() })
    }

    /** What the server is told of the play, once [told] lets it out. */
    class Told : SimulatedViewing() {
        val outcomes = mutableListOf<JSONObject>()
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val asked = chain.request()
                if (asked.url.encodedPath.endsWith("/desfecho"))
                    outcomes += JSONObject(okio.Buffer().also { asked.body!!.writeTo(it) }.readUtf8())
                throw java.io.IOException("No network in a test")
            }.build(), store)
        }
        fun told(): List<JSONObject> {
            worker.runAll()
            return outcomes
        }
    }

    private val playing = File(1, 1080)
    private val english = File(2, 1080, "en")
    private val lower = File(3, 720)
    private val second = File(4, 1080)
    private val third = File(5, 1080)
    private val fourth = File(6, 1080)
    private val fifth = File(7, 1080)
    private val lowerToo = File(8, 720)
    private val lowest = File(9, 480)
    private var unshown = emptySet<File>()
    private var files = listOf(playing, english, lower, second, third, fourth, fifth)

    @Before fun reset() {
        PacedPlayer.reset()
        // What the app learned of its decoders outlives a test.
        ReflectionHelpers.setField(SecondPicture, "refusals", 0)
        ReflectionHelpers.setField(SecondPicture, "refusedUntil", 0L)
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
    }

    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id).put("linkId", "RD${file.n}")
        .put("audio", file.spoken()).put("sources", JSONArray(files.map { it.n }))
        .put("sourceDetails", JSONArray(files.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", it.spoken()).apply {
                if (it in unshown) put("unshown", true)
                if (it.camera) put("camera", true)
                if (it.torrent) put("torrent", JSONObject().put("infoHash", "${it.n}".repeat(40)).put("fileIdx", 2))
            }
        }))

    /** The time passes, in looks of a quarter of a second. */
    private fun pass(ms: Long) = repeat((ms / 250).toInt()) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
        PacedPlayer.players.toList().forEach { it.pass() }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun slow(file: File, rate: Double = .5) { PacedPlayer.rates[file.url] = rate }
    private fun good(vararg good: File) = good.forEach { PacedPlayer.rates[it.url] = 4.0 }

    /** The film plays from [playing], with [held] ahead. */
    private fun watching(tv: Boolean = true, held: Long = 12_000, player: Class<out PickOverTheFilmTest.Searching> = SimulatedViewing::class.java,
                         title: String = "tt9050701", asks: String = PacedPlayer.spoken, item: String = "",
                         open: PickOverTheFilmTest.Searching.() -> Unit = { answer(source(playing)) }): PickOverTheFilmTest.Searching {
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(player, Intent().putExtra("viewing", """{"film":"$title",$item
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"$asks","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":1080,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        val rate = PacedPlayer.rates[playing.url]
        good(playing)
        viewing.open()
        pass(4_000)
        rate?.let { PacedPlayer.rates[playing.url] = it }
        viewing.film().held = held.toDouble()
        PacedPlayer.stood = 0
        return viewing
    }

    private fun ViewingActivity.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun ViewingActivity.player() = screen().allViews.filterIsInstance<PlayerView>().last { it.player != null }.player!!
    private fun ViewingActivity.film() = PacedPlayer.of(player())
    private fun ViewingActivity.notice() = screen().allViews.filterIsInstance<PickNotice>().single().takeIf { it.isShown }?.text?.toString().orEmpty()
    private fun PickOverTheFilmTest.Searching.opening() = beside.filter { it.first.has("expectedFile") }
    /** The server gives the link of each file it is asked for beside the film. */
    private fun PickOverTheFilmTest.Searching.gives() {
        val asked = opening()
        beside -= asked.toSet()
        for ((body, answer) in asked) answer(source(files.single { it.id == body.getString("expectedFile") }))
    }
    private fun PickOverTheFilmTest.Searching.goesOn(ms: Long) = repeat((ms / 500).toInt()) {
        pass(500)
        gives()
    }

    private fun givesWay(tv: Boolean) {
        slow(playing)
        good(second)
        val viewing = watching(tv)
        val before = viewing.player().currentPosition
        viewing.goesOn(20_000)
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        assertEquals("From the same point", before + 20_000, viewing.player().currentPosition, 3_000)
    }

    private fun assertEquals(message: String, expected: Long, actual: Long, near: Long) =
        assertTrue("$message: $actual, not $expected", actual in expected - near..expected + near)

    @Test fun onTheTvASlowFileGivesWayBeforeTheFilmStops() = givesWay(tv = true)
    @Test fun onThePhoneASlowFileGivesWayBeforeTheFilmStops() = givesWay(tv = false)

    private val tried get() = PacedPlayer.players.mapNotNull { it.opened }.distinct()
    private fun PickOverTheFilmTest.Searching.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun PickOverTheFilmTest.Searching.quality(label: String) {
        // The controls went away by themselves.
        screen().allViews.first { it.contentDescription?.startsWith("Qualidade: ") == true }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun PickOverTheFilmTest.Searching.says() =
        screen().allViews.filterIsInstance<Button>().single { it.contentDescription?.startsWith("Qualidade") == true }.contentDescription.toString()

    /** Nothing else was opened, and the film goes on. */
    private fun stays(ms: Long, viewing: PickOverTheFilmTest.Searching) {
        viewing.goesOn(ms)
        assertEquals(listOf(playing.url), tried)
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun theNoticeSaysTheSourceWasSlowAndNothingIsReportedAsBroken() {
        slow(playing)
        good(second)
        val viewing = watching()
        repeat(40) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        viewing.goesOn(1_000)
        assertTrue(viewing.notice(), viewing.notice().startsWith("A fonte anterior estava lenta. Tocando: "))
        assertEquals(emptyList<JSONObject>(), viewing.sent)
    }

    /** It is the heavy file that teaches what the network brings (#5448). */
    @Test fun aFileLeftForBeingSlowSaysWhatTheNetworkBrings() {
        slow(playing)
        good(second)
        PacedPlayer.second = 2_000_000
        val app = RuntimeEnvironment.getApplication()
        val networks = app.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(networks).setLinkProperties(networks.activeNetwork, android.net.LinkProperties())
        // With this little ahead it gives way as soon as it can be called slow.
        val viewing = watching(held = 10_000)
        // After a pause both are looked at anew, without its fast opening.
        viewing.player().playWhenReady = false
        pass(1_000)
        viewing.film().held = 10_000.0
        viewing.player().playWhenReady = true
        repeat(40) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(second.url, viewing.player().url)
        val brings = NetworkSpeeds(app).usual(app.networkKey())
        assertEquals("What it brings", 1_000_000, checkNotNull(brings) { "Nothing was learned" }, 100_000)
    }

    @Test fun urgentRescueStartsWhileTheNewNetworkIsStillBeingMeasured() {
        slow(playing)
        good(second)
        PacedPlayer.second = 2_000_000
        val app = RuntimeEnvironment.getApplication()
        val networks = app.getSystemService(android.net.ConnectivityManager::class.java)
        val viewing = watching(held = 9_000)
        viewing.goesOn(4_000)
        shadowOf(networks).setLinkProperties(networks.activeNetwork, android.net.LinkProperties())
        viewing.goesOn(6_000)
        assertNull(NetworkSpeeds(app).usual(app.networkKey()))
        assertTrue(second.url in tried)
        viewing.goesOn(10_000)
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    /** The host took a second to send the first bytes, and the search would begin before the measure is whole (#5560). */
    @Test fun theSearchWaitsForTheMeasureToBeWhole() {
        slow(playing)
        good(second)
        PacedPlayer.second = 2_000_000
        val app = RuntimeEnvironment.getApplication()
        val networks = app.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(networks).setLinkProperties(networks.activeNetwork, android.net.LinkProperties())
        val viewing = watching(held = 12_000)
        viewing.player().playWhenReady = false
        pass(1_000)
        viewing.film().held = 12_000.0
        viewing.player().playWhenReady = true
        slow(playing, 0.0)
        viewing.goesOn(1_000)
        slow(playing)
        repeat(40) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        val brings = NetworkSpeeds(app).usual(app.networkKey())
        assertEquals("What it brings", 1_000_000, checkNotNull(brings) { "Nothing was learned" }, 100_000)
    }

    /** The change itself is no failure, and a stop that comes later says what it followed (#5290). */
    @Test fun aStopAfterTheChangeSaysItFollowedOne() {
        slow(playing)
        good(second)
        val viewing = watching()
        repeat(40) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        viewing.goesOn(6_000)
        assertEquals(second.url, viewing.player().url)
        assertEquals(emptyList<JSONObject>(), viewing.sent)
        PacedPlayer.rates[second.url] = 0.0
        viewing.film().held = 0.0
        viewing.goesOn(3_000)
        good(second)
        viewing.goesOn(3_000)
        viewing.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(viewing)
        val report = viewing.sent.single { it.getString("code") == "media_paused" }
        assertEquals(second.id, report.getJSONObject("file").getString("id"))
        assertEquals("change", report.getJSONObject("stutter").getString("after"))
        assertEquals("Nothing broke", emptyList<String>(), viewing.sent.map { it.getString("code") } - setOf("media_paused", "missed_quality", "missed_audio"))
    }

    /** What the play says of the files it left before their picture (#5013). */
    private fun PickOverTheFilmTest.Searching.left() = trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
        .filter { it.getString("step") == "left_file" }

    @Test fun aFileLeftForBeingSlowIsNotOneLeftBeforeItsPicture() {
        slow(playing)
        slow(second, .8)
        good(third)
        val viewing = watching(held = 20_000)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        viewing.goesOn(1_000)
        assertEquals(third.url, viewing.player().url)
        assertEquals(listOf(playing, second, third).map { it.url }, tried)
        assertEquals("[]", viewing.left().toString())
    }

    @Test fun aFileThatDoesNotOpenInTheSlowOnesPlaceSaysWhy() {
        slow(playing)
        good(third)
        val viewing = watching(held = 20_000)
        repeat(20) { if (tried.size == 1) viewing.goesOn(500) }
        assertEquals(listOf(playing.url, second.url), tried)
        PacedPlayer.players.last { it.opened == second.url }.breaks()
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(third.url, viewing.player().url)
        assertEquals(listOf("no_answer" to "debrid"), viewing.left().map { it.getString("reason") to it.getString("route") })
    }

    @Test fun aFileNotFoundInTheSlowOnesPlaceSaysTheStatus() = saysTheStatus(404)
    @Test fun aFileGoneInTheSlowOnesPlaceSaysTheStatus() = saysTheStatus(410)

    private fun saysTheStatus(status: Int) {
        slow(playing)
        good(third)
        val viewing = watching(held = 20_000)
        repeat(20) { if (tried.size == 1) viewing.goesOn(500) }
        PacedPlayer.players.last { it.opened == second.url }.answers(status)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(listOf(listOf("refused", "media_io_bad_http_status", status)), viewing.left().map { listOf(it.opt("reason"), it.opt("origin"), it.opt("status")) })
    }

    private fun PickOverTheFilmTest.Searching.reasons() = trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
        .filter { it.getString("step") == "slow" }.map { it.getString("reason") }

    /** On the TCL one ended the film 45 minutes early (#5005). It is two thirds of the film, which the opening allows. */
    @Test fun aFileOfAnotherLengthDoesNotTakeTheSlowOnesPlace() {
        slow(playing)
        good(second, third)
        PacedPlayer.lasts[second.url] = PacedPlayer.FILM_MS * 65 / 100
        val viewing = watching(held = 20_000)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        viewing.goesOn(1_000)
        assertEquals(third.url, viewing.player().url)
        assertEquals("Opened once, and in one way", 1, PacedPlayer.players.count { it.opened == second.url })
        assertEquals(listOf("wrong_length"), viewing.reasons().filter { it !in setOf("found", "changed", "next_asked") })
        assertEquals(listOf("wrong_file" to "wrong_length"), viewing.left().map { it.getString("reason") to it.getString("origin") })
    }

    /** With every other of its quality of another length, so is the first of the quality below. */
    @Test fun theQualityBelowHasToBeAsLongAsTheFilmToo() {
        files = listOf(playing, second, lower, lowerToo)
        slow(playing, .8)
        good(second, lower, lowerToo)
        for (file in listOf(second, lower)) PacedPlayer.lasts[file.url] = PacedPlayer.FILM_MS * 65 / 100
        val viewing = watching(held = 9_000)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(lowerToo.url, viewing.player().url)
    }

    /** It already waited beside the film, and has its turn before the best of the list. */
    @Test fun aRacedFileOfAnotherLengthDoesNotTakeTheSlowOnesPlace() {
        slow(playing)
        good(second, third)
        PacedPlayer.lasts[third.url] = PacedPlayer.FILM_MS * 65 / 100
        val viewing = watching(held = 20_000)
        val ready = mutableListOf<(Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit>()
        val race = SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>(listOf(playing, third).map(::source), { _, _, done -> ready += done },
            { _, _ -> true }, ReflectionHelpers.getField(viewing, "raceTimers"), finished = {}, preparedAtOnce = 2, keepsOthers = true)
        race.start()
        ready[0](Result.success(source(playing) to null))
        ready[1](Result.success(source(third) to null))
        assertEquals("It waits beside the film", 1, race.beside().size)
        ReflectionHelpers.setField(viewing, "race", race)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(second.url, viewing.player().url)
        assertEquals("The raced one was first", listOf(playing, third, second).map { it.url }, tried)
    }

    /** With no film left to look at it beside, its length is known as it opens. */
    @Test fun aFileThatOpensAfterTheSlowOneBrokeHasToBeAsLongToo() {
        slow(playing)
        good(second, third)
        PacedPlayer.lasts[second.url] = PacedPlayer.FILM_MS * 65 / 100
        val viewing = watching(held = 20_000)
        fun asked() = viewing.opening().any { it.first.getString("expectedFile") == second.id }
        repeat(60) { if (!asked()) pass(500) }
        assertTrue("Its link is on the way", asked())
        viewing.film().breaks()
        pass(250)
        viewing.gives()
        pass(250)
        assertEquals(second.url, viewing.player().url)
        val picture = Format.Builder().setSampleMimeType("video/avc").setWidth(1920).setHeight(1080).build()
        viewing.film().tracks(Tracks(listOf(Tracks.Group(TrackGroup(picture), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        repeat(20) { if (runCatching { viewing.player().url }.getOrNull() != third.url) viewing.goesOn(500) }
        assertEquals(third.url, viewing.player().url)
    }

    /** The dub that gets ready is for a film that is slow. One that stopped goes to the original (#5985). */
    @Test fun aSlowDubThatBreaksGoesToTheOriginalAndNotToTheDubThatGotReady() = slowDubGoes { film().breaks() }
    /** With a second decoder the dub already has its picture beside the film, which this player cannot do: only the last step runs. */
    @Test fun aSlowDubThatBreaksBesideThePictureOfAnotherGoesToTheOriginal() = slowDubGoes {
        val lost = ReflectionHelpers.getField<Any>(this, "prepared")
        val source = ReflectionHelpers.ClassParameter.from(lost.javaClass, lost)
        ReflectionHelpers.callInstanceMethod<Unit>(this, "keepVoices", source)
        ReflectionHelpers.callInstanceMethod<Unit>(this, "loseFilm", source, ReflectionHelpers.ClassParameter.from(Boolean::class.javaPrimitiveType!!, false))
    }
    private fun slowDubGoes(goes: PickOverTheFilmTest.Searching.() -> Unit) {
        val film = File(1, 1080, "en")
        val dub = File(4, 1080, "en")
        val original = File(5, 1080, "ja")
        files = listOf(film, dub, original)
        for (file in files) PacedPlayer.tags[file.url] = file.audio
        slow(film)
        good(dub, original)
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        fun answer(file: File) = source(file).put("originalAudio", JSONArray().put("ja"))
        val viewing = watching(held = 20_000, asks = "original") { answer(answer(film)) }
        // It has its picture, and waits for the film to get to its place.
        fun waits() = viewing.trial()?.let { ReflectionHelpers.getField<Boolean>(it, "opened") } == true
        repeat(240) {
            if (!waits()) {
                pass(250)
                viewing.gives()
            }
        }
        assertTrue(waits())
        assertEquals(film.url, viewing.player().url)
        viewing.goes()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("ja", viewing.asked.last().optString("requestedAudio"))
        viewing.answer(answer(original))
        viewing.goesOn(4_000)
        assertEquals(original.url, viewing.player().url)
    }

    /** Where the change is when its film goes. */
    private enum class Moment { SEARCH, TRIAL, REST }
    /** How the film goes. */
    private enum class Loss { ERROR, SOURCE, DARK, STALL }

    private fun PickOverTheFilmTest.Searching.trial() =
        ReflectionHelpers.getField<Any?>(this, "picking")?.let { ReflectionHelpers.getField<Trial?>(it, "trial") }
    private fun PickOverTheFilmTest.Searching.lose(how: Loss) = when (how) {
        Loss.ERROR -> film().fails(PlaybackException.ERROR_CODE_DECODING_FAILED)
        Loss.SOURCE -> film().fails(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        // What the picture watch does with a film of under five frames a second: it stops the player, and it is an error.
        Loss.DARK -> {
            player().stop()
            film().fails(PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED)
        }
        // The film stands, and what is tried first is the same file again.
        Loss.STALL -> {
            slow(playing, .0)
            film().held = 0.0
            ReflectionHelpers.setField(this, "stalls", 1)
            repeat(400) { if (ReflectionHelpers.getField<Any?>(this, "playingSource") != null) pass(250) }
        }
    }

    /**
     * The change is over with its film (#4998): the search 1146 makes from the same failure begins at that moment, in
     * every quality, and the file on its way beside is one of its files, never asked for again.
     */
    private fun theFilmGoes(moment: Moment, how: Loss) {
        files = listOf(playing, second, lower, third, lowerToo).let { if (moment == Moment.REST) it + File(6, 1080, torrent = true) else it }
        slow(playing, .8)
        val viewing = if (moment != Moment.REST) watching(held = 9_000)
            else (watching(held = 9_000, player = Torrents::class.java) as Torrents).apply { checks = true }
        when (moment) {
            Moment.SEARCH -> repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
            Moment.TRIAL -> repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
            Moment.REST -> {
                repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
                // The search on its way rests for the film to read first, as it does with torrents. The link goes on.
                val now = ReflectionHelpers.getField<Any>(viewing, "picking")
                val slow = ReflectionHelpers.getField<Any>(now, "slow")
                ReflectionHelpers.callInstanceMethod<Unit>(viewing, "restSlow", ReflectionHelpers.ClassParameter.from(now.javaClass, now),
                    ReflectionHelpers.ClassParameter.from(slow.javaClass, slow))
            }
        }
        if (moment == Moment.SEARCH) assertEquals(listOf(second.id), viewing.opening().map { it.first.getString("expectedFile") })
        val named = listOf(second.id)
        val asked = viewing.beside.size
        viewing.lose(how)
        val at = SystemClock.elapsedRealtime()
        shadowOf(Looper.getMainLooper()).idle()
        val after = viewing.beside.drop(asked).map { it.first.getString("expectedFile") }
        assertTrue("At once, not after the change", SystemClock.elapsedRealtime() - at < 100)
        when (moment) {
            // The link on its way is one of three: the quality below is asked for beside it.
            // A film that stood first had two of the quality below asked for (#5304), in the place of the one on its way.
            Moment.SEARCH -> assertEquals(if (how == Loss.STALL) listOf(lower.id, lowerToo.id, second.id, third.id) else listOf(lower.id, third.id), after)
            Moment.TRIAL -> {
                assertEquals("Its link plays at once", second.url, viewing.player().url)
                assertEquals(emptyList<String>(), after)
            }
            // People's files have places of their own in the search.
            Moment.REST -> assertEquals(listOf(lower.id, third.id, File(6, 1080).id), after)
        }
        assertFalse("Nothing was kept", "kept" in viewing.reasons())
        val all = (if (how == Loss.STALL) emptyList() else named) + after
        assertEquals("Never twice", all.distinct(), all)
        assertNull("The change is over", ReflectionHelpers.getField<Any?>(viewing, "picking"))
        good(second, lower)
        viewing.gives()
        pass(6_000)
        // The first link that comes plays, as in any search.
        assertEquals((if (how == Loss.STALL) lower else second).url.last(), viewing.player().url!!.last())
        assertFalse("kept" in viewing.reasons())
    }

    @Test fun aFilmThatBreaksDuringTheSearchIsLookedForAtOnce() = theFilmGoes(Moment.SEARCH, Loss.ERROR)
    @Test fun aSourceThatDropsDuringTheSearchIsLookedForAtOnce() = theFilmGoes(Moment.SEARCH, Loss.SOURCE)
    @Test fun aFilmWithNoPictureDuringTheSearchIsLookedForAtOnce() = theFilmGoes(Moment.SEARCH, Loss.DARK)
    @Test fun aFilmThatStallsDuringTheSearchIsLookedForAtOnce() = theFilmGoes(Moment.SEARCH, Loss.STALL)
    @Test fun aFilmThatBreaksDuringATrialGoesOnInWhatWasOpen() = theFilmGoes(Moment.TRIAL, Loss.ERROR)
    @Test fun aSourceThatDropsDuringATrialGoesOnInWhatWasOpen() = theFilmGoes(Moment.TRIAL, Loss.SOURCE)
    @Test fun aFilmWithNoPictureDuringATrialGoesOnInWhatWasOpen() = theFilmGoes(Moment.TRIAL, Loss.DARK)
    @Test fun aFilmThatBreaksInTheRestIsLookedForAtOnce() = theFilmGoes(Moment.REST, Loss.ERROR)
    @Test fun aSourceThatDropsInTheRestIsLookedForAtOnce() = theFilmGoes(Moment.REST, Loss.SOURCE)
    @Test fun aFilmWithNoPictureInTheRestIsLookedForAtOnce() = theFilmGoes(Moment.REST, Loss.DARK)

    /** The quality below was on its way: a file of any quality is asked for beside it, and none opens for that one alone. */
    @Test fun aFilmThatBreaksOnTheWayDownIsLookedForAtOnce() {
        files = listOf(playing, lower, lowerToo, lowest)
        slow(playing, .8)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(listOf(lower.id), viewing.opening().map { it.first.getString("expectedFile") })
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(lower.id, lowerToo.id, lowest.id), viewing.opening().map { it.first.getString("expectedFile") })
        // The one on its way opens nothing: the others go on.
        val shut = viewing.opening().first()
        viewing.beside -= shut
        shut.second(JSONObject().put("error", "no_source"))
        good(lowerToo)
        viewing.gives()
        pass(6_000)
        assertEquals(lowerToo.url, viewing.player().url)
        assertFalse("kept" in viewing.reasons())
    }

    /** The one on its way is far down the list: the first three are asked for as ever, and it goes on beside them. */
    @Test fun aFileOnItsWayTakesNoTurnFromTheFirstOnes() {
        val first = listOf(File(2, 720), File(3, 720), File(4, 720))
        files = listOf(playing) + first + third
        slow(playing, .8)
        good(third)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(listOf(third.id), viewing.opening().map { it.first.getString("expectedFile") })
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(third.id) + first.map { it.id }, viewing.opening().map { it.first.getString("expectedFile") })
        viewing.opening().first().second(source(third))
        pass(6_000)
        assertEquals(third.url, viewing.player().url)
    }

    /** What 1146 does as a film breaks: the same three are asked for in the same moment. */
    @Test fun aFilmThatIsNotSlowIsLookedForInTheSameWay() {
        files = listOf(playing, second, lower, third, lowerToo)
        val viewing = watching(held = 9_000)
        viewing.lose(Loss.ERROR)
        val at = SystemClock.elapsedRealtime()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(SystemClock.elapsedRealtime() - at < 100)
        assertEquals(listOf(lower.id, second.id, third.id), viewing.opening().map { it.first.getString("expectedFile") })
    }

    /** People share it, and who does was asked already: its torrent stays open, and is opened once. */
    @Test fun aTorrentOnItsWayStaysOpenWhenTheFilmBreaks() {
        files = listOf(playing, File(6, 1080, torrent = true), lower, lowerToo)
        slow(playing, .8)
        val viewing = watching(held = 9_000, player = Torrents::class.java) as Torrents
        viewing.checks = true
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(listOf(File(6, 1080).id), viewing.opening().map { it.first.getString("expectedFile") })
        val open = viewing.open()
        assertEquals(setOf("6".repeat(40)), open)
        fun created() = viewing.fake.paths().count { it.endsWith("${"6".repeat(40)}/create") }
        val before = created()
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(open, viewing.open())
        assertEquals(before, created())
        assertEquals(listOf(File(6, 1080).id, lower.id, lowerToo.id), viewing.opening().map { it.first.getString("expectedFile") })
        // Another one plays, and it closes.
        good(lower)
        val (_, answer) = viewing.opening()[1]
        answer(source(lower))
        pass(6_000)
        // By its number: the engine relays it here.
        assertEquals(lower.url.last(), viewing.player().url!!.last())
    }

    /** The only other file is the one on its way: it is waited for, and not asked for again by the server's own step. */
    @Test fun theOnlyOtherFileOnItsWayIsNotAskedForAgain() {
        files = listOf(playing, second)
        slow(playing, .8)
        good(second)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        val asked = viewing.asked.size
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, viewing.asked.size)
        assertEquals(1, viewing.opening().size)
        viewing.gives()
        pass(6_000)
        assertEquals(second.url, viewing.player().url)
    }

    /** It was ready ahead of the film as the minute ended, and the film went elsewhere: the quality below has its turn, and the film goes on. */
    @Test fun aFileOnlyWaitedForAsTheMinuteEndsGivesWayToTheQualityBelow() {
        files = listOf(playing, second, lower)
        slow(playing)
        good(second, lower)
        val viewing = watching(held = 20_000)
        fun trial() = ReflectionHelpers.getField<Any?>(viewing, "picking")?.let { ReflectionHelpers.getField<Trial?>(it, "trial") }
        repeat(60) { if (trial() == null) viewing.goesOn(500) }
        val trial = trial() as FileTrial
        val done = ReflectionHelpers.getField<(Result<FileTrial.Ready>) -> Unit>(trial, "done")
        trial.cancel()
        ReflectionHelpers.setField(ReflectionHelpers.getField<Any>(viewing, "picking"), "trial", object : Trial {
            override fun hurry() = true
            override fun cancel() = Unit
        })
        slow(playing, 1.0)
        viewing.goesOn(62_000)
        assertFalse("It is waited for", lower.url in tried)
        val opened = PacedPlayer.players.count { it.opened == second.url }
        done(Result.failure(FileBeside.NoRoom()))
        repeat(20) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(lower.url, viewing.player().url)
        assertEquals("Not opened again", opened, PacedPlayer.players.count { it.opened == second.url })
    }

    private fun entersWith(ms: Long) {
        slow(playing)
        good(second, third)
        PacedPlayer.lasts[second.url] = ms
        val viewing = watching(held = 20_000)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(second.url, viewing.player().url)
    }
    @Test fun aCutALittleShorterTakesTheSlowOnesPlace() = entersWith(PacedPlayer.FILM_MS * 93 / 100)

    /** The server knows that the device has no decoder for them (#5014). */
    @Test fun aFileTheDeviceCannotShowDoesNotTakeTheSlowOnesPlace() {
        unshown = setOf(second, third, fourth, fifth)
        slow(playing)
        good(second, third, fourth, fifth, lower)
        val viewing = watching(held = 20_000)
        repeat(100) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals("The quality below comes first", lower.url, viewing.player().url)
        assertEquals(listOf(playing.url, lower.url), tried)
    }

    @Test fun aPausedFilmStays() {
        slow(playing)
        good(second)
        val viewing = watching(held = 1_000)
        viewing.player().playWhenReady = false
        stays(30_000, viewing)
    }

    private val decoders = Decoders()
    @org.junit.After fun noDecoders() = decoders.only()

    /** With the comparison of the app, and not a simulated one. */
    private fun compared(two: Boolean, held: Long, vararg copies: File = arrayOf(lower)): PickOverTheFilmTest.Searching {
        files = listOf(playing) + copies
        if (two) {
            decoders.have(true, 1920, 1080, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        return watching(held = held, player = PickOverTheFilmTest.Searching::class.java)
    }
    private fun PickOverTheFilmTest.Searching.stands() = film().state == Player.STATE_BUFFERING
    /** Looks until the film stands. Nothing takes the place of one that moves. */
    private fun PickOverTheFilmTest.Searching.untilItStands() {
        repeat(400) {
            if (stands()) return
            goesOn(500)
            assertEquals(playing.url, player().url)
        }
        fail("It never stood")
    }

    private fun readyOnceStopped(two: Boolean) {
        slow(playing, .1)
        good(lower)
        val viewing = compared(two, held = 7_000)
        repeat(100) { if (!viewing.stands()) pass(250) }
        assertEquals(playing.url, viewing.player().url)
        val at = viewing.player().currentPosition
        viewing.goesOn(8_000)
        assertEquals("The second decoder", two, PacedPlayer.players.any { it.opened == lower.url && it.beside })
        assertEquals(lower.url, viewing.player().url)
        assertEquals("From the same point", at + 4_000, viewing.player().currentPosition, 4_000)
        assertEquals(1, PacedPlayer.concurrent)
    }
    @Test fun withOneDecoderACopyTakesOverFromAFilmThatStopped() = readyOnceStopped(false)
    @Test fun withTwoDecodersACopyTakesOverFromAFilmThatStopped() = readyOnceStopped(true)

    private fun readyBeforeTheStop(two: Boolean) {
        slow(playing)
        good(lower)
        val viewing = compared(two, held = 12_000)
        viewing.untilItStands()
        assertTrue("It got ready as the film went on", lower.url in tried)
        viewing.goesOn(3_000)
        assertEquals(lower.url, viewing.player().url)
        assertEquals(1, PacedPlayer.concurrent)
    }
    @Test fun withOneDecoderACopyThatProvedNothingWaitsForTheStop() = readyBeforeTheStop(false)
    @Test fun withTwoDecodersACopyThatProvedNothingWaitsForTheStop() = readyBeforeTheStop(true)

    private fun dubWaits(two: Boolean) {
        slow(playing, .1)
        good(lower)
        PacedPlayer.tags[lower.url] = "en"
        val viewing = compared(two, held = 7_000)
        viewing.goesOn(25_000)
        assertTrue(lower.url in tried)
        assertEquals(playing.url, viewing.player().url)
    }
    @Test fun withOneDecoderADubNeverTakesOverFromAFilmThatStopped() = dubWaits(false)
    @Test fun withTwoDecodersADubNeverTakesOverFromAFilmThatStopped() = dubWaits(true)

    @Test fun anEmptyBufferOfAnInstantIsNoStop() {
        slow(playing)
        good(lower)
        val viewing = compared(two = false, held = 12_000)
        viewing.untilItStands()
        viewing.film().held = PacedPlayer.START_MS.toDouble()
        good(playing)
        viewing.goesOn(10_000)
        assertEquals(playing.url, viewing.player().url)
    }

    /** It went down, and the copy kept for it is still there after a return that proved nothing. */
    @Test fun aReturnThatProvedNothingKeepsTheCopyForTheStop() {
        slow(playing, .1)
        good(lower, lowerToo)
        val viewing = compared(two = false, held = 7_000)
        files = listOf(playing, lower, lowerToo)
        viewing.goesOn(20_000)
        assertEquals(lower.url, viewing.player().url)
        slow(lower)
        viewing.film().held = 20_000.0
        repeat(100) { if (lowerToo.url !in tried) viewing.goesOn(500) }
        viewing.goesOn(5_000)
        assertEquals("It moves", lower.url, viewing.player().url)
        good(lower, playing)
        val before = PacedPlayer.players.count { it.opened == playing.url }
        repeat(200) { if (PacedPlayer.players.count { it.opened == playing.url } == before) viewing.goesOn(500) }
        viewing.goesOn(10_000)
        assertTrue("It tried to return", PacedPlayer.players.count { it.opened == playing.url } > before)
        assertEquals(lower.url, viewing.player().url)
        slow(lower, 0.0)
        viewing.film().held = 1_000.0
        viewing.goesOn(4_000)
        assertEquals(lowerToo.url, viewing.player().url)
    }

    /** With a second decoder the comparison says [scene]. One decoder proves nothing, as in the app. */
    class Compared : PickOverTheFilmTest.Searching() {
        var scene: String? = null
        override fun outputSize() = 1920 to 1080
        private val fake = FakeEngine()
        private val engine by lazy { TorrentEngine(fake, okhttp3.OkHttpClient()) }
        var torrents = false
        override val torrentEngine get() = engine.takeIf { torrents }
        /** The engine answers in its own threads, whatever the test clock says. */
        fun engineAnswers() {
            val until = System.nanoTime() + 300_000_000
            val seen = fake.paths().size
            while (ReflectionHelpers.getField<Any?>(ReflectionHelpers.getField(this, "picking") ?: return, "beside") != null &&
                System.nanoTime() < until || fake.paths().size != seen && System.nanoTime() < until - 250_000_000) {
                Thread.sleep(2)
                shadowOf(Looper.getMainLooper()).idle()
            }
        }
        internal override fun renderedChange(ready: FileTrial.Ready) =
            scene?.takeIf { ready.player != null && ready.player?.memory == null } ?: super.renderedChange(ready)
    }

    /** What came of a slow film: when it changed and how long the picture stood, in ms, and how often the copy was opened before. */
    private data class Came(val changed: Long?, val still: Long, val dry: Long?, val opened: Int, val asked: Int)

    private fun follow(two: Boolean, scene: String? = null, voice: String = "de", tag: String = voice, torrent: Boolean = false,
                       ms: Long = 120_000, held: Long = 12_000, shared: Double = 1.0, each: (Long) -> Unit = {}): Came {
        PacedPlayer.spoken = voice
        PacedPlayer.shared = shared
        val film = File(1, 1080, voice)
        val copy = File(3, 720, voice, torrent = torrent)
        PacedPlayer.tags[copy.url] = tag
        slow(film)
        good(copy)
        if (two) {
            decoders.have(true, 1920, 1080, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        files = listOf(film, copy)
        val viewing = watching(held = held, player = Compared::class.java) {
            answer(source(film).put("originalAudio", JSONArray().put("de")))
        } as Compared
        viewing.scene = scene
        viewing.torrents = torrent
        played = viewing
        var changed: Long? = null
        var dry: Long? = null
        var opened = 0
        var asked = 0
        for (i in 1..ms / 500) {
            pass(500)
            each(i * 500)
            val now = viewing.opening()
            asked += now.size
            if (torrent) {
                viewing.beside -= now.toSet()
                now.forEach { it.second(peers(copy)) }
                viewing.engineAnswers()
                PacedPlayer.players.mapNotNull { it.opened }.filter { "${copy.n}".repeat(40) in it }.forEach { PacedPlayer.rates[it] = 4.0 }
            } else viewing.gives()
            if (viewing.player().url != film.url) {
                changed = changed ?: (i * 500)
                // Until the picture moves again.
                if (i * 500 - checkNotNull(changed) >= 5_000) break
            }
            if (viewing.stands() && dry == null && changed == null) dry = i * 500
            if (dry == null) opened = PacedPlayer.players.count { it.opened != null && it.opened != film.url }
        }
        if (changed == null && dry != null) PacedPlayer.still = ms - dry
        return Came(changed, PacedPlayer.still, dry, opened, asked)
    }

    private lateinit var played: PickOverTheFilmTest.Searching

    /** What the report of the play says of its files, as `requested 1`, `switch` and `effective 1`. */
    private fun ViewingActivity.files(): List<String> {
        val starts = ReflectionHelpers.callInstanceMethod<PlaybackStarts>(this, "getStarts")
        val play = ReflectionHelpers.getField<Any>(starts, "start")
        val entries = ReflectionHelpers.getField<PlaybackTimeline>(play, "timeline").snapshot().getJSONArray("entries")
        return List(entries.length(), entries::getJSONObject).mapNotNull {
            when (val type = it.getString("type")) {
                "requested", "effective" -> "$type ${it.getInt("file")}"
                "switch" -> type
                else -> null
            }
        }
    }

    private fun recorded(two: Boolean, scene: String?) {
        follow(two, scene)
        assertEquals(listOf("requested 1", "effective 1", "requested 2", "switch", "effective 2"), played.files())
    }
    @Test fun withTwoDecodersATakeoverIsRecordedOnce() = recorded(true, "aligned")
    @Test fun withTwoDecodersARescueIsRecordedOnce() = recorded(true, null)
    @Test fun withOneDecoderARescueIsRecordedOnce() = recorded(false, null)

    private fun returnRecorded(scene: String?, two: Boolean) {
        val came = climbs(two, returns = true, ms = 120_000, scene = scene)
        played.goesOn(5_000)
        val back = listOf("requested 1", "switch", "effective 1").takeIf { came.at != null }.orEmpty()
        assertEquals(scene != null, came.at != null)
        assertTrue("It opened the better copy", came.opened > 0)
        assertEquals(listOf("requested 1", "effective 1", "requested 2", "switch", "effective 2") + back, played.files())
    }
    @Test fun aReturnToTheBetterQualityIsRecorded() = returnRecorded("aligned", true)
    @Test fun withTwoDecodersAReturnThatDidNotTakeOverIsNotRecordedAsUsed() = returnRecorded(null, true)
    @Test fun withOneDecoderAReturnThatDidNotTakeOverIsNotRecordedAsUsed() = returnRecorded(null, false)

    @Test fun aReturnUndoneIsRecordedAsTheCopyAgain() {
        climbs(two = true, returns = true, ms = 120_000, scene = "aligned")
        val viewing = played
        viewing.goesOn(5_000)
        slow(playing, 0.0)
        viewing.film().held = 1_000.0
        viewing.goesOn(10_000)
        assertEquals(lower.url, viewing.player().url)
        assertEquals(listOf("requested 1", "effective 1", "requested 2", "switch", "effective 2", "requested 1", "switch", "effective 1",
            "requested 2", "switch", "effective 2"), viewing.files())
    }

    /** The copy passed what a film that stopped asks of it. The scene alone keeps it from a moving one. */
    private fun waitsForTheStop(two: Boolean, scene: String? = null, voice: String = "de", tag: String = voice, torrent: Boolean = false) {
        val came = follow(two, scene, voice, tag, torrent)
        assertNotNull("It changed", came.changed)
        assertNotNull("Not while the film moved", came.dry)
        assertTrue("It stood ${came.still}", came.still <= (if (two) 3_000 else 4_000) + if (torrent) 1_500 else 0)
        assertEquals(1, PacedPlayer.concurrent)
    }
    @Test fun withOneDecoderTheSameDubWaitsForTheStop() = waitsForTheStop(false, voice = "en")
    @Test fun withTwoDecodersTheSameDubWaitsForTheStop() = waitsForTheStop(true, voice = "en")
    @Test fun withOneDecoderACopyWithNoLanguageWaitsForTheStop() = waitsForTheStop(false, tag = "und")
    @Test fun withTwoDecodersACopyWithNoLanguageWaitsForTheStop() = waitsForTheStop(true, tag = "und")
    @Test fun withOneDecoderAnUnprovenSceneWaitsForTheStop() = waitsForTheStop(false)
    @Test fun withTwoDecodersAnUnprovenSceneWaitsForTheStop() = waitsForTheStop(true)
    @Test fun withTwoDecodersAnotherEditionWaitsForTheStop() = waitsForTheStop(true, "edition")
    @Test fun withTwoDecodersAnotherSceneWaitsForTheStop() = waitsForTheStop(true, "scene")
    @Test fun withOneDecoderATorrentTakesOverAtTheStop() = waitsForTheStop(false, torrent = true)
    @Test fun withTwoDecodersATorrentTakesOverAtTheStop() = waitsForTheStop(true, torrent = true)

    @Test fun withTwoDecodersAProvenSceneTakesOverBeforeTheStop() {
        val came = follow(true, "aligned")
        assertNotNull(came.changed)
        assertNull(came.dry)
        assertTrue("It stood ${came.still}", came.still < 500)
    }

    private fun neverTheIdentifiedDub(two: Boolean) {
        val came = follow(two, scene = "edition", tag = "en")
        assertNull(came.changed)
        assertNotNull("The film stopped", came.dry)
    }
    @Test fun withOneDecoderTheOriginalNeverGivesWayToADub() = neverTheIdentifiedDub(false)
    @Test fun withTwoDecodersTheOriginalNeverGivesWayToADub() = neverTheIdentifiedDub(true)

    /** Opened once and kept, it leaves the network to the film. */
    private fun opensOnce(two: Boolean, torrent: Boolean) {
        val came = follow(two, torrent = torrent, held = 20_000, shared = .5)
        assertTrue("$came", came.opened <= if (two && torrent) 2 else 1)
        // The film alone would last until 40 s.
        assertTrue("$came", checkNotNull(came.dry) >= 36_000)
    }
    @Test fun withOneDecoderAnUnprovenCopyLeavesTheNetworkToTheFilm() = opensOnce(two = false, torrent = false)
    @Test fun withTwoDecodersAnUnprovenCopyLeavesTheNetworkToTheFilm() = opensOnce(two = true, torrent = false)
    @Test fun withOneDecoderAnUnprovenTorrentLeavesTheNetworkToTheFilm() = opensOnce(two = false, torrent = true)
    @Test fun withTwoDecodersAnUnprovenTorrentLeavesTheNetworkToTheFilm() = opensOnce(two = true, torrent = true)

    /** Its link would be old by the time the film stops: it is opened anew while the film still goes on. */
    private fun renews(two: Boolean) {
        slow(playing)
        good(lower)
        val viewing = compared(two, held = 12_000)
        var asked = 0
        fun on(ms: Long) = repeat((ms / 500).toInt()) {
            pass(500)
            asked += viewing.opening().count { it.first.getString("expectedFile") == lower.id }
            viewing.gives()
        }
        on(13_000)
        assertEquals(1, asked)
        good(playing)
        on(KEPT_LINK_MS)
        assertEquals("The film goes well", 1, asked)
        // What a second decoder reads here is a minute long.
        viewing.film().jump(2_000)
        on(20_000)
        val before = PacedPlayer.stood
        viewing.film().held = 12_000.0
        slow(playing)
        on(60_000)
        assertEquals("A new link", 2, asked)
        assertEquals(lower.url, viewing.player().url)
        assertTrue("It stood ${PacedPlayer.stood - before}", PacedPlayer.stood - before <= 3_000)
    }
    @Test fun withOneDecoderAnOldLinkIsAskedForAnew() = renews(false)
    @Test fun withTwoDecodersAnOldLinkIsAskedForAnew() = renews(true)

    private enum class Fails { BREAKS, SILENT, REFUSED }

    /** The copy kept for the stop opens no more: the other one has its turn, with time of its own. */
    private fun another(two: Boolean, how: Fails, late: Boolean = false) {
        slow(playing)
        good(lower, lowerToo)
        val viewing = compared(two, held = 12_000, lower, lowerToo)
        viewing.untilItStands()
        assertTrue(lower.url in tried)
        when (how) {
            Fails.SILENT -> slow(lower, 0.0)
            else -> PacedPlayer.rates -= lower.url
        }
        if (late) ReflectionHelpers.getField<Any?>(viewing, "picking")?.let {
            ReflectionHelpers.setField(it, "late", true)
            ReflectionHelpers.setField(it, "timeUp", true)
        }
        val from = PacedPlayer.players.size
        var broke = false
        var ms = 0L
        while (viewing.player().url != lowerToo.url || viewing.film().state != Player.STATE_READY) {
            viewing.goesOn(500)
            ms += 500
            if (how != Fails.SILENT && !broke) PacedPlayer.players.drop(from).find { it.opened == lower.url && !it.gone }?.let {
                broke = true
                if (how == Fails.BREAKS) it.breaks() else it.answers(403)
            }
            if (ms > 90_000) break
        }
        assertEquals(lowerToo.url, viewing.player().url)
        assertTrue("After $ms", ms <= if (how == Fails.SILENT) 20_000 else 8_000)
    }
    @Test fun withOneDecoderAKeptCopyThatBreaksGivesWay() = another(false, Fails.BREAKS)
    @Test fun withTwoDecodersAKeptCopyThatBreaksGivesWay() = another(true, Fails.BREAKS)
    @Test fun withOneDecoderAKeptLinkThatIsRefusedGivesWay() = another(false, Fails.REFUSED)
    @Test fun withTwoDecodersAKeptLinkThatIsRefusedGivesWay() = another(true, Fails.REFUSED)
    @Test fun withOneDecoderAKeptCopyThatIsSilentGivesWay() = another(false, Fails.SILENT)
    @Test fun withTwoDecodersAKeptCopyThatIsSilentGivesWay() = another(true, Fails.SILENT)
    @Test fun aKeptCopyThatFailsAfterTheSearchsTimeGivesWay() = another(true, Fails.BREAKS, late = true)

    /** 1080p is well for [well] ms after each return, and then slow. What played, in order, for [ms]. */
    private fun swings(well: Long, ms: Long): Int {
        files = listOf(playing, lower)
        good(playing, lower)
        val viewing = watching(held = 12_000)
        var since = 0L
        var changes = 0
        var url = viewing.player().url
        for (i in 1..ms / 500) {
            viewing.goesOn(500)
            val now = viewing.player().url
            if (now != url) {
                url = now
                changes++
                since = i * 500
            }
            if (now == playing.url && i * 500 - since >= well) slow(playing) else good(playing)
        }
        return changes
    }
    @Test fun aReturnThatFellAfterTenSecondsIsNotRepeated() = assertTrue(swings(10_000, 600_000) in 1..3)
    @Test fun aReturnThatFellAfterHalfAMinuteIsNotRepeated() = assertTrue(swings(30_000, 600_000) in 1..3)
    @Test fun aReturnThatFellAfterAMinuteIsNotRepeated() = assertTrue(swings(60_000, 600_000) in 1..3)
    /** Each return that fell leaves a way down, and the next one waits twice as long. */
    @Test fun theFilmGoesDownAfterEveryReturn() {
        assertEquals(5, swings(30_000, 1_900_000))
        assertEquals("It never stays in the slow one", 0, PacedPlayer.stood)
    }

    private val connections get() = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
    /** The system tells of the network in use, which may be the same with another estimate. */
    private fun tells(transport: Int, kbps: Int = 20_000) {
        val now = org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
        shadowOf(now).addTransportType(transport)
        ReflectionHelpers.callInstanceMethod<Any>(now, "setLinkDownstreamBandwidthKbps",
            ReflectionHelpers.ClassParameter.from(Int::class.javaPrimitiveType, kbps))
        val network = checkNotNull(connections.activeNetwork)
        shadowOf(connections).setNetworkCapabilities(network, now)
        shadowOf(connections).networkCallbacks.toList().forEach { it.onCapabilitiesChanged(network, now) }
        shadowOf(Looper.getMainLooper()).idle()
    }
    /** Another Wi-Fi, by its way out. */
    private fun joins(server: String) {
        val link = android.net.LinkProperties()
        link.setDnsServers(listOf(java.net.InetAddress.getByName(server)))
        shadowOf(connections).setLinkProperties(connections.activeNetwork, link)
        tells(android.net.NetworkCapabilities.TRANSPORT_WIFI)
    }

    /** How often the better copy was opened beside a film that goes well, and when it took over, in ms. */
    private data class Climb(val opened: Int, val at: Long?)

    /** The film plays well in 720p for [ms]: from the start, or after the 1080p one was slow ([returns]). */
    private fun climbs(two: Boolean, returns: Boolean, ms: Long, scene: String? = null, copies: Int = 1, each: (Long) -> Unit = {}): Climb {
        silenceUs = 7_200_000_000
        if (two) {
            decoders.have(true, 1920, 1080, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        val high = listOf(playing, second, third, fourth, fifth).take(copies)
        files = high + lower
        good(*high.toTypedArray(), lower)
        if (returns) high.forEach { slow(it) }
        val viewing = watching(held = 12_000, player = Compared::class.java) {
            answer(source(if (returns) playing else lower).put("originalAudio", JSONArray().put("de")))
        } as Compared
        if (returns) {
            repeat(160) { if (viewing.player().url != lower.url) viewing.goesOn(500) }
            assertEquals(lower.url, viewing.player().url)
            good(*high.toTypedArray())
        }
        viewing.scene = scene
        played = viewing
        openedViewing = viewing
        fun opened() = PacedPlayer.players.count { player -> high.any { it.url == player.opened } }
        val before = opened()
        for (i in 1..ms / 500) {
            viewing.goesOn(500)
            each(i * 500)
            scenes?.let { viewing.scene = it }
            if (viewing.player().url != lower.url) return Climb(opened() - before, i * 500)
        }
        return Climb(opened() - before, null)
    }
    private fun neverProved(two: Boolean, returns: Boolean, ms: Long, copies: Int = 1) {
        val came = climbs(two, returns, ms, copies = copies)
        assertNull(came.at)
        assertTrue("$came", came.opened in 1..if (!two) 1 else if (copies == 1) 6 else 8)
    }
    @Test fun withOneDecoderABetterCopyIsOpenedOnceInTenMinutes() = neverProved(two = false, returns = false, ms = 600_000)
    @Test fun withTwoDecodersABetterCopyIsOpenedAFewTimesInTenMinutes() = neverProved(two = true, returns = false, ms = 600_000)
    @Test fun withOneDecoderABetterCopyIsOpenedOnceInFifteenMinutes() = neverProved(two = false, returns = false, ms = 900_000)
    @Test fun withTwoDecodersABetterCopyIsOpenedAFewTimesInFifteenMinutes() = neverProved(two = true, returns = false, ms = 900_000)
    @Test fun withOneDecoderAReturnIsTriedOnceInTenMinutes() = neverProved(two = false, returns = true, ms = 600_000)
    @Test fun withTwoDecodersAReturnIsTriedAFewTimesInTenMinutes() = neverProved(two = true, returns = true, ms = 600_000)
    @Test fun withOneDecoderAReturnIsTriedOnceInFifteenMinutes() = neverProved(two = false, returns = true, ms = 900_000)
    @Test fun withTwoDecodersAReturnIsTriedAFewTimesInFifteenMinutes() = neverProved(two = true, returns = true, ms = 900_000)
    @Test fun withOneDecoderNoOtherBetterCopyIsOpened() = neverProved(two = false, returns = false, ms = 600_000, copies = 5)
    @Test fun withTwoDecodersManyBetterCopiesShareTheTurns() = neverProved(two = true, returns = false, ms = 900_000, copies = 5)
    @Test fun withTwoDecodersManyReturnsShareTheTurns() = neverProved(two = true, returns = true, ms = 900_000, copies = 5)

    private fun proved(returns: Boolean) {
        val came = climbs(two = true, returns = returns, ms = 120_000, scene = "aligned")
        assertEquals("$came", 1, came.opened)
        assertTrue("$came", checkNotNull(came.at) <= 60_000)
        assertEquals(1, PacedPlayer.concurrent)
        assertTrue("It stood ${PacedPlayer.still}", returns || PacedPlayer.still < 500)
    }
    @Test fun withTwoDecodersAProvenReturnTakesOver() = proved(returns = true)
    @Test fun withTwoDecodersAProvenBetterCopyTakesOver() = proved(returns = false)

    /** The same network with another estimate is no news. Another one is. */
    @Test fun anotherEstimateOfTheSameNetworkOpensNoBetterCopyAgain() {
        joins("10.0.0.1")
        val came = climbs(two = false, returns = false, ms = 300_000) { if (it % 5_000 == 0L) tells(android.net.NetworkCapabilities.TRANSPORT_WIFI, it.toInt()) }
        assertEquals(Climb(1, null), came)
    }
    @Test fun anotherNetworkGivesTheBetterCopyAnotherTurn() {
        joins("10.0.0.1")
        val came = climbs(two = false, returns = false, ms = 300_000) { if (it == 150_000L) joins("10.0.0.2") }
        assertEquals(Climb(2, null), came)
    }

    /** What the system says of the network does not take the copy kept for the stop. */
    private fun keptWhile(two: Boolean, tells: (Long) -> Unit) {
        joins("10.0.0.1")
        val came = follow(two, each = tells)
        assertNotNull("$came", came.changed)
        assertTrue("$came", came.still <= if (two) 3_000 else 4_000)
        assertEquals("One link $came", 1, came.asked)
    }
    private val estimates = { ms: Long -> tells(android.net.NetworkCapabilities.TRANSPORT_WIFI, ms.toInt()) }
    private val another = { ms: Long -> if (ms == 15_000L) joins("10.0.0.2") }
    private val mobile = { ms: Long -> if (ms == 15_000L) tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) }
    @Test fun withOneDecoderAnotherEstimateKeepsTheCopy() = keptWhile(false, estimates)
    @Test fun withTwoDecodersAnotherEstimateKeepsTheCopy() = keptWhile(true, estimates)
    @Test fun withOneDecoderAnotherWifiKeepsTheCopy() = keptWhile(false, another)
    @Test fun withTwoDecodersAnotherWifiKeepsTheCopy() = keptWhile(true, another)
    @Test fun withOneDecoderMobileDataKeepsTheSmallerCopyForTheStop() = keptWhile(false, mobile)
    @Test fun withTwoDecodersMobileDataKeepsTheSmallerCopyForTheStop() = keptWhile(true, mobile)

    /** On mobile data the smaller copy opens once beside the film, which goes on in it only once it stopped. */
    private fun onMobile(two: Boolean) {
        tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        val came = follow(two)
        assertEquals("Once before the stop", 1, came.opened)
        assertNotNull("$came", came.changed)
        assertTrue("$came", came.still <= 6_000)
    }
    @Test fun withOneDecoderMobileDataOpensTheSmallerCopyAtTheStop() = onMobile(false)
    @Test fun withTwoDecodersMobileDataOpensTheSmallerCopyAtTheStop() = onMobile(true)

    @Test fun mobileDataNeverRises() {
        tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        assertEquals(Climb(0, null), climbs(two = true, returns = true, ms = 300_000, scene = "aligned"))
    }
    @Test fun mobileDataOpensNoOtherCopyOfTheSameQuality() {
        tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        slow(playing)
        good(second)
        val viewing = compared(two = false, held = 6_000, second)
        repeat(60) { if (!viewing.stands()) viewing.goesOn(500) }
        viewing.goesOn(2_500)
        assertEquals(listOf(playing.url), tried)
    }

    /** Whether the system says that memory is short. */
    private fun memory(short: Boolean) {
        val now = android.app.ActivityManager.MemoryInfo().apply { lowMemory = short }
        for (context in listOfNotNull(RuntimeEnvironment.getApplication(), openedViewing))
            shadowOf(context.getSystemService(android.app.ActivityManager::class.java)).setMemoryInfo(now)
    }
    private var openedViewing: android.content.Context? = null

    /** What a slow film of 1080p and its smaller copies came to: how long no picture moved though one should, how often a copy was
     * opened, and how often while the film still moved. */
    private data class Session(val lost: Long, val opened: Int, val before: Int, val changed: Long?, val dry: Long?)

    private inner class Play(val viewing: Compared) {
        var paused = false
        fun pause(now: Boolean) {
            paused = now
            runCatching { viewing.player() }.getOrNull()?.playWhenReady = !now
        }
        fun jump(by: Long) {
            val film = runCatching { viewing.film() }.getOrNull() ?: return
            film.jump((film.real.currentPosition + by).coerceAtLeast(1_000))
        }
    }

    private fun session(two: Boolean, ms: Long, held: Long = 20_000, rate: Double = .5, link: Long = 0, copies: Int = 1, mobile: Boolean = false, also: String? = null,
                        each: Play.(Long) -> Unit = {}): Session {
        silenceUs = 7_200_000_000
        joins("10.0.0.1")
        if (mobile) tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        if (two) {
            decoders.have(true, 1920, 1080, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        val low = listOf(File(3, 720, also = also), lowerToo, File(10, 720)).take(copies)
        files = listOf(File(1, 1080, also = also)) + low
        slow(playing, rate)
        good(*low.toTypedArray())
        val viewing = watching(held = held, player = Compared::class.java) {
            answer(source(playing).put("originalAudio", JSONArray().put("de")))
        } as Compared
        openedViewing = viewing
        val play = Play(viewing)
        val due = mutableListOf<Pair<Long, () -> Unit>>()
        fun opened() = PacedPlayer.players.count { player -> low.any { it.url == player.opened } }
        var wanted = 0L
        var changed: Long? = null
        var dry: Long? = null
        var before = 0
        val from = PacedPlayer.moving
        for (at in 500..ms step 500) {
            val began = SystemClock.elapsedRealtime()
            pass(500)
            if (!play.paused) wanted += SystemClock.elapsedRealtime() - began
            play.each(at)
            val asked = viewing.opening()
            viewing.beside -= asked.toSet()
            for ((body, answer) in asked) due += at + link to { answer(source(files.single { it.id == body.getString("expectedFile") })) }
            val here = due.filter { it.first <= at }
            due -= here.toSet()
            here.forEach { it.second() }
            val url = runCatching { viewing.player().url }.getOrNull()
            if (changed == null && url != null && url != playing.url) changed = at
            if (changed == null && dry == null && url != null && viewing.stands()) dry = at
            if (dry == null && changed == null) before = opened()
        }
        memory(short = false)
        return Session(wanted - (PacedPlayer.moving - from), opened(), before, changed, dry)
    }

    /** A second decoder that cannot be had for a while only delays the better picture. */
    private fun shortMemory(returns: Boolean, from: Long, until: Long) {
        val came = climbs(two = true, returns = returns, ms = 600_000, scene = "aligned") {
            memory(short = it in from until until)
        }
        assertTrue("$came", checkNotNull(came.at) <= until + 80_000)
    }
    @Test fun shortMemoryOfThreeSecondsDelaysTheBetterCopy() = shortMemory(returns = false, from = 0, until = 9_000)
    @Test fun shortMemoryOfTwentySecondsDelaysTheBetterCopy() = shortMemory(returns = false, from = 0, until = 20_000)
    @Test fun shortMemoryOfThreeSecondsDelaysTheReturn() = shortMemory(returns = true, from = 15_000, until = 18_000)
    @Test fun shortMemoryOfTwentySecondsDelaysTheReturn() = shortMemory(returns = true, from = 10_000, until = 30_000)

    private fun decoderFails(returns: Boolean, code: Int, times: Int): Climb {
        var failed = 0
        return climbs(two = true, returns = returns, ms = 600_000, scene = "aligned") {
            PacedPlayer.players.lastOrNull { it.opened == playing.url && it.beside && !it.gone && !it.plays && it.real.playbackState != Player.STATE_IDLE }
                ?.takeIf { failed < times }?.let {
                    failed++
                    it.fails(code)
                }
        }
    }
    @Test fun aSecondDecoderThatFailsOnceDelaysTheBetterCopy() =
        assertTrue(checkNotNull(decoderFails(returns = false, PlaybackException.ERROR_CODE_DECODING_FAILED, 1).at) <= 120_000)
    @Test fun aSecondDecoderThatFailsOnceDelaysTheReturn() =
        assertTrue(checkNotNull(decoderFails(returns = true, PlaybackException.ERROR_CODE_DECODING_FAILED, 1).at) <= 120_000)
    @Test fun aSecondDecoderTheSystemTookDelaysTheBetterCopy() =
        assertTrue(checkNotNull(decoderFails(returns = false, PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED, 1).at) <= 120_000)

    /** Moments with no bytes only put the next turn further away. */
    private fun gaps(every: Long) {
        val came = climbs(two = true, returns = true, ms = 600_000, scene = "aligned") {
            if (it <= 120_000 && it % every < 1_000) slow(lower, 0.0) else good(lower)
        }
        assertNotNull("$came", came.at)
    }
    @Test fun aSecondWithNoBytesEveryFiveDoesNotEndTheReturns() = gaps(5_000)
    @Test fun aSecondWithNoBytesEveryEightDoesNotEndTheReturns() = gaps(8_000)

    /** Three windows that proved nothing, and then one that does. */
    private fun provesAtTheFourth(returns: Boolean) {
        silenceUs = 7_200_000_000
        var opened = 0
        val came = climbs(two = true, returns = returns, ms = 900_000, scene = "unknown") {
            opened = PacedPlayer.players.count { player -> player.opened == playing.url }
            if (opened > (if (returns) 4 else 3)) scenes = "aligned"
        }
        assertNotNull("$came", came.at)
        assertEquals(4, came.opened)
    }
    @Test fun aReturnThatProvedNothingThreeTimesHasAnotherTurn() = provesAtTheFourth(returns = true)
    @Test fun aBetterCopyThatProvedNothingThreeTimesHasAnotherTurn() = provesAtTheFourth(returns = false)

    @Test fun wifiThatComesAndGoesGivesNoMoreTurns() {
        joins("10.0.0.1")
        val came = climbs(two = true, returns = false, ms = 600_000) {
            if (it % 20_000 == 0L) tells(if (it % 40_000 == 0L) android.net.NetworkCapabilities.TRANSPORT_WIFI else android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        }
        assertTrue("$came", came.opened in 1..6)
    }

    /** On mobile data the smaller copy gets ready beside the film, once, and waits for the stop. */
    private fun mobileStop(two: Boolean, link: Long) {
        val came = session(two, ms = 90_000, link = link, mobile = true)
        assertEquals("$came", 1, came.before)
        // With one decoder the film opens it once more, to go on in it.
        assertTrue("$came", came.opened <= if (two) 2 else 3)
        assertTrue("Not while the film moved $came", checkNotNull(came.changed) >= checkNotNull(came.dry))
        assertTrue("$came", came.lost <= 4_000)
    }
    @Test fun withOneDecoderMobileDataGetsTheSmallerCopyReady() = mobileStop(false, 0)
    @Test fun withTwoDecodersMobileDataGetsTheSmallerCopyReady() = mobileStop(true, 0)
    @Test fun withOneDecoderMobileDataGetsACopyWithALateLinkReady() = mobileStop(false, 8_000)
    @Test fun withTwoDecodersMobileDataGetsACopyWithALateLinkReady() = mobileStop(true, 8_000)

    /** The film reads alone once the copy is kept, however long it goes on. */
    @Test fun mobileDataReadsTheSmallerCopyOnce() {
        val came = session(two = true, ms = 190_000, held = 60_000, rate = .7, mobile = true)
        assertEquals("$came", Session(lost = came.lost, opened = 1, before = 1, changed = null, dry = null), came)
    }

    /** A copy that breaks or stops is not read again and again on mobile data. */
    private fun mobileFails(two: Boolean, fails: PacedPlayer.() -> Unit) {
        val came = session(two, ms = 190_000, held = 60_000, rate = .7, mobile = true) {
            PacedPlayer.players.filter { it.opened == lower.url && !it.gone && it.state != Player.STATE_IDLE }.forEach(fails)
        }
        assertTrue("$came", came.opened <= 2)
    }
    @Test fun withOneDecoderMobileDataReadsACopyThatBreaksNoMore() = mobileFails(false) { answers(503) }
    @Test fun withTwoDecodersMobileDataReadsACopyThatBreaksNoMore() = mobileFails(true) { answers(503) }
    @Test fun withTwoDecodersMobileDataReadsACopyThatIsMuteNoMore() = mobileFails(true) { slow(lower, 0.0) }

    private fun leavesWifi(two: Boolean, link: Long, moment: Play.() -> Boolean) {
        var at: Long? = null
        val came = session(two, ms = 90_000, link = link) {
            if (at == null && moment()) at = it + 1_000
            if (it == at) tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        }
        assertNotNull("$came", came.changed)
        assertTrue("$came", came.lost <= 4_500)
    }
    @Test fun withOneDecoderMobileDataKeepsTheLinkOnItsWay() = leavesWifi(false, 10_000) { viewing.opening().isNotEmpty() }
    @Test fun withTwoDecodersMobileDataKeepsTheLinkOnItsWay() = leavesWifi(true, 10_000) { viewing.opening().isNotEmpty() }
    @Test fun withOneDecoderMobileDataDuringTheStopKeepsTheCopy() = leavesWifi(false, 0) { viewing.stands() }
    @Test fun withTwoDecodersMobileDataDuringTheStopKeepsTheCopy() = leavesWifi(true, 0) { viewing.stands() }

    /** She jumps past what is held, with the copy ready: it goes to the new place. */
    private fun jumps(two: Boolean, at: Long, copies: Int = 1, breaks: Boolean = false) {
        val came = session(two, ms = at + 60_000, copies = copies) {
            if (it == at) {
                if (breaks) slow(lower, 0.0)
                jump(60_000)
            }
        }
        assertNotNull("$came", came.changed)
        assertTrue("$came", came.lost <= if (breaks) 9_000 else 4_000)
    }
    @Test fun withOneDecoderAJumpKeepsTheCopyForTheStop() = jumps(false, 35_000)
    @Test fun withTwoDecodersAJumpKeepsTheCopyForTheStop() = jumps(true, 35_000)
    @Test fun afterAJumpACopyThatIsMuteGivesWayToTheNext() = jumps(true, 35_000, copies = 2, breaks = true)

    /** A film of 1080p that is slow, and what the lot of [seed] does to it in three minutes. */
    private fun drawn(seed: Int): Session {
        val lot = java.util.Random(seed * 7_919L)
        fun <T> one(vararg of: T) = of[lot.nextInt(of.size)]
        val two = lot.nextBoolean()
        // From here on it is slow until a copy is kept, recovers, and she jumps.
        val recovers = seed > 32
        val rate = if (recovers) .5 else one(.4, .5, .7)
        val held = if (recovers) 20_000L else one(12_000L, 20_000L, 40_000L)
        val link = one(0L, 3_000L, 8_000L)
        val copies = one(1, 2, 3)
        val doing = mutableMapOf<Long, MutableList<Play.() -> Unit>>()
        fun at(ms: Long, what: Play.() -> Unit) { doing.getOrPut(ms) { mutableListOf() } += what }
        if (recovers) {
            val pace = one(1.3, 2.0, 3.0)
            val delay = one(1_000L, 2_000L, 3_000L)
            at(30_000) { PacedPlayer.rates[playing.url] = pace }
            at(130_000L + lot.nextInt(60) * 500) {
                jump(600_000)
                PacedPlayer.wakes[playing.url] = SystemClock.elapsedRealtime() + delay
            }
        }
        repeat(if (recovers) 2 else 4) {
            val from = (if (recovers) 35_000L else 5_000L) + lot.nextInt(if (recovers) 160 else 230) * 500
            val lasts = 1_000L * one(1, 3, 20)
            when (one("memory", "mobile", "forward", "back", "pause", "gap")) {
                "memory" -> { at(from) { memory(short = true) }; at(from + lasts) { memory(short = false) } }
                "mobile" -> {
                    at(from) { tells(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) }
                    at(from + lasts) { tells(android.net.NetworkCapabilities.TRANSPORT_WIFI) }
                }
                "forward" -> at(from) { jump(60_000) }
                "back" -> at(from) { jump(-60_000) }
                "pause" -> { at(from) { pause(true) }; at(from + lasts) { pause(false) } }
                else -> { at(from) { slow(lower, 0.0) }; at(from + minOf(lasts, 3_000)) { good(lower) } }
            }
        }
        return session(two, ms = 180_000, held = held, rate = rate, link = link, copies = copies) { now -> doing[now]?.forEach { it() } }
    }
    /** For how long no picture moved in each lot, in ms, before #6250: the film went on in the smaller copy with its picture not compared. */
    private val before6250 = listOf(2_310, 2_310, 36_933, 4_370, 23_075, 1_000, 15_512, 1_000, 30_288, 1_280, 2_310,
        15_504, 1_000, 1_285, 48_595, 0, 18_958, 2_030, 1_280, 2_310, 32_965, 1_015,
        1_000, 1_280, 17_562, 2_030, 1_000, 2_310, 1_280, 2_030, 17_562, 1_280,
        2_030, 1_000, 3_340, 3_340, 1_000, 1_000, 1_000, 7_400, 7_930, 2_310, 3_065, 9_460, 3_340, 6_370, 3_060, 1_000)
    /** The copy has no bytes just as the film stops in these. */
    private val starved = setOf(28, 32)
    /** She jumps more than once in these, and the film fills again after each. */
    private val jumpsAgain = setOf(35, 43, 47)

    /** Waiting for the stop costs up to four seconds, and nothing that happens meanwhile costs more. */
    private fun lot(seed: Int) {
        val came = drawn(seed)
        val wait = when (seed) { in starved -> 5_500; in jumpsAgain -> 7_000; else -> 4_000 }
        assertTrue("$seed $came", came.lost <= before6250[seed - 1] + wait)
        assertTrue("$seed $came", came.opened <= 4)
    }
    @Test fun lot1() = lot(1)
    @Test fun lot2() = lot(2)
    @Test fun lot3() = lot(3)
    @Test fun lot4() = lot(4)
    @Test fun lot5() = lot(5)
    @Test fun lot6() = lot(6)
    @Test fun lot7() = lot(7)
    @Test fun lot8() = lot(8)
    @Test fun lot9() = lot(9)
    @Test fun lot10() = lot(10)
    @Test fun lot11() = lot(11)
    @Test fun lot12() = lot(12)
    @Test fun lot13() = lot(13)
    @Test fun lot14() = lot(14)
    @Test fun lot15() = lot(15)
    @Test fun lot16() = lot(16)
    @Test fun lot17() = lot(17)
    @Test fun lot18() = lot(18)
    @Test fun lot19() = lot(19)
    @Test fun lot20() = lot(20)
    @Test fun lot21() = lot(21)
    @Test fun lot22() = lot(22)
    @Test fun lot23() = lot(23)
    @Test fun lot24() = lot(24)
    @Test fun lot25() = lot(25)
    @Test fun lot26() = lot(26)
    @Test fun lot27() = lot(27)
    @Test fun lot28() = lot(28)
    @Test fun lot29() = lot(29)
    @Test fun lot30() = lot(30)
    @Test fun lot31() = lot(31)
    @Test fun lot32() = lot(32)
    @Test fun lot33() = lot(33)
    @Test fun lot34() = lot(34)
    @Test fun lot35() = lot(35)
    @Test fun lot36() = lot(36)
    @Test fun lot37() = lot(37)
    @Test fun lot38() = lot(38)
    @Test fun lot39() = lot(39)
    @Test fun lot40() = lot(40)
    @Test fun lot41() = lot(41)
    @Test fun lot42() = lot(42)
    @Test fun lot43() = lot(43)
    @Test fun lot44() = lot(44)
    @Test fun lot45() = lot(45)
    @Test fun lot46() = lot(46)
    @Test fun lot47() = lot(47)
    @Test fun lot48() = lot(48)

    /** The film was slow until a copy was kept, recovers to [pace], and she jumps ten minutes [at] that time. Its host takes [delay]
     * to send the new place. */
    private fun recovered(two: Boolean, pace: Double, delay: Long, at: Long, unproven: Int = 0): Long? {
        var moved = 0L
        var clock = 0L
        var left: Long? = null
        var back: Long? = null
        var before = 0
        fun turns() = PacedPlayer.players.count { it.opened == playing.url } - before
        session(two, ms = at + 240_000) { now ->
            if (now == 30_000L) PacedPlayer.rates[playing.url] = pace
            if (now == at) {
                jump(600_000)
                PacedPlayer.wakes[playing.url] = SystemClock.elapsedRealtime() + delay
                moved = PacedPlayer.moving
                clock = SystemClock.elapsedRealtime()
                before = turns()
            }
            if (now >= at && turns() >= unproven) viewing.scene = if (turns() > unproven || unproven == 0) "aligned" else null
            val url = viewing.player().url
            if (now > at && left == null && url != playing.url) left = now - at
            if (left != null && back == null && url == playing.url) back = now - at
        }
        val lost = SystemClock.elapsedRealtime() - clock - (PacedPlayer.moving - moved)
        assertTrue("$lost", lost <= 6_500)
        // Only what takes longer to fill than another to open gives way: four seconds, as on the site.
        if (pace > 2 || delay < 3_000) assertNull(left)
        return back
    }
    @Test fun withOneDecoderLittle1SecondsAfter3Minutes() { recovered(false, 1.3, 1_000, 180_000) }
    @Test fun withOneDecoderLittle2SecondsAfter3Minutes() { recovered(false, 1.3, 2_000, 180_000) }
    @Test fun withOneDecoderLittle3SecondsAfter3Minutes() { recovered(false, 1.3, 3_000, 180_000) }
    @Test fun withOneDecoderLittle1SecondsAfter30Minutes() { recovered(false, 1.3, 1_000, 1800_000) }
    @Test fun withOneDecoderLittle2SecondsAfter30Minutes() { recovered(false, 1.3, 2_000, 1800_000) }
    @Test fun withOneDecoderLittle3SecondsAfter30Minutes() { recovered(false, 1.3, 3_000, 1800_000) }
    @Test fun withOneDecoderPlenty1SecondsAfter3Minutes() { recovered(false, 3.0, 1_000, 180_000) }
    @Test fun withOneDecoderPlenty2SecondsAfter3Minutes() { recovered(false, 3.0, 2_000, 180_000) }
    @Test fun withOneDecoderPlenty3SecondsAfter3Minutes() { recovered(false, 3.0, 3_000, 180_000) }
    @Test fun withOneDecoderPlenty1SecondsAfter30Minutes() { recovered(false, 3.0, 1_000, 1800_000) }
    @Test fun withOneDecoderPlenty2SecondsAfter30Minutes() { recovered(false, 3.0, 2_000, 1800_000) }
    @Test fun withOneDecoderPlenty3SecondsAfter30Minutes() { recovered(false, 3.0, 3_000, 1800_000) }
    @Test fun withTwoDecodersLittle1SecondsAfter3Minutes() { recovered(true, 1.3, 1_000, 180_000) }
    @Test fun withTwoDecodersLittle2SecondsAfter3Minutes() { recovered(true, 1.3, 2_000, 180_000) }
    @Test fun withTwoDecodersLittle3SecondsAfter3Minutes() { recovered(true, 1.3, 3_000, 180_000) }
    @Test fun withTwoDecodersLittle1SecondsAfter30Minutes() { recovered(true, 1.3, 1_000, 1800_000) }
    @Test fun withTwoDecodersLittle2SecondsAfter30Minutes() { recovered(true, 1.3, 2_000, 1800_000) }
    @Test fun withTwoDecodersLittle3SecondsAfter30Minutes() { recovered(true, 1.3, 3_000, 1800_000) }
    @Test fun withTwoDecodersPlenty1SecondsAfter3Minutes() { recovered(true, 3.0, 1_000, 180_000) }
    @Test fun withTwoDecodersPlenty2SecondsAfter3Minutes() { recovered(true, 3.0, 2_000, 180_000) }
    @Test fun withTwoDecodersPlenty3SecondsAfter3Minutes() { recovered(true, 3.0, 3_000, 180_000) }
    @Test fun withTwoDecodersPlenty1SecondsAfter30Minutes() { recovered(true, 3.0, 1_000, 1800_000) }
    @Test fun withTwoDecodersPlenty2SecondsAfter30Minutes() { recovered(true, 3.0, 2_000, 1800_000) }
    @Test fun withTwoDecodersPlenty3SecondsAfter30Minutes() { recovered(true, 3.0, 3_000, 1800_000) }

    /** With a window that proves the scene it goes back up soon. Each one that does not puts the next turn further away. */
    private fun returns(unproven: Int, within: Long) {
        val back = recovered(true, 1.3, 3_000, 180_000, unproven)
        assertTrue("$back", checkNotNull(back) <= within)
    }
    @Test fun afterTheJumpItGoesBackUp() = returns(0, 60_000)
    @Test fun afterTheJumpItGoesBackUpAtTheSecondTurn() = returns(1, 150_000)
    @Test fun afterTheJumpItGoesBackUpAtTheThirdTurn() = returns(2, 240_000)

    /** She turns to the other voice with a copy kept for the first one: one in that voice gets ready beside the film. */
    private fun turnsVoice(two: Boolean) {
        val came = session(two, ms = 180_000, held = 40_000, rate = .7, mobile = true, also = "en") {
            if (it == 110_000L) {
                listOf(playing, lower).forEach { file ->
                    PacedPlayer.tags[file.url] = "en"
                    PacedPlayer.alsoIn[file.url] = "de"
                }
                checkNotNull(ReflectionHelpers.getField<TitlePlayback?>(viewing, "media")).speak("en")
                viewing.film().let { film -> film.tracks(film.real.currentTracks) }
            }
        }
        assertEquals("$came", 2, came.before)
        assertTrue("$came", came.lost <= 4_000)
    }
    @Test fun withOneDecoderMobileDataGetsACopyInTheOtherVoice() = turnsVoice(false)
    @Test fun withTwoDecodersMobileDataGetsACopyInTheOtherVoice() = turnsVoice(true)

    /** Five copies and a smaller one, and a film that is slow and recovers again and again for half an hour. */
    @Test fun withTwoDecodersManyCopiesOfASlowFilmShareTheTurns() {
        decoders.have(true, 1920, 1080, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
        PacedPlayer.pictured = true
        silenceUs = 7_200_000_000
        val high = listOf(playing, second, third, fourth, fifth)
        files = high + lower
        good(*high.toTypedArray(), lower)
        val viewing = watching(held = 20_000, player = Compared::class.java) {
            answer(source(playing).put("originalAudio", JSONArray().put("de")))
        }
        val from = PacedPlayer.players.size
        repeat(3_600) {
            val held = viewing.film().held
            if (held < 3_000) slow(playing, 1.5) else if (held > 25_000) slow(playing, .7)
            pass(500)
            viewing.gives()
        }
        val opened = PacedPlayer.players.drop(from).map { it.opened }
        assertEquals(playing.url, viewing.player().url)
        assertTrue("$opened", opened.size <= 10)
        assertEquals("Each has its turn", 5, opened.toSet().size)
    }

    private var scenes: String? = null

    /** The only copy kept for the stop has an old link: it is asked for anew, once. */
    private fun oldLink(two: Boolean, refusals: Int) {
        slow(playing)
        good(lower)
        val viewing = compared(two, held = 12_000)
        viewing.untilItStands()
        val from = PacedPlayer.players.size
        PacedPlayer.rates -= lower.url
        var refused = 0
        var asked = 0
        var ms = 0L
        while (viewing.player().url != lower.url && ms < 30_000) {
            pass(500)
            ms += 500
            asked += viewing.opening().size
            viewing.gives()
            PacedPlayer.players.drop(from).filter { it.opened == lower.url && !it.gone }.forEach {
                if (refused < refusals) {
                    refused++
                    it.answers(403)
                } else good(lower)
            }
        }
        assertEquals("One new link", 1, asked)
        if (refusals > 1) return assertEquals(playing.url, viewing.player().url)
        assertEquals(lower.url, viewing.player().url)
        assertTrue("After $ms", ms <= 8_000)
    }
    @Test fun withOneDecoderTheOnlyKeptLinkIsAskedForAnewWhenRefused() = oldLink(false, 1)
    @Test fun withTwoDecodersTheOnlyKeptLinkIsAskedForAnewWhenRefused() = oldLink(true, 1)
    @Test fun aRefusedKeptLinkIsAskedForAnewOnlyOnce() = oldLink(false, 9)

    /** The copies of the quality below send nothing while the film stands: the next one down has its turn. */
    private fun mute(two: Boolean, held: Long, wasWell: Boolean = false) {
        slow(playing)
        slow(lower, 0.0)
        if (wasWell) good(lower)
        good(lowest)
        val viewing = compared(two, held, lower, lowest)
        viewing.untilItStands()
        slow(lower, 0.0)
        var ms = 0L
        while (viewing.player().url != lowest.url && ms < 60_000) viewing.goesOn(500).also { ms += 500 }
        viewing.goesOn(3_000)
        assertEquals(lowest.url, viewing.player().url)
        assertTrue("It stood ${PacedPlayer.still}", PacedPlayer.still <= 12_000)
    }
    @Test fun withOneDecoderAMuteCopyGivesWayToTheNextQualityDown() = mute(false, 12_000)
    @Test fun withTwoDecodersAMuteCopyGivesWayToTheNextQualityDown() = mute(true, 12_000)
    @Test fun withOneDecoderAMuteCopyGivesWayWhenTheFilmStopsEarly() = mute(false, 5_000)
    @Test fun withTwoDecodersAMuteCopyGivesWayWhenTheFilmStopsEarly() = mute(true, 5_000)
    @Test fun withOneDecoderAKeptCopyThatGoesMuteGivesWay() = mute(false, 12_000, wasWell = true)
    @Test fun withTwoDecodersAKeptCopyThatGoesMuteGivesWay() = mute(true, 12_000, wasWell = true)

    /** Ten minutes of pause do not make a return steady: one that falls as it plays on failed, and the next one waits. */
    @Test fun aPauseIsNoSteadyTimeForAReturn() {
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching(held = 12_000)
        repeat(80) { if (viewing.player().url != lower.url) viewing.goesOn(500) }
        good(playing)
        repeat(200) { if (viewing.player().url != playing.url) viewing.goesOn(500) }
        assertEquals(playing.url, viewing.player().url)
        viewing.goesOn(5_000)
        viewing.player().playWhenReady = false
        viewing.goesOn(RETURN_STEADY_MS + 60_000)
        viewing.player().playWhenReady = true
        viewing.film().held = 12_000.0
        slow(playing)
        repeat(200) { if (viewing.player().url != lower.url) viewing.goesOn(500) }
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        val played = viewing.plays(300_000)
        assertEquals(listOf(lower.url), played)
    }

    private val replacement = File(3, 720, "en")

    private fun pending(original: String = "en", tv: Boolean = true): PickOverTheFilmTest.Searching {
        PacedPlayer.spoken = "en"
        val first = File(1, 1080, "en")
        files = listOf(first, replacement)
        slow(first)
        good(replacement)
        val viewing = watching(tv, held = 20_000) {
            answer(source(first).put("originalAudio", JSONArray().put(original)))
        }
        repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
        assertEquals(replacement.url, PacedPlayer.players.last().opened)
        return viewing
    }

    @Test fun aDifferentCutCannotReplaceALiveFilm() {
        val viewing = pending() as SimulatedViewing
        viewing.window.key = "cut"
        val film = viewing.player()
        val at = film.currentPosition
        viewing.goesOn(6_000)
        assertTrue(film === viewing.player())
        assertTrue(film.currentPosition > at)
    }

    /** Deliver an already dispatched result synchronously, before the next slow-file check. */
    private fun PickOverTheFilmTest.Searching.result() =
        ReflectionHelpers.getField<(Result<FileTrial.Ready>) -> Unit>(trial() as FileTrial, "done")

    private fun PickOverTheFilmTest.Searching.excluded() = replacement.id in store.setAside.of("tt9050701", "en")

    @Test fun handoffAfterASeekCannotTakeOverEvenAtTheNewScene() {
        val viewing = pending()
        val done = viewing.result()
        val film = viewing.film()
        val trial = PacedPlayer.players.last()
        film.jump(30_000)
        done(Result.success(FileTrial.Ready(film.real.currentTracks, 30_000)))
        assertSame(film, viewing.film())
        assertTrue(trial.gone)
        assertEquals(30_000L, viewing.player().currentPosition)
    }

    @Test fun handoffAtTheOldSceneLeavesTheOriginalAvailableForHerPick() {
        val viewing = pending()
        val done = viewing.result()
        val film = viewing.film()
        val old = film.real.currentPosition
        film.jump(30_000)
        done(Result.success(FileTrial.Ready(film.real.currentTracks, old)))
        assertFalse(viewing.excluded())
        viewing.quality("720p")
        assertFalse(viewing.asked.last().leavesOut(replacement))
        viewing.answer(source(replacement))
        viewing.goesOn(8_000)
        assertEquals(replacement.url, viewing.player().url)
        assertEquals("Qualidade: 720p", viewing.says())
        assertTrue(viewing.player().currentPosition >= 30_000)
    }

    @Test fun handoffAfterASeekCannotRecordAnOldLanguageFailure() {
        val viewing = pending()
        val done = viewing.result()
        val film = viewing.film()
        val ready = FileTrial.Ready(film.audioTracks("pt"), film.real.currentPosition)
        film.jump(30_000)
        done(Result.success(ready))
        assertSame(film, viewing.film())
        assertFalse(viewing.excluded())
    }

    @Test fun handoffWithTheOriginalPlaysWithoutSubtitlesOnThePhone() {
        val viewing = pending(tv = false)
        viewing.goesOn(6_000)
        assertEquals(replacement.url, viewing.player().url)
        assertTrue(viewing.player().playWhenReady)
    }

    @Test fun handoffWithUnknownAudioCannotProveTheOriginalIsMissing() {
        val viewing = pending()
        val done = viewing.result()
        viewing.trial()!!.cancel()
        done(Result.success(FileTrial.Ready(Tracks.EMPTY, viewing.player().currentPosition)))
        assertEquals(playing.url, viewing.player().url)
        assertFalse(viewing.excluded())
    }

    /** The film plays the English dub of a Portuguese title (#5879). */
    @Test fun aDubbedFilmKeepsPlayingWithoutAnAutomaticChange() {
        val viewing = pending("pt")
        viewing.goesOn(6_000)
        assertEquals(playing.url, viewing.player().url)
        assertFalse(viewing.excluded())
    }

    @Test fun aDubbedFilmStaysWithAFileThatNamesNoLanguage() {
        PacedPlayer.tags[replacement.url] = "und"
        val viewing = pending("pt")
        val film = viewing.film()
        viewing.goesOn(6_000)
        assertSame(film, viewing.film())
        assertNull(viewing.trial())
        assertFalse(viewing.excluded())
    }

    @Test fun aDubbedFilmStaysWithAFileInItsOriginalLanguage() {
        PacedPlayer.tags[replacement.url] = "pt"
        val viewing = pending("pt")
        val film = viewing.film()
        viewing.goesOn(6_000)
        assertSame(film, viewing.film())
        assertTrue(viewing.excluded())
    }

    @Test fun handoffRemembersAProvenMissingLanguage() {
        val viewing = pending()
        val done = viewing.result()
        viewing.trial()!!.cancel()
        val tracks = viewing.film().audioTracks("pt")
        done(Result.success(FileTrial.Ready(tracks, viewing.player().currentPosition)))
        assertEquals(playing.url, viewing.player().url)
        assertTrue(viewing.excluded())
    }

    @Test fun rightAfterAJumpTheFilmStays() {
        slow(playing)
        good(second)
        val viewing = watching()
        viewing.film().jump(600_000)
        viewing.film().held = 12_000.0
        stays(18_000, viewing)
    }

    @Test fun aPlayerThatStoppedReadingOnPurposeStays() {
        slow(playing)
        good(second)
        val viewing = watching(held = 16_000)
        viewing.film().full = true
        stays(14_000, viewing)
    }

    @Test fun aFilmWhoseEndAlreadyArrivedStays() {
        slow(playing)
        good(second)
        val viewing = watching(held = 16_000)
        viewing.film().ends = viewing.player().currentPosition + 16_000
        stays(14_000, viewing)
    }

    @Test fun filesThatAreSlowTooDoNotTakeOverAndOnlyThreeAreTried() {
        slow(playing, .7)
        for (file in listOf(second, third, fourth, fifth, lower)) slow(file, .8)
        val viewing = watching(held = 7_000)
        repeat(20) { if (tried.size == 1) viewing.goesOn(500) }
        // The network got better, or the film would stop by itself.
        slow(playing, 1.0)
        viewing.goesOn(90_000)
        assertEquals(playing.url, viewing.player().url)
        assertEquals("Then the quality below", listOf(playing, second, third, fourth, lower).map { it.url }, tried)
        assertEquals("", viewing.notice())
        assertEquals(0, PacedPlayer.stood)
        assertEquals(emptyList<JSONObject>(), viewing.sent)
    }

    @Test fun gettingTheOtherFileReadyDoesNotStopTheFilm() {
        slow(playing, .9)
        PacedPlayer.shared = .5
        slow(second, 1.2)
        val viewing = watching(held = 9_000)
        viewing.goesOn(80_000)
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    @Test fun withLittleHeldTheFilmReadsBeforeTheOtherFile() {
        slow(playing, .9)
        PacedPlayer.shared = .1
        slow(second, 1.05)
        val viewing = watching(held = 7_500)
        repeat(40) { if (tried.size == 1) viewing.goesOn(500) }
        assertEquals(listOf(playing.url, second.url), tried)
        // Both reading at once, it would stand in seven seconds.
        viewing.goesOn(20_000)
        assertEquals(0, PacedPlayer.stood)
    }

    /** With an engine whose torrents are open from their check on. */
    class Torrents : SimulatedViewing() {
        val fake = FakeEngine()
        private val engine by lazy { TorrentEngine(fake, okhttp3.OkHttpClient()) }
        /** The links of the film were to go by the engine too. */
        var checks = false
        override val torrentEngine get() = engine.takeIf { checks }
        fun open() = fake.paths().fold(emptySet<String>()) { open, path ->
            val hash = path.split("/")[1]
            if (path.endsWith("/create")) open + hash else if (path.endsWith("/remove")) open - hash else open
        }
        var most = 0
    }

    /** Whether anyone shares them is asked of several at once, and each brings what its engine asks for (#4998). */
    @Test fun withLittleHeldTheFilmReadsBeforeTheTorrentsThatAreChecked() {
        files = listOf(playing) + (4..7).map { File(it, 1080, torrent = true) }
        slow(playing, .9)
        PacedPlayer.shared = .1
        val viewing = watching(held = 7_500, player = Torrents::class.java) as Torrents
        viewing.checks = true
        PacedPlayer.others = { viewing.open().isNotEmpty().also { if (it) viewing.most = maxOf(viewing.most, viewing.open().size) } }
        repeat(80) { if (viewing.most == 0) pass(250) }
        assertTrue("They were checked", viewing.most > 0)
        repeat(40) { pass(500) }
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        assertTrue("${viewing.open()}", viewing.open().isEmpty())
        // It has enough again: they have their turn.
        viewing.film().held = 6_000.0
        repeat(4) { pass(250) }
        assertTrue(viewing.open().isNotEmpty())
    }

    @Test fun aFileThatDoesNotOpenIsOneOfTheThree() = theFifthIsNotAsked(shut = listOf(second, third, fourth))

    @Test fun aFileThatDoesNotOpenCountsBesideTheSlowOnes() = theFifthIsNotAsked(shut = listOf(second), slow = listOf(third, fourth))

    private fun theFifthIsNotAsked(shut: List<File>, slow: List<File> = emptyList()) {
        files = listOf(playing, second, third, fourth, fifth, lower)
        slow(playing, .8)
        for (file in slow) slow(file)
        good(fifth, lower)
        val viewing = watching(held = 9_000)
        val asked = mutableListOf<String>()
        repeat(120) {
            if (viewing.player().url != playing.url) return@repeat
            pass(500)
            val now = viewing.opening()
            viewing.beside -= now.toSet()
            for ((body, answer) in now) {
                val file = files.single { it.id == body.getString("expectedFile") }
                asked += file.id
                answer(if (file in shut) JSONObject().put("error", "no_source") else source(file))
            }
        }
        assertEquals("Then the quality below", lower.url, viewing.player().url)
        assertFalse(fifth.id in asked)
    }

    @Test fun aPreparingAlternativeCanTakeOverAfterOneRecheck() = recheck()
    @Test fun aPreparingAlternativeCannotTakeOverAfterAJump() = recheck(jump = true)
    @Test fun aPreparingAlternativeThatStillNeedsADownloadStaysOut() = recheck(waiting = true)

    /** With a quality remembered from another play, the check looks for the dub she hears (#5985). */
    @Test fun aPreparedDubStaysOutEvenInARememberedQuality() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        recheck(original = "ja")
    }

    /** The preparation's part of the table in ExactQualityTest: the others were being prepared, the film stops once they are ready. */
    @Test fun theVoiceAfterAPreparation() {
        val wrong = mutableListOf<String>()
        var case = 0
        for (known in listOf("only voice", "selected track", "her pick")) for (asks in listOf("de", "original"))
            for (episode in listOf(false, true)) for (dubLeft in listOf(true, false)) {
                PacedPlayer.reset()
                // What one play learns of its files is kept by title.
                val title = "tt90600${10 + case++}"
                val hears = if (asks == "de") "de" else "en"
                val film = File(1, 1080, hears, also = "ja".takeIf { known != "only voice" })
                val original = File(2, 1080, "ja")
                val dub = File(3, 1080, hears)
                files = listOfNotNull(film, original, dub.takeIf { dubLeft })
                for (file in files) PacedPlayer.tags[file.url] = file.audio
                film.also?.let { PacedPlayer.alsoIn[film.url] = it }
                good(original, dub)
                val keeps = asks == "de" || known == "her pick"
                val expected = if (keeps && dubLeft) dub else original
                KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", title, 1080)
                fun answers(file: File?) = file?.let(::source)?.put("originalAudio", JSONArray().put("ja")) ?: JSONObject().put("error", "no_source")
                fun search(body: JSONObject, among: List<File>): JSONObject {
                    val out = body.optJSONArray("failedFiles").strings()
                    val voice = body.optString("requestedAudio")
                    return answers(among.firstOrNull { it.id !in out && (voice.isEmpty() || voice in it.spoken().strings()) })
                }
                val item = if (episode) """"episode":{"episode":"tt9050713","season":2,"number":1,"code":"T2E1","title":"Winter"},""" else ""
                val viewing = watching(title = title, asks = asks, item = item) {
                    for (step in 0 until 6) if (PacedPlayer.players.none { it.opened == film.url }) {
                        answer(search(asked.last(), listOf(film)))
                        shadowOf(Looper.getMainLooper()).idle()
                    }
                }
                if (film.also != null) viewing.film().tracks(viewing.film().audioTracks(hears, film.also))
                if (known == "her pick") {
                    viewing.screen().allViews.first { it.contentDescription == "Voz" }.performClick()
                    shadowOf(Looper.getMainLooper()).idle()
                    viewing.tap { it is Button && it.text.lines().first().removePrefix("✓  ") == if (hears == "de") "Alemão" else "Inglês" }
                }
                slow(film, .8)
                var checked = false
                fun stops() {
                    checked = true
                    slow(film, .0)
                    viewing.film().held = 0.0
                }
                for (half in 0 until 160) {
                    pass(500)
                    if (viewing.url() != null && viewing.url() != film.url) break
                    for (request in viewing.beside.toList()) {
                        viewing.beside -= request
                        val (body, done) = request
                        if (body.optBoolean("list")) {
                            done(answers(film))
                            stops()
                        } else if (body.optBoolean("refresh") && !body.has("expectedFile")) {
                            done(search(body, files))
                        } else done(if (checked) answers(files.single { it.id == body.getString("expectedFile") }) else JSONObject().put("error", "preparing"))
                    }
                    // With no other in its voice, a slow film looks for none.
                    if (half == 80 && !checked && !dubLeft) stops()
                    if (viewing.url() == null) viewing.answer(search(viewing.asked.last(), files))
                }
                val name = "$known, profile on $asks, ${if (episode) "episode" else "film"}, ${if (dubLeft) "a dub left" else "no dub left"}"
                if (!checked) wrong += "$name: no check"
                if (viewing.url() != expected.url) wrong += "$name: ${viewing.url()}, not ${expected.url}"
                org.robolectric.shadows.ShadowToast.reset()
                pass(3_000)
                val lost = "Nenhuma fonte abriu em ${if (asks == "de") "alemão" else "inglês"}. Tocando em japonês."
                if (org.robolectric.shadows.ShadowToast.showedToast(lost) != (keeps && !dubLeft)) wrong += "$name: ${org.robolectric.shadows.ShadowToast.getTextOfLatestToast()} / ${viewing.notice()}"
                screens.close(viewing)
            }
        assertEquals("", wrong.joinToString("\n"))
    }
    private fun ViewingActivity.url() = screen().allViews.filterIsInstance<PlayerView>().firstOrNull { it.player != null }?.player?.url

    private fun recheck(jump: Boolean = false, waiting: Boolean = false, original: String = playing.audio) {
        files = listOf(playing, second)
        slow(playing, .8)
        good(second)
        val viewing = watching(held = 12_000) { answer(source(playing).put("originalAudio", JSONArray().put(original))) }
        val before = viewing.player().currentPosition
        val requests = mutableListOf<String>()
        repeat(40) {
            pass(500)
            for (request in viewing.opening()) {
                viewing.beside -= request
                requests += request.first.getString("expectedFile")
                request.second(JSONObject().put("error", "preparing"))
            }
        }
        assertEquals(playing.url, viewing.player().url)
        val check = viewing.beside.single { it.first.optBoolean("list") }
        viewing.beside -= check
        assertEquals(listOf(second.id), requests)
        val response = source(playing)
        if (waiting) response.getJSONArray("sourceDetails").getJSONObject(1).put("toFetch", true)
        if (jump) {
            viewing.film().jump(100_000)
            viewing.film().held = 9_000.0
        }
        check.second(response)
        viewing.goesOn(20_000)
        if (original != playing.audio) {
            assertEquals(playing.url, viewing.player().url)
            assertEquals(listOf(playing.url, second.url), tried)
            return
        }
        if (waiting || jump) {
            assertEquals(listOf(playing.url), tried)
            assertTrue(viewing.beside.none { it.first.optBoolean("list") })
            return
        }
        assertEquals(second.url, viewing.player().url)
        assertEquals("From the same point", before + 40_000, viewing.player().currentPosition, 3_000)
        assertEquals(listOf(playing.url, second.url), tried)
        assertTrue(viewing.beside.none { it.first.optBoolean("list") })
    }

    /** A late add-on brings more files: the site looks again too, by the shared golden file. */
    @Test fun aFileThatStayedGivesWayToOneThatJoinsTheList() {
        files = listOf(playing, second)
        slow(playing, .95)
        slow(second)
        val viewing = watching(held = 7_000, open = { answer(source(playing).put("more", true)) })
        fun list() = viewing.beside.single { it.first.optBoolean("list") }
        viewing.goesOn(40_000)
        assertEquals(listOf(playing.url, second.url), tried)
        PacedPlayer.players.removeAll { it.opened == second.url }
        val list = list()
        files = files + fifth
        good(fifth)
        viewing.beside -= list
        list.second(source(playing))
        viewing.film().held = 7_000.0
        repeat(80) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(fifth.url, viewing.player().url)
        assertFalse("One left for slowness is not tried again", second.url in tried)
    }

    @Test fun aPlayChangesTwiceForSlownessAndNeverGoesBack() {
        for (file in files) slow(file)
        val viewing = watching()
        val played = mutableListOf<String?>()
        repeat(400) {
            // Each is good until it plays.
            for (file in files) PacedPlayer.rates[file.url] = if (file.url == viewing.player().url) .8 else 4.0
            viewing.goesOn(500)
            if (played.lastOrNull() != viewing.player().url) played += viewing.player().url
            if (played.size == 3) viewing.film().held = maxOf(viewing.film().held, 2_000.0)
        }
        assertEquals(listOf(playing, second, third).map { it.url }, played)
    }

    @Test fun herPickWinsOverTheChangeUnderWay() {
        slow(playing)
        slow(second, 1.0)
        good(lower)
        val viewing = watching(held = 9_000)
        repeat(20) { if (tried.size == 1) viewing.goesOn(500) }
        assertEquals(listOf(playing.url, second.url), tried)
        viewing.quality("720p")
        assertEquals("Mudando para 720p…", viewing.notice())
        viewing.answer(source(lower))
        viewing.goesOn(8_000)
        assertEquals(lower.url, viewing.player().url)
        viewing.goesOn(20_000)
        assertEquals("The change of its own is over", lower.url, viewing.player().url)
        assertEquals(listOf(playing.url, second.url, lower.url), tried)
    }

    /** From the file in 720p she goes to [playing] by [pick], and it gets slow. */
    private fun picks(manual: Boolean = false, pick: PickOverTheFilmTest.Searching.() -> Unit): PickOverTheFilmTest.Searching {
        good(playing, second, lower)
        val viewing = watching(open = { answer(source(lower)) })
        viewing.pick()
        viewing.answer(source(playing))
        repeat(20) { if (viewing.player().url != playing.url) viewing.goesOn(500) }
        assertEquals(playing.url, viewing.player().url)
        slow(playing)
        viewing.film().held = 20_000.0
        repeat(if (manual) 50 else 80) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(if (manual) playing.url else second.url, viewing.player().url)
        return viewing
    }

    @Test fun theQualityShePickedStaysHers() {
        val viewing = picks { quality("1080p") }
        assertEquals("Qualidade: 1080p", viewing.says())
    }

    @Test fun aSourceShePickedByHandStaysWhilePlaying() {
        picks(manual = true) {
            tap { it.contentDescription?.startsWith("Qualidade: ") == true }
            tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
            screen().allViews.filterIsInstance<SourceCardView>().first { it.isShown }.performClick()
        }
    }

    @Test fun aDownloadStays() {
        slow(playing)
        good(second)
        var copy = ""
        val viewing = watching(tv = false, open = {
            store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
            DownloadStore(RuntimeEnvironment.getApplication()).Pending(Download("bruno", "Bruno", "tt9050701", "Lua", 720)) { true }.use {
                it.copy("clip".byteInputStream(), 4) {}
                it.publish()
            }
            copy = checkNotNull(store.localFile("bruno", "tt9050701")).absolutePath
            PacedPlayer.rates[copy] = 4.0
            answer(JSONObject().put("local", ReflectionHelpers.getField<Any>(this, "localSource")))
        })
        assertEquals(copy, viewing.player().url)
        PacedPlayer.rates[copy] = .5
        viewing.goesOn(20_000)
        assertEquals(listOf(copy), tried)
    }

    @Test fun theChangeIsToldWithItsKindOfSourceAndNoNames() {
        slow(playing)
        good(second)
        val viewing = watching(player = Told::class.java) as Told
        viewing.goesOn(20_000)
        val told = viewing.told()
        val change = told.single { it.optJSONObject("stages")?.has("slow") == true }
        assertEquals("debrid", change.getString("route"))
        assertEquals(setOf("client", "context", "route", "stages"), change.keys().asSequence().toSet())
        assertFalse("It played", told.any { it.has("played") && !it.getBoolean("played") })
    }

    /** The picture comes late, and the start (#4327) counts from there: the slow file goes within its ten seconds. */
    private fun changesWithinTheStart(tv: Boolean, other: File) {
        files = listOf(playing, other)
        slow(playing)
        PacedPlayer.rates[other.url] = 40.0
        PacedPlayer.dark = 5_500
        val viewing = watching(tv, held = 7_000, player = Told::class.java) as Told
        viewing.goesOn(30_000)
        assertEquals(other.url, viewing.player().url)
        val starts = viewing.told().mapNotNull { it.optJSONObject("start") }
        assertEquals("One start", 1, starts.map { it.getString("id") }.distinct().size)
        val outcome = startOutcome(starts.last().getJSONArray("events").let { all -> List(all.length()) { startEvent(all.getJSONObject(it)) } })
        assertEquals("$outcome", StartVerdict.PASSED, outcome.verdict)
        assertEquals("The file that took over", 1, outcome.retries)
    }

    @Test fun onTheTvAChangeWithinTheStartIsNoStopNorAnotherStart() = changesWithinTheStart(tv = true, second)
    @Test fun onThePhoneAChangeWithinTheStartIsNoStopNorAnotherStart() = changesWithinTheStart(tv = false, second)
    @Test fun aQualityBelowWithinTheStartIsNoStopNorAnotherStart() = changesWithinTheStart(tv = true, lower)

    /** #4331: only she picks one. */
    @Test fun aRecordingNeverTakesThePlaceOfTheSlowFile() {
        val recording = File(4, 1080, camera = true)
        val below = File(3, 720, camera = true)
        files = listOf(playing, recording, below)
        slow(playing)
        good(recording, below)
        val viewing = watching()
        viewing.goesOn(30_000)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(emptyList<Any>(), viewing.opening())
    }

    /** What plays, one after the other, while it passes [ms]. */
    private fun PickOverTheFilmTest.Searching.plays(ms: Long): List<String?> {
        val played = mutableListOf(player().url)
        repeat((ms / 500).toInt()) {
            goesOn(500)
            if (player().url != played.last()) played += player().url
        }
        return played
    }

    private fun goesDown(tv: Boolean) {
        files = listOf(playing, second, lower)
        slow(playing, .8)
        slow(second)
        good(lower)
        val viewing = watching(tv, held = 9_000)
        val before = viewing.player().currentPosition
        var ms = 0L
        while (viewing.player().url != lower.url && ms < 60_000) viewing.goesOn(500).also { ms += 500 }
        assertEquals(lower.url, viewing.player().url)
        viewing.goesOn(1_000)
        assertEquals("A fonte de 1080p estava lenta. Tocando em 720p.", viewing.notice())
        assertEquals("Qualidade: 720p", viewing.says())
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        assertEquals("One progress clock", 1, PacedPlayer.concurrent)
        assertEquals("From the same point", before + ms + 1_000, viewing.player().currentPosition, 3_000)
        assertEquals("Nothing broke", emptyList<JSONObject>(), viewing.sent)
    }

    @Test fun onTheTvAQualityWithNoFileThatKeepsUpGoesOneDown() = goesDown(tv = true)
    @Test fun onThePhoneAQualityWithNoFileThatKeepsUpGoesOneDown() = goesDown(tv = false)

    @Test fun aListingCannotProveAnUnnamedOriginalTrack() {
        files = listOf(playing, lower)
        slow(playing, .8)
        good(lower)
        PacedPlayer.tags[lower.url] = "und"
        val viewing = watching(tv = false, held = 9_000)
        viewing.goesOn(20_000)
        assertTrue(lower.url in tried)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(0, PacedPlayer.stood)
    }

    @Test fun aFileInAnotherLanguageDoesNotTakeThePlaceOfASlowOne() {
        files = listOf(playing, lower)
        slow(playing, .8)
        good(lower)
        PacedPlayer.tags[lower.url] = "en"
        val viewing = watching(held = 9_000)
        assertEquals(listOf(playing.url), viewing.plays(40_000))
        assertTrue(lower.url in tried)
    }

    /** The [tags] of the audio tracks of a file that plays the first one. */
    private fun tracks(vararg tags: String) = Tracks(tags.mapIndexed { index, tag ->
        val audio = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(tag).build()
        Tracks.Group(TrackGroup("$index", audio), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(index == 0))
    })

    @Test fun onlyTracksInOtherLanguagesKeepAFileFromTheFilm() {
        val original = listOf("de")
        assertTrue(tracks("en", "und").mayReplace("de", original, selected = false))
        assertFalse("The track that plays is in another", tracks("en", "und").mayReplace("de", original, selected = true))
        assertTrue(tracks("und", "en").mayReplace("de", original, selected = true))
        assertFalse(tracks("en", "pt").mayReplace("de", original, selected = false))
        assertFalse("No track was read", Tracks.EMPTY.mayReplace("de", original, selected = false))
    }

    @Test fun aDubIsKeptOnlyByATrackThatNamesIt() {
        val original = listOf("de")
        for (selected in listOf(true, false)) {
            assertTrue(tracks("pt-BR").mayReplace("pt", original, selected))
            for (other in listOf("de", "en", "und", "")) assertFalse(other, tracks(other).mayReplace("pt", original, selected))
            assertFalse("The original never turns into a dub", tracks("pt").mayReplace("de", original, selected))
        }
        assertFalse("The original plays", tracks("de", "pt").mayReplace("pt", original, selected = true))
        assertTrue(tracks("de", "pt").mayReplace("pt", original, selected = false))
    }

    @Test fun aFilmWhoseLanguageNobodyKnowsGivesWayButNotToADub() {
        for (unknown in listOf(null, "und")) {
            assertTrue(tracks("en").mayReplace(unknown, emptyList(), selected = true))
            assertTrue(tracks("und").mayReplace(unknown, listOf("de"), selected = true))
            assertTrue(tracks("de").mayReplace(unknown, listOf("de"), selected = true))
            assertFalse(tracks("en").mayReplace(unknown, listOf("de"), selected = true))
        }
    }

    @Test fun restorationWaitsForTheFirstMeasureOnTheNewWifi() = restorationAfterWifiChange(insideCache = false)

    // Link properties change after the last network poll, just before the lower file earns a return.
    @Test fun restorationRechecksWifiInsideTheNetworkCacheWindow() = restorationAfterWifiChange(insideCache = true)

    private fun restorationAfterWifiChange(insideCache: Boolean) {
        val app = RuntimeEnvironment.getApplication()
        val network = app.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        shadowOf(network).setLinkProperties(network.activeNetwork, android.net.LinkProperties())
        PacedPlayer.second = 2_000_000
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        if (insideCache) {
            // Offset surplus from the two-second polling cadence so the next poll would come after the return.
            viewing.goesOn(16_000)
            slow(lower, 1.0)
            viewing.goesOn(4_000)
            good(lower)
            viewing.goesOn(8_000)
        } else viewing.goesOn(20_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        shadowOf(network).setLinkProperties(network.activeNetwork, android.net.LinkProperties().apply { domains = "new.test" })
        val wifi = checkNotNull(app.networkKey())
        val speeds = NetworkSpeeds(app)
        assertNull(speeds.usual(wifi))
        fun attempts() = PacedPlayer.players.count { it.opened == playing.url }
        val before = attempts()
        repeat(30) { if (attempts() == before) viewing.goesOn(500) }
        assertTrue(attempts() > before)
        assertEquals(8_000_000L, speeds.usual(wifi))
        viewing.goesOn(20_000)
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun mobileSwitchBeforeTheRestoreAnswerPreventsOpeningTheTrial() {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        fun connect(transport: Int) = shadowOf(network).setNetworkCapabilities(network.activeNetwork,
            org.robolectric.shadows.ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(transport) })
        connect(android.net.NetworkCapabilities.TRANSPORT_WIFI)
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(playing.id, viewing.opening().single().first.getString("expectedFile"))
        fun attempts() = PacedPlayer.players.count { it.opened == playing.url }
        val before = attempts()
        connect(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
        viewing.gives()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(before, attempts())
        assertEquals(lower.url, viewing.player().url)
    }

    @Test fun aPausedRestoreCanBeMeasuredAgainAfterRecovery() {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(playing.id, viewing.opening().single().first.getString("expectedFile"))
        viewing.player().playWhenReady = false
        pass(1_000)
        viewing.gives()
        viewing.player().playWhenReady = true
        assertEquals(listOf(lower.url), viewing.plays(4_000))
        assertEquals(listOf(lower.url, playing.url), viewing.plays(55_000))
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun anIncompleteDownshiftCanUseTheSameListOnTheNextSlowWindow() {
        files = listOf(playing, lower)
        slow(playing, .8)
        good(lower)
        val viewing = watching(held = 9_000) as SimulatedViewing
        viewing.pending = "unknown"
        repeat(40) { if (viewing.pending != null) viewing.goesOn(500) }
        assertNull(viewing.pending)
        assertEquals(listOf(playing.url), viewing.plays(4_000))
        good(playing)
        viewing.goesOn(9_000)
        slow(playing, .5)
        assertEquals(listOf(playing.url, lower.url), viewing.plays(90_000))
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun aCaptionGapCanRestoreWhenDialogueReturns() = retryRestore(true)
    @Test fun aStaleRestoreWindowCanBeMeasuredAgainAfterRecovery() = retryRestore(false)

    private fun retryRestore(gap: Boolean) {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        viewing as SimulatedViewing
        if (gap) viewing.window.betweenCues = true else viewing.pending = "stale"
        good(playing)
        if (gap) {
            assertEquals(listOf(lower.url), viewing.plays(25_000))
            viewing.window.betweenCues = false
        } else repeat(80) { if (viewing.pending != null) viewing.goesOn(500) }
        assertNull(viewing.pending)
        assertEquals(listOf(lower.url), viewing.plays(4_000))
        assertEquals(listOf(lower.url, playing.url), viewing.plays(55_000))
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun restoreOpeningTimesOutBeforeTheTrial() = restoreLinks(NEVER, 500)
    @Test fun restoreOpeningIgnoresALateAnswerDuringTheNextRequest() = restoreLinks(SLOW_LIMIT_MS + 26_000, 6_000)
    @Test fun restoreOpeningRotatesAFewTimesWhenNeitherLinkAnswers() = restoreLinks(NEVER, NEVER, turns = 6)

    @Test fun restoreOpeningContinuesAfterAnUnavailableLink() = restoreLinks(500, 500, error = "no_source")
    @Test fun restoreOpeningContinuesAfterAGatewayFailure() = restoreLinks(500, 500, error = "gateway_error")
    @Test fun restoreOpeningStopsWhenTheAccountIsRefused() = restoreLinks(500, 500, error = "invalid_key", asksSecond = false)

    @Test fun theOnlyCopyIsAskedForAgainOnceItIsPrepared() = onlyCopy("preparing")
    @Test fun theOnlyCopyIsAskedForAgainAfterAGatewayFailure() = onlyCopy("gateway_error")
    @Test fun theOnlyCopyIsAskedForEverMoreApart() = onlyCopy("preparing", failures = 9)

    private fun onlyCopy(error: String, failures: Int = 1) {
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        val times = mutableListOf<Long>()
        repeat(600) {
            pass(500)
            val asked = viewing.opening()
            viewing.beside -= asked.toSet()
            for ((_, answer) in asked) {
                times += SystemClock.elapsedRealtime()
                answer(if (times.size <= failures) JSONObject().put("error", error) else source(playing))
            }
        }
        assertEquals("In five minutes", minOf(failures + 1, 4), times.size)
        times.zipWithNext().forEachIndexed { i, (a, b) -> assertTrue(b - a >= (2 + i) * SLOW_WINDOW_MS) }
        assertEquals(if (failures > 2) lower.url else playing.url, viewing.player().url)
        assertEquals(1, PacedPlayer.concurrent)
    }

    private fun restoreLinks(firstMs: Long, secondMs: Long, error: String? = null, asksSecond: Boolean = true, turns: Int = 2) {
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        files = listOf(playing, second, lower)
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing, second)
        val before = PacedPlayer.players.count { it.opened == playing.url }
        val requests = mutableListOf<Pair<String, Long>>()
        val due = mutableListOf<Pair<Long, () -> Unit>>()
        repeat(if (turns > 2) 1_500 else 500) {
            pass(500)
            val now = SystemClock.elapsedRealtime()
            val asked = viewing.opening()
            viewing.beside -= asked.toSet()
            for ((body, answer) in asked) {
                val file = files.single { it.id == body.getString("expectedFile") }
                requests += file.id to now
                assertTrue("No extra request after exhaustion", requests.size <= turns)
                due += now + (if (file == playing) firstMs else secondMs) to {
                    answer(if (error != null && file == playing) JSONObject().put("error", error) else source(file))
                }
            }
            val arrived = due.filter { it.first <= now }
            due -= arrived.toSet()
            arrived.forEach { it.second() }
            assertNotEquals(playing.url, viewing.player().url)
        }
        assertEquals(if (asksSecond) List(turns) { if (it % 2 == 0) playing.id else second.id } else listOf(playing.id), requests.map { it.first })
        if (!asksSecond) {
            assertEquals(lower.url, viewing.player().url)
            return
        }
        val interval = requests[1].second - requests[0].second
        requests.zipWithNext { a, b -> b.second - a.second }.zipWithNext { a, b -> assertTrue("$b after $a", b >= a - 1_000) }
        val wait = if (error != null) firstMs else SLOW_LIMIT_MS
        assertTrue(interval >= wait + 2 * SLOW_WINDOW_MS)
        if (error == null && firstMs != NEVER) assertTrue(firstMs in interval until interval + secondMs)
        assertEquals(before, PacedPlayer.players.count { it.opened == playing.url })
        assertEquals(if (secondMs == NEVER) lower.url else second.url, viewing.player().url)
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun restoreRotatesPastAnIncompatibleEdition() = restoreCopies("edition", "aligned")
    @Test fun restoreRotatesPastAnIncompleteWindow() = restoreCopies("unknown", "aligned")
    @Test fun restoreRotatesBackAfterEveryCopyWasInconclusive() = restoreCopies("unknown", "unknown", "aligned")
    @Test fun restoreRotatesWithoutReopeningAnIncompatibleEdition() = restoreCopies("edition", "unknown", "aligned")
    @Test fun restoreRotatesOnlyOnceWhenBothEditionsDiffer() = restoreCopies("edition", "edition")

    private fun restoreCopies(vararg outcomes: String) {
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching() as SimulatedViewing
        // The lower file's answer lists two copies of the original quality.
        files = listOf(playing, second, lower)
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing, second)
        val requests = mutableListOf<String>()
        val times = mutableListOf<Int>()
        repeat(320) { tick ->
            pass(500)
            for ((body, _) in viewing.opening()) {
                assertEquals(lower.url, viewing.player().url)
                times += tick * 500
                viewing.pending = outcomes.getOrNull(requests.size) ?: error("Unexpected extra restore")
                requests += body.getString("expectedFile")
            }
            viewing.gives()
        }
        val thirdTurn = if (outcomes.first() == "edition") second else playing
        val expected = listOf(playing, second, thirdTurn).take(outcomes.size)
        assertEquals(expected.map { it.id }, requests)
        times.zipWithNext().forEachIndexed { i, (a, b) -> assertTrue(b - a >= (2 + i) * SLOW_WINDOW_MS) }
        assertEquals(if (outcomes.last() == "aligned") expected.last().url else lower.url, viewing.player().url)
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun sustainedHeadroomRestoresThePreviousQualityOnce() {
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
        files = listOf(playing, lower)
        slow(playing)
        good(lower)
        val viewing = watching()
        viewing.goesOn(16_000)
        assertEquals(lower.url, viewing.player().url)
        good(playing)
        assertEquals(listOf(lower.url), viewing.plays(8_000))
        val before = viewing.player().currentPosition
        assertEquals(listOf(lower.url, playing.url), viewing.plays(40_000))
        assertEquals("One progress clock", 1, PacedPlayer.concurrent)
        assertEquals("The film continues", before + 40_000, viewing.player().currentPosition, 3_000)
    }

    private fun PickOverTheFilmTest.Searching.kept() = store.qualities.of("home", "bruno", "tt9050701")

    @Test fun aFixedQualityGoesDownOnlyOnceTheFilmStopsAndComesBack() {
        files = listOf(playing, second, lower)
        good(playing, lower)
        slow(second)
        val viewing = watching(open = { answer(source(lower)) })
        viewing.quality("1080p")
        viewing.answer(source(playing))
        repeat(20) { if (viewing.player().url != playing.url) viewing.goesOn(500) }
        assertEquals(playing.url, viewing.player().url)
        slow(playing, .8)
        viewing.film().held = 20_000.0
        PacedPlayer.players.removeAll { it.opened == lower.url }
        // The smaller one is ready, and waits for the stop.
        viewing.goesOn(80_000)
        assertTrue(lower.url in tried)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(1080, viewing.kept())
        repeat(240) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(lower.url, viewing.player().url)
        assertEquals("What she picked stays hers", 1080, viewing.kept())
        good(playing, second)
        assertEquals(playing.url, viewing.plays(180_000).last())
        assertEquals("Qualidade: 1080p", viewing.says())
        assertEquals(1080, viewing.kept())
    }

    @Test fun shePicksTheHigherQualityAgainThoughItsFilesWereSlow() {
        files = listOf(playing, second, lower)
        slow(playing, .8)
        slow(second)
        good(lower)
        val viewing = watching(held = 9_000)
        assertEquals(listOf(playing.url, lower.url), viewing.plays(60_000))
        good(playing)
        viewing.quality("1080p")
        assertEquals("Mudando para 1080p…", viewing.notice())
        viewing.goesOn(10_000)
        assertEquals("With no search, by the link it had", playing.url, viewing.player().url)
        assertEquals("Qualidade: 1080p", viewing.says())
        // It gets slow once more: the other one, already found slow, is not tried by itself.
        PacedPlayer.players.removeAll { it.opened == second.url }
        slow(playing, .8)
        viewing.film().held = 9_000.0
        viewing.goesOn(30_000)
        assertEquals(playing.url, viewing.player().url)
        assertFalse(second.url in tried)
    }

    private fun JSONObject.leavesOut(file: File) = getJSONArray("failedFiles").let { out -> (0 until out.length()).any { out.getString(it) == file.id } }

    /** Of three files of 1080p found slow, one more was not tried, as 720p took over. */
    private fun wentDownBeforeTheLast(): PickOverTheFilmTest.Searching {
        files = listOf(playing, second, third, fifth, lower, lowerToo)
        for (file in listOf(second, third)) slow(file)
        slow(playing, .8)
        good(fifth, lower, lowerToo)
        val viewing = watching(held = 9_000)
        assertEquals(listOf(playing.url, lower.url), viewing.plays(60_000))
        return viewing
    }

    @Test fun inHerPickAFileNotTriedYetComesBeforeTheSlowOnes() {
        val viewing = wentDownBeforeTheLast()
        viewing.quality("1080p")
        viewing.goesOn(1_000)
        assertTrue(listOf(playing, second, third).all { viewing.asked.last().leavesOut(it) })
        assertFalse(viewing.asked.last().leavesOut(fifth))
        // It does not open: the slow ones have their turn.
        viewing.answer(JSONObject().put("error", "no_source"))
        assertEquals("Mudando para 1080p…", viewing.notice())
        // The link of the one that played shows nothing now, and the server gives another.
        PacedPlayer.rates.remove(playing.url)
        viewing.goesOn(22_000)
        assertFalse(viewing.asked.last().leavesOut(second))
        assertEquals("Mudando para 1080p…", viewing.notice())
        viewing.answer(JSONObject().put("error", "no_source"))
        viewing.goesOn(1_000)
        assertEquals("Once", "1080p não abriu. Continua em 720p.", viewing.notice())
        assertEquals(lower.url, viewing.player().url)
    }

    @Test fun whenTheLowerFileBreaksAnotherOfItsQualityComesBeforeTheHigherOne() {
        val viewing = wentDownBeforeTheLast()
        viewing.film().breaks()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(viewing.asked.last().leavesOut(fifth))
        assertFalse(viewing.asked.last().leavesOut(lowerToo))
        viewing.answer(source(lowerToo))
        viewing.goesOn(4_000)
        assertEquals(lowerToo.url, viewing.player().url)
        // With none left below, the higher one is better than no film.
        viewing.film().breaks()
        shadowOf(Looper.getMainLooper()).idle()
        viewing.answer(JSONObject().put("error", "no_source"))
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(viewing.asked.last().leavesOut(fifth))
        assertTrue("A slow one is not tried again", viewing.asked.last().leavesOut(second))
    }

    @Test fun theSlowFileStaysWhenTheOthersAreInAnotherLanguage() {
        files = listOf(playing, english, File(3, 720, "en"))
        good(*files.toTypedArray())
        slow(playing, .8)
        val viewing = watching(held = 9_000)
        stays(40_000, viewing)
    }

    @Test fun aFilmInALanguageNobodyKnowsGivesWayOnlyToHers() {
        val unknown = File(1, 1080, "")
        files = listOf(unknown, english, lower)
        good(english, lower)
        slow(unknown, .8)
        val viewing = watching(held = 9_000, open = { answer(source(unknown)) })
        assertEquals(listOf(unknown.url, lower.url), viewing.plays(40_000))
    }

    @Test fun withNoLowerQualityTheFilmStaysOnItsFile() {
        files = listOf(playing, second)
        slow(playing, .8)
        slow(second)
        val viewing = watching(held = 9_000)
        assertEquals(listOf(playing.url), viewing.plays(60_000))
        assertEquals("", viewing.notice())
        assertEquals("Qualidade: 1080p", viewing.says())
    }

    @Test fun aStepDownCountsAsOneOfTheTwoChanges() {
        files = listOf(playing, lower, lowerToo, lowest)
        val viewing = watching()
        val played = mutableListOf(viewing.player().url)
        repeat(300) {
            for (file in files) PacedPlayer.rates[file.url] = if (file.url == viewing.player().url) .8 else 4.0
            viewing.goesOn(500)
            if (played.last() != viewing.player().url) played += viewing.player().url
            if (played.size == 3) viewing.film().held = maxOf(viewing.film().held, 2_000.0)
        }
        assertEquals("Another of the lower quality comes first", listOf(playing, lower, lowerToo).map { it.url }, played)
    }

    /** The files asked for beside the film, one after the other, when the server [says] something of [of] and opens the others. */
    private fun PickOverTheFilmTest.Searching.asksFor(of: File, says: JSONObject): List<String> {
        val asked = mutableListOf<String>()
        repeat(120) {
            if (player().url != playing.url) return@repeat
            pass(500)
            val now = opening()
            beside -= now.toSet()
            for ((body, answer) in now) {
                val file = files.single { it.id == body.getString("expectedFile") }
                asked += file.id
                answer(if (file === of) says else source(file))
            }
        }
        return asked
    }

    /** Where this rule meets the one of a file that its provider is slow to open (#4673), or still prepares (#4669): the next
     * one has its turn, and the file was not refused. */
    private fun givesTheTurn(says: JSONObject): PickOverTheFilmTest.Searching {
        files = listOf(playing, second, third)
        slow(playing, .8)
        good(second, third)
        val viewing = watching(held = 9_000)
        assertEquals("Each once", listOf(second.id, third.id), viewing.asksFor(second, says))
        assertEquals(third.url, viewing.player().url)
        assertEquals("Nothing broke", emptyList<JSONObject>(), viewing.sent)
        viewing.goesOn(1_000)
        viewing.film().breaks()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue("The slow one", viewing.asked.last().leavesOut(playing))
        return viewing
    }

    @Test fun aFileItsProviderIsSlowWithIsSetAside() {
        val viewing = givesTheTurn(JSONObject().put("error", "no_source").put("failures", JSONObject().put(second.id, "file_stalled")))
        assertTrue("Not again by itself", viewing.asked.last().leavesOut(second))
    }

    @Test fun aFileBeingPreparedWaitsForThePlay() {
        val viewing = givesTheTurn(JSONObject().put("error", "preparing"))
        assertFalse("The server's own step waits for it", viewing.asked.last().leavesOut(second))
    }

    /** The one after it is slow too, which has the others gathered again. */
    @Test fun aFileBeingPreparedIsAskedForOnceInAChange() {
        files = listOf(playing, second, third, lower)
        slow(playing, .8)
        slow(third)
        good(second, lower)
        val viewing = watching(held = 9_000)
        assertEquals(listOf(second.id, third.id, lower.id), viewing.asksFor(second, JSONObject().put("error", "preparing")))
        assertEquals(lower.url, viewing.player().url)
    }

    @Test fun nothingIsDownloadedBesideASlowFilm() {
        files = listOf(playing, second, lower)
        slow(playing, .8)
        good(second, lower)
        val viewing = watching(held = 9_000, open = {
            answer(source(playing).apply { getJSONArray("sourceDetails").getJSONObject(1).put("toFetch", true) })
        })
        assertEquals(listOf(lower.id), viewing.asksFor(second, JSONObject().put("error", "preparing")))
        assertEquals(lower.url, viewing.player().url)
    }

    /** One that shows no picture in its time was not refused: its quality is still offered, and she may ask for it (#4672). */
    @Test fun aQualityWhoseFileOnlyTookTooLongIsStillOffered() {
        files = listOf(playing, lower)
        slow(playing, .95)
        val viewing = watching(held = 7_000)
        repeat(100) { if (viewing.reasons().lastOrNull() != "kept") viewing.goesOn(500) }
        assertEquals(listOf("down", "media_stalled", "kept"), viewing.reasons())
        assertEquals(playing.url, viewing.player().url)
        good(lower)
        viewing.quality("720p")
        assertFalse(viewing.asked.last().leavesOut(lower))
        viewing.answer(source(lower))
        viewing.goesOn(8_000)
        assertEquals(lower.url, viewing.player().url)
    }

    /** With no other left, "Tentar de novo" brings back the one that only arrived slowly. */
    @Test fun herNewTryGoesBackToASlowFileWhenNoOtherIsLeft() {
        files = listOf(playing, second)
        slow(playing)
        good(second)
        val viewing = watching()
        viewing.goesOn(20_000)
        assertEquals(second.url, viewing.player().url)
        // One this device does not play: a link that broke has its own place again (#6036).
        viewing.film().fails(PlaybackException.ERROR_CODE_DECODING_FAILED)
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(viewing.asked.last().leavesOut(playing))
        viewing.answer(JSONObject().put("error", "network_error"))
        shadowOf(Looper.getMainLooper()).idle()
        viewing.tap { it is Button && it.text.toString() == "Tentar novamente" }
        assertTrue("Another one first", viewing.asked.last().leavesOut(playing))
        // Its language may have the list read again first.
        repeat(5) {
            if (!viewing.asked.last().leavesOut(playing)) return@repeat
            viewing.answer(JSONObject().put("error", "no_source"))
            shadowOf(Looper.getMainLooper()).idle()
        }
        assertFalse(viewing.asked.last().leavesOut(playing))
        viewing.answer(source(playing))
        viewing.goesOn(4_000)
        assertEquals(playing.url, viewing.player().url)
    }

    /** One change for many short stops leaves one for slowness (#4999). */
    @Test fun changesForStopsAndForSlownessCountTogether() {
        good(*files.toTypedArray())
        val viewing = watching()
        viewing.film().breaks()
        repeat(20) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        viewing.goesOn(4_000)
        val played = mutableListOf(viewing.player().url)
        repeat(6) {
            if (viewing.player().url != played.last()) return@repeat
            viewing.film().held = 0.0
            PacedPlayer.rates[viewing.player().url] = 0.0
            viewing.goesOn(3_000)
            if (viewing.player().url == played.last()) {
                viewing.film().held = 5_000.0
                PacedPlayer.rates[viewing.player().url] = 1.0
                viewing.goesOn(3_000)
            }
        }
        repeat(200) {
            if (viewing.player().url != played.last()) played += viewing.player().url
            for (file in files) PacedPlayer.rates[file.url] = if (file.url == viewing.player().url) .8 else 4.0
            viewing.goesOn(500)
            if (played.size == 3) viewing.film().held = maxOf(viewing.film().held, 2_000.0)
        }
        assertEquals(played.toString(), 3, played.size)
    }

    /** What the server is asked for beside the film, each link after [linkMs] or as [late] says, until another file plays. */
    private fun PickOverTheFilmTest.Searching.asksUntilItChanges(linkMs: Long, ms: Long = 60_000, late: Map<File, Long> = emptyMap()): List<String> {
        val asked = mutableListOf<String>()
        val due = mutableListOf<Pair<Long, () -> Unit>>()
        repeat((ms / 500).toInt()) {
            if (player().url != playing.url) return@repeat
            pass(500)
            val now = opening()
            beside -= now.toSet()
            for ((body, answer) in now) {
                val file = files.single { it.id == body.getString("expectedFile") }
                asked += file.id
                due += SystemClock.elapsedRealtime() + (late[file] ?: linkMs) to { answer(source(file)) }
            }
            val come = due.filter { it.first <= SystemClock.elapsedRealtime() }
            due -= come.toSet()
            come.forEach { it.second() }
        }
        return asked
    }

    /** Every 1080p file at half its pace, as on the TCL (#5304): it stood for 30.8 s in all. */
    @Test fun withEveryFileOfTheQualitySlowItGoesDownBeforeTheFilmStands() {
        files = listOf(playing, second, third, fourth, lower)
        for (file in listOf(playing, second, third, fourth)) slow(file)
        good(lower)
        val viewing = watching(held = 18_700)
        assertEquals("One of its own, and the one below", listOf(second.id, lower.id), viewing.asksUntilItChanges(linkMs = 3_000))
        assertEquals(lower.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        viewing.goesOn(1_000)
        assertEquals("A fonte de 1080p estava lenta. Tocando em 720p.", viewing.notice())
    }

    /** The link of the next one comes while one is on trial: no time passes between the two, and none is asked for twice. */
    @Test fun theNextFileIsAskedForWhileOneIsOnTrial() {
        files = listOf(playing, second, third, fourth, lower)
        slow(playing, .8)
        for (file in listOf(second, third)) slow(file)
        good(fourth, lower)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
        slow(playing, 1.0)
        val first = viewing.trial()
        val asked = mutableListOf<String>()
        repeat(60) {
            if (viewing.trial() !== first) return@repeat
            pass(500)
            asked += viewing.opening().map { it.first.getString("expectedFile") }
            viewing.gives()
        }
        assertEquals("One at a time of its quality", listOf(third.id), asked - lower.id)
        assertNotNull("Its turn is at once", viewing.trial())
        assertEquals(listOf(playing, second, third).map { it.url }, tried)
        assertEquals("Not asked for again", emptyList<Any>(), viewing.opening())
    }

    @Test fun aFileThatKeepsUpHasNoOtherAskedForWhileTheFilmLasts() {
        slow(playing, .9)
        good(second, lower)
        val viewing = watching(held = 6_500)
        assertEquals(listOf(second.id), viewing.asksUntilItChanges(linkMs = 1_000))
        assertEquals(second.url, viewing.player().url)
    }

    @Test fun aFilmThatStopsDoesNotWaitForTheFileOnTrial() {
        files = listOf(playing, second, third, lower)
        slow(playing)
        good(lower)
        val viewing = watching(held = 12_000)
        repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
        viewing.goesOn(1_000)
        viewing.film().held = 0.0
        slow(playing, .0)
        viewing.goesOn(1_500)
        assertEquals("down", viewing.reasons().last())
        assertEquals(lower.url, tried.last())
    }

    @Test fun withNothingBelowTheQualityHasItsTriesThoughTheFilmStands() {
        files = listOf(playing, second, third, fourth)
        for (file in listOf(playing, second, third)) slow(file)
        good(fourth)
        val viewing = watching(held = 12_000)
        assertEquals(listOf(second.id, third.id, fourth.id), viewing.asksUntilItChanges(linkMs = 1_000))
        assertEquals(fourth.url, viewing.player().url)
    }

    /** The film breaks with two links asked for: both are of the search after it, and neither is asked for again. */
    @Test fun aFileAskedForEarlyIsNotAskedForAgainWhenTheFilmBreaks() {
        files = listOf(playing, second, third, fourth)
        slow(playing, .8)
        slow(second)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
        slow(playing, 1.0)
        repeat(20) { if (viewing.opening().isEmpty()) pass(500) }
        assertEquals(listOf(third.id), viewing.opening().map { it.first.getString("expectedFile") })
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Its link goes on", 1, viewing.opening().count { it.first.getString("expectedFile") == third.id })
        assertEquals("What was on trial plays", second.url, viewing.player().url)
    }

    /** Her pick is another search: a link that came early closes with the change. */
    @Test fun herPickLetsGoOfTheFileAskedForEarly() {
        files = listOf(playing, second, third, lower)
        slow(playing, .8)
        slow(second)
        good(third, lower)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.trial() == null) viewing.goesOn(500) }
        slow(playing, 1.0)
        repeat(20) { if (viewing.opening().isEmpty()) pass(500) }
        val (_, answer) = viewing.opening().single()
        viewing.quality("720p")
        answer(source(third))
        viewing.answer(source(lower))
        viewing.goesOn(8_000)
        assertEquals(lower.url, viewing.player().url)
        assertFalse(third.url in tried)
    }

    /** As on the TCL, where one link that never came held the whole quality until the film stood. */
    @Test fun aLinkThatDoesNotComeKeepsNoOtherOfItsQualityWaiting() {
        files = listOf(playing, second, third, fourth, lower)
        slow(playing, .8)
        good(second, third, fourth, lower)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        val from = SystemClock.elapsedRealtime()
        assertEquals(listOf(second.id, third.id), viewing.asksUntilItChanges(linkMs = 1_000, late = mapOf(second to NEVER)) - lower.id)
        assertEquals(third.url, viewing.player().url)
        assertTrue("${SystemClock.elapsedRealtime() - from}", SystemClock.elapsedRealtime() - from < 13_000)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    @Test fun withNoLinkTheFilmGoesOneDownBeforeItStands() {
        files = listOf(playing, second, third, fourth, fifth, lower)
        slow(playing)
        good(lower)
        val viewing = watching(held = 18_700)
        val asked = viewing.asksUntilItChanges(linkMs = 1_000, late = listOf(second, third, fourth, fifth).associateWith { NEVER })
        assertEquals(lower.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        assertEquals("Each once", asked.distinct(), asked)
        assertFalse(fifth.id in asked)
    }

    @Test fun aLinkOfItsQualityThatComesInTimeStillWins() {
        files = listOf(playing, second, lower)
        slow(playing)
        good(second, lower)
        val viewing = watching(held = 18_700)
        assertEquals(listOf(second.id, lower.id), viewing.asksUntilItChanges(linkMs = 1_000, late = mapOf(second to 9_000)))
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    @Test fun aFilmThatRecoversWaitsForTheLinksOfItsQuality() {
        files = listOf(playing, second, lower)
        slow(playing)
        good(second, lower)
        val viewing = watching(held = 18_700)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        pass(4_000)
        slow(playing, 1.0)
        viewing.asksUntilItChanges(linkMs = 1_000, late = mapOf(second to 18_000))
        assertEquals(second.url, viewing.player().url)
    }

    /** The server says that the debrid does not have it, and that the TV's own peers may bring it. */
    @Test fun aFileAskedForBesideASilentOneOpensNoTorrent() {
        files = listOf(playing, second, third, fourth)
        slow(playing, .8)
        good(fourth)
        val viewing = watching(held = 9_000, player = Torrents::class.java) as Torrents
        viewing.checks = true
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        fun asked() = viewing.opening().map { it.first.getString("expectedFile") }
        assertEquals(listOf(second.id), asked())
        repeat(20) { if (asked().size == 1) pass(500) }
        assertEquals(listOf(second.id, third.id), asked())
        val (_, answer) = viewing.opening().last()
        answer(source(third).apply { remove("url") }.put("torrent", JSONObject().put("infoHash", "5".repeat(40)).put("fileIdx", 2)))
        pass(500)
        assertFalse(viewing.fake.paths().any { "5".repeat(40) in it })
        assertEquals("The one after it is asked for", fourth.id, asked().last())
        assertTrue("It says why", "only_peers" in viewing.reasons())
    }

    private fun peers(file: File) = source(file).apply { remove("url") }
        .put("torrent", JSONObject().put("infoHash", "${file.n}".repeat(40)).put("fileIdx", 2))
    private fun Torrents.createdFor(file: File) = fake.paths().any { it.endsWith("${"${file.n}".repeat(40)}/create") }

    /** Whoever shares it was found late: it is no file asked for beside another. */
    @Test fun aTorrentOfTheListThatTookLongToCheckStillOpens() {
        val shared = File(6, 1080, torrent = true)
        files = listOf(playing, shared, lower)
        slow(playing, .8)
        good(lower)
        val viewing = watching(held = 9_000, player = Torrents::class.java) as Torrents
        viewing.checks = true
        viewing.searching = true
        repeat(60) { if (ReflectionHelpers.getField<Any?>(viewing, "picking") == null) pass(500) }
        pass(9_000)
        viewing.tells()
        viewing.waiting.toList().forEach(Runnable::run)
        pass(500)
        val (_, answer) = viewing.opening().first { it.first.getString("expectedFile") == shared.id }
        answer(peers(shared))
        pass(500)
        assertNotNull("It has its trial", viewing.trial())
        assertFalse("only_peers" in viewing.reasons())
    }

    /** The film broke with [asked] on its way beside it: no film is left that a torrent would take the network from. */
    private fun opensOnceTheFilmIsGone(asked: File) {
        val viewing = watching(held = 9_000, player = Torrents::class.java) as Torrents
        viewing.checks = true
        fun link() = viewing.opening().firstOrNull { it.first.getString("expectedFile") == asked.id }
        repeat(60) { if (link() == null) pass(500) }
        val (_, answer) = link()!!
        viewing.lose(Loss.ERROR)
        shadowOf(Looper.getMainLooper()).idle()
        answer(peers(asked))
        pass(500)
        assertTrue(viewing.createdFor(asked))
        assertFalse("only_peers" in viewing.reasons())
    }
    @Test fun aFileAskedForBesideASilentOneOpensItsTorrentOnceTheFilmIsGone() {
        files = listOf(playing, second, third, lower)
        slow(playing, .8)
        opensOnceTheFilmIsGone(third)
    }
    @Test fun aFileOfTheQualityBelowAskedForEarlyOpensItsTorrentOnceTheFilmIsGone() {
        files = listOf(playing, second, lower)
        slow(playing, .8)
        opensOnceTheFilmIsGone(lower)
    }

    /** Its time to send something begins with its trial, not as its link was asked for. */
    @Test fun aFileWhoseLinkTookLongAndThatKeepsUpHasNoOtherAskedFor() {
        files = listOf(playing, second, third)
        slow(playing, .8)
        val viewing = watching(held = 9_000)
        repeat(60) { if (viewing.opening().isEmpty()) pass(500) }
        pass(7_000)
        viewing.gives()
        repeat(10) { if (viewing.trial() == null) pass(250) }
        assertNotNull(viewing.trial())
        pass(2_000)
        good(second)
        pass(4_000)
        assertEquals(second.url, viewing.player().url)
        assertEquals(emptyList<Any>(), viewing.opening())
    }

    /** The host of each file sends its first bytes when [PacedPlayer.wakes] says, whoever asks. */
    class Hosts : SimulatedViewing() {
        override fun arrived(source: JSONObject, video: VideoCache.Phone?): Int {
            val url = source.optString("url")
            val since = SystemClock.elapsedRealtime() - (PacedPlayer.wakes[url] ?: return 0)
            return if (since < 0) 0 else ((PacedPlayer.rates[url] ?: 0.0) * since).toInt().coerceIn(1, 2_000)
        }
    }

    /** How the server and the host were with one file on the TCL: its link after [linkMs], or no link for that [error], and its first bytes [bytesMs] later. */
    private class Seen(val linkMs: Long, val bytesMs: Long? = null, val rate: Double = 0.0, val error: String = "no_source")
    /** The files whose links were asked for, in order. */
    private val linked = mutableListOf<File>()

    /** The film arrives at [rate] with [held] ahead, and each file as [seen]; one seen by nobody has no link. */
    private fun replays(rate: Double, held: Long, seen: Map<File, Seen>, until: () -> Boolean = { false }): PickOverTheFilmTest.Searching {
        slow(playing, rate)
        for ((file, how) in seen) slow(file, how.rate)
        // Allow for eight seconds of playback before detection.
        val viewing = watching(held = held + (8_000 * (1 - rate)).toLong(), player = Hosts::class.java)
        val due = mutableListOf<Pair<Long, () -> Unit>>()
        repeat(60_000 / 250) {
            if (viewing.player().url != playing.url || until()) return viewing
            val before = SystemClock.elapsedRealtime()
            pass(250)
            val now = SystemClock.elapsedRealtime()
            val asked = viewing.opening()
            if (asked.isNotEmpty() && linked.isEmpty()) began = before
            viewing.beside -= asked.toSet()
            for ((body, answer) in asked) {
                val file = files.single { it.id == body.getString("expectedFile") }
                val how = seen[file] ?: Seen(300)
                linked += file
                due += now + how.linkMs to {
                    if (how.bytesMs == null) answer(JSONObject().put("error", how.error))
                    else {
                        PacedPlayer.wakes[file.url] = SystemClock.elapsedRealtime() + how.bytesMs
                        answer(source(file))
                    }
                }
            }
            val come = due.filter { it.first <= now }
            due -= come.toSet()
            come.forEach { it.second() }
        }
        return viewing
    }

    private val low = (12..14).map { File(it, 720) }

    /** The first run of devq 304 (#5304): the film stood for 6.3 s. The first link of its quality never came. */
    @Test fun aSilentHostAndALinkThatFailsBelowDoNotStopTheFilm() {
        files = listOf(playing, second, third, fourth) + low
        val viewing = replays(rate = .499, held = 14_978, seen = mapOf(second to Seen(NEVER), third to Seen(100), fourth to Seen(1_000),
            low[0] to Seen(300), low[1] to Seen(2_800, NEVER), low[2] to Seen(2_400, 4_200, 3.5)))
        assertEquals(low[2].url, viewing.player().url)
        assertTrue("It stood for ${PacedPlayer.stood} ms", PacedPlayer.stood < 1_000)
    }

    /** The second run: 7.6 s. The one of its quality and the first one below sent little, and late. */
    @Test fun aHostThatSendsAlmostNothingDoesNotStopTheFilm() {
        files = listOf(playing, second, third, fourth) + low
        val viewing = replays(rate = .425, held = 16_218, seen = mapOf(second to Seen(1_300, 6_900, .5), third to Seen(100), fourth to Seen(1_000),
            low[0] to Seen(1_400, 7_000, .02), low[1] to Seen(3_800), low[2] to Seen(2_700, 8_600, 1.1)))
        assertEquals(low[2].url, viewing.player().url)
        assertTrue("It stood for ${PacedPlayer.stood} ms", PacedPlayer.stood < 1_000)
    }

    /** Its host is as slow to begin as that one's was, and then it arrives well: the film keeps its quality. */
    @Test fun aFileOfItsQualityWhoseHostWakesLateStillWins() {
        files = listOf(playing, second) + low
        val viewing = replays(rate = .425, held = 16_218, seen = mapOf(second to Seen(1_300, 6_900, 1.8), low[0] to Seen(1_400, 1_000, 4.0)))
        assertEquals(second.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    /** The film has little left as the quality below begins, and the host of its first file says nothing: the second one's did. */
    @Test fun aSilentFileGivesWayToOneWhoseHostAnswers() {
        files = listOf(playing) + low
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(low[0] to Seen(1_000, NEVER), low[1] to Seen(1_000, 500, 3.0)))
        assertEquals(low[1].url, viewing.player().url)
        assertTrue("media_stalled" in viewing.reasons())
        // Asked for at its fourth second of silence; with none that answers it would have ten.
        assertTrue("$took", took < 11_000)
    }

    /** Include the entire tick that requested the first link. Startup and slow detection precede the search. */
    private val took get() = SystemClock.elapsedRealtime() - checkNotNull(began)
    private var began: Long? = null

    /** Both links of the quality below are on their way as its turn begins: the one that comes takes it, whichever it is. */
    @Test fun theLinkThatComesFirstBelowHasTheTurnAtOnce() {
        files = listOf(playing, second, low[0], low[1])
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(NEVER), low[0] to Seen(NEVER), low[1] to Seen(17_000, 0, 3.0)))
        assertEquals(low[1].url, viewing.player().url)
        assertTrue("$took", took < 22_000)
    }

    /** Three of a quality have a trial: the last one does not give way to a fourth, which would have none. */
    @Test fun theLastTrialDoesNotGiveWayToAFileThatHasNoTurn() {
        val four = low + File(15, 720)
        files = listOf(playing, second) + four
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(NEVER), four[0] to Seen(9_000, 200, .1), four[1] to Seen(9_000, 200, .1),
            four[2] to Seen(1_000, 32_000, 4.0), four[3] to Seen(1_000, 29_000, .2)))
        assertEquals(four, linked - second)
        assertEquals(four[2].url, viewing.player().url)
    }

    /** Two silent links below have two more asked for beside them: whichever of the four comes has the turn. */
    @Test fun anyOfTheLinksAskedForBelowMayHaveTheTurn() {
        val four = low + File(15, 720)
        files = listOf(playing, second) + four
        slow(playing)
        good(four[3])
        val viewing = watching(held = 18_700)
        fun asked() = viewing.opening().map { it.first.getString("expectedFile") } - second.id
        repeat(60) { if (asked().size < 2) pass(250) }
        // The film lasts while the first two say nothing.
        slow(playing, 1.0)
        repeat(60) { if (asked().size < 4) pass(250) }
        assertEquals(four.map { it.id }, asked())
        slow(playing, .2)
        repeat(60) { if ("down" !in viewing.reasons()) pass(250) }
        assertEquals(playing.url, viewing.player().url)
        val (_, answer) = viewing.opening().last()
        answer(source(four[3]))
        pass(4_000)
        assertEquals(four[3].url, viewing.player().url)
    }

    /** A check that was under way as the account was refused ends well: the server is asked for no link of that file. */
    @Test fun onceTheAccountIsRefusedACheckedTorrentIsNotAskedFor() {
        val shared = File(6, 1080, torrent = true)
        files = listOf(playing, shared, lower)
        slow(playing)
        val viewing = watching(held = 18_700, player = Torrents::class.java) as Torrents
        viewing.checks = true
        viewing.searching = true
        repeat(60) { if (viewing.opening().isEmpty()) pass(250) }
        val (body, answer) = viewing.opening().single()
        assertEquals(lower.id, body.getString("expectedFile"))
        viewing.beside.clear()
        answer(JSONObject().put("error", "invalid_key"))
        pass(250)
        viewing.tells()
        viewing.waiting.toList().forEach(Runnable::run)
        pass(1_000)
        assertEquals(emptyList<Any>(), viewing.opening())
    }

    /** The other host has sent more, but opening time does not count towards two seconds of slow reading. */
    @Test fun aLateOpeningGetsItsFullReadingWindowEvenWithLittleFilmLeft() {
        files = listOf(playing, second, low[0], low[1])
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(NEVER),
            low[0] to Seen(17_000, 1_500, .3), low[1] to Seen(17_500, 0, 3.0))) { low[1].url in PacedPlayer.wakes }
        pass(2_000)
        val reading = SystemClock.elapsedRealtime() - PacedPlayer.wakes.getValue(low[0].url)
        assertTrue("reading $reading ms", reading in 500L until SLOW_BEHIND_MS)
        assertTrue(viewing.film().held < FILM_LITTLE_MS)
        good(low[0])
        pass(6_000)
        assertEquals(low[0].url, viewing.player().url)
    }

    /** Both links below are on their way as its turn begins. The first that comes proves slow, and the other one's bytes are here. */
    @Test fun theOtherLinkGoesOnWhileTheFirstOneHasItsTrial() {
        files = listOf(playing, second, low[0], low[1])
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(NEVER), low[0] to Seen(17_000, 0, .3), low[1] to Seen(17_500, 0, 3.0)))
        assertEquals(low[1].url, viewing.player().url)
        assertEquals("Each is asked for once", listOf(second, low[0], low[1]), linked)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        assertTrue("$took", took < 24_000)
    }

    /** As above, and the account is refused for the second one: the first one was asked for before. */
    @Test fun anAccountRefusedInTheTurnOfTheQualityLeavesTheOtherLinkOnItsWay() {
        val five = low + File(15, 720) + File(16, 720)
        files = listOf(playing, second) + five
        val viewing = replays(rate = .5, held = 14_000, seen = five.associateWith { Seen(NEVER) } + mapOf(second to Seen(NEVER),
            low[0] to Seen(17_500, 0, 3.0), low[1] to Seen(17_000, error = "invalid_key")))
        assertEquals(low[0].url, viewing.player().url)
        assertEquals("Two more had been asked for in the silence, and no fifth", listOf(second) + five.take(4), linked)
    }

    /** The only other one of its quality is being checked: the link below still waits for its turn. */
    @Test fun aFileAskedForBelowBesideACheckedTorrentOpensNoTorrent() {
        files = listOf(playing, File(6, 1080, torrent = true), lower)
        slow(playing)
        val viewing = watching(held = 18_700, player = Torrents::class.java) as Torrents
        viewing.checks = true
        viewing.searching = true
        repeat(60) { if (viewing.opening().isEmpty()) pass(250) }
        viewing.opening().single { it.first.getString("expectedFile") == lower.id }.second(peers(lower))
        pass(500)
        assertTrue("It says why", "only_peers" in viewing.reasons())
    }

    /** The engine does not start: its torrent had its turn, and the quality below has the next. */
    @Test fun aTorrentWhoseEngineFailsIsTriedOnce() {
        files = listOf(playing, File(6, 1080, torrent = true), lower)
        slow(playing)
        good(lower)
        val viewing = watching(held = 18_700, player = Torrents::class.java) as Torrents
        viewing.fake.failStart = true
        viewing.checks = true
        repeat(80) { if (viewing.player().url == playing.url) viewing.goesOn(500) }
        assertEquals(lower.url, viewing.player().url)
    }

    /** The first link below is on trial as the other one fails: another is asked for in its place. */
    @Test fun aLinkThatFailsDuringATrialLeavesItsPlace() {
        files = listOf(playing, second) + low
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(NEVER), low[0] to Seen(7_500, 0, .3),
            low[1] to Seen(17_500), low[2] to Seen(500, 0, 3.0)))
        assertEquals(low[2].url, viewing.player().url)
        assertEquals("Each is asked for once", listOf(second) + low, linked)
    }

    /** One of its own quality has the turn as the account is refused: the one below still waits for its own. */
    @Test fun anAccountRefusedGivesNoTurnToTheOthers() {
        files = listOf(playing, second, low[0], low[1])
        slow(playing)
        val viewing = watching(held = 18_700, player = Torrents::class.java) as Torrents
        viewing.checks = true
        repeat(60) { if (viewing.opening().size < 3) pass(250) }
        fun answer(file: File, said: JSONObject) = viewing.opening().single { it.first.getString("expectedFile") == file.id }.second(said)
        answer(low[0], JSONObject().put("error", "invalid_key"))
        pass(250)
        answer(low[1], peers(low[1]))
        pass(500)
        assertFalse(viewing.createdFor(low[1]))
        assertTrue("It says why", "only_peers" in viewing.reasons())
    }

    @Test fun onceTheAccountIsRefusedNoOtherLinkIsAskedForAndTheOneOnItsWayStillWins() {
        files = listOf(playing, second, third) + low
        val refused = Seen(1_000, error = "invalid_key")
        val viewing = replays(rate = .5, held = 14_000, seen = mapOf(second to Seen(13_000, 0, 4.0), low[0] to refused, low[1] to refused))
        assertEquals(listOf(second, low[0], low[1]), linked)
        assertEquals(second.url, viewing.player().url)
    }

    /** On the TCL the scenes of the film weigh more as the quality below opens, and it seems to lose the network to it: held back
     * with nothing proved, that file waited until the film stopped (#5886). */
    @Test fun aFileThatArrivesWellIsNotHeldBackBeforeItsVerdict() {
        files = listOf(playing, second, low[0], low[1])
        val seen = mapOf(second to Seen(2_600, 5_000, .6), low[0] to Seen(3_000, 1_500, 1.6), low[1] to Seen(3_400, 1_500, 1.6))
        val viewing = replays(rate = .55, held = 11_500, seen = seen) {
            if ((PacedPlayer.players.firstOrNull()?.held ?: 9_999.0) < 7_000) slow(playing, .3)
            false
        }
        assertEquals(low[0].url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    /** One of its quality that is behind and held back does not keep the quality below waiting until the film stops (#5886). */
    @Test fun aSlowFileHeldBackGivesWayToTheQualityBelow() {
        files = listOf(playing, second, low[0], low[1])
        val seen = mapOf(second to Seen(2_600, 1_000, .3), low[0] to Seen(3_000, 500, 3.0), low[1] to Seen(3_400, 500, 3.0))
        val viewing = replays(rate = .6, held = 9_000, seen = seen) {
            if ((PacedPlayer.players.firstOrNull()?.held ?: 9_999.0) < 7_000) slow(playing, .3)
            false
        }
        assertEquals(low[0].url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
    }

    /** A host that sends the start of a file for real, [pace] bytes a second, and leaves the rest of what it is asked for on its way.
     * A file of another host is on its way all along, as the film's own may be while its address is looked up (#6017). */
    private fun host(pace: Long = 256 * 1024L, run: (String) -> Unit) = okhttp3.mockwebserver.MockWebServer().use { host ->
        val size = 5 * 1024 * 1024
        host.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
            override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest): okhttp3.mockwebserver.MockResponse {
                val from = request.getHeader("Range")!!.removePrefix("bytes=").substringBefore('-').toInt()
                return okhttp3.mockwebserver.MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes $from-${size - 1}/$size")
                    .setBody(okio.Buffer().write(ByteArray(size - from))).throttleBody(pace, 1, java.util.concurrent.TimeUnit.SECONDS)
            }
        }
        asked = host.url("/")
        java.net.ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress()).use { silent ->
            // The same dispatcher, and it outlasts the slowest test.
            val patient = LinkSource.client.newBuilder().readTimeout(Duration.ZERO).build()
            val other = patient.newCall(okhttp3.Request.Builder().url("http://127.0.0.1:${silent.localPort}/").build())
            other.enqueue(object : okhttp3.Callback {
                override fun onFailure(call: okhttp3.Call, e: java.io.IOException) = Unit
                override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) = response.close()
            })
            try {
                run(asked.toString())
            } finally {
                other.cancel()
            }
        }
    }
    /** What the network does has the real clock. */
    private fun until(what: String, done: () -> Boolean) {
        val limit = System.currentTimeMillis() + 5_000
        while (!done() && System.currentTimeMillis() < limit) Thread.sleep(20)
        assertTrue(what, done())
    }
    private fun PickOverTheFilmTest.Searching.search() = ReflectionHelpers.getField<Any>(ReflectionHelpers.getField(this, "picking"), "slow")
    private fun opening(search: Any, file: File): OpeningBytes {
        val way = ReflectionHelpers.getField<Map<String, Any>>(search, "ways").getValue(file.id)
        return ReflectionHelpers.callInstanceMethod<VideoCache.Phone>(way, "getVideo").opening!!
    }
    private fun PickOverTheFilmTest.Searching.gives(file: File, url: String) {
        val (_, answer) = opening().single { it.first.getString("expectedFile") == file.id }
        answer(source(file).put("url", url + file.n))
    }
    private lateinit var asked: okhttp3.HttpUrl
    /** What is on its way from [host]. The client is the whole process's: it has the calls of other files and other tests, too. */
    private val calls get() = LinkSource.client.dispatcher.runningCalls().count { it.request().url.port == asked.port }
    /** The search began, and the links of [low] are asked for. */
    private fun searching(tv: Boolean = true): PickOverTheFilmTest.Searching {
        files = listOf(playing, second, low[0], low[1])
        slow(playing)
        val viewing = watching(tv, held = 18_700)
        repeat(60) { if (viewing.opening().size < 3) pass(250) }
        return viewing
    }

    @Test fun theFirstBytesOfAFileAskedForEarlyWaitForTheFilm() = host { url ->
        val viewing = searching()
        slow(playing, .2)
        viewing.film().held = 4_900.0
        pass(4_000)
        assertTrue(ReflectionHelpers.getField<FilmFirst>(viewing.search(), "first").waits)
        viewing.gives(low[0], url)
        val opening = opening(viewing.search(), low[0])
        until("It is asked for") { calls >= 2 }
        Thread.sleep(500)
        assertEquals("The film reads first", 0, opening.came)
        slow(playing, 1.0)
        viewing.film().held = 9_000.0
        pass(1_000)
        until("It goes on") { opening.came > 0 }
        viewing.player().playWhenReady = false
        pass(1_000)
        until("Nothing is left on its way") { calls == 0 }
        assertEquals("Nor in memory", 0, opening.came)
    }

    /** Its player is still being made as she pauses: nobody has the file yet, and its bytes are on their way. */
    @Test fun aFileLetGoBeforeItIsHandedOverReadsNoMore() = host { url ->
        val viewing = searching()
        viewing.searching = true
        viewing.gives(low[0], url)
        until("It is asked for") { calls >= 2 }
        viewing.player().playWhenReady = false
        pass(1_000)
        until("Nothing is left on its way") { calls == 0 }
        viewing.tells()
        viewing.waiting.toList().forEach(Runnable::run)
        pass(250)
        assertEquals(playing.url, viewing.player().url)
    }

    /** The second link below won while the first one's was on its way, and the film reads first: she pauses. */
    @Test fun aFileLetGoDuringItsTrialReadsNoMore() = host { url ->
        val viewing = searching()
        slow(playing, .2)
        viewing.film().held = 4_900.0
        pass(4_000)
        assertTrue(ReflectionHelpers.getField<FilmFirst>(viewing.search(), "first").waits)
        viewing.gives(low[1], url)
        val opening = opening(viewing.search(), low[1])
        repeat(20) { if (viewing.trial() == null) pass(250) }
        assertNotNull("It has its trial", viewing.trial())
        until("Its turn came: its start is read") { opening.came > 0 }
        viewing.player().playWhenReady = false
        pass(1_000)
        until("Nothing is left on its way") { calls == 0 }
        assertEquals("Nor in memory", 0, opening.came)
    }

    /** It got ready with one decoder, and its player breaks before its picture: the film comes back. */
    @Test fun aFileThatBreaksAsItTakesOverReadsNoMore() = host { url ->
        val viewing = searching(tv = false)
        PacedPlayer.rates[url + low[1].n] = 4.0
        viewing.gives(low[1], url)
        val opening = opening(viewing.search(), low[1])
        repeat(200) { if (viewing.player().url == playing.url) pass(250) }
        assertEquals(url + low[1].n, viewing.player().url)
        assertTrue("It takes over", ReflectionHelpers.callInstanceMethod(ReflectionHelpers.getField(viewing, "picking"), "getTaking"))
        until("It is on its way") { calls > 0 }
        good(playing)
        viewing.film().breaks()
        shadowOf(Looper.getMainLooper()).idle()
        pass(3_000)
        assertEquals(playing.url, viewing.player().url)
        until("Nothing is left on its way") { calls == 0 }
        assertEquals("Nor in memory", 0, opening.came)
    }

    /** The same, and she leaves while the film still opens again. */
    @Test fun leavingAsTheFilmComesBackReadsNoMore() = host { url ->
        val viewing = searching(tv = false)
        PacedPlayer.rates[url + low[1].n] = 4.0
        viewing.gives(low[1], url)
        val opening = opening(viewing.search(), low[1])
        repeat(200) { if (viewing.player().url == playing.url) pass(250) }
        until("It is on its way") { calls > 0 }
        slow(playing, .0)
        viewing.film().breaks()
        shadowOf(Looper.getMainLooper()).idle()
        assertNotNull("The film is on its way back", ReflectionHelpers.getField(ReflectionHelpers.getField(viewing, "picking"), "back"))
        viewing.finish()
        until("Nothing is left on its way") { calls == 0 }
        assertEquals("Nor in memory", 0, opening.came)
    }

    /** The film's own first bytes are still on their way as she leaves (#6017). */
    @Test fun leavingTheFilmReadsNoMoreOfIt() = host(pace = 1024) { url ->
        for (tv in listOf(true, false)) {
            val viewing = watching(tv, open = { answer(source(playing).put("url", url + playing.n)) })
            assertEquals(url + playing.n, viewing.player().url)
            until("It is on its way") { calls > 0 }
            screens.close(viewing)
            until("Nothing is left on its way, tv=$tv") { calls == 0 }
        }
    }

    /** The race the film won, which asked for [asked] and has [others] beside it, the first [pending] of them on their way. */
    private fun PickOverTheFilmTest.Searching.wonRace(asked: MutableList<String>, others: List<File>, pending: Int = 0): SourceRace<*, *> {
        val ready = mutableListOf<(Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit>()
        val race = SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>((listOf(playing) + others).map(::source), { file, stop, done ->
            val id = file.getString("fileId")
            asked += id
            stop.onCancel { asked -= id }
            ready += done
        }, { _, _ -> true }, ReflectionHelpers.getField(this, "raceTimers"), finished = {}, preparedAtOnce = 1 + pending, keepsOthers = true)
        race.start()
        ready[0](Result.success(source(playing) to null))
        ReflectionHelpers.setField(this, "race", race)
        return race
    }

    /** Stops that repeat hurry the race the film won, which asks for the next ones: not beside a search that asks for them (#5304). */
    @Test fun stopsDuringTheSearchAskForNothingInTheRaceTheFilmWon() {
        files = listOf(playing, second, third)
        slow(playing, .3)
        val viewing = watching(held = 12_000)
        val asked = mutableListOf<String>()
        viewing.wonRace(asked, listOf(third, second))
        repeat(60) { if (viewing.opening().isEmpty()) pass(250) }
        slow(playing, .5)
        repeat(120) { if (PacedPlayer.stood < 9_000) pass(250) }
        assertNotNull("The search goes on", ReflectionHelpers.getField(viewing, "picking"))
        assertEquals("It alone asks", listOf(playing.id), asked)
        // No link comes: the film stays on its file, and what follows a stop goes on.
        repeat(20) {
            viewing.opening().also { viewing.beside -= it.toSet() }.forEach { it.second(JSONObject().put("error", "no_source")) }
            pass(250)
        }
        assertNull("It is over", ReflectionHelpers.getField<Any?>(viewing, "picking"))
        assertEquals(playing.url, viewing.player().url)
        repeat(120) { if (asked.size == 1) pass(250) }
        assertTrue("The stop is looked after", asked.size > 1)
    }

    /** The film and the file on trial are of the dub she hears: a stop closes no file the search has. */
    @Test fun aStopDuringATrialKeepsTheFileOfTheRaceThatIsOnTrial() {
        files = listOf(playing, second)
        slow(playing, .6)
        slow(second, .0)
        val viewing = watching(held = 12_000)
        openedPlayback!!.originalAudio = listOf("en")
        val ready = mutableListOf<(Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit>()
        val stops = mutableListOf<RaceCancel>()
        val race = SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>(listOf(playing, second).map(::source), { _, stop, done ->
            stops += stop
            ready += done
        }, { _, _ -> true }, ReflectionHelpers.getField(viewing, "raceTimers"), finished = {}, preparedAtOnce = 2, keepsOthers = true)
        race.start()
        ready.toList().zip(files).forEach { (tell, file) -> tell(Result.success(source(file) to null)) }
        ReflectionHelpers.setField(viewing, "race", race)
        repeat(100) { if (viewing.trial() == null) pass(250) }
        assertNotNull("It has its trial", viewing.trial())
        viewing.film().held = 0.0
        slow(playing, .0)
        pass(1_000)
        assertNotNull("It goes on", viewing.trial())
        assertFalse("Nobody closed it", stops[1].cancelled)
    }

    /** The film stopped before it was found slow: what the race was asking for is the search's from there on. */
    @Test fun theSearchTakesOverFromARaceThatWasHurried() {
        files = listOf(playing, second, third)
        slow(playing, .5)
        val viewing = watching(held = 12_000)
        val asked = mutableListOf<String>()
        val race = viewing.wonRace(asked, listOf(second, third), pending = 1)
        race.hurry()
        assertEquals(setOf(playing.id, second.id, third.id), asked.toSet())
        repeat(60) { if (viewing.opening().isEmpty()) pass(250) }
        assertEquals(listOf(second.id), viewing.opening().map { it.first.getString("expectedFile") })
        assertEquals("Only the search asks", listOf(playing.id), asked)
    }

    /** What is left in memory of a search whose second file won, once that one plays: the search itself, and its file. */
    private fun PickOverTheFilmTest.Searching.won(url: String): Pair<java.lang.ref.WeakReference<Any>, OpeningBytes> {
        PacedPlayer.rates[url + low[1].n] = 4.0
        gives(low[0], url)
        gives(low[1], url)
        val search = search()
        val lost = opening(search, low[0])
        val won = opening(search, low[1])
        until("Both came") { lost.came > 0 && won.came > 0 }
        repeat(200) { if (player().url == playing.url) pass(250) }
        pass(2_000)
        assertEquals(url + low[1].n, player().url)
        assertEquals("The other one's start is let go", 0, lost.came)
        return java.lang.ref.WeakReference(search) to won
    }

    @Test fun theFileThatWonHoldsNothingOfTheOthers() = host { url ->
        val viewing = searching()
        val (search, won) = viewing.won(url)
        viewing.beside.clear()
        until("The search is gone") { System.gc(); search.get() == null }
        assertTrue("What plays keeps its start", won.came > 0)
    }

    /** What is asked for below is no more than two that may answer, and five in all. */
    @Test fun theLinksOfTheQualityBelowHaveALimit() {
        val many = (12..14).map { File(it, 720) } + (15..19).map { File(it, 720) }
        files = listOf(playing, second) + many
        slow(playing)
        val viewing = watching(held = 18_700)
        fun asked() = viewing.opening().map { it.first.getString("expectedFile") }.filter { id -> many.any { it.id == id } }
        repeat(60) { if (asked().isEmpty()) pass(250) }
        assertEquals(many.take(2).map { it.id }, asked())
        pass(4_000)
        assertEquals("While they may still come", 2, asked().size)
        repeat(3) {
            val (_, answer) = viewing.opening().last { it.first.getString("expectedFile") != second.id }
            answer(JSONObject().put("error", "no_source"))
            pass(500)
        }
        assertEquals(many.take(5).map { it.id }, asked())
        val (_, answer) = viewing.opening().last()
        answer(JSONObject().put("error", "no_source"))
        pass(1_000)
        assertEquals("No sixth", 5, asked().size)
    }

    private companion object {
        const val NEVER = 1_000_000L
    }
}

open class SimulatedViewing : PickOverTheFilmTest.Searching() {
    internal val window = SimulatedWindow()
    var pending: String? = null
    internal override fun renderedChange(ready: FileTrial.Ready) = pending?.also { pending = null } ?: window.check(false)
}
