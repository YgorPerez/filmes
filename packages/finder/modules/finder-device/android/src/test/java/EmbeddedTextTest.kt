package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import java.io.File
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class EmbeddedTextTest {
    private fun fixture(name: String) = Uri.fromFile(File(javaClass.classLoader!!.getResource(name).toURI()))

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

    private fun read(source: WatchedFile, waits: () -> Boolean) =
        embeddedText(source, fixture("embedded-en.mkv"), speed = Double.POSITIVE_INFINITY, waits = waits)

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
        assertNull(read(lost) { false })
        assertEquals(2, lost.opened.size)
    }

    @Test(timeout = 20_000) fun aWaitDoesNotCountForThePace() {
        var steps = 0
        var ended = 0L
        // At twice the speed of play the last line, at two seconds, is a second away. The wait is longer.
        embeddedText(FileDataSource(), fixture("embedded-en.mkv"), speed = 2.0, waits = {
            if (ended == 0L && ++steps > 6) ended = System.nanoTime()
            ended == 0L
        })
        assertTrue(System.nanoTime() - ended >= 500_000_000)
    }

    @Test(timeout = 20_000) fun aClosedViewingEndsAReadingThatWaits() {
        val source = WatchedFile()
        var steps = 0
        assertNull(embeddedText(source, fixture("embedded-en.mkv"), cancelled = { steps >= 3 }, waits = { ++steps; true }))
        assertEquals(3, steps)
        assertTrue(source.opened.isEmpty())
    }

    @Test fun aClosedViewingStopsTheReading() {
        assertNull(embeddedText(FileDataSource(), fixture("embedded-en.mkv"), cancelled = { true }))
    }
}

/** A file that comes in small pieces, and says where it was opened and closed. After 900 bytes the connection [breaks] so many times. */
internal class WatchedFile(private var breaks: Int = 0, private val file: DataSource = FileDataSource()) : DataSource by file {
    val opened = CopyOnWriteArrayList<Long>()
    val closed = CopyOnWriteArrayList<Long>()
    @Volatile var position = 0L

    override fun open(dataSpec: DataSpec): Long {
        opened += dataSpec.position
        position = dataSpec.position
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
