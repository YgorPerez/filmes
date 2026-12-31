package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import android.widget.TextView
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

/** The only file that may play keeps its place when it stops or breaks, for 2 minutes (#6036). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class OnlyFileTest {
    @get:Rule val screens = Screens()

    private val film = file(1)
    private val other = file(2)
    private var listed = listOf(film)
    private var next: JSONObject? = null

    @Before fun reset() = PacedPlayer.reset()

    private fun file(n: Int) = JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("fileId", "$n".repeat(64))
        .put("linkId", "RD$n").put("audio", JSONArray().put("de")).put("resolution", 1080)
    private val JSONObject.url get() = getString("url")
    private fun source(file: JSONObject, remaining: Int? = null) = JSONObject(file.toString()).put("remaining", remaining)
        .put("nextEpisode", next).put("sources", JSONArray(listed.map { it.getInt("next") }))
        .put("sourceDetails", JSONArray(listed.map { JSONObject(it.toString()).apply { remove("url") } }))
    private fun failed(error: String) = JSONObject().put("error", error)

    private fun pass(ms: Long) = repeat((ms / 250).toInt()) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
        PacedPlayer.players.toList().forEach { it.pass() }
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun arrives(rate: Double, file: JSONObject = film) {
        PacedPlayer.rates[file.url] = rate
        PacedPlayer.rates[relayOf(file)] = rate
    }

    /** The app's engine relays each link. */
    class Relaying : PickOverTheFilmTest.Searching() {
        override val torrentEngine by lazy { TorrentEngine(fake, okhttp3.OkHttpClient()) }
        companion object { val fake by lazy { FakeEngine() } }
    }
    private fun relayOf(file: JSONObject) =
        Relaying.fake.url("/").newBuilder().addPathSegments("proxy/stream").addQueryParameter("d", file.url).build().toString()
    private val relay by lazy { relayOf(film) }

    /** For [ms] every file breaks as soon as it asks for something. */
    private fun ViewingActivity.dead(ms: Long, step: Long = 500, status: Int? = null) {
        val until = SystemClock.elapsedRealtime() + ms
        while (SystemClock.elapsedRealtime() < until) {
            if (url != null && player!!.playbackState != Player.STATE_IDLE) paced.run { if (status == null) breaks() else answers(status) }
            pass(step)
        }
    }

    /** [remaining] null: the server may know of more files, and she asks for a language it can look for. */
    private fun watching(title: String, tv: Boolean = false, episode: Boolean = false, remaining: Int? = 0,
                         type: Class<out PickOverTheFilmTest.Searching> = PickOverTheFilmTest.Searching::class.java): PickOverTheFilmTest.Searching {
        PacedPlayer.reset()
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode) """"episode":{"episode":"tt9060713","season":2,"number":1,"code":"T2E1","title":"Winter"},""" else ""
        val viewing = screens.open(type, Intent().putExtra("viewing", """{"film":"$title",$item
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"${if (remaining == 0) "original" else "de"}","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":1080,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        arrives(4.0)
        viewing.answer(source(film, remaining))
        pass(6_000)
        assertEquals(if (viewing is Relaying) relay else film.url, viewing.url)
        return viewing
    }

    private val ViewingActivity.screen get() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private val ViewingActivity.player get() = screen.allViews.filterIsInstance<PlayerView>().firstOrNull { it.player != null }?.player
    private val ViewingActivity.url get() = player?.url
    private val ViewingActivity.paced get() = PacedPlayer.of(player!!)
    private fun ViewingActivity.says(text: String) = screen.allViews.any { it is TextView && it.isShown && text in it.text }
    private val ViewingActivity.waits get() = says("Tentando a mesma fonte")
    private fun ViewingActivity.toggles() {
        screen.allViews.first { it.tag == "toggle" }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Every request of the search has [answer]: her language, the list again and then any language. */
    private fun PickOverTheFilmTest.Searching.answers(answer: JSONObject?) {
        var answered = 1
        var steps = 0
        while (answered < asked.size || beside.isNotEmpty()) {
            assertTrue("The search ends", ++steps < 20)
            if (beside.isNotEmpty()) beside.removeAt(0).second(JSONObject((answer ?: failed("network_error")).toString()))
            else {
                answered = asked.size
                this.answer(answer?.let { JSONObject(it.toString()) })
            }
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    /** Nothing more arrives, and nothing is held. */
    private fun ViewingActivity.stops() {
        arrives(.0)
        paced.held = 0.0
        pass(500)
    }

    private fun everywhere(run: (String, Boolean, Boolean) -> Unit) {
        var n = 0
        for (tv in listOf(false, true)) for (episode in listOf(false, true)) run("tt90611${(++n) + 10}", tv, episode)
    }

    @Test fun twoStopsFarApartDoNotCloseIt() = everywhere { title, tv, episode ->
        val viewing = watching(title, tv, episode)
        repeat(3) {
            viewing.stops()
            pass(50_000)
            assertEquals("$title stop $it", film.url, viewing.url)
            assertTrue(viewing.waits)
            arrives(4.0)
            pass(80_000)
            assertFalse("$title stop $it", viewing.waits)
        }
        assertEquals("Nothing else is asked for", 1, viewing.asked.size)
        screens.close(viewing)
    }

    @Test fun aSourceThatStaysDeadEndsAfterTwoMinutesByWhatItDid() = everywhere { title, tv, episode ->
        val viewing = watching(title, tv, episode)
        val at = viewing.player!!.currentPosition
        val began = SystemClock.elapsedRealtime()
        viewing.stops()
        val paced = viewing.paced
        pass(115_000)
        assertEquals(title, film.url, viewing.url)
        assertEquals(at.toDouble(), viewing.player!!.currentPosition.toDouble(), 1_000.0)
        assertEquals("$title ${paced.again.map { it - began }}", 3, paced.again.size)
        for ((time, due) in paced.again.zip(listOf(15_000L, 45_000L, 105_000L))) assertEquals(due.toDouble(), (time - began).toDouble(), 2_000.0)
        pass(8_000)
        assertNull(title, viewing.url)
        assertTrue(viewing.says("A reprodução parou de avançar."))
        assertEquals("media_stalled", viewing.sent.last { it.getString("code") != "media_paused" }.getString("code"))
        screens.close(viewing)
    }

    @Test fun aLinkThatBreaksIsOpenedAgainInTwoSecondsAndEndsByItsStatus() = everywhere { title, tv, episode ->
        val viewing = watching(title, tv, episode)
        val paced = viewing.paced
        paced.answers(503)
        pass(1_000)
        assertTrue(title, viewing.waits)
        assertEquals(0, paced.again.size)
        pass(2_000)
        assertEquals(title, 1, paced.again.size)
        pass(6_000)
        assertFalse(title, viewing.waits)
        assertEquals(film.url, viewing.url)
        // This time it stays broken.
        repeat(130) {
            if (viewing.url != null && viewing.player!!.playbackState != Player.STATE_IDLE) viewing.paced.answers(503)
            pass(1_000)
        }
        assertNull(title, viewing.url)
        assertTrue(title, viewing.says("A fonte respondeu com erro (503) e não voltou."))
        assertEquals(503, viewing.sent.last { it.getString("code").startsWith("media_io") }.getInt("status"))
        screens.close(viewing)
    }

    /** One search for the file, and its answer does not end the film. */
    @Test fun aSearchThatFindsNothingGoesBackToTheSamePlace() {
        var n = 0
        for (answer in listOf(failed("no_source"), failed("network_error"), failed("gateway_error").put("status", 502), null)) for (breaks in listOf(false, true)) {
            val title = "tt90612${++n + 10}"
            val viewing = watching(title, remaining = null)
            val at = viewing.player!!.currentPosition
            if (breaks) viewing.paced.breaks() else viewing.stops()
            repeat(120) { if (viewing.asked.size == 1) pass(500) }
            assertEquals("$title searches", 2, viewing.asked.size)
            viewing.answers(answer)
            val searches = viewing.asked.size
            pass(1_000)
            assertEquals("$title $answer", film.url, viewing.url)
            assertTrue(viewing.waits)
            assertEquals(at.toDouble(), viewing.player!!.currentPosition.toDouble(), 2_000.0)
            arrives(4.0)
            pass(10_000)
            assertFalse(viewing.waits)
            assertTrue(viewing.player!!.currentPosition > at)
            // The second time nothing is searched for, and it ends by its own fault.
            viewing.stops()
            pass(110_000)
            assertEquals("$title searches once", searches, viewing.asked.size)
            assertEquals(film.url, viewing.url)
            pass(15_000)
            assertNull(viewing.url)
            assertTrue(viewing.says("A reprodução parou de avançar."))
            screens.close(viewing)
        }
    }

    @Test fun theTimeCountsFromTheReturn() {
        val viewing = watching("tt9061301", remaining = null)
        viewing.stops()
        repeat(120) { if (viewing.asked.size == 1) pass(500) }
        pass(20_000)
        viewing.answers(failed("no_source"))
        pass(115_000)
        assertEquals(film.url, viewing.url)
        pass(8_000)
        assertNull(viewing.url)
        assertTrue(viewing.says("A reprodução parou de avançar."))
    }

    @Test fun aRefusedLoginStillEndsThePlay() {
        val viewing = watching("tt9061302", remaining = null)
        viewing.paced.breaks()
        pass(1_000)
        viewing.answer(failed("unauthorized").put("status", 401))
        pass(1_000)
        assertNull(viewing.url)
        assertFalse(viewing.waits)
    }

    @Test fun anotherAllowedFileGoesFirst() {
        listed = listOf(film, other)
        val viewing = watching("tt9061303", remaining = 1)
        arrives(4.0, other)
        viewing.paced.breaks()
        pass(1_000)
        assertFalse(viewing.waits)
        viewing.answer(source(other, 0))
        pass(5_000)
        assertEquals(other.url, viewing.url)
    }

    /** The film is held where she left it, for as long as she likes. */
    @Test fun aPauseDuringTheWaitHoldsTheTimeAndStays() {
        val viewing = watching("tt9061304")
        viewing.stops()
        pass(30_000)
        assertTrue(viewing.waits)
        viewing.toggles()
        assertFalse(viewing.player!!.playWhenReady)
        pass(300_000)
        assertEquals(film.url, viewing.url)
        viewing.toggles()
        pass(60_000)
        assertEquals(film.url, viewing.url)
        viewing.toggles()
        arrives(4.0)
        pass(60_000)
        assertFalse(viewing.waits)
        assertFalse("It does not start by itself", viewing.player!!.playWhenReady)
    }

    private fun ViewingActivity.taps(what: (android.view.View) -> Boolean) {
        screen.allViews.first { it.isShown && what(it) }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** The search did not take the other file, and she asks for it: it takes the place, or the film comes back to its own. */
    @Test fun aFileSheAsksForDuringTheWaitGoesFirst() {
        listed = listOf(film, other)
        var n = 0
        for (tv in listOf(false, true)) for (searched in listOf(true, false)) for (opens in listOf(true, false)) {
            val case = "tv $tv, after a search $searched, opens $opens"
            val viewing = watching("tt90614${++n + 10}", tv, remaining = null)
            arrives(4.0, other)
            viewing.paced.breaks()
            pass(1_000)
            viewing.answers(failed("no_source"))
            pass(1_000)
            if (!searched) {
                // The film went on, and now it breaks in the player it has.
                pass(10_000)
                viewing.paced.breaks()
                pass(1_000)
            } else viewing.paced.breaks()
            assertTrue(case, viewing.waits)
            val before = viewing.asked.size
            val held = viewing.player
            viewing.taps { it is TextView && it.text.toString() == "Escolher fonte" }
            if (!searched) assertSame("$case: the film stays under the list", held!!, viewing.player)
            viewing.screen.allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
            pass(1_000)
            assertTrue(case, viewing.asked.size > before)
            if (opens) {
                viewing.answer(source(other))
                pass(6_000)
                assertEquals(case, other.url, viewing.url)
            } else {
                arrives(4.0)
                viewing.answers(failed("no_source"))
                pass(8_000)
                assertEquals(case, film.url, viewing.url)
            }
            assertFalse(case, viewing.waits)
            screens.close(viewing)
        }
    }

    @Test fun aJumpDuringTheWaitIsWhereItGoesOn() {
        val viewing = watching("tt9061305")
        viewing.paced.breaks()
        pass(19_000)
        viewing.paced.breaks()
        val tries = viewing.paced.again.size
        viewing.paced.jump(600_000)
        pass(1_000)
        assertEquals("Asked for at once", tries + 1, viewing.paced.again.size)
        assertEquals(600_000.0, viewing.player!!.currentPosition.toDouble(), 1_500.0)
        pass(8_000)
        assertFalse(viewing.waits)
        assertTrue(viewing.player!!.currentPosition in 600_001..612_000)
    }

    /** A few seconds of film for each try, for ever. */
    @Test fun aSourceThatBringsLessThanAMinuteOfFilmInTenEnds() {
        val viewing = watching("tt9061306")
        val began = SystemClock.elapsedRealtime()
        val at = viewing.player!!.currentPosition
        repeat(80) {
            if (viewing.url == null) return@repeat
            viewing.stops()
            val tries = viewing.paced.again.size
            while (viewing.url != null && viewing.paced.again.size == tries) pass(250)
            if (viewing.url == null) return@repeat
            viewing.paced.held = PacedPlayer.START_MS.toDouble()
            pass(1_500)
        }
        assertNull(viewing.url)
        assertTrue("${SystemClock.elapsedRealtime() - began}", SystemClock.elapsedRealtime() - began in 600_000..1_000_000)
        assertTrue(viewing.says("A reprodução parou de avançar."))
        assertTrue(at > 0)
    }

    /** What arrives slowly moves the film, a little at a time: it is no stop. */
    @Test fun aSlowDownloadNeverEndsIt() {
        val viewing = watching("tt9061307")
        arrives(.2)
        pass(1_200_000)
        assertEquals(film.url, viewing.url)
        assertEquals(0, viewing.sent.count { it.getString("code") == "media_stalled" })
    }

    private val broke = "A conexão com a fonte caiu e não voltou."

    /** The relay fails first, and then the link by itself: neither ends the film. */
    @Test fun aRelayedLinkHasTheSameTwoMinutes() {
        var n = 0
        for (status in listOf(null, 503)) for (comes in listOf(true, false)) {
            val case = "$status, comes back $comes"
            val viewing = watching("tt90615${++n + 10}", type = Relaying::class.java)
            val at = viewing.player!!.currentPosition
            viewing.dead(60_000, status = status)
            assertEquals(case, film.url, viewing.url)
            assertTrue(case, viewing.waits)
            if (comes) {
                pass(60_000)
                assertFalse(case, viewing.waits)
                assertTrue(case, viewing.player!!.currentPosition > at + 5_000)
            } else {
                viewing.dead(50_000, status = status)
                assertEquals(case, film.url, viewing.url)
                viewing.dead(15_000, status = status)
                assertNull(case, viewing.url)
                assertTrue(case, viewing.says(if (status == null) broke else "A fonte respondeu com erro (503) e não voltou."))
            }
            screens.close(viewing)
        }
    }

    /** After the search the link is relayed again, and may again go on by itself. */
    @Test fun aRelayedLinkComesBackAfterTheSearch() {
        val viewing = watching("tt9061601", remaining = null, type = Relaying::class.java)
        viewing.paced.breaks()
        pass(500)
        assertEquals(film.url, viewing.url)
        viewing.paced.breaks()
        pass(500)
        assertEquals(2, viewing.asked.size)
        viewing.answers(failed("no_source"))
        pass(1_000)
        assertEquals("The same file, by the engine", relay, viewing.url)
        val searches = viewing.asked.size
        viewing.dead(100_000)
        assertEquals(film.url, viewing.url)
        assertTrue(viewing.waits)
        assertEquals(searches, viewing.asked.size)
        viewing.dead(30_000)
        assertNull(viewing.url)
        assertTrue(viewing.says(broke))
    }

    /** The floating window pauses the activity, and not the film. */
    @Test fun theFloatingWindowWaitsAndTriesToo() {
        var n = 0
        for (breaks in listOf(true, false)) for (comes in listOf(true, false)) {
            val case = "breaks $breaks, comes back $comes"
            val viewing = watching("tt90617${++n + 10}")
            androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().callActivityOnPause(viewing)
            assertTrue(viewing.player!!.playWhenReady)
            arrives(.0)
            if (breaks) viewing.paced.breaks() else viewing.stops()
            pass(20_000)
            arrives(if (comes) 4.0 else .0)
            pass(80_000)
            assertEquals(case, !comes, viewing.waits)
            assertEquals(case, film.url, viewing.url)
            assertTrue(case, viewing.paced.again.isNotEmpty())
            pass(25_000)
            assertEquals(case, if (comes) film.url else null, viewing.url)
            screens.close(viewing)
        }
    }

    /** No answer is no other file: neither the search nor the time begins again. */
    @Test fun aSearchThatFailsIsMadeOnceHoweverManyFilesAreListed() {
        listed = listOf(film, other, file(3))
        for ((n, answer) in listOf(failed("network_error"), failed("gateway_error").put("status", 502), null).withIndex()) {
            val viewing = watching("tt906180$n", remaining = 2)
            viewing.paced.breaks()
            pass(1_000)
            viewing.answers(answer)
            val searches = viewing.asked.size
            viewing.dead(110_000)
            assertEquals("$answer", film.url, viewing.url)
            viewing.dead(20_000)
            assertEquals("$answer", searches to 0, viewing.asked.size to viewing.beside.size)
            assertNull("$answer", viewing.url)
            assertTrue("$answer", viewing.says(broke))
            screens.close(viewing)
        }
    }

    @Test fun aMinuteMoreOfFilmAllowsAnotherSearch() {
        val viewing = watching("tt9061901", remaining = null)
        fun breaks(searches: Boolean) {
            val before = viewing.asked.size
            viewing.paced.breaks()
            pass(1_000)
            assertEquals(searches, viewing.asked.size > before)
            if (searches) viewing.answers(failed("no_source"))
            pass(5_000)
            assertFalse(viewing.waits)
            assertEquals(film.url, viewing.url)
        }
        breaks(searches = true)
        pass(30_000)
        breaks(searches = false)
        pass(70_000)
        breaks(searches = true)
        breaks(searches = false)
    }

    @Test fun aJumpDuringTheWaitHasItsOwnTwoMinutes() {
        val viewing = watching("tt9061902")
        viewing.stops()
        pass(100_000)
        viewing.paced.jump(600_000)
        pass(110_000)
        assertEquals(film.url, viewing.url)
        assertTrue(viewing.waits)
        pass(15_000)
        assertNull(viewing.url)
        assertTrue(viewing.says("A reprodução parou de avançar."))
    }

    /** Several files, a dead network and a viewer who tries other places: it ends, by what the film did. */
    @Test fun aDeadNetworkEndsHoweverSheJumps() {
        listed = listOf(film, other, file(3))
        for (jumps in listOf(3, 50)) {
            val viewing = watching("tt90620${jumps + 10}", remaining = 2)
            val began = SystemClock.elapsedRealtime()
            viewing.paced.breaks()
            pass(1_000)
            viewing.answers(failed("network_error"))
            val searches = viewing.asked.size
            repeat(jumps) {
                viewing.dead(100_000)
                if (viewing.url != null) viewing.paced.jump(600_000L + it * 60_000)
            }
            viewing.dead(130_000)
            assertNull("$jumps", viewing.url)
            assertEquals("$jumps", searches to 0, viewing.asked.size to viewing.beside.size)
            assertTrue("$jumps", viewing.says(broke))
            val ended = viewing.sent.last { it.getString("code").startsWith("media_io") }
            assertNotNull(ended)
            if (jumps == 3) assertTrue(SystemClock.elapsedRealtime() - began in 400_000..600_000)
            screens.close(viewing)
        }
    }

    /** However many jumps, all the tries together have 10 minutes. */
    @Test fun jumpsDoNotGoBeyondTheTenMinutes() {
        val viewing = watching("tt9061903")
        viewing.dead(100_000)
        repeat(4) {
            viewing.paced.jump(600_000L + it * 60_000)
            viewing.dead(100_000)
        }
        viewing.paced.jump(1_200_000)
        viewing.dead(90_000)
        assertEquals(film.url, viewing.url)
        viewing.dead(20_000)
        assertNull(viewing.url)
        assertTrue(viewing.says(broke))
    }

    /** The next file does not play either, and the search finds nothing: the film that played comes back, relayed or not. */
    @Test fun theFilmComesBackWhenTheNextFileDoesNotPlay() {
        listed = listOf(film, other, file(3))
        var n = 0
        for (relayed in listOf(false, true)) for (decoder in listOf(false, true)) {
            val case = "relayed $relayed, decoder $decoder"
            val viewing = watching("tt90621${++n + 10}", remaining = 2,
                type = if (relayed) Relaying::class.java else PickOverTheFilmTest.Searching::class.java)
            arrives(.0, other)
            if (relayed) viewing.paced.breaks()
            pass(500)
            assertEquals(case, film.url, viewing.url)
            // The link by itself sends nothing.
            viewing.stops()
            var answered = 1
            var opened = false
            var failed = false
            fun reply(asked: JSONObject): JSONObject {
                val file = asked.optString("expectedFile")
                if (opened || file.isNotEmpty() && file != other.getString("fileId")) return failed("no_source")
                opened = true
                return source(other, 1)
            }
            for (step in 0 until 400) {
                if (viewing.beside.isNotEmpty()) viewing.beside.removeAt(0).let { (asked, done) -> done(reply(asked)) }
                else if (viewing.asked.size > answered) {
                    answered = viewing.asked.size
                    viewing.answer(reply(viewing.asked.last()))
                }
                if (viewing.url in listOf(other.url, relayOf(other))) {
                    failed = true
                    if (decoder) viewing.paced.fails(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED)
                } else if (failed && viewing.waits) break
                pass(500)
            }
            assertTrue("$case: the other opened", failed)
            assertTrue(case, viewing.waits)
            assertTrue("$case ${viewing.url}", viewing.url in listOf(film.url, relay))
            arrives(4.0)
            pass(20_000)
            assertFalse(case, viewing.waits)
            screens.close(viewing)
        }
    }

    /** The film kept from a wait is of its own title. */
    @Test fun theNextEpisodeNeverBringsBackTheOneBefore() {
        next = JSONObject("""{"episode":"tt9060714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")
        val viewing = watching("tt9062201", episode = true)
        viewing.stops()
        pass(50_000)
        assertTrue(viewing.waits)
        arrives(4.0)
        pass(20_000)
        assertFalse(viewing.waits)
        viewing.paced.finishes()
        pass(12_000)
        assertEquals("tt9060714", viewing.asked.last().getString("episodeId"))
        viewing.answers(failed("no_source"))
        pass(5_000)
        assertNull(viewing.url)
        assertFalse(viewing.waits)
    }

    /** Nor when the next one opens while the one before is still searched for. */
    @Test fun anEpisodeOpenedDuringTheSearchNeverBringsBackTheOneBefore() {
        val viewing = watching("tt9062206", episode = true, remaining = null)
        viewing.paced.breaks()
        pass(1_000)
        assertEquals("The search is on", 2, viewing.asked.size)
        org.robolectric.util.ReflectionHelpers.callInstanceMethod<Any?>(ViewingActivity::class.java, viewing, "play",
            org.robolectric.util.ReflectionHelpers.ClassParameter.from(String::class.java, "tt9062206"),
            org.robolectric.util.ReflectionHelpers.ClassParameter.from(JSONObject::class.java,
                JSONObject("""{"episode":"tt9060714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")))
        pass(500)
        assertEquals("tt9060714", viewing.asked.last().getString("episodeId"))
        viewing.answers(failed("no_source"))
        pass(5_000)
        assertNull(viewing.url)
        assertFalse(viewing.waits)
    }

    /** Her pick has all its time, past the end of the wait. */
    @Test fun aPickLateInTheWaitIsStillWaitedFor() {
        listed = listOf(film, other)
        val viewing = watching("tt9062202", remaining = null)
        arrives(4.0, other)
        viewing.stops()
        repeat(120) { if (viewing.asked.size == 1) pass(500) }
        viewing.answers(failed("no_source"))
        arrives(4.0)
        pass(10_000)
        assertFalse(viewing.waits)
        // The film has its picture this time, and nothing is searched for.
        viewing.stops()
        pass(105_000)
        assertTrue(viewing.waits)
        viewing.taps { it is TextView && it.text.toString() == "Escolher fonte" }
        viewing.screen.allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
        pass(20_000)
        assertFalse(viewing.says("A reprodução parou de avançar."))
        viewing.answer(source(other))
        pass(6_000)
        assertEquals(other.url, viewing.url)
    }

    @Test fun aPauseWhileTheFileOpensAgainStays() {
        val viewing = watching("tt9062203", remaining = null)
        arrives(.0)
        viewing.paced.breaks()
        pass(1_000)
        viewing.answers(failed("no_source"))
        assertTrue(viewing.waits)
        viewing.toggles()
        arrives(4.0)
        pass(10_000)
        assertFalse(viewing.waits)
        assertEquals(film.url, viewing.url)
        assertFalse(viewing.player!!.playWhenReady)
        viewing.toggles()
        assertTrue(viewing.player!!.playWhenReady)
    }

    /** The same file would be refused again. */
    @Test fun aPictureTheDeviceRefusesIsNotTriedAgain() {
        for ((n, remaining) in listOf(0, null).withIndex()) {
            val viewing = watching("tt906230$n", remaining = remaining)
            val video = androidx.media3.common.Format.Builder().setSampleMimeType("video/dolby-vision").build()
            viewing.paced.tracks(androidx.media3.common.Tracks(listOf(androidx.media3.common.Tracks.Group(
                androidx.media3.common.TrackGroup("v", video), false, intArrayOf(androidx.media3.common.C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false)))))
            pass(1_000)
            assertFalse(viewing.waits)
            viewing.answers(failed("no_source"))
            pass(5_000)
            assertFalse(viewing.waits)
            assertNull(viewing.url)
            screens.close(viewing)
        }
    }

    /** Nor is it once the film came back after a wait, or went from the relay to its link. */
    @Test fun aPictureTheDeviceRefusesAfterAWaitEndsTheFilm() {
        for (remaining in listOf(0, null)) for (relayed in listOf(false, true)) {
            val case = "remaining $remaining, relayed $relayed"
            val viewing = watching("tt90631${if (relayed) 1 else 0}${if (remaining == null) 1 else 0}", remaining = remaining,
                type = if (relayed) Relaying::class.java else PickOverTheFilmTest.Searching::class.java)
            viewing.paced.breaks()
            pass(1_000)
            viewing.answers(failed("no_source"))
            pass(15_000)
            assertFalse(case, viewing.waits)
            assertEquals(case, film.url, viewing.url)
            var refused = 0
            // The film plays on a little each time it is opened.
            repeat(6) {
                if (viewing.url != null) {
                    refused++
                    viewing.paced.fails(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED)
                }
                pass(1_000)
                viewing.answers(failed("no_source"))
                pass(15_000)
            }
            assertNull(case, viewing.url)
            assertFalse(case, viewing.waits)
            assertEquals(case, 1, refused)
            screens.close(viewing)
        }
    }

    /** What she tried meanwhile failed for its own reason, which is not the film's. */
    @Test fun theEndSaysWhatTheFilmDidAndNotWhatShePicked() {
        listed = listOf(film, other)
        val viewing = watching("tt9062204", remaining = null)
        arrives(.0)
        viewing.paced.answers(503)
        pass(1_000)
        viewing.answers(failed("no_source"))
        pass(1_000)
        repeat(2) {
            assertTrue(viewing.waits)
            viewing.taps { it is TextView && it.text.toString() == "Escolher fonte" }
            viewing.screen.allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
            pass(1_000)
            arrives(.0, other)
            viewing.answer(source(other))
            pass(1_000)
            assertEquals(other.url, viewing.url)
            val before = viewing.asked.size
            viewing.paced.breaks()
            pass(1_000)
            if (viewing.asked.size > before) viewing.answers(failed("no_source"))
            pass(1_000)
            assertEquals(film.url, viewing.url)
        }
        pass(125_000)
        assertNull(viewing.url)
        assertTrue(viewing.says("A fonte respondeu com erro (503) e não voltou."))
    }

    /** What she picked may stop as well as break. */
    @Test fun aPickThatSendsNothingGivesTheFilmBack() {
        listed = listOf(film, other)
        val viewing = watching("tt9062205", remaining = null)
        arrives(.0)
        viewing.paced.breaks()
        pass(1_000)
        viewing.answers(failed("no_source"))
        pass(1_000)
        viewing.taps { it is TextView && it.text.toString() == "Escolher fonte" }
        viewing.screen.allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
        pass(1_000)
        arrives(.0, other)
        viewing.answer(source(other))
        pass(1_000)
        assertEquals(other.url, viewing.url)
        repeat(240) { if (viewing.url == other.url) pass(500) }
        assertEquals(film.url, viewing.url)
        assertTrue(viewing.waits)
        arrives(4.0)
        pass(20_000)
        assertFalse(viewing.waits)
    }

    /** Each address of the first of a race breaks while the others are on their way (#6144). */
    @Test fun theRaceGoesOnAfterBothAddressesOfItsFirstFileBreak() {
        for ((n, opens) in listOf(true, false).withIndex()) {
            val third = file(3)
            listed = listOf(film, other, third)
            val viewing = watching("tt906240${n + 1}", remaining = 2, type = Relaying::class.java)
            arrives(4.0, third)
            viewing.paced.fails(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED)
            fun fails(address: String) {
                repeat(20) { if (viewing.url != address) pass(250) }
                assertEquals(address, viewing.url)
                viewing.paced.fails(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED)
            }
            fails(film.url)
            pass(500)
            fun answers(file: JSONObject, answer: JSONObject) =
                viewing.beside.removeAt(viewing.beside.indexOfFirst { it.first.optString("expectedFile") == file.getString("fileId") }).second(answer)
            answers(other, source(other, 1))
            fails(relayOf(other))
            repeat(20) { if (viewing.url != other.url) pass(250) }
            assertEquals(other.url, viewing.url)
            answers(third, if (opens) source(third, 0) else failed("no_source"))
            pass(250)
            viewing.paced.fails(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FAILED)
            pass(5_000)
            if (opens) assertEquals(relayOf(third), viewing.url)
            else {
                if (viewing.asked.size > 1) viewing.answers(failed("no_source"))
                pass(5_000)
                assertNull(viewing.url)
                assertFalse(viewing.says("Procurando"))
                assertTrue(viewing.says("nenhuma abriu"))
            }
            screens.close(viewing)
        }
    }

    /** What the phone sends, from the last thing it heard. */
    private fun ViewingActivity.phone(type: String, position: Int? = null) {
        val heard = held()
        receive(JSONObject().put("type", type).put("generation", heard.getInt("generation")).put("sample", heard.getLong("sample")).put("position", position))
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** The film that waits, as the phones hear it beside the buttons of the loading screen. */
    private fun ViewingActivity.held() = state().let { said ->
        assertEquals("$said", "idle", said.getString("type"))
        val loading = said.getJSONObject("loading")
        val choices = loading.getJSONArray("choices").let { all -> List(all.length(), all::getString) }
        assertTrue("$said", choices.size == 2 && choices[0] in listOf("Escolher fonte", "Tentar novamente") && choices[1] == "Cancelar")
        assertTrue("$said", choices.all { says(it) })
        loading.getJSONObject("held").also { assertEquals("$said", "state", it.getString("type")) }
    }

    /** The phone pauses the film and jumps in it during the whole wait, after a search or a relay that broke (#6050). */
    @Test fun thePhoneControlsTheFilmDuringTheWait() {
        for (relayed in listOf(false, true)) for (episode in listOf(false, true)) {
            val case = "relayed $relayed, episode $episode"
            val viewing = watching("tt90625${if (relayed) 1 else 0}${if (episode) 1 else 0}", tv = true, episode = episode,
                remaining = if (relayed) 0 else null, type = if (relayed) Relaying::class.java else PickOverTheFilmTest.Searching::class.java)
            val at = viewing.player!!.currentPosition
            arrives(.0)
            viewing.paced.breaks()
            pass(1_000)
            if (!relayed) viewing.answers(failed("no_source"))
            else {
                assertEquals(case, film.url, viewing.url)
                viewing.paced.breaks()
                pass(500)
            }
            assertTrue(case, viewing.waits)
            val heard = viewing.held()
            assertTrue(case, heard.getBoolean("playing") && heard.getBoolean("buffering"))
            assertEquals(case, at.toDouble(), heard.getInt("position").toDouble(), 2_000.0)
            assertEquals(case, PacedPlayer.FILM_MS, heard.getLong("duration"))
            viewing.phone("pause")
            assertFalse(case, viewing.held().getBoolean("playing"))
            // Longer than the 2 minutes.
            pass(150_000)
            assertTrue(case, viewing.waits)
            viewing.phone("seek", 600_000)
            assertEquals(case, 600_000, viewing.held().getInt("position"))
            viewing.phone("play")
            arrives(4.0)
            pass(60_000)
            assertFalse(case, viewing.waits)
            assertTrue(case, viewing.player!!.isPlaying)
            assertTrue("$case ${viewing.player!!.currentPosition}", viewing.player!!.currentPosition in 600_000..665_000)
            screens.close(viewing)
        }
    }

    /** What it says to the phones, as a connected TV does. */
    class Telling : PickOverTheFilmTest.Searching() {
        var reports = 0
        override fun report() {
            reports++
            state()
        }
    }

    /** The buttons were told once: the wait says no more than what plays does (#6050). */
    @Test fun theWaitReportsNoMoreOftenThanTheFilm() {
        listed = listOf(film, other)
        val viewing = watching("tt9062601", tv = true, remaining = null, type = Telling::class.java) as Telling
        fun reports(ms: Long) = viewing.reports.let { before -> pass(ms); viewing.reports - before }
        val plays = reports(20_000)
        arrives(.0)
        viewing.paced.breaks()
        pass(1_000)
        viewing.answers(failed("no_source"))
        pass(1_000)
        assertTrue(viewing.waits)
        val waits = reports(20_000)
        assertTrue(viewing.waits)
        assertTrue("$waits in the wait, and $plays as it plays", waits <= plays + 2)
        assertEquals("Escolher fonte", viewing.held().let { viewing.state().getJSONObject("loading").getJSONArray("choices").getString(0) })
        viewing.receive(JSONObject().put("type", "choose").put("value", "Escolher fonte"))
        pass(500)
        assertEquals(2, viewing.screen.allViews.filterIsInstance<SourceCardView>().count { it.isShown })
    }
}
