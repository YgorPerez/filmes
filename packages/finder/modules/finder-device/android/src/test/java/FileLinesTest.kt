package cloud.temestudo.finder

import android.app.Application
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Reads [film] as the player does; not [whole], up to where the film itself begins. */
internal fun StyledFile.read(film: ByteArray, whole: Boolean, mapped: (SeekMap) -> Unit = {}, jumped: (Long) -> Unit = {},
                                 passed: (Long) -> Unit = {}) {
    val extractor = extractor()
    var known = false
    extractor.init(object : ExtractorOutput {
        override fun endTracks() = Unit
        override fun seekMap(seekMap: SeekMap) {
            known = true
            mapped(seekMap)
        }
        override fun track(track: Int, type: Int) = DiscardingTrackOutput()
    })
    val position = PositionHolder()
    while (true) {
        val stream = film.inputStream(position.position.toInt(), film.size - position.position.toInt())
        val input = DefaultExtractorInput({ into, at, length ->
            passed((film.size - stream.available()).toLong())
            stream.read(into, at, length)
        }, position.position, film.size.toLong())
        var status: Int
        do {
            status = extractor.read(input, position)
            if (!whole && status == Extractor.RESULT_CONTINUE && known) return
        } while (status == Extractor.RESULT_CONTINUE)
        if (status != Extractor.RESULT_SEEK) return
        jumped(position.position)
    }
}

/** When the file's own subtitles start (#5460), as the player's extractor finds it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FileLinesTest {
    private var told = 0
    private var map: SeekMap? = null
    /** Where the reading jumped to. */
    private val jumps = mutableListOf<Long>()

    /** What the player knows of [film]; not [whole], before the first line of the film itself is read. */
    private fun read(film: ByteArray, whole: Boolean = true) =
        StyledFile { told++ }.also { it.read(film, whole, { map = it }, jumps::add) }

    private fun lines(minutes: Int, each: Int) = (each until minutes * 60_000 step each).toList()
    private val full = lines(100, 6_000)

    private fun StyledFile.said() = lines.references().map { it.starts.toList() }

    @Test fun theIndexHasTheWholeTrackBeforeTheFilmIsRead() {
        val file = read(subtitledFilm(100, Said(full)), whole = false)
        assertEquals(listOf(full), file.said())
        assertTrue(file.lines.references().single().whole)
        assertEquals(1, told)
        assertTrue(map!!.isSeekable)
        // To the index and back, as Media3 does by itself: nothing else is asked of the host.
        assertEquals(2, jumps.size)
    }

    @Test fun aTrackFlaggedAsForcedServesOnlyWithTheLinesOfAFullOne() {
        val few = lines(100, 100_000)
        assertEquals(emptyList<Any>(), read(subtitledFilm(100, Said(few, forced = true)), whole = false).said())
        assertEquals(listOf(full), read(subtitledFilm(100, Said(few), Said(full, forced = true)), whole = false).said())
        // One that says it is whole goes first.
        val other = lines(100, 7_000)
        assertEquals(listOf(other, full), read(subtitledFilm(100, Said(full, forced = true), Said(other)), whole = false).said())
    }

    @Test fun imagesServeAfterTextAndCommentsLast() {
        val images = lines(100, 3_000)
        val comments = lines(100, 2_000)
        assertEquals(listOf(full, images, comments), read(subtitledFilm(100, Said(comments, name = "Director's Commentary"),
            Said(images, "S_HDMV/PGS"), Said(full)), whole = false).said())
        // Half of an image track's entries only take an image away.
        assertEquals(emptyList<Any>(), read(subtitledFilm(100, Said(lines(100, 15_000), "S_HDMV/PGS")), whole = false).said())
        assertEquals(1, read(subtitledFilm(100, Said(lines(100, 15_000), "S_VOBSUB")), whole = false).said().size)
    }

    @Test fun aTrackThatEndsEarlyIsNotTheWholeFilm() =
        assertEquals(emptyList<Any>(), read(subtitledFilm(100, Said(lines(50, 3_000))), whole = false).said())

    @Test fun withoutThemInTheIndexTheLinesAreThoseReadAsTheFilmPlays() {
        val film = subtitledFilm(10, Said(lines(10, 6_000)), Said(lines(10, 5_000), forced = true), indexed = false)
        assertEquals(emptyList<Any>(), read(film, whole = false).said())
        val file = read(film)
        assertEquals(listOf(lines(10, 6_000)), file.said())
        assertFalse(file.lines.references().single().whole)
        // At 20 lines and each 5 from there, of both tracks.
        assertTrue("$told", told > 10)
    }

    @Test fun aHeadAtTheEndOfTheFileLeadsToTheIndex() {
        for (hops in 1..2) {
            jumps.clear()
            map = null
            assertEquals(listOf(full), read(subtitledFilm(100, Said(full), hops = hops), whole = false).said())
            assertTrue("$hops", map!!.isSeekable)
            assertEquals(hops + 2, jumps.size)
        }
    }

    /**
     * The largest index measured had 4.1 MB (#5458): a remux with subtitles in 40 languages. The TV has about 26 MB of heap
     * to spare, and this is held beside a film that opens.
     */
    @Test fun aLargeIndexTakesLittleMemory() {
        val each = List(40) { track -> Said(List(3_400) { 1_000 + track + it * 2_000 }) }
        val film = subtitledFilm(120, *each.toTypedArray())
        fun used() = Runtime.getRuntime().run {
            repeat(3) { System.gc() }
            totalMemory() - freeMemory()
        }
        val file = StyledFile()
        var most = 0L
        val before = used()
        file.read(film, whole = false, jumped = {}) { at ->
            // Near the end of the index, with all of it held.
            if (at in film.size - 60_000L..film.size - 20_000L && most == 0L) most = used() - before
        }
        val kept = used() - before
        assertEquals(3, file.lines.references().size)
        assertTrue("$most", most in 1 until 2_000_000)
        assertTrue("$kept", kept < 300_000)
    }

    /** What a head says is not always there: the film plays, as it did, and its lines are those read. */
    @Test fun aHeadThatLeadsNowhereLeavesTheFilmToPlay() {
        val said = Said(lines(10, 6_000))
        // The download ended before the head: 50 bytes.
        val cut = subtitledFilm(10, said, hops = 1, ends = false).let { it.copyOf(it.size - 50) }
        for (film in listOf(subtitledFilm(10, said, hops = 1, ends = false), cut,
            subtitledFilm(10, said, hops = 4))) {
            map = null
            jumps.clear()
            assertEquals(listOf(said.starts), read(film).said())
            assertFalse(map!!.isSeekable)
            assertTrue("$jumps", jumps.size <= 4)
        }
    }
}
