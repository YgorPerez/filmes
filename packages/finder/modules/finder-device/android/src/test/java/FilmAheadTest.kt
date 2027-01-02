package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.net.ConnectivityManager
import android.net.NetworkCapabilities.TRANSPORT_CELLULAR
import android.net.NetworkCapabilities.TRANSPORT_WIFI
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.io.File
import java.io.IOException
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
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.Condition
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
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
    // Media3 keeps the decoders it found, so another class in this JVM may have found none (#4259).
    @get:Rule val decoders = Decoders()
    private val app = RuntimeEnvironment.getApplication()
    private val film = FilmServer()
    private val playback = TitlePlayback(null)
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

    @Test fun losingATorrentInterruptsTheSubtitleHashInsideTheCachedRead() {
        val reads = RaceCancel()
        fun candidate(cancel: RaceCancel) = VideoCache.phone(app, film.url, "viewer/film", 128L * MB, torrent = true, reads = cancel)
        val video = candidate(reads)
        val first = CountDownLatch(1)
        val observed = VideoCache.Phone(DataSource.Factory {
            val source = video.createDataSource()
            object : DataSource by source {
                override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
                    source.read(buffer, offset, length).also { if (it > 0) first.countDown() }
            }
        }, length = video.length)
        film.holdBody = true
        val client = okhttp3.OkHttpClient()
        val pending = CompletableFuture.supplyAsync {
            runCatching { fileHash(client, film.url, observed, reads = reads) }.exceptionOrNull()
        }
        assertTrue(first.await(5, TimeUnit.SECONDS))
        reads.cancel()
        assertTrue(pending.get(3, TimeUnit.SECONDS) is IOException)
        assertEquals(listOf(0L), film.asked.toList())
        film.holdBody = false
        val winner = candidate(RaceCancel())
        val hash = fileHash(client, film.url, winner)
        assertEquals(FilmServer.SIZE.toLong(), hash.second)
        val fetched = film.asked.toList()
        assertEquals(hash, fileHash(client, film.url, winner))
        assertEquals(fetched, film.asked.toList())
    }

    private fun video() = VideoCache.phone(app, film.url, "viewer/film", 128L * MB, torrent = true)

    /** The film opens, paused, on a device whose apps get [heap] MB. */
    private fun open(heap: Int, captions: MediaItem.SubtitleConfiguration? = null): ExoPlayer {
        shadowOf(app.getSystemService(ActivityManager::class.java)).setMemoryClass(heap)
        ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName("test.raw.decoder").setCapabilities(
            MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder()
                .setMediaFormat(MediaFormat.createAudioFormat(MimeTypes.AUDIO_RAW, 44_100, 2)).build()).build())
        return PlayerView(app).createTitlePlayer(playback, film.url, video()).also {
            player = it
            it.setMediaItem(MediaItem.Builder().setUri(film.url).setSubtitleConfigurations(listOfNotNull(captions)).build())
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

    /** Until nothing more is wanted of the film, in memory or on the disk: with the player paused, that is all there will be. */
    private fun ExoPlayer.rest() = until("the end of the reading") { !isLoading && playback.ahead?.more == false }

    /** A side-loaded subtitle, on from the start or not. */
    private fun captions(on: Boolean) = MediaItem.SubtitleConfiguration.Builder(Uri.parse(film.captions))
        .setMimeType(MimeTypes.TEXT_VTT).setLanguage("pt").setSelectionFlags(if (on) C.SELECTION_FLAG_DEFAULT else 0).build()

    private fun ExoPlayer.captioned() = currentTracks.isTypeSelected(C.TRACK_TYPE_TEXT)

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

    @Test fun aSubtitleOnFromTheStartLeavesTheTwoMinutesToTheFilm() {
        connected(TRANSPORT_WIFI)
        val media = open(heap = 24, captions(on = true))
        media.until("two minutes") { kept() >= 105 }
        assertTrue(media.captioned())
        media.rest()
        assertTrue("${kept()} s", kept() in 105..135)
    }

    @Test fun aSubtitleSheTurnsOnDuringTheFilmLeavesThemToo() {
        connected(TRANSPORT_CELLULAR)
        val media = open(heap = 24, captions(on = false))
        media.until("what fits in memory") { media.bufferedPosition >= 20_000 && !media.isLoading }
        assertFalse(media.captioned())
        media.trackSelectionParameters = media.trackSelectionParameters.buildUpon().setPreferredTextLanguage("pt").build()
        media.until("the subtitle") { media.captioned() && !media.isLoading }
        connected(TRANSPORT_WIFI)
        media.until("two minutes") { kept() >= 105 }
    }

    @Test fun whileAnotherFileGetsReadyOnlyTwentySecondsAreHeld() {
        for (heap in listOf(24, 256)) {
            connected(TRANSPORT_WIFI)
            var trial = true
            playback.yields = { trial }
            val media = open(heap)
            media.until("twenty seconds") { media.bufferedPosition >= 7_000 && !media.isLoading }
            media.rest()
            assertTrue("${kept()} s", kept() in 15..40)
            trial = false
            media.until("two minutes") { maxOf(kept(), media.bufferedPosition / 1000) >= 105 }
            media.release()
            player = null
            VideoCache.clear(app)
        }
    }

    @Test fun mobileDataEndsWhatTheDiskHeldAhead() {
        connected(TRANSPORT_WIFI)
        film.slow = true
        val media = open(heap = 24)
        media.until("the disk goes ahead") { kept() >= 50 }
        connected(TRANSPORT_CELLULAR)
        media.rest()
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

    /** A late subtitle no longer resets the film or interrupts the buffered picture (#5342). */
    @Test fun aSubtitleThatComesLateLeavesThePlayerReady() {
        connected(TRANSPORT_WIFI)
        val media = open(heap = 24)
        val said = mutableListOf<String>()
        media.addListener(object : Player.Listener {
            override fun onMediaItemTransition(item: MediaItem?, reason: Int) { said += "item $reason" }
            override fun onPlaybackStateChanged(state: Int) {
                said += "state $state"
            }
        })
        media.until("the opening") { media.playbackState == Player.STATE_READY }
        assertTrue("${playback.startedWith} ms", playback.startedWith >= 1_000)
        said.clear()
        playback.adopt(film.url, emptyList())
        playback.askCaptions("pt-BR")
        val track = ExternalSubtitle("finder-imdb-0", "late", "pt-BR", SubtitleOrigin.IMDB).asAsked()
        playback.attachSubtitles(media, listOf(track), android.os.Handler(android.os.Looper.getMainLooper()),
            { it.run() }, { _, _ -> "WEBVTT\n\n00:00.000 --> 00:10.000\nOi\n".toByteArray() }, SaidAudio("en", listOf("en")))
        media.settle()
        assertEquals("Oi", media.currentCues.cues.firstOrNull()?.text?.toString())
        assertTrue(said.toString(), said.isEmpty())
        playback.late = null
    }

    /** Told each time the reading ahead comes to rest: a rest is over at once, and another follows while there is nothing to read. */
    private val rests = Semaphore(0)
    /** The pauses it took after a failure, in seconds. */
    private val pauses = CopyOnWriteArrayList<Long>()
    private fun rest(changed: Condition, nanos: Long): Long {
        if (nanos >= 1_000_000_000) pauses += TimeUnit.NANOSECONDS.toSeconds(nanos)
        rests.release()
        return changed.awaitNanos(minOf(nanos, 1_000_000))
    }
    /** It rests, and goes on resting. */
    private fun rested() {
        rests.drainPermits()
        repeat(3) { assertTrue("it never rests", rests.tryAcquire(10, TimeUnit.SECONDS)) }
    }

    private val reasons = CopyOnWriteArrayList<String>()
    /** [streams], one for each time the source is opened. */
    private fun reading(vararg streams: Stream): FilmAhead {
        val next = streams.iterator()
        return FilmAhead({ next.next() }, { 64L * MB }, { true }, { it == Uri.EMPTY }, { reasons += it.kind() }, ::rest)
    }

    /** The player reads the first bytes of the film and holds all it wants: a twentieth more is read ahead. */
    private fun FilmAhead.begin(network: AtomicLong = AtomicLong()): DataSource {
        val reader = createDataSource()
        reader.addTransferListener(Counts(network))
        reader.open(DataSpec(Uri.EMPTY))
        assertEquals(1000, reader.read(ByteArray(1000), 0, 1000))
        assertFalse(more)
        hold(full = true, share = 0.05)
        return reader
    }

    private fun FilmAhead.toItsEnd() {
        while (more) assertTrue("it stopped", rests.tryAcquire(10, TimeUnit.SECONDS))
        // Fifty seconds of a thousand.
        assertTrue("${heldMs(1_000_000)} ms", heldMs(1_000_000) >= 50_000)
    }

    /** The stall rule (#3720) goes by the bytes that come, and the thumbnails (#3723) by whether more is still to be held. */
    @Test fun whileThePlayerWaitsForWhatTheDiskLacksNothingElseIsRead() {
        val network = AtomicLong()
        val ahead = Stream(blocks = 97)
        val behind = Stream(blocks = 0)
        val source = reading(ahead, behind)
        val reader = source.begin(network)
        assertTrue(ahead.dry.await(10, TimeUnit.SECONDS))
        assertTrue(source.more)
        val waiting = CompletableFuture.supplyAsync { reader.read(ByteArray(1000), 0, 1000) }
        assertTrue(behind.dry.await(10, TimeUnit.SECONDS))
        ahead.blocks.release(10_000)
        rested()
        assertFalse(waiting.isDone)
        // The block already asked for came, and no other.
        assertEquals(1000L + 97 * 65_536, network.get())
        behind.blocks.release()
        assertEquals(1000, waiting.get(5, TimeUnit.SECONDS))
        source.toItsEnd()
        reader.close()
    }

    /** The text of the file is read beside the film (#3917): the player rests, and the disk still wants more. */
    @Test fun theFilesTextWaitsForTheReadingAhead() {
        val stream = Stream(blocks = 97)
        val source = reading(stream)
        val reader = source.begin()
        assertTrue(stream.dry.await(10, TimeUnit.SECONDS))
        playback.loading = false
        playback.ahead = source
        val text = FixtureReading()
        text.file.start(playback)
        text.assertWaits()
        stream.blocks.release(10_000)
        text.assertSent()
        assertFalse(source.more)
        reader.close()
    }

    /** On mobile data nothing more is wanted: what is on its way to the disk ends there. */
    @Test fun whatIsNoLongerWantedIsNotRead() {
        val network = AtomicLong()
        val stream = Stream(blocks = 97)
        val source = reading(stream)
        val reader = source.begin(network)
        assertTrue(stream.dry.await(10, TimeUnit.SECONDS))
        source.hold(full = true, share = 0.0)
        assertFalse(source.more)
        stream.blocks.release(10_000)
        rested()
        assertEquals(1000L + 97 * 65_536, network.get())
        reader.close()
    }

    /** A side-loaded subtitle comes through the same player, and ends while the film goes on. */
    @Test fun aSubtitleNeverTakesTheFilmsPlace() {
        // It has more than the first share, 819 blocks, and less than the room, 1024, so the reading still wants more when it is asked (#4598).
        val stream = Stream(blocks = 900)
        val source = reading(stream, Stream(blocks = 1))
        val reader = source.begin()
        val captions = source.createDataSource()
        captions.open(DataSpec(Uri.parse("https://finder.example/pt.vtt")))
        assertEquals(1000, captions.read(ByteArray(1000), 0, 1000))
        source.hold(full = true, share = 0.05)
        captions.close()
        source.toItsEnd()
        // The player says it many times a second: one that finds the reading busy is let go.
        repeat(1_000) { if (!source.more) source.hold(full = true, share = 0.1) }
        assertTrue(source.more)
        stream.blocks.release(10_000)
        reader.close()
    }

    @Test fun afterTheNetworkDropsItReadsOnByItselfWithAPauseBetweenTries() {
        val lost = Stream(blocks = 97, breaks = true)
        val back = Stream(blocks = 10_000)
        val source = reading(lost, Stream(opens = false), Stream(opens = false), back)
        val reader = source.begin()
        source.toItsEnd()
        assertEquals(listOf(2L, 4L, 8L), pauses)
        assertEquals("from where it was", 1000L + 96 * 65_536, back.from)
        assertEquals("the reason once, by its kind", listOf("ioexception"), reasons)
        reader.close()
    }

    /** Media3 has its own way with a film that fails: it opens it again, or tells the player. */
    @Test fun aPlayerThatGetsToTheFailureHearsOfIt() {
        val source = reading(*Array(10_000) { if (it == 0) Stream(blocks = 11, breaks = true) else Stream(opens = false) })
        val reader = source.begin()
        assertThrows(IOException::class.java) { while (true) reader.read(ByteArray(65_536), 0, 65_536) }
        reader.close()
    }

    @Test fun whatCameForThePlaceSheLeftDoesNotCountForTheNext() {
        val arrivals = Arrivals()
        arrivals.look(10_000)
        arrivals.onBytesTransferred(Stream(), DataSpec(Uri.EMPTY), true, 10 * MB)
        arrivals.jumped(11_500)
        arrivals.look(12_100)
        arrivals.look(13_600)
        assertEquals(0, arrivals.at)
        arrivals.onBytesTransferred(Stream(), DataSpec(Uri.EMPTY), true, MB)
        arrivals.look(15_700)
        assertEquals(15_700, arrivals.at)
        // 64 KB a second is 65 536 bytes, as on the site.
        arrivals.onBytesTransferred(Stream(), DataSpec(Uri.EMPTY), true, 2 * 65_535)
        arrivals.look(17_700)
        assertEquals(15_700, arrivals.at)
        arrivals.onBytesTransferred(Stream(), DataSpec(Uri.EMPTY), true, 2 * 65_536)
        arrivals.look(19_700)
        assertEquals(19_700, arrivals.at)
    }

    @Test fun theBytesReadAheadAreTheFilms() {
        val source = FilmAhead(video(), { 64L * MB }, kept = { true })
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

/** A gigabyte from the network, 64 KB in each of [blocks]. Without one left it is [dry]: it waits for more, or [breaks]. */
private class Stream(blocks: Int = 0, private val breaks: Boolean = false, private val opens: Boolean = true) : BaseDataSource(true) {
    val blocks = Semaphore(blocks)
    val dry = CountDownLatch(1)
    @Volatile var from = -1L
    override fun open(spec: DataSpec): Long {
        if (!opens) throw IOException("no network")
        from = spec.position
        transferInitializing(spec)
        transferStarted(spec)
        return 1024L * MB - spec.position
    }
    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (!blocks.tryAcquire()) {
            dry.countDown()
            if (breaks) throw IOException("the network dropped")
            blocks.acquire()
        }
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
    @Volatile var holdBody = false
    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${server.localPort}/${"a".repeat(40)}/2"
    /** A subtitle on the same server. */
    val captions = "http://127.0.0.1:${server.localPort}/pt.vtt"
    private val begun = CountDownLatch(1)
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
            if (line.startsWith("HEAD ")) {
                socket.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: $SIZE\r\nConnection: close\r\n\r\n".toByteArray())
                return
            }
            if (line.startsWith("GET /pt.vtt")) return caption(socket)
            if (line.startsWith("Range:", true)) from = line.substringAfter("bytes=").substringBefore('-').toInt()
        }
        asked += from.toLong()
        val out: OutputStream = socket.getOutputStream()
        out.write(("HTTP/1.1 206 Partial Content\r\nContent-Length: ${SIZE - from}\r\n" +
            "Content-Range: bytes $from-${SIZE - 1}/$SIZE\r\nConnection: close\r\n\r\n").toByteArray())
        if (holdBody) {
            out.write(part(from, 1))
            out.flush()
            request.read()
            return
        }
        for (at in from until SIZE step PIECE) {
            if (slow) Thread.sleep(40)
            out.write(part(at, minOf(PIECE, SIZE - at)))
            if (at >= 8 * PIECE) begun.countDown()
        }
        out.flush()
    }

    /** Comes once the film does, so the player opens it last. */
    private fun caption(socket: Socket) {
        begun.await()
        val text = "WEBVTT\n\n00:00:01.000 --> 00:04:00.000\nOi\n"
        socket.getOutputStream().apply {
            write("HTTP/1.1 200 OK\r\nContent-Length: ${text.length}\r\nConnection: close\r\n\r\n$text".toByteArray())
            flush()
        }
    }

    override fun close() {
        begun.countDown()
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
