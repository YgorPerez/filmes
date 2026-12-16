package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.Player
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class TorrentPlaybackTest {
    companion object {
        val fake = FakeEngine()
    }

    class TorrentPhone : ViewingActivity() {
        override val store by lazy {
            val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val torrentEngine by lazy { TorrentEngine(fake, OkHttpClient()) }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
    }

    private val intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"]}""")
    private val controller by lazy { Robolectric.buildActivity(TorrentPhone::class.java, intent).setup() }
    private val phone by lazy { controller.get() }
    private val screen by lazy { phone.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup }
    private val video by lazy { screen.getChildAt(0) as PhoneVideo }

    @After fun reset() {
        fake.create = 200
        synchronized(fake.requests) { fake.requests.clear() }
    }

    private fun torrent(letter: Char, next: Int) = JSONObject()
        .put("torrent", JSONObject().put("infoHash", letter.toString().repeat(40)).put("fileIdx", 2)
            .put("trackers", JSONArray().put("udp://tracker.opentrackr.org:1337/announce")))
        .put("next", next).put("sources", JSONArray().put(1).put(2))

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun playing(letter: Char) {
        val url = fake.http.url("/" + letter.toString().repeat(40) + "/2").toString()
        idle()
        // The engine's local URL is one more Media3 source.
        assertEquals(url, video.view!!.player!!.url)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    private fun removed() = fake.paths().filter { it.endsWith("/remove") }.map { it.split("/")[1].first() }

    @Test fun withoutDebridTheAppPlaysTheTorrentSwitchesSourceAndClosesItWhenPlaybackEnds() {
        assertTrue(phone.asked.single().getBoolean("torrents"))
        val starts = fake.starts
        phone.answer(torrent('a', 1))
        playing('a')
        screen.allViews.filterIsInstance<Button>().single { it.text.startsWith("Fonte 1") }.performClick()
        ShadowAlertDialog.getLatestAlertDialog().listView.performItemClick(null, 0, 0)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, phone.asked.last().getInt("from"))
        phone.answer(torrent('b', 2))
        playing('b')
        // The source left behind stops downloading and seeding once the new one plays.
        assertEquals(listOf('a'), removed())
        val stops = fake.stops
        controller.pause().stop().destroy()
        assertEquals(listOf('a', 'b'), removed())
        assertEquals(stops + 1, fake.stops)
        assertEquals(starts + 1, fake.starts)
    }

    @Test fun aTorrentWithoutPeersOrMetadataMovesToTheNextSource() {
        fake.create = 504
        phone.answer(torrent('c', 1))
        idle()
        assertEquals(2, phone.asked.size)
        assertEquals(1, phone.asked.last().getInt("from"))
        controller.pause().stop().destroy()
    }
}
