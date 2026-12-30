package cloud.temestudo.finder

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the log says of a film that plays by torrent, to tell a slow swarm from the app (#5531). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TorrentPaceTest {
    private val pace = TorrentPace()

    private fun stats(downloaded: Long, peers: Int = 23, known: Int = 40) = TorrentObservation.of(JSONObject(
        """{"peers":$peers,"swarmSize":$known,"downloadSpeed":1,"downloaded":$downloaded,"badPieces":1,""" +
            """"files":[{"length":7},{"length":36000000000}]}"""))!!

    private fun look(now: Long, downloaded: Long, read: Long, url: String = "http://127.0.0.1:1/a/1", film: Long = 7_200_000) =
        pace.look(url, now, stats(downloaded), PlayerPace(film, 1_500, read, "waits", asks = true))

    @Test fun theLineHasWhatTheFileNeedsAndWhatCame() {
        assertNull(look(1_000, 10_000_000, 5_000_000))
        // 36 GB in two hours; in five seconds the torrent received 6 MB and the player read 2 MB.
        assertEquals("torrent of 36000 MB, needs 5000000, torrent receives 1200000, player reads 400000 bytes a second, " +
            "23 peers of 40 known, 1 bad pieces, 1500 ms held, waits, asks for more", look(6_000, 16_000_000, 7_000_000))
    }

    @Test fun aLookTooSoonWaitsForTheWholeWindow() {
        look(1_000, 0, 0)
        assertNull(look(3_000, 9_000_000, 9_000_000))
        assertEquals(true, look(5_000, 4_000_000, 0)!!.contains("torrent receives 1000000, player reads 0 "))
    }

    @Test fun anotherFileStartsAgain() {
        look(1_000, 0, 0)
        assertNull(look(6_000, 5_000_000, 5_000_000, url = "http://127.0.0.1:1/b/1"))
    }

    @Test fun aLengthNobodyKnowsLeavesTheNeedOut() {
        look(1_000, 0, 0, film = 0)
        assertEquals(true, look(6_000, 0, 0, film = 0)!!.startsWith("torrent of 36000 MB, needs ?, "))
        look(1_000, 0, 0, url = "http://127.0.0.1:1/a/9")
        assertEquals(true, look(6_000, 0, 0, url = "http://127.0.0.1:1/a/9")!!.startsWith("torrent of ? MB, needs ?, "))
    }
}
