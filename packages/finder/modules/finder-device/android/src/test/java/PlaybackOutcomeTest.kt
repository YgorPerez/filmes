package cloud.temestudo.finder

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
import org.robolectric.annotation.Config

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

    @Test fun aFileThatFailsIsNotPlayedAndTheNextCountsFromTheFailure() {
        outcomes.begin(torrent())
        now = 9_000
        outcomes.failed()
        now = 10_500
        outcomes.begin(torrent(other))
        outcomes.rendered()
        assertEquals(
            listOf("""{"provider":"brazuca","route":"torrent","context":{"device":"phone","network":"wifi"},"played":false}""", "1500"),
            listOf(sent[0].toString(), sent[1].get("firstFrame").toString()),
        )
        assertEquals("comet", sent[1].getString("provider"))
    }

    @Test fun aFileLeftOrReplacedBeforeItsFirstFrameIsNotReported() {
        outcomes.begin(debrid())
        outcomes.begin(torrent(other))
        outcomes.begin(JSONObject().put("local", true))
        outcomes.rendered()
        outcomes.failed()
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
        outcomes.failed()
        outcomes.begin(torrent(other))
        outcomes.rendered()
        assertEquals(2, sent.size)
        for (report in sent) {
            assertEquals(setOf("provider", "route", "context", "played", "firstFrame").containsAll(report.keys().asSequence().toSet()), true)
            assertEquals(false, Regex("aaaa|bbbb|fixture|link-1|tt9000101|bruno|127\\.0").containsMatchIn(report.toString()))
        }
    }
}
