package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The Android player says of a failed play what the web player says (#2092): packages/finder/playback-recovery-golden.json. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlaybackRecoveryTest {
    /** #3245: 17 s of stops in short pieces, none as long as the 8 s that StallWatch waits for. */
    @Test fun manyShortStopsAddUp() {
        val watch = StallWatch()
        val stops = Stops()
        var at = 0L
        var gaveUp = false
        var enough: Long? = null
        for (look in 0L..60) {
            val now = look * 500
            // Three seconds standing still, then one and a half of video.
            val waiting = look > 0 && look % 9 < 6
            if (!waiting) at += 500
            gaveUp = gaveUp || watch.stalled(now, at, at, waiting, others = true)
            stops.look(now, at, waiting)
            if (enough == null && stops.lately() >= Stops.TOO_MUCH_MS) enough = now
        }
        assertFalse(gaveUp)
        assertEquals(11_000L, enough)
        // What is long gone no longer counts.
        for (look in 61L..130) stops.look(look * 500, at + (look - 60) * 500, waiting = false)
        assertEquals(0, stops.lately())
    }

    @Test fun theWaitToBeginAndAfterAJumpAreNoStops() {
        val stops = Stops()
        for (look in 0L..9) stops.look(look * 500, 0, waiting = true)
        for (look in 10L..19) stops.look(look * 500, (look - 9) * 500, waiting = false)
        for (look in 20L..39) stops.look(look * 500, 900_000, waiting = true)
        assertEquals(0, stops.ms)
    }

    @Test fun withOthersReadyAStallIsGivenUpSooner() {
        val watch = StallWatch()
        assertFalse(watch.stalled(0, 20, 25, waiting = true, others = true))
        assertFalse(watch.stalled(7999, 20, 25, waiting = true, others = true))
        assertTrue(watch.stalled(8000, 20, 25, waiting = true, others = true))
    }

    /** #2819: what trickles in does not hold the film back when another source is ready. */
    @Test fun withOthersReadyArrivingBytesBuyNoTime() {
        val watch = StallWatch()
        assertFalse(watch.stalled(0, 20, 25, waiting = true, others = false, arrived = 0))
        assertFalse(watch.stalled(20_000, 20, 25, waiting = true, others = false, arrived = 19_000))
        assertTrue(watch.still(20_000) >= StallWatch.TROUBLE_MS)
        assertTrue(watch.stalled(20_001, 20, 25, waiting = true, others = true, arrived = 20_000))
    }

    /** #2794: with nothing else to play, a torrent whose bytes still come is waited for. */
    @Test fun aloneASourceWhoseBytesStillArriveIsWaitedForUpToFortySeconds() {
        val watch = StallWatch()
        assertFalse(watch.stalled(0, 20, 25, waiting = true))
        assertFalse(watch.stalled(16_000, 20, 25, waiting = true, arrived = 10_000))
        assertTrue(watch.stalled(25_000, 20, 25, waiting = true, arrived = 10_000))
        assertFalse(watch.stalled(64_999, 20, 25, waiting = true, arrived = 64_000))
        assertTrue(watch.stalled(65_000, 20, 25, waiting = true, arrived = 64_000))
    }

    @Test fun aGrowingBufferRestartsTheStallClock() {
        val watch = StallWatch()
        assertFalse(watch.stalled(0, 20, 25, true))
        assertFalse(watch.stalled(14999, 20, 25, true))
        assertFalse(watch.stalled(15000, 20, 26, true))
        assertTrue(watch.stalled(30000, 20, 26, true))
        assertFalse(watch.stalled(60000, 20, 26, false))
    }
    private val golden: JSONObject by lazy {
        val file = listOf("../../../playback-recovery-golden.json", "packages/finder/playback-recovery-golden.json")
            .map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    @Test
    fun sameTextsAndLimitAsTheWeb() {
        assertEquals(golden.getString("attempt"), PlaybackRecovery.attemptNote(3))
        val language = golden.getJSONObject("language")
        assertEquals(language.getString("looking"), PlaybackRecovery.languageNote("de", 3, 15))
        assertEquals(language.getString("last"), PlaybackRecovery.languageNote("de", 15, 15))
        assertEquals(language.getString("untouched"), PlaybackRecovery.languageNote("de", 0, 6))
        assertEquals(language.getString("oneDiscarded"), PlaybackRecovery.languageNote("de", 1, 6))
        assertEquals(language.getString("single"), PlaybackRecovery.languageNote("de", 0, 1))
        assertEquals(language.getString("missed"), PlaybackRecovery.missedNote("de", "en"))
        assertEquals(language.getString("missedUnnamed"), PlaybackRecovery.missedNote("de", null))
        assertEquals(language.getString("other"), PlaybackRecovery.OTHER_LANGUAGE)
        for (offer in LanguageSearch.Offer.entries) {
            val said = language.getJSONObject("offer").getJSONObject(offer.name.lowercase())
            val labels = said.optString("note").ifEmpty { null } to said.optString("action").ifEmpty { null }
            assertEquals(labels, PlaybackRecovery.offerLabels(offer, "de"))
        }
        assertEquals(golden.getLong("resolverTimeoutMs"), PlaybackRecovery.RESOLVER_TIMEOUT_MS)
        val labels = golden.getJSONObject("labels")
        assertEquals(labels.keys().asSequence().toList(), PlaybackRecovery.LABELS.keys.toList())
        PlaybackRecovery.LABELS.forEach { (key, label) -> assertEquals(labels.getString(key), label) }
        val position = golden.getJSONObject("position")
        assertEquals(position.getString("message"), PlaybackRecovery.Position.MESSAGE)
        assertEquals(position.getString("retry"), PlaybackRecovery.Position.RETRY)
        assertEquals(position.getString("start"), PlaybackRecovery.Position.START)
        assertEquals(position.getString("fromStart"), PlaybackRecovery.Position.FROM_START)
    }

    @Test
    fun sameSwitchNotes() {
        val switched = golden.getJSONArray("switched")
        for (i in 0 until switched.length()) {
            val case = switched.getJSONObject(i)
            val note = if (case.isNull("note")) null else case.getString("note")
            assertEquals(note, PlaybackRecovery.switchedNote(case.getInt("skipped")))
        }
    }

    @Test
    fun sameRecoveryForEachResolverAnswer() {
        val cases = golden.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val case = cases.getJSONObject(i)
            val error = if (case.isNull("error")) null else case.getString("error")
            val found = PlaybackRecovery.resolver(
                error,
                episode = case.optBoolean("episode"),
                from = case.optInt("from"),
                tried = case.optInt("tried"),
                others = case.optBoolean("others"),
                status = case.optInt("status"),
            )
            val actions = case.getJSONArray("actions")
            assertEquals("case $i", case.getString("kind"), found.kind)
            assertEquals("case $i", case.getString("message"), found.message)
            assertEquals("case $i", List(actions.length()) { actions.getString(it) }, found.actions)
            assertEquals("case $i", case.getString("details"), found.details)
        }
    }

    @Test
    fun sameCodeForAnAnswerWithoutAnError() {
        val http = golden.getJSONArray("http")
        for (i in 0 until http.length()) {
            val case = http.getJSONObject(i)
            assertEquals(case.getString("code"), PlaybackRecovery.httpFailure(case.getInt("status")))
        }
    }
}
