package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities.TRANSPORT_CELLULAR
import android.net.NetworkCapabilities.TRANSPORT_WIFI
import android.os.Looper
import android.os.SystemClock
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.DecoderCounters
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import javax.crypto.KeyGenerator
import kotlin.concurrent.thread
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowLog
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.shadows.ShadowSystemClock

/**
 * What else reads the file while it plays (#5438): the real player, the real readings and the viewing that joins them,
 * over one real connection to a server that gives so many bytes in a second of the film.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [DrawingPlayer::class])
class SpareNetworkTest {
    @get:Rule val decoders = Decoders()
    private val app = RuntimeEnvironment.getApplication()
    private val main = shadowOf(Looper.getMainLooper())
    private var server: SlowServer? = null

    class Screen : ViewingActivity() {
        lateinit var film: String
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val readingClock get() = DeviceClock()
        override val speechDecoder: (Format) -> SpeechDecoder get() = { FakeSpeechDecoder() }
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val last = request.url.pathSegments.last()
                val body = when {
                    last.endsWith(".vtt") -> "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n"
                    last == "resolver" -> """{"url":"$film","next":1,"sources":[1]}"""
                    else -> """{"position":0,"revisions":[2]}"""
                }
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK").body(body.toResponseBody()).build()
            }.build(), store)
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) =
            FoundSubtitles(listOf(ExternalSubtitle("finder-imdb-0", "$ORIGIN/api/legendas/${"a".repeat(32)}.vtt", "pt", SubtitleOrigin.IMDB)),
                SubtitleFile(JSONObject("""{"hash":"8e245d9679d31e12","size":300000,"language":"pt-BR"}"""), 0), listOf("embedded"))
        /** The parts heard, in minutes, at each question. */
        val heard = CopyOnWriteArrayList<List<Int>>()
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            body.getJSONObject("alignment").optJSONArray("heard")?.let { all -> heard += List(all.length()) { all.getJSONArray(it).getInt(0) / 60_000 } }
            return JSONObject("""{"alignment":null}""")
        }
    }

    @After fun close() {
        server?.close()
    }

    private fun connected(transport: Int) {
        val connectivity = app.getSystemService(ConnectivityManager::class.java)
        shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork,
            ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(transport) })
    }

    private class Play(val screen: Screen, val player: ExoPlayer, val server: SlowServer) {
        val held get() = player.totalBufferedDuration / 1000
        val at get() = player.currentPosition / 1000
        /** The moments in which the film stood still for lack of data. */
        var stops = 0
        fun go(seconds: Int) {
            repeat(seconds * 5) {
                ShadowSystemClock.advanceBy(Duration.ofMillis(200))
                player.settle()
                // The bytes of this moment cross the connection in real time.
                server.settle()
                if (player.playbackState == Player.STATE_BUFFERING && at > 0) stops++
            }
        }
    }

    private fun play(film: ByteArray, times: Double, transport: Int = TRANSPORT_WIFI, run: Play.() -> Unit) {
        connected(transport)
        // The simulated device gives an app 16 MB: the player would hold no more than half a minute.
        shadowOf(app.getSystemService(ActivityManager::class.java)).setMemoryClass(256)
        val rate = film.size / (MINUTES * 60)
        val server = SlowServer(film, (rate * times).toLong()).also { this.server = it }
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(Screen::class.java, intent)
        controller.get().film = server.url
        controller.setup()
        try {
            val screen = controller.get()
            val deadline = System.nanoTime() + 20_000_000_000
            fun player() = screen.window.decorView.allViews.filterIsInstance<PlayerView>().singleOrNull()?.player as? ExoPlayer
            while (player()?.currentTracks?.isEmpty != false) {
                assertTrue("the film never opened", System.nanoTime() < deadline)
                Thread.sleep(2)
                ShadowSystemClock.advanceBy(Duration.ofMillis(10))
                main.idle()
            }
            // The device decodes nothing: the title hears that its sound is on, and that its picture came.
            val title = ViewingActivity::class.java.getDeclaredField("titleListener").also { it.isAccessible = true }.get(screen) as Player.Listener
            fun sound() = title.onTracksChanged(Tracks(player()!!.currentTracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO } + Tracks.Group(
                TrackGroup(Format.Builder().setId("2").setLanguage("en").setSampleMimeType("audio/ac3").build()), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))))
            Play(screen, player()!!, server).apply {
                go(2)
                sound()
                title.onRenderedFirstFrame()
                run()
            }
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private fun logged() = ShadowLog.getLogsForTag("FinderSubtitle").map { it.msg }

    private fun Play.said() = "at $at held $held stops $stops ${server.said()} ${logged()} ${screen.heard}"

    /** The server asked for the file's text, and it has none: that is known from the start of the file. */
    @Test fun onAFastNetworkPartsOfTheFilmAreHeardInItsFirstMinutes() = play(plain, 7.0) {
        go(120)
        assertTrue(said(), screen.heard.any { it.size >= 3 })
        assertEquals(said(), 0, stops)
        assertTrue(said(), server.text() < 300_000)
    }

    @Test fun theFilesTextWaitsForTheSpeechAndGoesOnAfterIt() = play(texted, 7.0) {
        while (server.parts().isEmpty() && at < 40) go(1)
        assertTrue(said(), server.parts().isNotEmpty())
        go(2)
        val before = server.text()
        // It goes on within the second in which the speech ends.
        var waiting = before
        while (logged().none { "no more is read ahead" in it } && at < 150) {
            waiting = server.text()
            go(1)
        }
        assertTrue(said(), screen.heard.any { it.size >= 3 })
        assertEquals(said(), before, waiting)
        val ended = at
        while (server.text() - before < 1_000_000 && at < ended + 90) go(1)
        assertTrue("$before ${said()}", server.text() - before >= 1_000_000)
        assertEquals(said(), 0, stops)
    }

    @Test fun aNetworkLittleFasterThanTheFilmIsLeftToIt() = play(plain, 1.15) {
        // The opening reads the index of the file over the same connection.
        go(30)
        stops = 0
        go(90)
        assertEquals(said(), 0, server.parts().size)
        assertEquals(said(), 0, stops)
    }

    @Test fun theReadingGivesWayAsTheNetworkFalls() = play(plain, 7.0) {
        while (server.parts().isEmpty() && at < 40) go(1)
        assertTrue(said(), server.parts().isNotEmpty())
        server.rate /= 14
        while (held > 36 && at < 150) go(1)
        val before = server.parts().sumOf { it.sent }
        go(20)
        assertEquals(said(), before, server.parts().sumOf { it.sent })
        assertEquals(said(), 0, stops)
    }

    @Test fun onMobileDataNothingElseIsRead() = play(plain, 7.0, TRANSPORT_CELLULAR) {
        go(60)
        assertEquals(said(), 0, server.parts().size)
        assertTrue(said(), server.text() < 300_000)
    }

    /** A heavy film in a small memory never holds a minute. */
    @Test fun aFilmThatHoldsAllItCanLeavesTheNetworkToo() {
        val plenty = Plenty()
        fun after(heldMs: Long, all: Boolean) = plenty.apply { holds(heldMs, all) }.yes
        assertFalse(after(30_000, all = false))
        assertFalse(after(19_000, all = true))
        assertTrue(after(30_000, all = true))
        assertTrue("it tops itself up", after(21_000, all = false))
        assertFalse(after(19_000, all = false))
        assertFalse(after(59_000, all = false))
        assertTrue(after(110_000, all = false))
        assertTrue(after(40_000, all = false))
        assertFalse("a jump empties it", after(0, all = false))
    }

    private companion object {
        const val MINUTES = 12
        /** Of 0.5 Mb/s: what counts is how much faster than the film the network is. */
        const val HEAVIER = 6_000
        val plain by lazy { talkingFilm(MINUTES, heavier = HEAVIER) }
        val texted by lazy { talkingFilm(MINUTES, heavier = HEAVIER, text = true) }
    }
}

