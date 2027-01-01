package cloud.temestudo.finder

import android.app.Application
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.mp4.Mp4Extractor
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Reads [film] as the player does; not [whole], up to where the film itself begins. */
internal fun StyledFile.read(film: ByteArray, whole: Boolean, mapped: (SeekMap) -> Unit = {}, jumped: (Long) -> Unit = {},
                                 extractor: Extractor = extractor(), passed: (Long) -> Unit = {}) {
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

/**
 * The bytes in what [root] leads to, by the code's own fields: the same in any process, whatever the heap has. An object
 * counts as 16 bytes and a place in a collection as 4, both under what they take.
 */
private fun bytesFrom(root: Any): Long {
    val seen = java.util.Collections.newSetFromMap(java.util.IdentityHashMap<Any, Boolean>())
    val next = ArrayDeque(listOf(root))
    var bytes = 0L
    while (true) {
        val one = next.removeFirstOrNull() ?: return bytes
        if (!seen.add(one)) continue
        bytes += 16
        val within: Iterable<Any?> = when (one) {
            is ByteArray -> emptyList<Any>().also { bytes += one.size }
            is IntArray -> emptyList<Any>().also { bytes += one.size * 4 }
            is LongArray -> emptyList<Any>().also { bytes += one.size * 8 }
            is Array<*> -> one.asList()
            is Map<*, *> -> one.keys + one.values
            is Iterable<*> -> one
            else -> generateSequence<Class<*>>(one.javaClass) { it.superclass }
                .filter { it.name.startsWith("cloud.temestudo.") || it.name.startsWith("androidx.") }
                .flatMap { it.declaredFields.asSequence() }
                .filter { !it.type.isPrimitive && !java.lang.reflect.Modifier.isStatic(it.modifiers) }
                .map { it.isAccessible = true; it.get(one) }.toList()
        }
        for (each in within) {
            bytes += 4
            if (each != null) next += each
        }
    }
}

/** What reads an MP4 for the player. */
internal fun StyledFile.mp4() = factory().createExtractors().single { it.underlyingImplementation is Mp4Extractor }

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
        val file = StyledFile()
        val extractor = file.extractor()
        var most = 0L
        file.read(film, whole = false, extractor = extractor) { at ->
            // Near the end of the index, with all of it held.
            if (at in film.size - 60_000L..film.size - 20_000L && most == 0L) most = bytesFrom(extractor)
        }
        val lines = 40 * 3_400L
        // Four bytes for each line, and up to twice that as the arrays grow.
        assertTrue("$most", most in lines * 4 until lines * 8)
        // Then only the three tracks to compare with, and what any reader has.
        assertEquals(List(3) { 3_400 }, file.lines.references().map { it.starts.size })
        val kept = bytesFrom(extractor) - bytesFrom(StyledFile().extractor())
        assertTrue("$kept", kept in 3 * 3_400 * 4L until 60_000)
    }

    /** The player's own extractor of an MP4, which it gets by the kind of file. */
    private fun mp4(film: ByteArray) = StyledFile { told++ }.also { it.read(film, whole = false, { map = it }, jumps::add, it.mp4()) }

    @Test fun anMp4HasTheWholeTrackInItsHeader() {
        val file = mp4(mp4Film(100, Said(full, "tx3g")))
        // Not what clears the screen after each line.
        assertEquals(listOf(full), file.said())
        assertTrue(file.lines.references().single().let { it.whole && it.kind == "text" })
        assertEquals(1, told)
        assertTrue(map!!.isSeekable)
        // The header is read as the film opens, and nothing else is.
        assertEquals(emptyList<Long>(), jumps)
        assertEquals(listOf(full), mp4(mp4Film(100, Said(full, "tx3g"), late = true)).said())
        assertEquals(1, jumps.size)
    }

    @Test fun anMp4SubtitleOfAnyTextKindServesWithTheLinesOfAFullOne() {
        val other = lines(100, 7_000)
        val few = lines(100, 100_000)
        assertEquals(listOf(full, other), mp4(mp4Film(100, Said(few, "tx3g"), Said(other, "wvtt"), Said(full, "tx3g"))).said())
        assertEquals(listOf(full), mp4(mp4Film(100, Said(full, "tx3g"), cleared = false)).said())
        // Half of it: with what clears the screen counted, it would have the lines of a full one.
        assertEquals(emptyList<Any>(), mp4(mp4Film(100, Said(lines(100, 30_000), "tx3g"))).said())
        // A sample of these is a stretch of the film, with any number of lines.
        assertEquals(emptyList<Any>(), mp4(mp4Film(100, Said(full, "stpp"), Said(full, "c608"))).said())
    }

    /** Beside the header, which the player holds anyway: 40 languages of a film of three hours. */
    @Test fun theLinesOfAnMp4TakeLittleMemory() {
        val each = List(40) { track -> Said(List(3_400) { 1_000 + track + it * 3_000 }, "tx3g") }
        val file = StyledFile()
        file.read(mp4Film(180, *each.toTypedArray()), whole = false, extractor = file.mp4())
        assertEquals(List(3) { 3_400 }, file.lines.references().map { it.starts.size })
        val kept = bytesFrom(file.lines)
        assertTrue("$kept", kept in 3 * 3_400 * 4L until 60_000)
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
