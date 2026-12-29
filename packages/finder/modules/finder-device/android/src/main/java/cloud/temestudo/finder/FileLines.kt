package cloud.temestudo.finder

/**
 * When the lines of the file's own subtitles start (#5460), to lay a subtitle found by the title on. The index of a
 * Matroska file and the header of an MP4 have them for the whole film ([index]); of a Matroska one that has not, they are
 * known as the player reads by them ([read]). Only the times are kept, never a word.
 */
internal class FileLines(private val grew: () -> Unit = {}) {
    /** What the file says of a subtitle track. */
    class Track(codec: String, val forced: Boolean, val name: String) {
        /** It says again when each image goes. */
        val twice = codec == "S_HDMV/PGS"
        val image = twice || codec == "S_VOBSUB" || codec == "S_DVBSUB"
    }

    /** A track to compare with: when it says something, in ms, and whether that is all the film. */
    class Reference(val starts: IntArray, val whole: Boolean, val kind: String)

    private val tracks = HashMap<Long, Track>()
    private var indexed: Map<Long, Starts> = emptyMap()
    private var durationMs = 0L
    private var whole: List<Reference> = emptyList()
    private val passed = HashMap<Long, Starts>()

    @Synchronized fun track(number: Long, track: Track) {
        tracks[number] = track
    }

    /** The file's index came, which may be before its tracks do. */
    fun index(starts: Map<Long, Starts>, durationMs: Long) {
        synchronized(this) {
            indexed = starts
            this.durationMs = durationMs
        }
        sort()
    }

    /** Every track was told: what the index has of the others is let go. */
    fun sort() {
        val found = synchronized(this) {
            if (tracks.isEmpty() || indexed.isEmpty()) return
            whole = chosen(indexed, whole = true)
            indexed = emptyMap()
            if (whole.isNotEmpty()) passed.clear()
            whole.isNotEmpty()
        }
        if (found) grew()
    }

    /** The player read a line of the track [number] that starts at [at] ms. A jump leaves a gap, and moves nothing. */
    fun read(number: Long, at: Long) {
        val more = synchronized(this) {
            if (whole.isNotEmpty()) return
            val starts = passed.getOrPut(number) { Starts() }
            starts.add(at) && starts.size >= FEWEST && starts.size % 5 == 0
        }
        if (more) grew()
    }

    /** The tracks to compare with, the best one first; none before they say enough. */
    @Synchronized fun references(): List<Reference> = whole.ifEmpty { chosen(passed, whole = false) }

    private fun chosen(from: Map<Long, Starts>, whole: Boolean) = from.entries
        .mapNotNull { (number, starts) -> tracks[number]?.let { it to starts } }
        .filter { (track, starts) -> serves(track, starts, whole) }
        .sortedWith(compareBy({ (track) -> comments.containsMatchIn(track.name) }, { (track) -> track.forced }, { (track) -> track.image },
            { (_, starts) -> -starts.size }))
        .take(TRIED)
        .map { (track, starts) -> Reference(starts.toArray(), whole, if (track.image) "images" else "text") }

    /**
     * Which track is a reference. One with the lines of a full subtitle is, even flagged as forced: the flag is wrong in
     * some files (Owner, 2026-12-29, #5457). One that was only read in part shows no count, and there the flag holds.
     */
    private fun serves(track: Track, starts: Starts, whole: Boolean) = starts.size in FEWEST..MOST && if (whole)
        starts.size >= durationMs / 60_000 * LINES_A_MINUTE * (if (track.twice) 2 else 1) && starts.last() >= durationMs * .85
    else !track.forced

    companion object {
        /** As the server takes them (`fit.ts`). */
        private const val FEWEST = 20
        const val MOST = 6000
        /** Measured in 54 files (#5458). */
        private const val LINES_A_MINUTE = 3
        /** A track of comments, or one mistimed, fits nothing: the next one is asked about. */
        private const val TRIED = 3
        private val comments = Regex("coment|comment", RegexOption.IGNORE_CASE)
    }
}

/** Times in ms, in order and each once, at four bytes each. One more than a film has is where it stops. */
internal class Starts {
    private var values = IntArray(64)
    var size = 0
        private set

    fun last() = values[size - 1]

    /** Whether it is a new one. */
    fun add(at: Long): Boolean {
        if (at !in 0..Int.MAX_VALUE || size > FileLines.MOST) return false
        val value = at.toInt()
        val place = if (size == 0 || value > last()) size else values.binarySearch(value, 0, size).let { if (it >= 0) return false else -it - 1 }
        if (size == values.size) values = values.copyOf(size * 2)
        values.copyInto(values, place + 1, place, size)
        values[place] = value
        size++
        return true
    }

    fun toArray() = values.copyOf(size)
}
