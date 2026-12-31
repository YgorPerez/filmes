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

    @Before fun reset() = PacedPlayer.reset()

    private fun file(n: Int) = JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("fileId", "$n".repeat(64))
        .put("linkId", "RD$n").put("audio", JSONArray().put("de")).put("resolution", 1080)
    private val JSONObject.url get() = getString("url")
    private fun source(file: JSONObject, remaining: Int? = null) = JSONObject(file.toString()).put("remaining", remaining)
        .put("sources", JSONArray(listed.map { it.getInt("next") }))
        .put("sourceDetails", JSONArray(listed.map { JSONObject(it.toString()).apply { remove("url") } }))
    private fun failed(error: String) = JSONObject().put("error", error)

    private fun pass(ms: Long) = repeat((ms / 250).toInt()) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
        PacedPlayer.players.toList().forEach { it.pass() }
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun arrives(rate: Double, file: JSONObject = film) { PacedPlayer.rates[file.url] = rate }

    /** [remaining] null: the server may know of more files, and she asks for a language it can look for. */
    private fun watching(title: String, tv: Boolean = false, episode: Boolean = false, remaining: Int? = 0): PickOverTheFilmTest.Searching {
        PacedPlayer.reset()
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode) """"episode":{"episode":"tt9060713","season":2,"number":1,"code":"T2E1","title":"Winter"},""" else ""
        val viewing = screens.open(PickOverTheFilmTest.Searching::class.java, Intent().putExtra("viewing", """{"film":"$title",$item
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"${if (remaining == 0) "original" else "de"}","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":1080,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        arrives(4.0)
        viewing.answer(source(film, remaining))
        pass(6_000)
        assertEquals(film.url, viewing.url)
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
        while (answered < asked.size) {
            assertTrue("The search ends", answered < 9)
            answered = asked.size
            this.answer(answer?.let { JSONObject(it.toString()) })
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
            viewing.taps { it is TextView && it.text.toString() == "Escolher fonte" }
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
}
