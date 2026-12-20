package cloud.temestudo.finder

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
internal class SpeechDetector(rate: Int, private val startMs: Long = 0) {
    private val frame = maxOf(1, rate * FRAME_MS / 1000)
    private var sum = 0.0
    private var count = 0
    private var previous = 0.0
    private var floor = 0.0
    private var started = false
    private var index = 0
    private var start = 0
    private var last = 0
    private var inside = false
    val spans = ArrayList<LongArray>()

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
    }

    private fun end() {
        if (last - start + 1 >= MIN) spans += longArrayOf(startMs + start * FRAME_MS, startMs + (last + 1L) * FRAME_MS)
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
    private val evidence: ((HeardSpeech, List<LongArray>) -> Unit)? = null,
) : Heard {
    private val spans = ArrayList<LongArray>()
    private var stretch: SpeechDetector? = null
    private var heardMs = 0L

    @Synchronized override fun start(mediaUs: Long, rate: Int) {
        stop()
        stretch = SpeechDetector(rate, mediaUs / 1000)
    }

    @Synchronized override fun feed(mono: Float) {
        val current = stretch ?: return
        val before = current.spans.size
        current.feed(mono)
        // Snapshot only closed intervals. Keep listening while a fit is pending.
        val count = current.spans.size
        if (evidence != null && count != before && count >= 20 && count % 10 == 0)
            evidence.invoke(this, current.spans.takeLast(300))
    }

    @Synchronized override fun stop() {
        val done = stretch ?: return
        stretch = null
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

    private companion object {
        /** Three minutes heard: a few dozen lines to align by. */
        const val ENOUGH_MS = 3 * 60_000L
    }
}
