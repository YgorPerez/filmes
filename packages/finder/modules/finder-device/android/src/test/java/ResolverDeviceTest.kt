package cloud.temestudo.finder

import android.media.MediaCodecInfo.CodecProfileLevel
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class ResolverDeviceTest {
    @get:Rule val decoders = Decoders()

    @Test fun capabilitiesNameTheCodecsAsTheReleasesDo() {
        val read = setOf("video/avc", "video/hevc", "audio/ac3", "audio/vnd.dts")
        assertEquals(
            """{"video":["H.264","HEVC"],"tenBits":["HEVC"],"audio":["AC-3","DTS"]}""",
            deviceCapabilities({ it in read }) { it == "video/hevc" }.toString(),
        )
    }

    /** #5014: the server leaves for last what it is told here that [decodes] would refuse. */
    @Test fun theDeviceSaysWhichCodecsItReadsInTenBits() {
        fun said() = mediaCapabilities().getJSONArray("tenBits")
        decoders.only("video/avc" to CodecProfileLevel.AVCProfileHigh, "video/hevc" to CodecProfileLevel.HEVCProfileMain,
            "video/av01" to CodecProfileLevel.AV1ProfileMain8)
        assertEquals(JSONArray("[\"H.264\",\"HEVC\",\"AV1\"]"), mediaCapabilities().getJSONArray("video"))
        assertEquals(JSONArray(), said())
        decoders.only("video/avc" to CodecProfileLevel.AVCProfileHigh, "video/hevc" to CodecProfileLevel.HEVCProfileMain10)
        assertEquals(JSONArray("[\"HEVC\"]"), said())
        decoders.only("video/hevc" to CodecProfileLevel.HEVCProfileMain10HDR10, "video/av01" to CodecProfileLevel.AV1ProfileMain10)
        assertEquals(JSONArray("[\"HEVC\",\"AV1\"]"), said())
        decoders.only("video/avc" to CodecProfileLevel.AVCProfileHigh10)
        assertEquals(JSONArray("[\"H.264\"]"), said())
    }

    @Test fun noVideoDecoderFoundSaysNothingOfVideo() {
        assertEquals("""{"audio":[]}""", deviceCapabilities({ false }) { false }.toString())
    }

    /** #5014: none in 10 bits would send for last files that this device may show. */
    @Test fun aFailedDecoderQuerySaysNothingOfTenBits() {
        assertEquals("""{"video":["HEVC"],"audio":[]}""",
            deviceCapabilities({ it == "video/hevc" }) { error("query failed") }.toString())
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
