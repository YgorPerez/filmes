package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class EmbeddedTextTest {
    private fun read(name: String) = embeddedText(FileDataSource(), fixture(name), speed = Double.POSITIVE_INFINITY)

    @Test fun theFullEnglishTrackComesAsWebVtt() {
        // The file has a forced Portuguese track first, then the English one.
        val track = read("embedded-en.mkv")!!.track!!
        assertEquals("en", track.language)
        assertEquals(
            "WEBVTT\n\n00:00:00.500 --> 00:00:01.800\n<i>Hello</i> there\n\n00:00:02.000 --> 00:00:03.250\nSecond line\n",
            track.vtt
        )
    }

    @Test fun withoutEnglishAnSsaTrackInAnotherLanguage() {
        val track = read("embedded-ja.mkv")!!.track!!
        assertEquals("ja", track.language)
        assertEquals("WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nKonnichiwa\nminna\n", track.vtt)
    }

    @Test fun aFileThatIsNotMatroskaSaysNothing() {
        val file = File.createTempFile("film", ".mp4").apply { writeBytes(ByteArray(4096)) }
        assertNull(embeddedText(FileDataSource(), Uri.fromFile(file), speed = Double.POSITIVE_INFINITY))
    }

    @Test fun aFileWithNoTextThatServesIsReadNoFurtherThanItsStart() {
        for (film in listOf(talkingFilm(4, heavier = 6_000), subtitledFilm(60, Said(List(700) { it * 5_000 }, forced = true)))) {
            val file = File.createTempFile("film", ".mkv").apply { writeBytes(film) }
            val source = WatchedFile()
            assertEquals(Embedded(null), embeddedText(source, Uri.fromFile(file), speed = Double.POSITIVE_INFINITY))
            assertTrue("${source.position} of ${film.size}", source.position < film.size / 10)
        }
    }

    private val clock = SteppedClock()

    private fun read(source: WatchedFile, waits: () -> Boolean) =
        embeddedText(source, fixture("embedded-en.mkv"), speed = Double.POSITIVE_INFINITY, clock = clock, waits = waits)

    /** #3694: a heavy film needs the whole network. */
    @Test(timeout = 20_000) fun nothingIsAskedOfTheSourceUntilTheFilmHasWhatItWants() {
        val source = WatchedFile()
        var asked = 0
        val embedded = read(source) {
            if (asked < 3) assertTrue(source.opened.isEmpty())
            ++asked < 3
        }
        assertNotNull(embedded!!.track)
        assertEquals(listOf(0L), source.opened)
    }

    @Test(timeout = 20_000) fun aLongWaitClosesTheConnectionAndTheReadingGoesOnFromWhereItStopped() {
        val source = WatchedFile()
        val embedded = read(source) { source.position >= 900 && source.closed.isEmpty() }
        assertTrue("${source.closed}", source.closed.first() in 900L..1_700L)
        assertEquals(listOf(0L, source.closed.first()), source.opened)
        assertEquals(read("embedded-en.mkv"), embedded)
    }

    /** The film wants more for an instant many times a second. */
    @Test(timeout = 20_000) fun aShortWaitKeepsTheConnection() {
        val source = WatchedFile()
        var steps = 0
        val embedded = read(source) { source.position >= 900 && ++steps <= 3 }
        assertTrue(steps > 3)
        assertEquals(listOf(0L), source.opened)
        assertEquals(read("embedded-en.mkv"), embedded)
    }

    @Test(timeout = 20_000) fun theEndOfTheFileIsNotAskedFor() {
        val source = WatchedFile()
        val embedded = read(source) { source.position == 1_812L }
        assertEquals(listOf(0L), source.opened)
        assertEquals(read("embedded-en.mkv"), embedded)
    }

    /** Leaving Wi-Fi breaks the connection before the device says it is on mobile data. */
    @Test(timeout = 20_000) fun aConnectionThatBreaksIsOpenedAgainOnceAndNotForEver() {
        val source = WatchedFile(breaks = 1)
        assertEquals(read("embedded-en.mkv"), read(source) { false })
        assertEquals(listOf(0L, source.closed.first()), source.opened)
        val lost = WatchedFile(breaks = 10)
        assertThrows(IOException::class.java) { read(lost) { false } }
        assertEquals(2, lost.opened.size)
    }

    @Test(timeout = 20_000) fun aFirstOpenThatFailsIsTriedAgainOnce() {
        val source = WatchedFile(refusals = 1)
        assertEquals(read("embedded-en.mkv"), read(source) { false })
        assertEquals(listOf(0L, 0L), source.opened)
        val lost = WatchedFile(refusals = 10)
        assertThrows(IOException::class.java) { read(lost) { false } }
        assertEquals(2, lost.opened.size)
    }

    @Test(timeout = 20_000) fun aWaitDoesNotCountForThePace() {
        fun readMs(waits: () -> Boolean) = SteppedClock().also {
            assertNotNull(embeddedText(FileDataSource(), fixture("embedded-en.mkv"), speed = 2.0, clock = it, waits = waits))
        }.nowMs()
        val unwaited = readMs { false }
        assertTrue(unwaited > 0)
        var steps = 0
        // Ten steps of 200 ms, longer than the whole reading.
        assertTrue(unwaited < 2_000)
        assertEquals(unwaited + 2_000, readMs { ++steps <= 10 })
    }

    @Test(timeout = 20_000) fun aClosedViewingEndsAReadingThatWaits() {
        val source = WatchedFile()
        var steps = 0
        assertNull(embeddedText(source, fixture("embedded-en.mkv"), cancelled = { steps >= 3 }, clock = clock, waits = { ++steps; true }))
        assertEquals(3, steps)
        assertTrue(source.opened.isEmpty())
    }

    @Test fun aClosedViewingStopsTheReading() {
        assertNull(embeddedText(FileDataSource(), fixture("embedded-en.mkv"), cancelled = { true }))
    }
}

