package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** What the network usually brings (#5448), by packages/finder/network-speed-golden.json. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NetworkSpeedTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../network-speed-golden.json", "packages/finder/network-speed-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.objects(key: String) = getJSONArray(key).let { list -> List(list.length()) { list.getJSONObject(it) } }
    private fun JSONObject.speed() = if (isNull("speed")) null else getLong("speed")

    @Test fun theNumbersAreTheOnesOfTheSite() {
        assertEquals(golden.getLong("windowMs"), NetworkSpeedWatch.WINDOW_MS)
        assertEquals(golden.getLong("leastBytes"), ARRIVING)
        assertEquals(golden.getInt("plays"), NetworkSpeeds.PLAYS)
        assertEquals(golden.getInt("networks"), NetworkSpeeds.NETWORKS)
        assertEquals(golden.getLong("keepsMs"), NetworkSpeeds.KEEPS_MS)
    }

    @Test fun aSpeedIsKeptOnlyWhenTheNetworkWasTheLimit() {
        val cases = golden.objects("watch").also { check(it.isNotEmpty()) }
        for (case in cases) {
            val watch = NetworkSpeedWatch()
            var now = 0L
            var total = 0L
            watch.look(now, total, true)
            for (step in case.objects("steps")) repeat((step.getLong("forMs") / LOOK_MS).toInt()) {
                now += LOOK_MS
                total += step.getLong("bytes") * LOOK_MS / 1000
                watch.look(now, total, !step.optBoolean("rests"))
            }
            assertEquals(case.getString("name"), case.speed(), watch.best.takeIf { it > 0 })
        }
    }

    @Test fun aLateFirstByteStillGetsAWholeWindow() {
        val watch = NetworkSpeedWatch()
        watch.look(0L, 0L, true)
        watch.look(1_000L, 0L, true)
        watch.look(8_000L, 7_000_000L, true)
        assertTrue(watch.measuring)
        assertEquals(1_000_000L, watch.look(9_000L, 8_000_000L, true))
        assertFalse(watch.measuring)
    }

    @Test fun theFirstLookReservesOneWindowEvenWhenNoBytesCome() {
        val watch = NetworkSpeedWatch()
        watch.look(0L, 0L, true)
        assertTrue(watch.measuring)
        watch.look(7_500L, 0L, true)
        assertTrue(watch.measuring)
        watch.look(8_000L, 0L, true)
        assertFalse(watch.measuring)
    }

    /** The site has the same test, in network-speed.test.ts. */
    @Test fun onlyAFirstMeasureAboutToBeWholeIsWaitedFor() {
        val held = FILM_LITTLE_MS
        val near = NetworkSpeedWatch.WINDOW_MS - NetworkSpeedWatch.MEASURE_WAIT_MS
        val watch = NetworkSpeedWatch()
        assertFalse(watch.almost(0, held))
        watch.look(0, 0, true)
        assertFalse("Nothing came yet", watch.almost(near, held))
        watch.look(LOOK_MS, 1_000_000, true)
        assertFalse(watch.almost(near - LOOK_MS, held))
        assertTrue(watch.almost(near, held))
        assertFalse("Little is held", watch.almost(near, held - 1))
        assertFalse(watch.almost(NetworkSpeedWatch.WINDOW_MS, held))
        watch.look(NetworkSpeedWatch.WINDOW_MS, 8_000_000, true)
        assertEquals(1_000_000L, watch.best)
        assertFalse("It has a measure", watch.almost(near, held))
        val rested = NetworkSpeedWatch()
        rested.look(0, 0, true)
        rested.look(LOOK_MS, 1_000_000, true)
        rested.look(near, 1_000_000, false)
        assertFalse("The player rested", rested.almost(near, held))
    }

    @Test fun whatTheNetworkUsuallyBringsIsByItsLastPlays() {
        val cases = golden.objects("kept").also { check(it.isNotEmpty()) }
        for (case in cases) {
            var now = 0L
            val speeds = NetworkSpeeds(RuntimeEnvironment.getApplication()) { now }
            speeds.forget()
            for (play in case.objects("plays")) {
                now = play.getLong("atMs")
                speeds.saw(play.getString("network"), play.getString("play"), play.getLong("speed"))
            }
            now = case.getLong("nowMs")
            assertEquals(case.getString("name"), case.speed(), speeds.usual("home"))
        }
    }

    @Test fun theNetworksUsedLastAreKept() {
        val speeds = NetworkSpeeds(RuntimeEnvironment.getApplication()) { 0 }
        for (i in 0..NetworkSpeeds.NETWORKS) speeds.saw("n$i", "a", 1_000_000L + i)
        assertNull(speeds.usual("n0"))
        assertEquals(1_000_001L, speeds.usual("n1"))
        assertNull(speeds.usual(null))
        speeds.forget()
        assertNull(speeds.usual("n1"))
    }

    @Test fun aNetworkIsKnownWithoutItsName() {
        val home = networkKey("wifi", listOf("192.168.0.1", "8.8.8.8"))
        assertEquals(home, networkKey("wifi", listOf("8.8.8.8", "192.168.0.1", "8.8.8.8")))
        assertNotEquals(home, networkKey("wifi", listOf("192.168.1.1")))
        assertNotEquals(home, networkKey("wired", listOf("192.168.0.1", "8.8.8.8")))
        assertFalse(home.contains("192"))
        assertEquals("cellular", networkKey("cellular", listOf("10.0.0.1")))
    }

    @Test fun aReportSaysWhetherTheFileFits() {
        val files = JSONArray("""[{"next":1,"fits":true},{"next":2,"fits":false},{"next":3}]""")
        assertEquals(listOf("fits", "too_heavy", "unknown", "unknown"), (1..4).map { networkFit(files, it) })
        assertEquals("unknown", networkFit(null, 1))
    }

    private companion object {
        const val LOOK_MS = 500L
    }
}
