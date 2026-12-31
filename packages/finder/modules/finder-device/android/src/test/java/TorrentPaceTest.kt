package cloud.temestudo.finder

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the log says of a film that plays by torrent, to tell a slow swarm from the app (#5531). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TorrentPaceTest {
    private val pace = TorrentPace()

    private fun stats(file: Long, torrent: Long) = TorrentObservation.of(JSONObject(
        """{"peers":23,"sending":5,"swarmSize":40,"downloadSpeed":1,"downloaded":$torrent,"badPieces":1,""" +
            """"files":[{"length":7,"received":7},{"length":36000000000,"received":$file}]}"""))!!

    private fun look(now: Long, file: Long, read: Long, url: String = "http://127.0.0.1:1/a/1", film: Long = 7_200_000, torrent: Long = file) =
        pace.look(url, now, stats(file, torrent), PlayerPace(film, 1_500, read, "waits", asks = true))

    @Test fun theLineHasWhatTheFileNeedsAndWhatCame() {
        assertNull(look(1_000, 10_000_000, 5_000_000, torrent = 20_000_000))
        // 36 GB in two hours; in five seconds 6 MB of the file came, 9 MB of the torrent, and the player read 2 MB.
        assertEquals("torrent file of 36000 MB, needs 5000000, file receives 1200000, torrent receives 1800000, " +
            "player reads 400000 bytes a second, 5 of 23 peers send, 40 known, 1 bad pieces, 1500 ms held, waits, asks for more",
            look(6_000, 16_000_000, 7_000_000, torrent = 29_000_000))
    }

    @Test fun aLookTooSoonWaitsForTheWholeWindow() {
        look(1_000, 0, 0)
        assertNull(look(3_000, 9_000_000, 9_000_000))
        assertEquals(true, look(5_000, 4_000_000, 0)!!.contains("file receives 1000000, torrent receives 1000000, player reads 0 "))
    }

    @Test fun anotherFileStartsAgain() {
        look(1_000, 0, 0)
        assertNull(look(6_000, 5_000_000, 5_000_000, url = "http://127.0.0.1:1/b/1"))
    }

    /** 36 GB in two hours is 5 MB a second: a quarter more carries it (#5863). */
    @Test fun aTorrentCarriesTheFilmWithAQuarterMoreThanItsAverage() {
        look(1_000, 0, 0)
        assertFalse(pace.carries)
        look(5_000, 25_000_000, 0)
        assertTrue(pace.carries)
        look(9_000, 49_000_000, 0)
        assertFalse(pace.carries)
    }

    @Test fun anotherFileOrAFilmOfUnknownLengthIsNotCarried() {
        look(1_000, 0, 0)
        look(5_000, 90_000_000, 0)
        assertTrue(pace.carries)
        look(6_000, 0, 0, url = "http://127.0.0.1:1/b/1")
        assertFalse(pace.carries)
        look(10_000, 90_000_000, 0, url = "http://127.0.0.1:1/b/1", film = 0)
        assertFalse(pace.carries)
    }

    @Test fun aLengthNobodyKnowsLeavesTheNeedOut() {
        look(1_000, 0, 0, film = 0)
        assertEquals(true, look(6_000, 0, 0, film = 0)!!.startsWith("torrent file of 36000 MB, needs ?, "))
        look(1_000, 0, 0, url = "http://127.0.0.1:1/a/9")
        assertEquals(true, look(6_000, 0, 0, url = "http://127.0.0.1:1/a/9")!!.startsWith("torrent file of ? MB, needs ?, file receives ?, "))
    }
}
