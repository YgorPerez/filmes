package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.net.ConnectivityManager
import android.net.NetworkCapabilities.TRANSPORT_CELLULAR
import android.net.NetworkCapabilities.TRANSPORT_WIFI
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.io.File
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodecList
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.shadows.ShadowSystemClock

private const val MB = 1024 * 1024

/** How much of a film the device holds ahead of the player (#3722). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FilmAheadTest {
    private val app = RuntimeEnvironment.getApplication()
    private val film = FilmServer()
    private var player: ExoPlayer? = null

    @After fun close() {
        player?.release()
        film.close()
        VideoCache.clear(app)
    }

    private fun connected(transport: Int) {
        val connectivity = app.getSystemService(ConnectivityManager::class.java)
        shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork,
            ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addTransportType(transport) })
    }

    private fun video() = VideoCache.phone(app, film.url, "viewer/film", 128L * MB, torrent = true)

    /** The film opens, paused, on a device whose apps get [heap] MB. */
    private fun open(heap: Int): ExoPlayer {
        shadowOf(app.getSystemService(ActivityManager::class.java)).setMemoryClass(heap)
        ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName("test.raw.decoder").setCapabilities(
            MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder()
                .setMediaFormat(MediaFormat.createAudioFormat(MimeTypes.AUDIO_RAW, 44_100, 2)).build()).build())
        return PlayerView(app).createTitlePlayer(null, film.url, video()).also {
            player = it
            it.setMediaItem(MediaItem.fromUri(film.url))
            it.prepare()
        }
    }

    /** Seconds of the film the device's disk holds. */
    private fun kept() = File(app.cacheDir, "video").walk().filter { it.isFile && it.name.endsWith(".exo") }
        .sumOf { it.length() } / FilmServer.SECOND

    private fun ExoPlayer.until(what: String, done: () -> Boolean) {
        val deadline = System.nanoTime() + 20_000_000_000
        while (!done()) {
            assertTrue("$what: ${kept()} s kept, ${bufferedPosition / 1000} s in memory", System.nanoTime() < deadline)
            step()
        }
        assertNull(playerError)
    }

    /** The player works by the device's clock, which stands still in a test. */
    private fun ExoPlayer.step() {
        ShadowSystemClock.advanceBy(Duration.ofMillis(10))
        settle()
    }

    /** Longer than anything the app waits for before it reads more. */
    private fun ExoPlayer.rest() {
        val end = System.nanoTime() + 3_000_000_000
        while (System.nanoTime() < end) step()
    }

    @Test fun onWifiTwoMinutesAreHeldAndTheMemoryStaysWithinItsThird() {
        connected(TRANSPORT_WIFI)
        val media = open(heap = 24)
        media.until("two minutes") { kept() >= 105 }
        media.rest()
        assertTrue("${kept()} s", kept() in 105..135)
        assertTrue("${media.bufferedPosition} ms in memory", media.bufferedPosition < 48_000)
        assertEquals("the film came once", 1, film.asked.size)
    }

    @Test fun withMemoryToSpareTwoMinutesAreHeldInIt() {
        connected(TRANSPORT_WIFI)
        val media = open(heap = 256)
        media.until("two minutes") { media.bufferedPosition >= 118_000 }
        media.rest()
        assertTrue("${media.bufferedPosition} ms", media.bufferedPosition in 118_000..130_000)
    }

    @Test fun onMobileDataItHoldsWhatItHeldAndFollowsTheConnection() {
        connected(TRANSPORT_CELLULAR)
        val media = open(heap = 256)
        media.until("what it held") { media.bufferedPosition >= 49_000 }
        media.rest()
        assertTrue("${media.bufferedPosition} ms", media.bufferedPosition in 49_000..60_000)
        assertTrue("${kept()} s", kept() <= 62)
        connected(TRANSPORT_WIFI)
        media.until("two minutes") { media.bufferedPosition >= 118_000 }
        assertEquals("the film came once", 1, film.asked.size)
    }

    @Test fun mobileDataEndsWhatTheDiskHeldAhead() {
        connected(TRANSPORT_WIFI)
        film.slow = true
        val media = open(heap = 24)
        media.until("the disk goes ahead") { kept() >= 50 }
        connected(TRANSPORT_CELLULAR)
        media.rest()
        val then = kept()
        media.rest()
        assertTrue("${kept()} s after $then", kept() <= then + 12)
        assertTrue("${kept()} s", kept() < 105)
    }

    @Test fun aJumpWithinWhatIsHeldAsksNothingOfTheSource() {
        connected(TRANSPORT_WIFI)
        val media = open(heap = 24)
        media.until("two minutes") { kept() >= 105 }
        media.seekTo(70_000)
        media.until("the jump") { media.playbackState == ExoPlayer.STATE_READY && media.bufferedPosition > 75_000 }
        assertTrue(film.asked.none { it in 70L * FilmServer.SECOND..100L * FilmServer.SECOND })
    }

    /** The stall rule (#3720) goes by the bytes that come, and the thumbnails (#3723) by whether more is still to be held. */
    @Test fun whileThePlayerWaitsForWhatTheDiskLacksNothingElseIsRead() {
        val network = AtomicLong()
        val answers = CountDownLatch(1)
        var opened = 0
        val source = FilmAhead({ if (opened++ == 0) Stream(null) else Stream(answers) }, { 64L * MB }) { true }
        val reader = source.createDataSource()
        reader.addTransferListener(Counts(network))
        reader.open(DataSpec(Uri.EMPTY))
        val buffer = ByteArray(1000)
        assertEquals(1000, reader.read(buffer, 0, 1000))
        assertFalse(source.more)
        source.hold(full = true, share = 0.05)
        val deadline = System.nanoTime() + 10_000_000_000
        while (network.get() < 6 * MB && System.nanoTime() < deadline) Thread.sleep(1)
        assertTrue(source.more)
        val waiting = CompletableFuture.supplyAsync { reader.read(buffer, 0, 1000) }
        Thread.sleep(300)
        val then = network.get()
        Thread.sleep(500)
        assertFalse(waiting.isDone)
        assertEquals("read elsewhere meanwhile", then, network.get())
        answers.countDown()
        assertEquals(1000, waiting.get(5, TimeUnit.SECONDS))
        while (source.more && System.nanoTime() < deadline) Thread.sleep(5)
        assertFalse(source.more)
        reader.close()
    }

    @Test fun whatCameForThePlaceSheLeftDoesNotCountForTheNext() {
        val arrivals = Arrivals()
        arrivals.look(10_000)
        arrivals.onBytesTransferred(Stream(null), DataSpec(Uri.EMPTY), true, 10 * MB)
        arrivals.jumped(11_500)
        arrivals.look(12_100)
        arrivals.look(13_600)
        assertEquals(0, arrivals.at)
        arrivals.onBytesTransferred(Stream(null), DataSpec(Uri.EMPTY), true, MB)
        arrivals.look(15_700)
        assertEquals(15_700, arrivals.at)
    }

    @Test fun theBytesReadAheadAreTheFilms() {
        val source = FilmAhead(video(), { 64L * MB }) { true }
        val reader = source.createDataSource()
        val whole = reader.open(DataSpec(Uri.parse(film.url)))
        assertEquals(FilmServer.SIZE.toLong(), whole)
        var read = 0
        val buffer = ByteArray(50_000)
        fun take(until: Int) {
            while (read < until) {
                val count = reader.read(buffer, 0, minOf(buffer.size, until - read))
                assertTrue(count > 0)
                assertArrayEquals("at $read", film.part(read, count), buffer.copyOf(count))
                read += count
            }
        }
        take(3 * MB)
        source.hold(full = true, share = 0.5)
        val deadline = System.nanoTime() + 20_000_000_000
        while (source.more && System.nanoTime() < deadline) Thread.sleep(20)
        // Half of the five minutes, from where the player is: 18 s in. The disk has it but for the piece being written.
        assertTrue("${source.heldMs(300_000)} ms", source.heldMs(300_000) in 149_990..151_000)
        assertTrue("${kept()} s", kept() >= 150)
        source.hold(full = false, share = 0.0)
        take(FilmServer.SIZE)
        assertEquals(-1, reader.read(buffer, 0, buffer.size))
        reader.close()
        assertEquals("the film came once", 1, film.asked.size)
    }
}

