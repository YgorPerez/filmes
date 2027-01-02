package cloud.temestudo.finder

import android.net.NetworkCapabilities
import android.net.NetworkCapabilities.TRANSPORT_CELLULAR
import android.net.NetworkCapabilities.TRANSPORT_ETHERNET
import android.net.NetworkCapabilities.TRANSPORT_VPN
import android.net.NetworkCapabilities.TRANSPORT_WIFI
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlaybackOutcomeTest {
    @Test fun theContextIsTheDeviceClassAndTheNetworkTypeTheWebSends() {
        fun of(tv: Boolean, dp: Int, vararg transports: Int) = playbackContext(tv, dp, transports.toSet()).toString()
        assertEquals("""{"device":"phone","network":"wifi"}""", of(false, 411, TRANSPORT_WIFI))
        assertEquals("""{"device":"tablet","network":"cellular"}""", of(false, 800, TRANSPORT_CELLULAR))
        assertEquals("""{"device":"tv","network":"wired"}""", of(true, 540, TRANSPORT_ETHERNET))
        assertEquals("""{"device":"tv","network":"unknown"}""", of(true, 540))
        assertEquals("""{"device":"phone","network":"unknown"}""", of(false, 411, TRANSPORT_VPN))
    }

    @Test fun theOpeningKeepsOnlyTheLinkEstimateAndNetworkFlags() {
        val caps = ShadowNetworkCapabilities.newInstance()
        shadowOf(caps).apply {
            addTransportType(TRANSPORT_WIFI)
            addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            setLinkDownstreamBandwidthKbps(12000)
        }
        val network = openingNetworkOf(caps)
        assertEquals("wifi", network.getString("network"))
        assertEquals(true, network.getBoolean("validated"))
        assertEquals(false, network.getBoolean("metered"))
        assertEquals(12000, network.getInt("downKbps"))
        assertEquals(false, openingNetworkOf(ShadowNetworkCapabilities.newInstance()).has("downKbps"))
    }

    private val file = "a".repeat(64)
    private val other = "b".repeat(64)
    private fun details(vararg addons: String) = JSONArray()
        .put(JSONObject().put("next", 1).put("fileId", file).put("addons", JSONArray(addons.toList())))
        .put(JSONObject().put("next", 2).put("fileId", other).put("addons", JSONArray(listOf("comet"))))

    private fun debrid(id: String = file) = JSONObject().put("url", "https://fixture.test/1").put("next", 1)
        .put("fileId", id).put("linkId", "link-1").put("sourceDetails", details("torrentio", "mediafusion"))

    private fun torrent(id: String = file) = JSONObject().put("url", "http://127.0.0.1:8090/1").put("next", 1)
        .put("fileId", id).put("torrent", JSONObject().put("infoHash", "c".repeat(40)))
        .put("sourceDetails", details("brazuca"))

    @Test fun anAttemptIsTheFirstAddonThatListsTheFileAndTheRouteItCameBy() {
        assertEquals(OutcomeAttempt(file, "torrentio", "debrid"), outcomeAttempt(debrid()))
        assertEquals(OutcomeAttempt(file, "brazuca", "torrent"), outcomeAttempt(torrent()))
        assertEquals("comet", outcomeAttempt(debrid(other))?.provider)
        // A copy on the device, a file no addon lists and a link of neither route say nothing.
        assertNull(outcomeAttempt(JSONObject().put("local", true)))
        assertNull(outcomeAttempt(debrid().put("sourceDetails", details())))
        assertNull(outcomeAttempt(debrid().put("fileId", "c".repeat(64))))
        assertNull(outcomeAttempt(debrid().apply { remove("linkId") }))
    }

    private var now = 0L
    private val sent = mutableListOf<JSONObject>()
    private val outcomes = PlaybackOutcomes({ now }, { JSONObject("""{"device":"phone","network":"wifi"}""") }) { sent += it }

    @Test fun aFileThatRendersIsReportedOnceWithTheTimeFromItsSearch() {
        outcomes.search()
        now = 1_200
        outcomes.begin(debrid())
        now = 3_400
        outcomes.rendered()
        // A stall's second first frame, and the same file handed over again, report nothing more.
        outcomes.rendered()
        outcomes.begin(debrid())
        outcomes.rendered()
        assertEquals(
            listOf("""{"provider":"torrentio","route":"debrid","context":{"device":"phone","network":"wifi"},"played":true,"firstFrame":3400}"""),
            sent.map { it.toString() },
        )
    }

    private val slow = "media_io_bad_http_status" to 503

    @Test fun aFileThatFailsIsNotPlayedAndTheNextCountsFromTheFailure() {
        outcomes.begin(torrent())
        now = 9_000
        outcomes.failed(slow)
        now = 10_500
        outcomes.begin(torrent(other))
        outcomes.rendered()
        assertEquals(
            listOf("""{"provider":"brazuca","route":"torrent","context":{"device":"phone","network":"wifi"},"played":false,"failedAfter":9000,"reason":"media_io_bad_http_status","status":503}""", "1500"),
            listOf(sent[0].toString(), sent[1].get("firstFrame").toString()),
        )
        assertEquals("comet", sent[1].getString("provider"))
    }

    @Test fun aFileLeftOrReplacedBeforeItsFirstFrameIsNotReported() {
        outcomes.begin(debrid())
        outcomes.begin(torrent(other))
        outcomes.begin(JSONObject().put("local", true))
        outcomes.rendered()
        outcomes.failed(slow)
        assertEquals(emptyList<JSONObject>(), sent)
    }

    @Test fun aRelayThatFallsBackToTheDirectLinkIsTheSameAttempt() {
        outcomes.begin(debrid().put("relay", "d".repeat(40)).put("direct", "https://fixture.test/1"))
        now = 2_000
        outcomes.begin(debrid())
        now = 2_500
        outcomes.rendered()
        assertEquals(listOf(2_500L), sent.map { it.getLong("firstFrame") })
    }

    @Test fun noReportCarriesTheFileTheLinkTheTitleOrWhoWatches() {
        outcomes.begin(debrid().put("film", "tt9000101").put("chooser", "bruno"))
        outcomes.failed(slow)
        outcomes.begin(torrent(other))
        outcomes.rendered()
        assertEquals(2, sent.size)
        for (report in sent) {
            assertEquals(setOf("provider", "route", "context", "played", "firstFrame", "failedAfter", "reason", "status").containsAll(report.keys().asSequence().toSet()), true)
            assertEquals(false, Regex("aaaa|bbbb|fixture|link-1|tt9000101|bruno|127\\.0").containsMatchIn(report.toString()))
        }
    }

    private val plays = mutableListOf<JSONObject>()
    private val stages = PlayStages({ now }, { JSONObject("""{"device":"tv","network":"wired"}""") }) { plays += it }

    @Test fun aPlayIsToldOnceWithTheTimeFromTheTapToEachStage() {
        now = 1_000
        stages.start()
        for ((at, stage) in listOf(1_900L to "list", 3_000L to "firstPeer", 3_500L to "firstBytes", 9_000L to "firstPeer")) {
            now = at
            stages.mark(stage)
        }
        stages.via(torrent().put("film", "tt9000101"), kept = false)
        now = 9_500
        stages.rendered()
        assertEquals(0, plays.size)
        now = 9_700
        stages.ready()
        // The film goes on: a later stop is of no play.
        stages.rendered()
        stages.failed()
        assertEquals(
            listOf("""{"client":"app","context":{"device":"tv","network":"wired"},"route":"torrent",""" +
                """"stages":{"list":900,"firstPeer":2000,"firstBytes":2500,"firstFrame":8500,"playerReady":8700}}"""),
            plays.map { it.toString() },
        )
    }

    @Test fun aFilmThatStartedTellsItsStopsWhenSheLeavesAndEachChangeOfSource() {
        fun told() = plays.map { it.getJSONObject("stages").toString() }
        stages.start()
        stages.rendered()
        stages.ready()
        plays.clear()
        stages.stopped(4_000)
        stages.switched(31_000)
        stages.stopped(13_000)
        assertEquals(listOf("""{"switched":31000}"""), told())
        stages.left()
        stages.left()
        assertEquals(listOf("""{"switched":31000}""", """{"stalled":17000}"""), told())
    }

    @Test fun aPlaySheLeavesSaysHowLongSheWaitedAndTheStagesReached() {
        fun told() = plays.map { it.getJSONObject("stages").toString() }
        stages.left()
        assertEquals(emptyList<String>(), told())
        stages.start()
        now = 800
        stages.mark("list")
        stages.via(torrent(), kept = false)
        now = 40_000
        stages.left()
        stages.left()
        assertEquals(listOf("""{"list":800,"left":40000}"""), told())
        assertEquals("torrent", plays.single().getString("route"))
        // Another title before the first frame leaves the one on its way.
        stages.start()
        now = 45_000
        stages.start()
        assertEquals("""{"left":5000}""", told().last())
        // It showed a frame: leaving then is no giving up.
        now = 46_000
        stages.rendered()
        stages.left()
        assertEquals("""{"firstFrame":1000}""", told().last())
        assertEquals(3, plays.size)
    }

    @Test fun aPlayThatFailsIsToldApartFromAFrameAndOneDroppedSaysNothing() {
        stages.start()
        now = 7_000
        stages.failed()
        assertEquals(listOf("""{"failed":7000}"""), plays.map { it.getJSONObject("stages").toString() })
        assertEquals("none", plays.single().getString("route"))
        stages.start()
        stages.drop()
        stages.rendered()
        stages.ready()
        // A source picked while the first is on its way is still the same play.
        now = 10_000
        stages.start()
        now = 11_000
        stages.pick()
        stages.via(debrid(), kept = true)
        now = 12_000
        stages.rendered()
        stages.ready()
        assertEquals(listOf("kept" to 2_000L), plays.drop(1).map { it.getString("route") to it.getJSONObject("stages").getLong("firstFrame") })
    }
}
