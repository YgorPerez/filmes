package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.DataSink
import androidx.media3.datasource.DataSpec
import java.io.IOException
import java.util.concurrent.CountDownLatch
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the player reads is kept without holding it (#3694), against a disk that stops. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LateWritesTest {
    private val film = ByteArray(24 * MB) { ((it * 7 + (it shr 9)) and 255).toByte() }
    private var stuck = CountDownLatch(0)
    private var fails = false
    /** What the disk wrote, by where each run begins. */
    private val runs = java.util.concurrent.ConcurrentSkipListMap<Long, java.io.ByteArrayOutputStream>()
    @Volatile private var open = false
    private val disk = object : DataSink {
        private var run = java.io.ByteArrayOutputStream()
        override fun open(spec: DataSpec) {
            assertFalse(open)
            open = true
            run = java.io.ByteArrayOutputStream().also { runs[spec.position] = it }
        }
        override fun write(buffer: ByteArray, offset: Int, length: Int) {
            stuck.await()
            if (fails) throw IOException("full")
            run.write(buffer, offset, length)
        }
        override fun close() {
            open = false
        }
    }
    private val writes = LateWrites(disk)

    private fun open(from: Int) = writes.open(DataSpec(Uri.parse("https://host/film"), from.toLong(), (film.size - from).toLong()))
    private fun give(from: Int, to: Int) {
        for (at in from until to step PIECE) writes.write(film, at, minOf(PIECE, to - at))
    }
    private fun written() = runs.values.sumOf { it.size() }
    private fun assertSameFilm() = runs.forEach { (from, run) ->
        assertArrayEquals(film.copyOfRange(from.toInt(), from.toInt() + run.size()), run.toByteArray())
    }

    @Test fun allOfItIsWrittenByTheTimeItCloses() {
        open(1000)
        give(1000, 5 * MB)
        writes.close()
        assertEquals(setOf(1000L), runs.keys)
        assertEquals(5 * MB - 1000, written())
        assertSameFilm()
        assertFalse(open)
    }

    @Test(timeout = 20_000) fun aDiskThatStopsNeverHoldsTheReadsAndLosesOnlyWhatDoesNotFit() {
        stuck = CountDownLatch(1)
        open(0)
        give(0, 12 * MB)
        stuck.countDown()
        while (written() < 8 * MB) Thread.yield()
        // Kept again from where the film is by then, apart from the first run.
        give(12 * MB, 14 * MB)
        writes.close()
        assertEquals(2, runs.size)
        assertTrue(runs.lastKey() >= 12 * MB)
        assertEquals(14L * MB, runs.lastKey() + runs.lastEntry()!!.value.size())
        assertSameFilm()
    }

    @Test(timeout = 20_000) fun aDiskThatFailsLeavesTheFilmAlone() {
        fails = true
        open(0)
        give(0, film.size)
        writes.close()
        assertEquals(0, written())
        fails = false
        open(0)
        give(0, MB)
        writes.close()
        assertEquals(MB, written())
        assertSameFilm()
    }

    private companion object {
        const val MB = 1024 * 1024
        const val PIECE = 8000
    }
}