/** A gigabyte from the network, at 64 KB in 2 ms, which first waits for [answers]. */
private class Stream(private val answers: CountDownLatch?) : BaseDataSource(true) {
    override fun open(spec: DataSpec): Long {
        transferInitializing(spec)
        transferStarted(spec)
        return 1024L * MB - spec.position
    }
    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (answers == null) Thread.sleep(2) else answers.await()
        bytesTransferred(length)
        return length
    }
    override fun getUri(): Uri = Uri.EMPTY
    override fun close() = Unit
}

private class Counts(private val network: AtomicLong) : TransferListener {
    override fun onTransferInitializing(source: DataSource, spec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferStart(source: DataSource, spec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferEnd(source: DataSource, spec: DataSpec, isNetwork: Boolean) = Unit
    override fun onBytesTransferred(source: DataSource, spec: DataSpec, isNetwork: Boolean, count: Int) {
        if (isNetwork) network.addAndGet(count.toLong())
    }
}

/** A film of five minutes, as sound with a fixed weight, on a source faster than it plays. */
private class FilmServer : AutoCloseable {
    private val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).put("RIFF".toByteArray()).putInt(SIZE - 8)
        .put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(2).putInt(44_100).putInt(SECOND)
        .putShort(4).putShort(16).put("data".toByteArray()).putInt(SIZE - 44).array()

    /** Made as it is asked: whole, the film would take a tenth of the tests' memory. */
    fun part(from: Int, count: Int) = ByteArray(count) {
        val at = from + it
        if (at < header.size) header[at] else ((at * 7 + (at shr 9)) and 255).toByte()
    }

    /** Where each request began. */
    val asked = CopyOnWriteArrayList<Long>()
    @Volatile var slow = false
    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${server.localPort}/${"a".repeat(40)}/2"
    private val open = CopyOnWriteArrayList<Socket>()

    init {
        thread(isDaemon = true) {
            while (true) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                open += socket
                // The player leaves in the middle of a film: that is not a failure of the test.
                thread(isDaemon = true) { runCatching { socket.use(::answer) } }
            }
        }
    }

    private fun answer(socket: Socket) {
        val request = socket.getInputStream().bufferedReader()
        var from = 0
        while (true) {
            val line = request.readLine() ?: return
            if (line.isEmpty()) break
            if (line.startsWith("Range:", true)) from = line.substringAfter("bytes=").substringBefore('-').toInt()
        }
        asked += from.toLong()
        val out: OutputStream = socket.getOutputStream()
        out.write(("HTTP/1.1 206 Partial Content\r\nContent-Length: ${SIZE - from}\r\n" +
            "Content-Range: bytes $from-${SIZE - 1}/$SIZE\r\nConnection: close\r\n\r\n").toByteArray())
        for (at in from until SIZE step PIECE) {
            if (slow) Thread.sleep(40)
            out.write(part(at, minOf(PIECE, SIZE - at)))
        }
        out.flush()
    }

    override fun close() {
        server.close()
        open.forEach { it.close() }
    }

    companion object {
        /** Bytes in a second of the film. */
        const val SECOND = 44_100 * 4
        const val SIZE = 300 * SECOND
        private const val PIECE = 64 * 1024
    }
}
