package cloud.temestudo.finder

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The Impressão do áudio (#1947, map #1932) of an episode IntroDB has no markers for: one 32-bit
 * point per hop of the audio this device played, which the server compares across the season to
 * find the intro, the recap and the credits. The same points as the PC service
 * (`packages/pc-service/fingerprint.go`): mono 11025 Hz, a Hann window of 4096 samples every 1365,
 * 33 bands spaced evenly in pitch from 300 to 2000 Hz, and bit m set when the energy difference of
 * bands m and m+1 grew since the frame before. A silent frame is 0: nothing is known there.
 */
internal class Fingerprinter {
    private val buffer = FloatArray(FRAME * 2)
    private var filled = 0
    private var previous: DoubleArray? = null
    private val re = DoubleArray(FRAME)
    private val im = DoubleArray(FRAME)
    val points = ArrayList<Int>()

    fun feed(sample: Float) {
        buffer[filled++] = sample
        if (filled < FRAME) return
        val energies = bandEnergies()
        previous?.let { points += point(it, energies) }
        previous = energies
        System.arraycopy(buffer, HOP, buffer, 0, FRAME - HOP)
        filled = FRAME - HOP
    }

    fun feed(samples: ShortArray) = samples.forEach { feed(it / 32768f) }

    private fun bandEnergies(): DoubleArray {
        for (i in 0 until FRAME) {
            re[i] = buffer[i].toDouble() * WINDOW[i]
            im[i] = 0.0
        }
        fft(re, im)
        val energies = DoubleArray(BANDS + 1)
        var total = 0.0
        for (m in 0 until BANDS) {
            for (b in EDGES[m] until EDGES[m + 1]) energies[m] += re[b] * re[b] + im[b] * im[b]
            total += energies[m]
        }
        energies[BANDS] = total / FRAME
        return energies
    }

    companion object {
        const val RATE = 11025
        const val FRAME = 4096
        const val HOP = 1365
        private const val BANDS = 33
        private const val SILENCE = 1e-9
        /** Points a second. */
        const val PER_SECOND = RATE.toDouble() / HOP

        private val WINDOW = DoubleArray(FRAME) { 0.5 - 0.5 * cos(2 * PI * it / FRAME) }
        private val EDGES = IntArray(BANDS + 1) {
            (300.0 * (2000.0 / 300.0).pow(it.toDouble() / BANDS) * FRAME / RATE).roundToInt()
        }

        private fun point(before: DoubleArray, now: DoubleArray): Int {
            if (now[BANDS] < SILENCE) return 0
            var p = 0
            for (m in 0 until 32) if ((now[m] - now[m + 1]) - (before[m] - before[m + 1]) > 0) p = p or (1 shl m)
            return p
        }

        /** In-place radix-2 Cooley-Tukey, step for step as the PC service's. */
        private fun fft(re: DoubleArray, im: DoubleArray) {
            val n = re.size
            var j = 0
            for (i in 1 until n) {
                var bit = n shr 1
                while (j and bit != 0) {
                    j = j xor bit
                    bit = bit shr 1
                }
                j = j xor bit
                if (i < j) {
                    re[i] = re[j].also { re[j] = re[i] }
                    im[i] = im[j].also { im[j] = im[i] }
                }
            }
            var size = 2
            while (size <= n) {
                val angle = -2 * PI / size
                val sr = cos(angle)
                val si = sin(angle)
                for (start in 0 until n step size) {
                    var wr = 1.0
                    var wi = 0.0
                    for (k in 0 until size / 2) {
                        val p = start + k
                        val q = p + size / 2
                        val br = wr * re[q] - wi * im[q]
                        val bi = wr * im[q] + wi * re[q]
                        val ar = re[p]
                        val ai = im[p]
                        re[p] = ar + br; im[p] = ai + bi
                        re[q] = ar - br; im[q] = ai - bi
                        val nr = wr * sr - wi * si
                        wi = wr * si + wi * sr
                        wr = nr
                    }
                }
                size = size shl 1
            }
        }
    }
}

/**
 * Mono samples at any rate down to 11025 Hz: a windowed-sinc low-pass at 5 kHz read at each output
 * instant, so what lies above it does not fold into the bands.
 */
internal class Resampler(private val rate: Int, private val out: (Float) -> Unit) {
    private val step = rate.toDouble() / Fingerprinter.RATE
    /** Input samples on each side of an output instant. */
    private val reach = (TAPS / 2 * maxOf(1.0, step)).toInt()
    private val history = FloatArray(reach * 2 + 64)
    private var count = 0L
    private var next = 0.0
    private val cutoff = minOf(1.0, CUTOFF / (rate / 2.0))

    fun feed(sample: Float) {
        if (rate == Fingerprinter.RATE) return out(sample)
        history[(count % history.size).toInt()] = sample
        count++
        // An output instant is read once the samples past it are in.
        while (next + reach < count) {
            out(read(next))
            next += step
        }
    }

    private fun read(at: Double): Float {
        val centre = at.toLong()
        var sum = 0.0
        var weight = 0.0
        for (i in centre - reach + 1..centre + reach) {
            if (i < 0 || i >= count || count - i > history.size) continue
            val x = (i - at) * cutoff
            val sinc = if (abs(x) < 1e-9) 1.0 else sin(PI * x) / (PI * x)
            val window = 0.5 + 0.5 * cos(PI * (i - at) / (reach + 1))
            val w = sinc * window
            sum += history[(i % history.size).toInt()] * w
            weight += w
        }
        return if (weight == 0.0) 0f else (sum / weight).toFloat()
    }

    private companion object {
        const val TAPS = 32
        const val CUTOFF = 5000.0
    }
}

/** What listens to the audio this device plays: the fingerprint (#1947), the speech (#1945). */
internal interface Heard {
    /** A stretch of the file starts at [mediaUs], decoded at [rate] Hz. */
    fun start(mediaUs: Long, rate: Int)
    fun feed(mono: Float)
    /** One frame of [channels] samples, in Android's order; heard as their mean. */
    fun feed(frame: FloatArray, channels: Int) = feed(frame.sum() / channels)
    fun stop()
}

/**
 * What this device heard of one file, point by point where it was in the file: a seek leaves the
 * points it skipped unknown (0), and the server fills them from another play.
 */
internal class HeardAudio(val file: String) : Heard {
    private var points = IntArray(0)
    private var run: Fingerprinter? = null
    private var resampler: Resampler? = null
    private var first = 0
    private var taken = 0

    /** A stretch of the file starts at [mediaUs], decoded at [rate] Hz. */
    @Synchronized override fun start(mediaUs: Long, rate: Int) {
        val fp = Fingerprinter()
        run = fp
        taken = 0
        // Point i stands for the frame that starts at (i + 1) hops.
        first = (mediaUs / 1e6 * Fingerprinter.PER_SECOND).roundToInt()
        resampler = Resampler(rate) { sample ->
            fp.feed(sample)
            while (taken < fp.points.size) put(first + taken, fp.points[taken++])
        }
    }

    @Synchronized override fun feed(mono: Float) {
        resampler?.feed(mono)
    }

    @Synchronized override fun stop() {
        run = null
        resampler = null
    }

    private fun put(index: Int, point: Int) {
        if (index < 0 || index >= MAX_POINTS) return
        if (index >= points.size) points = points.copyOf(maxOf(index + 1, points.size * 2, 1024))
        if (point != 0) points[index] = point
    }

    /** The points heard, trimmed after the last known one; none when nothing was heard. */
    @Synchronized fun points(): IntArray? {
        val last = points.indexOfLast { it != 0 }
        return if (last < 0) null else points.copyOf(last + 1)
    }

    /** As the server takes them: base64 of little-endian 32-bit integers. */
    fun upload(): String? {
        val heard = points() ?: return null
        val bytes = ByteBuffer.allocate(heard.size * 4).order(ByteOrder.LITTLE_ENDIAN)
        heard.forEach { bytes.putInt(it) }
        return java.util.Base64.getEncoder().encodeToString(bytes.array())
    }

    private companion object {
        /** Four hours. */
        val MAX_POINTS = (4 * 3600 * Fingerprinter.PER_SECOND).toInt()
    }
}

/** Gives [Heard] the samples of a sound in stretches: where one is missing, another begins. */
internal class Ear(/** Only for the log of the measurement (#5465). */ private val label: String? = null) {
    private var earliestUs = 0L
    private var latestUs = 0L
    private var toldFrames = 0L
    private var anchorUs = 0L
    private var frames = 0L
    private var started: Heard? = null
    private var samples = FloatArray(0)

    /** How far the time of a buffer was from the time its samples were counted to. */
    private fun drift(rate: Int) = "$label at ${anchorUs + frames * 1_000_000L / rate} us, buffers off by $earliestUs to $latestUs us"

    fun stop() {
        started?.stop()
        started = null
    }

    fun hear(target: Heard, buffer: ByteBuffer, encoding: Int, channels: Int, rate: Int, mediaUs: Long) {
        val width = when (encoding) {
            C.ENCODING_PCM_16BIT -> 2
            C.ENCODING_PCM_FLOAT -> 4
            else -> 0
        }
        if (width == 0 || channels <= 0 || rate <= 0) return stop()
        // Buffer timestamps can jump without a flush. Allow decoder jitter,
        // but never count the missing audio as part of a continuous stretch.
        val expectedUs = anchorUs + frames * 1_000_000L / rate
        if (started !== target || abs(mediaUs - expectedUs) > 100_000) {
            if (label != null) MeasureProbe.ear("$label starts at $mediaUs us, ${if (started !== target) "new" else "a jump of ${mediaUs - expectedUs} us"}, $channels channels $rate Hz, before: ${drift(rate)}")
            earliestUs = 0
            latestUs = 0
            toldFrames = 0
            anchorUs = mediaUs
            frames = 0
            started?.stop()
            target.start(mediaUs, rate)
            started = target
        }
        val offUs = mediaUs - (anchorUs + frames * 1_000_000L / rate)
        earliestUs = minOf(earliestUs, offUs)
        latestUs = maxOf(latestUs, offUs)
        val data = buffer.duplicate().order(ByteOrder.nativeOrder())
        val frame = width * channels
        frames += data.remaining() / frame
        if (label != null && frames - toldFrames >= rate * 10L) {
            toldFrames = frames
            MeasureProbe.ear(drift(rate))
        }
        if (samples.size != channels) samples = FloatArray(channels)
        while (data.remaining() >= frame) {
            for (c in 0 until channels) samples[c] = if (width == 2) data.getShort() / 32768f else data.getFloat()
            target.feed(samples, channels)
        }
    }
}

/**
 * Hands the decoded PCM on its way to the speaker to [heard]: the file's own audio as it plays,
 * a torrent's or a Real-Debrid link's alike, without reading the file a second time. The buffer's
 * time is the media's, past the renderer's offset.
 */
internal class HeardAudioSink(
    sink: AudioSink,
    /** What decodes a sound passed on undecoded, only to hear it; without one, such a sound is not heard. */
    private val decoders: ((Format) -> SpeechDecoder)? = null,
    private val heard: () -> Heard?,
) : ForwardingAudioSink(sink) {
    private var format: Format? = null
    private var decoder: SpeechDecoder? = null
    /** How often the decoder fell behind the film since the last jump. */
    private var behind = 0
    /** This sound cannot be heard. */
    private var deaf = false
    private var encoding = C.ENCODING_INVALID
    private var channels = 0
    private var rate = 0
    private var offsetUs = 0L
    private val ear = Ear("played")
    private var lastBuffer: ByteBuffer? = null
    private var lastTimeUs = C.TIME_UNSET

    override fun configure(inputFormat: Format, specifiedBufferSize: Int, outputChannels: IntArray?) {
        encoding = if (inputFormat.sampleMimeType == MimeTypes.AUDIO_RAW) inputFormat.pcmEncoding else C.ENCODING_INVALID
        channels = inputFormat.channelCount
        rate = inputFormat.sampleRate
        format = inputFormat
        behind = 0
        deaf = false
        restart()
        letGo()
        super.configure(inputFormat, specifiedBufferSize, outputChannels)
    }

    override fun setOutputStreamOffsetUs(outputStreamOffsetUs: Long) {
        offsetUs = outputStreamOffsetUs
        MeasureProbe.ear("played, the stream offset is $outputStreamOffsetUs us")
        super.setOutputStreamOffsetUs(outputStreamOffsetUs)
    }

    override fun flush() {
        restart()
        decoder?.flush()
        behind = 0
        super.flush()
    }

    override fun reset() {
        restart()
        letGo()
        super.reset()
    }

    override fun release() {
        letGo()
        super.release()
    }

    private fun letGo() {
        decoder?.release()
        decoder = null
    }

    override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
        // A buffer the sink could not take whole comes back: it was heard the first time.
        if (buffer !== lastBuffer || presentationTimeUs != lastTimeUs) {
            lastBuffer = buffer
            lastTimeUs = presentationTimeUs
            if (!deaf) hearing { listen(buffer, presentationTimeUs - offsetUs) }
        } else decoder?.let { hearing { it.take(::hear) } }
        return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
    }

    private fun restart() {
        ear.stop()
        lastBuffer = null
    }

    /** Whatever breaks in the hearing, even for lack of memory, the film goes on without it. */
    private fun hearing(listen: () -> Unit) {
        try {
            listen()
        } catch (error: Throwable) {
            giveUp(error.kind())
        }
    }

    private fun giveUp(why: String) {
        deaf = true
        Log.i(SUBTITLE_LOG, "no sound to hear, ${format?.sampleMimeType}, $why")
        restart()
        letGo()
    }

    private fun listen(buffer: ByteBuffer, mediaUs: Long) {
        val target = heard()
        val encoded = encoding == C.ENCODING_INVALID
        if (target == null || mediaUs < 0 || encoded && decoders == null) {
            letGo()
            return restart()
        }
        if (encoded) decode(buffer, mediaUs) else ear.hear(target, buffer, encoding, channels, rate, mediaUs)
    }

    private fun decode(buffer: ByteBuffer, mediaUs: Long) {
        val format = format ?: return
        val to = decoder ?: decoders!!(format).also { decoder = it }
        to.take(::hear)
        if (to.queue(buffer.duplicate(), mediaUs)) return
        // More waits than it may hold: what is missed is not heard, and the film goes on.
        to.flush()
        restart()
        MeasureProbe.ear("played, the decoder was behind at $mediaUs us")
        if (++behind >= TOO_OFTEN) giveUp("the decoder is too slow")
    }

    private fun hear(buffer: ByteBuffer, channels: Int, rate: Int, mediaUs: Long) {
        val target = heard() ?: return restart()
        ear.hear(target, buffer, C.ENCODING_PCM_16BIT, channels, rate, mediaUs)
    }

    private companion object {
        const val TOO_OFTEN = 3
    }
}

/** Decodes a sound that is passed on undecoded, in a thread of its own (#5438). The film never waits for it. */
internal interface SpeechDecoder {
    /** Takes a copy of [data], of [timeUs]; false when too much waits. */
    fun queue(data: ByteBuffer, timeUs: Long): Boolean
    /** Gives each stretch decoded so far: its 16-bit samples, channels, rate and time. */
    fun take(each: (ByteBuffer, Int, Int, Long) -> Unit)
    fun flush()
    fun release()
}
