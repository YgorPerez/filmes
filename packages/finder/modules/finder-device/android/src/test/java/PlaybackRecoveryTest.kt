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
    // Same synthetic replay as playback-recovery.test.ts, using #5550's aggregate observations.
    @Test fun shortWaitsCountBetweenTransitionsAtEverySamplingPhase() {
        for (offset in listOf(1L, 249L, 499L)) {
            val stops = Stops()
            var tick = offset
            var enough: Long? = null
            fun until(end: Long, waiting: Boolean) {
                while (tick < end) {
                    stops.look(tick, 0, waiting)
                    if (enough == null && stops.lately() >= Stops.TOO_MUCH_MS) enough = tick
                    tick += 500
                }
                stops.turn(end, 0, end < 600_000 && !waiting)
                if (enough == null && stops.lately() >= Stops.TOO_MUCH_MS) enough = end
            }
            stops.look(0, 0, false)
            repeat(100) { i ->
                val start = i * 6000L + 1000
                until(start, false)
                until(start + when (i) { 99 -> 4451; 98 -> 1722; else -> 1698 }, true)
            }
            until(600_000, false)
            assertEquals(172_577L, stops.ms)
            assertTrue((enough ?: 0L) in 26_208L..26_698L)
        }
    }

    @Test fun healthyPlaybackAndSuspensionDoNotTriggerAProbe() {
        val stops = Stops()
        for (now in 0L..600_000L step 500) {
            stops.look(now, now, false)
            assertFalse(stops.trouble())
        }
        stops.turn(600_000, 600_000, true)
        for (now in 600_500L..602_500L step 500) stops.look(now, 600_000, true)
        stops.turn(660_000, 600_000, false)
        assertEquals(2500L, stops.ms)
        assertFalse(stops.trouble())
        stops.turn(660_000, 600_000, true)
        for (now in 660_500L..663_000L step 500) stops.look(now, 600_000, true)
        assertTrue(stops.trouble())
        assertEquals(3000L, stops.lately())
    }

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

    @Test fun shortStopsStartLookingBeforeTheSwitchAndAJumpClearsThem() {
        val stops = Stops()
        stops.look(0, 500, false)
        for (i in 1L..8) stops.look(i * 500, if (i < 5) 500 else 1000, i != 5L)
        assertTrue(stops.trouble())
        assertTrue(stops.lately() < Stops.TOO_MUCH_MS)
        stops.resetWindow()
        stops.look(4500, 1500, true)
        assertFalse(stops.trouble())
        assertEquals(3500L, stops.ms)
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

    /** #5863: a heavy stretch stops a torrent that sends more than the film needs; it gets fifteen seconds. */
    @Test fun withOthersReadyATorrentThatCarriesTheFilmHasFifteenSeconds() {
        val watch = StallWatch()
        assertFalse(watch.stalled(0, 20, 25, waiting = true, others = true, carries = true))
        assertFalse(watch.stalled(14_999, 20, 25, waiting = true, others = true, carries = true))
        assertTrue(watch.stalled(15_000, 20, 25, waiting = true, others = true, carries = true))
        // It stops sending enough: the eight seconds are over already.
        val slower = StallWatch()
        assertFalse(slower.stalled(0, 20, 25, waiting = true, others = true, carries = true))
        assertTrue(slower.stalled(9_000, 20, 25, waiting = true, others = true, carries = false))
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

    /** Every half second from [from] to [to], with the video still [at] a place: when it gives way, if it does. */
    private fun StallWatch.stands(from: Long, to: Long, at: Long, arriving: Boolean, others: Boolean = true): Long? =
        (from..to step 500).firstOrNull { stalled(it, at, at, waiting = true, others, if (arriving) it else 0) }

    /** #3720: a jump goes to a part the source may not have yet. */
    @Test fun afterAJumpASourceThatStillReceivesHasTwentySeconds() {
        val watch = StallWatch()
        watch.stalled(0, 1_000, 5_000, waiting = false, others = true)
        watch.jumped(500)
        assertEquals(20_500L, watch.stands(500, 60_000, 900_000, arriving = true))
        assertTrue(watch.afterJump)
    }

    @Test fun afterAJumpASourceThatReceivesNothingGivesWayAsBefore() {
        val watch = StallWatch()
        watch.jumped(0)
        assertEquals(8_000L, watch.stands(0, 60_000, 900_000, arriving = false))
        // What came stops coming: eight seconds from the last of it.
        val other = StallWatch()
        other.jumped(0)
        assertNull(other.stands(0, 6_000, 900_000, arriving = true))
        assertFalse(other.stalled(13_500, 900_000, 900_000, waiting = true, others = true, arrived = 6_000))
        assertTrue(other.stalled(14_000, 900_000, 900_000, waiting = true, others = true, arrived = 6_000))
    }

    @Test fun eachJumpHasItsOwnTwentySeconds() {
        val watch = StallWatch()
        watch.jumped(0)
        assertNull(watch.stands(0, 15_000, 900_000, arriving = true))
        watch.jumped(15_000)
        assertEquals(35_000L, watch.stands(15_000, 60_000, 1_800_000, arriving = true))
    }

    /** She pauses while it loads: the wait starts when she plays on. */
    @Test fun theTwentySecondsWaitForAPausedVideo() {
        val watch = StallWatch()
        watch.jumped(0)
        for (now in 0L..30_000 step 500) watch.stalled(now, 900_000, 900_000, waiting = false, others = true)
        assertEquals(50_000L, watch.stands(30_500, 90_000, 900_000, arriving = true))
    }

    @Test fun aStallLongAfterAJumpGivesWayAtEightSeconds() {
        val watch = StallWatch()
        watch.jumped(0)
        for (now in 0L..30_000 step 500) watch.stalled(now, 900_000 + now, 960_000, waiting = false, others = true)
        assertEquals(38_000L, watch.stands(30_500, 90_000, 930_000, arriving = true))
        assertFalse(watch.afterJump)
    }

    /** #4051: alone, a jump still gets twenty seconds while peers switch pieces before quiet stalls trip. */
    @Test fun aloneAJumpStillHasTwentySecondsBeforeQuietStall() {
        val watch = StallWatch()
        watch.jumped(0)
        assertEquals(40_000L, watch.stands(0, 60_000, 900_000, arriving = true, others = false))
        val quiet = StallWatch()
        quiet.jumped(0)
        assertEquals(20_000L, quiet.stands(0, 60_000, 900_000, arriving = false, others = false))
        // Without a jump, quiet alone still stalls at fifteen seconds.
        val noJump = StallWatch()
        assertEquals(15_000L, noJump.stands(0, 60_000, 900_000, arriving = false, others = false))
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
            assertEquals(note, PlaybackRecovery.SourceChange(case.getInt("unopened"), case.getBoolean("stopped")).note)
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
                onlyHers = case.optBoolean("onlyHers"),
            )
            val actions = case.getJSONArray("actions")
            assertEquals("case $i", case.getString("kind"), found.kind)
            assertEquals("case $i", case.getString("message"), found.message)
            assertEquals("case $i", List(actions.length()) { actions.getString(it) }, found.actions)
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

    @Test
    fun sameCodeForTheReasonInAHeader() {
        val named = golden.getJSONArray("named")
        for (i in 0 until named.length()) {
            val case = named.getJSONObject(i)
            val header = if (case.isNull("named")) null else case.getString("named")
            assertEquals("$header", case.getString("code"), PlaybackRecovery.unnamedFailure(case.getInt("status"), header))
        }
    }
}