/** No decoder draws here: the player says that its picture follows, at 24 frames a second. */
@Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
class DrawingPlayer {
    @Implementation fun getVideoDecoderCounters() =
        DecoderCounters().apply { renderedOutputBufferCount = (SystemClock.elapsedRealtime() * 24 / 1000).toInt() }
}

/** The time of the film, for what reads beside it: the device's clock, which the test moves. */
internal class DeviceClock : ReadingClock() {
    override fun nowMs() = SystemClock.elapsedRealtime()
    override fun sleep(ms: Long) {
        val until = nowMs() + ms
        // A test that ends leaves the clock where it is.
        repeat(20_000) { if (nowMs() < until) Thread.sleep(1) else return }
    }
}

/** A film on a server behind a connection of [rate] bytes a second of the device's clock, shared by all who ask. */
internal class SlowServer(private val film: ByteArray, @Volatile var rate: Long) : AutoCloseable {
    class Asked(val from: Long, val atMs: Long) {
        @Volatile var sent = 0L
        @Volatile var open = true
    }
    val asked = CopyOnWriteArrayList<Asked>()
    val sent get() = asked.sumOf { it.sent }
    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${server.localPort}/film.mkv"
    private val sockets = CopyOnWriteArrayList<Socket>()
    private var budget = 0.0
    private var lastMs = SystemClock.elapsedRealtime()
    /** How many times bytes were given: the moment is over once nobody gets any. */
    @Volatile private var given = 0L

