package cloud.temestudo.finder

import android.util.Log
import kotlin.math.log10
import org.json.JSONArray

/**
 * The speech timings of a file (#1945, map #1932): when someone seems to be talking, as
 * [start, end] in ms of the file. The server aligns a subtitle no text matches to them; only these
 * timings leave the device, never the audio. The same spans as the PC service
 * (`packages/pc-service/speech.go`): each 20 ms frame is pre-emphasised (x[n] - 0.95 x[n-1]) and
 * its level in dB compared with a floor that follows the quietest frames and rises 1 dB a second;
 * a frame 9 dB over it, and over -50 dB, is voiced. Voiced frames less than 300 ms apart make one
 * span; a span under 200 ms is dropped.
 */
internal class SpeechDetector(private val rate: Int, private val startMs: Long = 0, private val limit: Int = Int.MAX_VALUE) {
    // A 20 ms frame at 11025 Hz alternates between 220 and 221 samples.
    private fun boundary(n: Int) = n.toLong() * rate * FRAME_MS / 1000
    private var frame = boundary(1).toInt()
    private var sum = 0.0
    private var count = 0
    private var previous = 0.0
    private var floor = 0.0
    private var started = false
    private var index = 0
    private var start = 0
    private var last = 0
    private var inside = false
    val spans = ArrayDeque<LongArray>()
    var completed = 0
        private set

    fun feed(sample: Float) {
        val x = sample.toDouble()
        val y = x - 0.95 * previous
        previous = x
        sum += y * y
        if (++count < frame) return
        close(10 * log10(sum / frame + 1e-12))
        sum = 0.0
        count = 0
    }

    private fun close(level: Double) {
        if (!started || level < floor) {
            floor = level
            started = true
        } else floor += RISE
        val voiced = level > floor + OVER && level > LOWEST
        if (voiced) {
            if (!inside) {
                start = index
                inside = true
            }
            last = index
        } else if (inside && index - last >= GAP) end()
        index++
        frame = (boundary(index + 1) - boundary(index)).toInt()
    }

    private fun end() {
        if (last - start + 1 >= MIN) {
            if (spans.size == limit) spans.removeFirst()
            spans.addLast(longArrayOf(startMs + start * FRAME_MS, startMs + (last + 1L) * FRAME_MS))
            completed++
        }
        inside = false
    }

    /** Closes the span still open where the audio stopped. */
    fun finish(): List<LongArray> {
        if (inside) end()
        return spans
    }

    /** How long this stretch heard, in ms. */
    val heardMs get() = index.toLong() * FRAME_MS

    companion object {
        const val FRAME_MS = 20
        private const val OVER = 9.0
        private const val LOWEST = -50.0
        private const val RISE = 0.02
        private const val GAP = 15
        private const val MIN = 10
    }
}

/**
 * The speech this device heard of one file while playing it, stretch by stretch where it was in the
 * file: a seek closes one stretch and starts another.
 */
internal class HeardSpeech(
    val query: org.json.JSONObject,
    private val evidence: ((HeardSpeech, Int, List<LongArray>) -> Unit)? = null,
) : Heard {
    private val spans = ArrayList<LongArray>()
    @Volatile var generation = 0
        private set
    private var stretch: SpeechDetector? = null
    private var heardMs = 0L
    /** Nothing is heard meanwhile: the file's own subtitles say more (#5438). */
    @Volatile var paused = false
    /** How many spans of speech it heard. */
    @Volatile var count = 0
        private set

    /** How long it was listened to, and until where, in ms of the file. */
    private var listenedMs = 0L
    private var listenedTo = -1L
    @Volatile private var enough = false

    /** Whether to decode the sound at [ms] only to hear it, which has an end (#5438): sound that is decoded anyway is always heard. */
    override fun wants(ms: Long): Boolean {
        if (enough) return false
        // One that starts, or goes on from elsewhere, adds nothing yet.
        listenedMs += (ms - listenedTo).takeIf { listenedTo >= 0 && it in 0..1000 } ?: 0
        listenedTo = ms
        if (listenedMs < LISTEN_MS) return true
        enough = true
        Log.i(SUBTITLE_LOG, "no more sound is heard, ${LISTEN_MS / 60_000} min were")
        return false
    }

    /** What it heard says enough. */
    fun enough() {
        enough = true
    }

    @Synchronized override fun start(mediaUs: Long, rate: Int) {
        stop()
        stretch = SpeechDetector(rate, mediaUs / 1000, if (evidence == null) Int.MAX_VALUE else MOST)
    }

    @Synchronized override fun feed(mono: Float) {
        val current = stretch ?: return
        val before = current.completed
        current.feed(mono)
        // Snapshot only closed intervals. Keep listening while a fit is pending.
        val count = current.completed
        if (count != before) this.count++
        if (evidence != null && count != before && count >= 20 && count % 10 == 0)
            evidence.invoke(this, generation, current.spans.toList())
    }

    /**
     * The dialogue of a frame (#2658): on three or more channels the centre, where films mix it,
     * since the mean of a 5.1 mix weighs it 1/6 next to the music, the effects and the LFE, which
     * then pass for speech. Android orders the centre third (FL FR FC ...); quad has none, so its
     * front pair. Mono and stereo are heard whole.
     */
    override fun feed(frame: FloatArray, channels: Int) = feed(
        when {
            channels <= 2 -> frame.sum() / channels
            channels == 4 -> (frame[0] + frame[1]) / 2
            else -> frame[2]
        },
    )

    @Synchronized override fun stop() {
        val done = stretch ?: return
        stretch = null
        generation++
        heardMs += done.heardMs
        if (evidence == null) spans += done.finish()
    }

    /**
     * As the server takes them, in order and apart: `[[start, end], ...]`; null until enough was
     * heard to align a subtitle by.
     */
    @Synchronized fun upload(): JSONArray? {
        stop()
        if (heardMs < ENOUGH_MS) return null
        val out = JSONArray()
        var end = -1L
        for (span in spans.sortedBy { it[0] }) {
            if (span[0] < end) continue
            out.put(JSONArray().put(span[0]).put(span[1]))
            end = span[1]
        }
        return out.takeIf { it.length() > 0 }
    }

    companion object {
        /** The most spans of a stretch that are kept, and that the server takes. */
        const val MOST = 300
        /** Three minutes heard: a few dozen lines to align by. */
        private const val ENOUGH_MS = 3 * 60_000L
        private const val LISTEN_MS = 30 * 60_000L
    }
}