private fun fixture(name: String) = Uri.fromFile(File(EmbeddedTextTest::class.java.classLoader!!.getResource(name).toURI()))

/** Time passes only when the reading sleeps. */
internal class SteppedClock : ReadingClock() {
    private var ms = 0L
    override fun nowMs() = ms
    override fun sleep(ms: Long) {
        this.ms += ms
    }
}

/** The text of a real file read as the app does, beside the film. */
internal class FixtureReading(onWifi: () -> Boolean = { true }) {
    val source = WatchedFile()
    /** Several steps of the reading that found it still has to wait. */
    private val waited = CountDownLatch(3)
    val sent = CompletableFuture<JSONObject>()
    val reasons = CopyOnWriteArrayList<String>()
    lateinit var working: Thread
    val file = FileReading(
        SubtitleFile(JSONObject().put("hash", "8e245d9679d31e12").put("size", 1812).put("language", "pt-BR"), 0), "", listOf("embedded"),
        { work -> working = thread { work.run() } }, onWifi, { sent.complete(it) }, { reasons += it.kind() }
    ) { _, cancelled, waits ->
        embeddedText(source, fixture("embedded-en.mkv"), cancelled, Double.POSITIVE_INFINITY) {
            waits().also { if (it) waited.countDown() }
        }
    }

    fun assertWaits() {
        assertTrue(waited.await(10, TimeUnit.SECONDS))
        assertTrue(source.opened.isEmpty())
        assertFalse(sent.isDone)
    }

    fun assertSent() = assertEquals("en", sent.get(10, TimeUnit.SECONDS).getJSONObject("embedded").getString("language"))
}

/** A file that comes in small pieces, and says where it was opened and closed. It refuses the first [refusals] opens,
 * and after 900 bytes the connection [breaks] so many times. */
internal class WatchedFile(
    private var breaks: Int = 0, private var refusals: Int = 0, private val file: DataSource = FileDataSource(),
) : DataSource by file {
    val opened = CopyOnWriteArrayList<Long>()
    val closed = CopyOnWriteArrayList<Long>()
    @Volatile var position = 0L

    override fun open(dataSpec: DataSpec): Long {
        opened += dataSpec.position
        position = dataSpec.position
        if (refusals > 0) {
            refusals--
            throw IOException("no network")
        }
        return file.open(dataSpec)
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (position >= 900 && breaks > 0) {
            breaks--
            throw IOException("the network changed")
        }
        val count = file.read(buffer, offset, minOf(length, 64))
        if (count > 0) position += count
        return count
    }

    override fun close() {
        closed += position
        file.close()
    }
}