    init {
        thread(isDaemon = true) {
            while (true) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                sockets += socket
                // Who leaves in the middle of a film is no failure of the test.
                thread(isDaemon = true) { runCatching { socket.use(::answer) } }
            }
        }
    }

    @Synchronized private fun take(most: Int): Int {
        val now = SystemClock.elapsedRealtime()
        // What nobody took does not wait for the next one.
        budget = minOf(budget + (now - lastMs) * rate / 1000.0, rate / 2.0)
        lastMs = now
        val part = minOf(most, budget.toInt())
        if (part < minOf(most, 512)) return 0
        budget -= part
        given++
        return part
    }

    fun settle() {
        var before: Long
        do {
            before = given
            Thread.sleep(1)
        } while (given != before)
    }

    private fun answer(socket: Socket) {
        socket.sendBufferSize = 16 * 1024
        val request = socket.getInputStream().bufferedReader()
        var from = 0
        val first = request.readLine() ?: return
        while (true) {
            val line = request.readLine() ?: return
            if (line.isEmpty()) break
            if (line.startsWith("Range:", true)) from = line.substringAfter("bytes=").substringBefore('-').toInt()
        }
        val out = socket.getOutputStream()
        out.write(("HTTP/1.1 206 Partial Content\r\nContent-Length: ${film.size - from}\r\n" +
            "Content-Range: bytes $from-${film.size - 1}/${film.size}\r\nConnection: close\r\n\r\n").toByteArray())
        if (first.startsWith("HEAD")) return
        val one = Asked(from.toLong(), SystemClock.elapsedRealtime()).also { asked += it }
        try {
            var at = from
            while (at < film.size) {
                val part = take(minOf(8 * 1024, film.size - at))
                if (part == 0) {
                    Thread.sleep(1)
                    continue
                }
                out.write(film, at, part)
                at += part
                one.sent += part
            }
        } finally {
            one.open = false
        }
    }

    /** The readings of a part in the middle of the film: no index, nor a picture for the bar. */
    fun parts() = asked.filter { it.from in film.size / 4L..film.size * 95L / 100 && it.sent > 300_000 }

    /** How much was read from the start on, but for the player, which is the first to ask and goes on from its second MB. */
    fun text() = asked.filter { it.from < film.size / 4 && it.sent > 300_000 }.drop(2).sumOf { it.sent }

    fun said() = asked.joinToString { "${it.from / 1000}k+${it.sent / 1000}k${if (it.open) "*" else ""}" }

    override fun close() {
        server.close()
        sockets.forEach { runCatching { it.close() } }
    }
}
