package cloud.temestudo.finder

import org.json.JSONArray

/** A part of the file that was listened to, and when it had speech, in ms of the file. */
internal class SpokenStretch(val from: Long, val to: Long, val spans: List<LongArray>) {
    /** Only what lies between two times. */
    fun within(from: Long, to: Long) = SpokenStretch(maxOf(from, this.from), minOf(to, this.to), spans.filter { it[0] >= from && it[1] <= to })

    /** Without its first [count] spans, and what came before the next one. */
    fun without(count: Int) = spans.drop(count).let { rest -> SpokenStretch(rest.firstOrNull()?.get(0) ?: to, to, rest) }
}

/**
 * The speech heard of one file to put a subtitle in its time (#5438): the parts that played, wherever a jump went, and
 * the ones read ahead ([add]). What lies between two of them is unknown, which is not silence. [more] is told now and
 * then, from the thread that hears.
 */
internal class FilmSpeech(private val more: () -> Unit) : Heard {
    private val stretches = ArrayList<SpokenStretch>()
    private var now: SpeechDetector? = null
    private var told = 0L
    private var before = 0L
    /** How long the film was listened to as it played, in ms. */
    val playedMs @Synchronized get() = before + (now?.heardMs ?: 0)

    override fun start(mediaUs: Long, rate: Int) {
        stop()
        synchronized(this) { now = SpeechDetector(rate, mediaUs / 1000, MOST_SPANS) }
    }

    override fun feed(mono: Float) {
        val tell = synchronized(this) {
            val current = now ?: return
            current.feed(mono)
            (current.heardMs - told >= TELL_MS).also { if (it) told = current.heardMs }
        }
        if (tell) more()
    }

    override fun feed(frame: FloatArray, channels: Int) = feed(dialogue(frame, channels))

    @Synchronized override fun stop() {
        val done = now ?: return
        now = null
        told = 0
        before += done.heardMs
        done.finish()
        MeasureProbe.stretch("played", done.stretch())
        add(done.stretch())
    }

    /** One that is too short says nothing: a film that stutters makes many. */
    @Synchronized fun add(stretch: SpokenStretch) {
        if (stretch.to - stretch.from < SHORTEST_MS) return
        stretches += stretch
        if (stretches.size > MOST_STRETCHES) stretches.remove(stretches.minBy { it.to - it.from })
    }

    /** All that was heard, in order and each part once, as much as the server takes. */
    @Synchronized fun evidence(): List<SpokenStretch> {
        val apart = ArrayList<SpokenStretch>()
        for (one in (stretches + listOfNotNull(now?.stretch())).sortedByDescending { it.to - it.from }) {
            var rest = one
            // What a longer one says already is left out, and where it lies wholly inside, all of it.
            for (other in apart) if (other.from < rest.to && rest.from < other.to)
                rest = if (rest.from >= other.from) rest.within(other.to, rest.to) else rest.within(rest.from, other.from)
            if (rest.to - rest.from >= SHORTEST_MS) apart += rest
        }
        val kept = apart.take(MOST_STRETCHES).toMutableList()
        while (true) {
            val over = kept.sumOf { it.spans.size } - MOST_SPANS
            if (over <= 0) return kept.sortedBy { it.from }
            val fullest = kept.indices.maxBy { kept[it].spans.size }
            kept[fullest] = kept[fullest].without(minOf(over, kept[fullest].spans.size / 2))
        }
    }

    companion object {
        /** As the server takes them (`local.ts`). */
        const val MOST_SPANS = 300
        const val MOST_STRETCHES = 30
        private const val SHORTEST_MS = 5_000L
        private const val TELL_MS = 10_000L
    }
}

internal fun List<SpokenStretch>.heardMs() = sumOf { it.to - it.from }
internal fun List<SpokenStretch>.speech() = JSONArray(flatMap { it.spans }.map { JSONArray(it) })
internal fun List<SpokenStretch>.heard() = JSONArray(map { JSONArray(listOf(it.from, it.to)) })
