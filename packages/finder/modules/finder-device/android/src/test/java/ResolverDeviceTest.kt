package cloud.temestudo.finder

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class ResolverDeviceTest {
    @Test fun capabilitiesNameTheCodecsAsTheReleasesDo() {
        val decoders = setOf("video/avc", "video/hevc", "audio/ac3", "audio/vnd.dts")
        assertEquals(
            """{"video":["H.264","HEVC"],"audio":["AC-3","DTS"]}""",
            deviceCapabilities { it in decoders }.toString(),
        )
    }

    @Test fun noVideoDecoderFoundSaysNothingOfVideo() {
        assertEquals("""{"audio":[]}""", deviceCapabilities { false }.toString())
    }

    @Test fun observationsKeepTheLatestOfEachFileAndAtMostFifty() {
        val seen = Observations()
        assertNull(seen.json())
        val first = "a".repeat(64)
        seen.record(first, TorrentObservation.NO_PEERS)
        seen.record("not-a-file", TorrentObservation(3, 10))
        assertEquals("""{"$first":{"peers":0,"throughput":0}}""", seen.json().toString())
        seen.record(first, TorrentObservation(9, 700_000))
        assertEquals(JSONObject().put("peers", 9).put("throughput", 700_000).toString(), seen.json()!!.getJSONObject(first).toString())
        repeat(50) { seen.record(it.toString(16).padStart(64, '0'), TorrentObservation(1, 1)) }
        assertEquals(50, seen.json()!!.length())
        assertEquals(false, seen.json()!!.has(first))
    }

    @Test fun theEngineStatsGiveThePeersAndTheBytesASecond() {
        assertEquals(TorrentObservation(4, 1200), TorrentObservation.of(JSONObject("""{"peers":4,"downloadSpeed":1200.9}""")))
        assertEquals(TorrentObservation(4, 0, bad = 2), TorrentObservation.of(JSONObject("""{"peers":4,"badPieces":2}""")))
        assertNull(TorrentObservation.of(JSONObject("{}")))
    }
}
