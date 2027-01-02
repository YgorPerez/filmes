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
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter

/** What she picked by hand stays until the film stops, and the film goes back to it once that is safe (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class PickRecoveryTest {
    @get:Rule val screens = Screens()
    @get:Rule val decoders = Decoders()

    private class File(val n: Int, val height: Int, val audio: String = "de") {
        val id = "$n".repeat(64).take(64)
        val url = "https://fixture.test/$n"
    }

    private var title = "tt9050701"
    private val first = File(1, 1080)
    private val hers = File(2, 1080)
    private val low = File(3, 720)
    private val lowToo = File(4, 720)
    private val least = File(5, 480)
    private val best = File(6, 2160)
    private var files = listOf(first, hers, low)

    /** What its host makes of a file, and the seconds of film that a second brings of it. */
    private val rates = mutableMapOf<File, Double>()
    private val links = mutableMapOf<File, Long>()
    /** The server has no link for these. */
    private val refused = mutableSetOf<File>()
    /** The address of these answers that they are gone. */
    private val gone = mutableSetOf<File>()

    private val network get() = RuntimeEnvironment.getApplication().getSystemService(ConnectivityManager::class.java)
    private fun transport(type: Int) {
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

    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id).put("linkId", "RD${file.n}")
        .put("originalAudio", JSONArray().put("de")).put("audio", JSONArray().put(file.audio)).put("sources", JSONArray(files.map { it.n }))
        .put("sourceDetails", JSONArray(files.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
        }))

    private fun JSONObject.ids(name: String) = optJSONArray(name)?.let { list -> List(list.length(), list::optString) }.orEmpty().toSet()

    /** The file the server would give for [body]. */
    private fun chosen(body: JSONObject): File? {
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
    private fun ViewingActivity.player() = screen().allViews.filterIsInstance<PlayerView>().lastOrNull { it.player != null }?.player

    private inner class Play(val viewing: SlowFileOverTheFilmTest.Compared) {
        var now = 0L
        var paused = false
        /** The first play starts below what she picks next. */
        var start = files.first { it.height < hers.height }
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

    private fun rate(file: File, rate: Double?) {
        if (rate == null) PacedPlayer.rates -= file.url else PacedPlayer.rates[file.url] = rate
    }

    private fun plays(two: Boolean, tv: Boolean = true, scene: String? = "aligned", episode: String = ""): Play {
        if (two) {
            decoders.have(true, 3840, 2160, "video/avc" to android.media.MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            PacedPlayer.pictured = true
        }
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(SlowFileOverTheFilmTest.Compared::class.java, Intent().putExtra("viewing", """{"film":"$title",$episode
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.scene = scene
        return Play(viewing)
    }

    private enum class Pick { FILE, QUALITY, BOTH }

    /** She picked, and what she picked plays. */
    private fun picked(two: Boolean, pick: Pick, tv: Boolean = true, scene: String? = "aligned"): Play {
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

    /** One that is ready and proven waits: her file goes on until it stops, and the film goes back to it. */
    private fun fallsAndReturns(two: Boolean, pick: Pick, tv: Boolean) {
        files = listOf(best, hers, low)
        val play = picked(two, pick, tv)
        rate(hers, .5)
        var stopped: Long? = null
        play.until(150_000) { if (stopped == null && play.stands && play.film == hers) stopped = play.now; play.film == low }
        assertNotNull("It stopped first", stopped)
        assertTrue("${play.now - stopped!!}", play.now - stopped!! <= 6_000)
        assertEquals(if (pick == Pick.QUALITY) null else hers.id, play.keptFile()?.takeIf { it.byHand }?.file)
        if (pick != Pick.FILE) assertEquals(1080, play.keptQuality())
        rate(hers, 4.0)
        play.goesOn(180_000)
        assertEquals("$play", if (two) listOf(hers, low, hers).map { it.n } else listOf(hers, low).map { it.n }, play.shown.map { it.n })
        assertEquals("The best one never opens", 0, play.opened(best))
        assertEquals(if (pick == Pick.QUALITY) null else hers.id, play.keptFile()?.takeIf { it.byHand }?.file)
        assertEquals(1, PacedPlayer.concurrent)
    }
    @Test fun aTvWithTwoDecodersGoesBackToHerFile() = fallsAndReturns(two = true, Pick.FILE, tv = true)
    @Test fun aTvWithTwoDecodersGoesBackToHerQuality() = fallsAndReturns(two = true, Pick.QUALITY, tv = true)
    @Test fun aTvWithTwoDecodersGoesBackToHerFileAndQuality() = fallsAndReturns(two = true, Pick.BOTH, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromHerFile() = fallsAndReturns(two = false, Pick.FILE, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromHerQuality() = fallsAndReturns(two = false, Pick.QUALITY, tv = true)
    @Test fun aTvWithOneDecoderStaysWhereItFellFromBoth() = fallsAndReturns(two = false, Pick.BOTH, tv = true)
    @Test fun aPhoneGoesBackToHerFile() = fallsAndReturns(two = true, Pick.FILE, tv = false)
    @Test fun aPhoneGoesBackToHerQuality() = fallsAndReturns(two = true, Pick.QUALITY, tv = false)
    @Test fun aPhoneGoesBackToHerFileAndQuality() = fallsAndReturns(two = true, Pick.BOTH, tv = false)

    /** Another copy of the same quality is no return to her file. */
    @Test fun itGoesBackToHerFileAndNotToOneLikeIt() {
        files = listOf(first, hers, low)
        val play = picked(two = true, Pick.FILE)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film == low }
        rate(first, 4.0)
        play.goesOn(120_000)
        assertEquals("Only hers is tried", low, play.film)
        rate(hers, 4.0)
        play.until(700_000) { play.film == hers }
    }

    @Test fun herFileRefusedForGoodLeavesHerQuality() {
        files = listOf(first, hers, low)
        val play = picked(two = true, Pick.BOTH)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film == low }
        rate(first, 4.0)
        gone += hers
        play.goesOn(240_000)
        assertEquals("$play", first.n, play.film?.n)
        assertTrue("${play.opened(hers)}", play.opened(hers) <= 3)
    }

    @Test fun aNewPickWinsOverTheReturn() {
        files = listOf(first, hers, low, lowToo)
        val play = picked(two = true, Pick.BOTH)
        rate(hers, .5)
        rate(first, .5)
        play.until(150_000) { play.film?.height == 720 }
        val other = if (play.film == low) lowToo else low
        play.pick(other)
        play.until(20_000) { play.film == other && !play.searches }
        rate(hers, 4.0)
        play.goesOn(180_000)
        assertEquals(other, play.film)
        assertEquals(other.id, play.keptFile()?.file)
    }

    private fun fallen(pick: Pick): Play {
        reset()
        // Nothing is left of what another one picked.
        title = "tt90507${10 + pick.ordinal}"
        files = listOf(hers, low, least)
        val play = picked(two = true, pick)
        rate(hers, .5)
        play.until(150_000) { play.film == low && !play.searches }
        return play
    }

    /** It only stood in for hers: her tap makes it the file she wants. */
    @Test fun aTapOnTheFileThatStandsInForHersKeepsIt() {
        for (pick in Pick.entries) {
            val play = fallen(pick)
            play.pick(low)
            rate(hers, 4.0)
            play.goesOn(180_000)
            assertEquals("$pick", low, play.film)
            assertEquals("$pick", low.id, play.keptFile()?.takeIf { it.byHand }?.file)
            screens.closeAll()
        }
    }

    @Test fun theQualityItFellToMayBecomeHers() {
        for (pick in Pick.entries) {
            val play = fallen(pick)
            play.pick(720)
            rate(hers, 4.0)
            play.goesOn(180_000)
            assertEquals("$pick", low, play.film)
            assertEquals("$pick", 720, play.keptQuality())
            assertNotEquals("$pick", hers.id, play.keptFile()?.file)
            screens.closeAll()
        }
    }

    /** What plays for hers is never kept as her pick: the title opens again in her file, and the next episode in her quality. */
    @Test fun theTitleOpensAgainInWhatShePicked() {
        for (pick in Pick.entries) {
            fallen(pick)
            screens.closeAll()
            val body = plays(two = true).viewing.asked.first()
            assertEquals("$pick", if (pick == Pick.QUALITY) "" else hers.id, body.optString("preferredFile").takeIf { body.optBoolean("handPicked") }.orEmpty())
            assertEquals("$pick", if (pick == Pick.FILE) 0 else 1080, body.optInt("exactQuality"))
            screens.closeAll()
            val next = plays(two = true, episode = """"episode":{"episode":"${title}02","season":1,"number":2,"code":"T1E2","title":"Winter"},""").viewing.asked.first()
            assertEquals("$pick", if (pick == Pick.FILE) 0 else 1080, next.optInt("exactQuality"))
            screens.closeAll()
        }
    }

    /** While a pause lasts nothing opens, and a jump opens nothing twice: the film still goes back to hers after them. */
    @Test fun aPauseAndAJumpLeaveTheReturnForLater() {
        val play = fallen(Pick.BOTH)
        rate(hers, 4.0)
        play.pause(true)
        play.goesOn(2_000)
        val before = play.openings
        play.goesOn(120_000)
        assertEquals(before, play.openings)
        assertEquals(low, play.film)
        play.pause(false)
        play.jump(60_000)
        play.until(300_000) { play.film == hers }
        assertTrue("${play.opened(hers)}", play.opened(hers) <= 2)
    }

    /** What she picks while hers gets ready beside the film wins over it. */
    @Test fun aNewPickWinsOverAReturnUnderWay() {
        val play = fallen(Pick.BOTH)
        rate(hers, 4.0)
        play.until(300_000) { play.searches || play.film == hers }
        assertEquals("It is on its way", low, play.film)
        play.pick(least)
        play.until(20_000) { play.film == least && !play.searches }
        play.goesOn(180_000)
        assertEquals(least, play.film)
        assertEquals(least.id, play.keptFile()?.file)
    }

    /** What was kept on Wi-Fi is as large as the film, and may not open on mobile data: a smaller one gets ready (#6284). */
    @Test fun mobileDataGetsASmallerCopyReadyWhenTheOneKeptIsAsLarge() {
        files = listOf(File(first.n, first.height, ""), low)
        val (film, smaller) = files
        PacedPlayer.tags[film.url] = "und"
        files.forEach { rate(it, 4.0) }
        val play = plays(two = true, scene = null)
        play.start = film
        play.until(20_000) { play.film == film && !play.stands }
        play.goesOn(5_000)
        val kept = Class.forName("cloud.temestudo.finder.ViewingActivity\$Rescue").declaredConstructors.first().apply { isAccessible = true }
        val playing = ReflectionHelpers.getField<Any>(play.viewing, "playingSource")
        ReflectionHelpers.setField(play.viewing, "rescue", kept.newInstance(playing, playing, null, null, null, true, null))
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        rate(film, .5)
        PacedPlayer.of(play.viewing.player()!!).held = 20_000.0
        play.until(60_000) { play.opened(smaller) > 0 || play.stands }
        assertFalse("Before the stop", play.stands)
    }

    /** How a play of ten minutes went, with what she picked and a network that comes and goes. */
    private data class Went(val lost: Long, val changes: Int, val openings: Int, val onHers: Boolean, val above: Boolean, val kept: Boolean)

    private fun drawn(seed: Int): Went {
        val lot = java.util.Random(seed * 7_919L)
        fun <T> one(vararg of: T) = of[lot.nextInt(of.size)]
        val two = seed % 2 == 0
        val tv = lot.nextInt(3) > 0
        val pick = Pick.entries[seed / 2 % 3]
        files = one(listOf(first, hers, low, lowToo, least), listOf(hers, low, least), listOf(best, first, hers, low))
        val play = picked(two, pick, tv, scene = one("aligned", "aligned", "aligned", null))
        val host = files.associateWith { one(1.0, 1.0, .8, 1.3) }
        for (file in files - hers) {
            links[file] = 1_000L * one(0, 0, 2, 5, 14)
            when (lot.nextInt(12)) { 0 -> refused += file; 1 -> gone += file; 2 -> rates[file] = 0.0 }
        }
        var wantsFile = hers.takeIf { pick != Pick.QUALITY }
        var wantsHeight = hers.height
        var carries = 4.0
        fun network(now: Double) {
            carries = now
            for (file in files) rate(file, if (rates[file] == 0.0) null else
                minOf(8.0, now * host.getValue(file) * when (file.height) { 2160 -> .35; 1080 -> 1.0; 720 -> 2.2; else -> 4.5 }))
        }
        val doing = sortedMapOf<Long, () -> Unit>()
        var at = play.now + 5_000
        var good = false
        while (at < play.now + LASTS_MS - 120_000) {
            val now = if (good) one(1.6, 2.5, 4.0) else one(.25, .4, .55)
            doing[at] = { network(now) }
            at += 1_000L * if (good) one(60, 90, 150) else one(60, 120, 200)
            good = !good
        }
        doing[at] = { network(4.0) }
        var late = play.now
        var onSearch: (() -> Unit)? = null
        fun repick() {
            // A tap on what plays already is no change.
            val file = files.filter { it !in refused && it !in gone && it.height <= 1080 && rates[it] != 0.0 && it != play.film }
                .let { if (it.isEmpty()) return else it[lot.nextInt(it.size)] }
            late = play.now
            if (lot.nextBoolean()) {
                wantsFile = file
                wantsHeight = file.height
                play.pick(file)
            } else {
                wantsFile = null
                wantsHeight = file.height
                play.pick(file.height)
            }
        }
        repeat(2) {
            val from = play.now + 10_500 + 500L * lot.nextInt(600)
            when (lot.nextInt(7)) {
                0 -> { doing[from + 100] = { play.pause(true) }; doing[from + 20_100] = { play.pause(false) } }
                1 -> doing[from + 200] = { play.jump(60_000) }
                2 -> doing[from + 200] = { play.jump(-30_000) }
                3 -> { doing[from + 300] = { transport(NetworkCapabilities.TRANSPORT_CELLULAR) }; doing[from + 60_300] = { transport(NetworkCapabilities.TRANSPORT_WIFI) } }
                4 -> doing[from + 400] = ::repick
                5 -> onSearch = ::repick
            }
        }
        val before = play.openings
        val waited = play.lost
        var above = false
        play.goesOn(LASTS_MS) {
            while (doing.isNotEmpty() && doing.firstKey() <= play.now) doing.remove(doing.firstKey())!!()
            if (play.searches && play.now > late + 60_000) onSearch?.let { onSearch = null; it() }
            val film = play.film
            if (film != null && play.now > late + 60_000 && film.height > wantsHeight) above = true
        }
        story = "two=$two tv=$tv pick=$pick wants=${wantsFile?.n}/$wantsHeight files=${files.map { it.n }} refused=${refused.map { it.n }} gone=${gone.map { it.n }} $play"
        val film = play.film
        val last = play.keptFile()
        return Went(play.lost - waited, play.shown.size - 1, play.openings - before, film != null && if (wantsFile != null) film == wantsFile else film.height == wantsHeight,
            above, wantsFile == null || last?.file == wantsFile?.id && last?.byHand == true)
    }

    private var story = ""
    @Test fun measure() {
        val out = System.getenv("PICKS_OUT") ?: return
        val part = System.getenv("PICKS_SEEDS")!!.split("-").map(String::toInt)
        java.io.File(out).bufferedWriter().use { file ->
            for (seed in part[0]..part[1]) {
                reset()
                title = "tt${9_100_000 + seed}"
                rates.clear(); links.clear(); refused.clear(); gone.clear()
                val went = runCatching { drawn(seed) }
                file.write("$seed ${went.getOrNull() ?: went.exceptionOrNull()} $story\n"); file.flush()
                screens.closeAll()
            }
        }
    }

    private companion object {
        const val LASTS_MS = 600_000L
    }
}
