package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter

/** A film with something she picked by hand, and hosts and a network as slow as each test wants them (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
abstract class PickScenes {
    @get:Rule val screens = Screens()
    @get:Rule val decoders = Decoders()

    protected class File(val n: Int, val height: Int, val audio: String = "de") {
        val id = "$n".repeat(64).take(64)
        val url = "https://fixture.test/$n"
    }

    protected var title = "tt9050701"
    protected val first = File(1, 1080)
    protected val hers = File(2, 1080)
    protected val low = File(3, 720)
    protected val lowToo = File(4, 720)
    protected val least = File(5, 480)
    protected val best = File(6, 2160)
    protected var files = listOf(first, hers, low)

    /** What its host makes of a file, and the seconds of film that a second brings of it. */
    protected val rates = mutableMapOf<File, Double>()
    protected val links = mutableMapOf<File, Long>()
    /** The server has no link for these. */
    protected val refused = mutableSetOf<File>()
    /** The address of these answers that they are gone. */
    protected val gone = mutableSetOf<File>()

    /** The original languages that the server says; none when nobody knows them. */
    protected var originals = listOf("de")

    private val network get() = RuntimeEnvironment.getApplication().getSystemService(ConnectivityManager::class.java)
    protected fun transport(type: Int) {
        val now = ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(type) }
        val active = checkNotNull(network.activeNetwork)
        shadowOf(network).setNetworkCapabilities(active, now)
        shadowOf(network).networkCallbacks.toList().forEach { it.onCapabilitiesChanged(active, now) }
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Before fun reset() {
        PacedPlayer.reset()
        ReflectionHelpers.setField(SecondPicture, "refusals", 0)
        ReflectionHelpers.setField(SecondPicture, "refusedUntil", 0L)
        silenceUs = 7_200_000_000
        transport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    protected fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id).put("linkId", "RD${file.n}")
        .put("originalAudio", JSONArray(originals)).put("audio", JSONArray().put(file.audio)).put("sources", JSONArray(files.map { it.n }))
        .put("sourceDetails", JSONArray(files.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        }))

    private fun JSONObject.ids(name: String) = optJSONArray(name)?.let { list -> List(list.length(), list::optString) }.orEmpty().toSet()

    /** The file the server would give for [body]. */
    protected fun chosen(body: JSONObject): File? {
        val out = body.ids("failedFiles") + body.ids("blocked")
        val from = body.optInt("from")
        if (body.optBoolean("manual")) return files.find { it.n == from + 1 && it.id !in out && it !in refused }
        val most = body.optInt("maxResolution", 2160)
        val asked = body.optInt("resolution").takeIf { body.optBoolean("pickedQuality") }
        val voice = body.optString("requestedAudio")
        val left = files.filter { it.id !in out && it !in refused && it.height <= most && (asked == null || it.height == asked) &&
            (voice.isEmpty() || it.audio == voice) }
        left.find { it.id == body.optString("preferredFile") }?.let { return it }
        return left.maxByOrNull { (if (it.height == body.optInt("exactQuality")) 10_000 else 0) + it.height - it.n }
    }

    private fun ViewingActivity.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    protected fun ViewingActivity.player() = screen().allViews.filterIsInstance<PlayerView>().lastOrNull { it.player != null }?.player

    protected inner class Play(val viewing: SlowFileOverTheFilmTest.Compared) {
        var now = 0L
        var paused = false
        /** The first play starts below what she picks next. */
        var start = files.firstOrNull { it.height < hers.height } ?: files.first()
        private var heard = 0
        private val due = mutableListOf<Pair<Long, () -> Unit>>()
        /** Every file that had the screen, in order. */
        val shown = mutableListOf<File>()
        /** When each of them came. */
        val at = mutableListOf<Long>()
        var wanted = 0L
        private val moved = PacedPlayer.moving
        val lost get() = wanted - (PacedPlayer.moving - moved)
        val film: File? get() = viewing.player()?.url?.let { url -> files.find { it.url == url } }
        val stands get() = viewing.player()?.playbackState == Player.STATE_BUFFERING
        val searches get() = ReflectionHelpers.getField<Any?>(viewing, "picking") != null
        var before = emptyMap<File, Int>()
        fun opened(file: File) = PacedPlayer.players.count { it.opened == file.url } - (before[file] ?: 0)
        val openings get() = PacedPlayer.players.count { it.opened != null }

        fun pick(file: File) = ReflectionHelpers.callInstanceMethod<Unit>(ViewingActivity::class.java, viewing, "pickSource",
            ClassParameter.from(Int::class.javaPrimitiveType, file.n))
        fun pick(height: Int) = ReflectionHelpers.callInstanceMethod<Unit>(ViewingActivity::class.java, viewing, "pickQuality",
            ClassParameter.from(Int::class.javaObjectType, height), ClassParameter.from(String::class.java, null))
        fun pause(value: Boolean) {
            paused = value
            viewing.player()?.playWhenReady = !value
        }
        fun jump(by: Long) {
            val player = viewing.player() ?: return
            PacedPlayer.of(player).jump((player.currentPosition + by).coerceAtLeast(1_000))
        }

        private fun answers() {
            while (heard < viewing.asked.size) {
                val body = viewing.asked[heard++]
                val answer = viewing.answer
                val file = if (heard == 1) start else chosen(body)
                due += now + (file?.let(links::get) ?: 0) to { answer(file?.let(::source) ?: JSONObject().put("error", "no_source")) }
            }
            val asked = viewing.beside.filter { it.first.has("expectedFile") }
            viewing.beside -= asked.toSet()
            for ((body, answer) in asked) files.single { it.id == body.getString("expectedFile") }.let { file ->
                due += now + (links[file] ?: 0) to { answer(if (file in refused) JSONObject().put("error", "file_gone") else source(file)) }
            }
            val here = due.filter { it.first <= now }
            due -= here.toSet()
            here.forEach { it.second() }
        }

        fun goesOn(ms: Long, each: () -> Unit = {}) = repeat((ms / 500).toInt()) {
            now += 500
            each()
            answers()
            val began = SystemClock.elapsedRealtime()
            repeat(2) {
                shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
                for (player in PacedPlayer.players.toList()) {
                    // The film keeps two minutes ahead at most, in memory and on the disk.
                    player.full = player.held >= 120_000
                    val file = files.find { it.url == player.opened }
                    if (file in gone && !player.gone && player.state != Player.STATE_IDLE) player.answers(404)
                    player.pass()
                }
                shadowOf(Looper.getMainLooper()).idle()
            }
            if (!paused) wanted += SystemClock.elapsedRealtime() - began
            film?.let {
                if (shown.lastOrNull() != it) {
                    shown += it
                    at += now
                }
            }
        }

        fun until(ms: Long, what: () -> Boolean) {
            val end = now + ms
            while (now < end && !what()) goesOn(500)
            assertTrue("It never came: $this", what())
        }
        private val said get() = viewing.trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
            .filter { it.optString("step") == "slow" }.joinToString { it.optString("reason") }
        override fun toString() = "${shown.zip(at) { file, ms -> "${file.n} at $ms" }}, now $now, $said"
        fun keptFile() = viewing.store.lastFile("bruno", title)
        fun keptQuality() = viewing.store.qualities.of("home", "bruno", title)
    }

    protected fun rate(file: File, rate: Double?) {
        if (rate == null) PacedPlayer.rates -= file.url else PacedPlayer.rates[file.url] = rate
    }

    protected fun plays(two: Boolean, tv: Boolean = true, scene: String? = "aligned", episode: String = "", audio: String = "de",
                        /** More of the Perfil de reprodução. */
                        profile: String = ""): Play {
        if (two) {
            decoders.have(true, 3840, 2160, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(SlowFileOverTheFilmTest.Compared::class.java, Intent().putExtra("viewing", """{"film":"$title",$episode
            "household":"home","attendees":["bruno"],"playbackProfile":{$profile"preferredAudioLanguage":"$audio","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.scene = scene
        return Play(viewing)
    }

    protected enum class Pick { FILE, QUALITY, BOTH }

    /** She picked, and what she picked plays. */
    protected fun picked(two: Boolean, pick: Pick, tv: Boolean = true, scene: String? = "aligned"): Play {
        files.forEach { rate(it, 4.0) }
        val play = plays(two, tv, scene)
        val before = files.first { it.height < hers.height }
        play.until(20_000) { play.film != null && !play.stands }
        // From the quality below, so that her pick is a change.
        if (pick != Pick.FILE) {
            if (play.film?.height == hers.height) { play.pick(before.height); play.until(20_000) { play.film?.height == before.height && !play.searches && !play.stands } }
            play.pick(hers.height)
            play.until(20_000) { play.film?.height == hers.height && !play.searches && !play.stands }
        }
        if (pick != Pick.QUALITY) {
            if (play.film == hers) { play.pick(before); play.until(20_000) { play.film == before && !play.searches && !play.stands } }
            play.pick(hers)
            play.until(20_000) { play.film == hers && !play.searches && !play.stands }
        }
        play.goesOn(5_000)
        play.shown.clear()
        play.at.clear()
        play.before = files.associateWith(play::opened)
        return play
    }

    protected fun fallen(pick: Pick): Play {
        reset()
        // Nothing is left of what another one picked.
        title = "tt90507${10 + pick.ordinal}"
        files = listOf(hers, low, least)
        val play = picked(two = true, pick)
        rate(hers, .5)
        play.until(150_000) { play.film == low && !play.searches }
        return play
    }
}
