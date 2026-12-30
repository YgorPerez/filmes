package cloud.temestudo.finder

import android.os.Process
import android.os.SystemClock
import android.util.Log
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineRecognizer
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import java.io.File
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

internal const val WORDS_LOG = "WordsTrial"

internal fun wordsRecognizer(folder: File) = OnlineRecognizer(config = OnlineRecognizerConfig(
    modelConfig = OnlineModelConfig(
        transducer = OnlineTransducerModelConfig(File(folder, "encoder.onnx").path, File(folder, "decoder.onnx").path, File(folder, "joiner.onnx").path),
        tokens = File(folder, "tokens.txt").path, numThreads = 1, provider = "cpu", modelType = "zipformer")))

/** Gives one sound to two listeners. */
internal class BothHear(private val one: Heard, private val other: Heard) : Heard {
    override fun start(mediaUs: Long, rate: Int) { one.start(mediaUs, rate); other.start(mediaUs, rate) }
    override fun feed(mono: Float) { one.feed(mono); other.feed(mono) }
    override fun feed(frame: FloatArray, channels: Int) { one.feed(frame, channels); other.feed(frame, channels) }
    override fun stop() { one.stop(); other.stop() }
}

/**
 * The cost of recognising words in the sound as it plays (#5957). The playback thread copies into pieces from a fixed
 * pool and never waits: with none free, the sound is dropped and counted. Only numbers leave this class.
 */
internal class WordsHeard(private val folder: File, private val priority: Int) : Heard {
    private class Piece {
        val samples = FloatArray(SAMPLES)
        var count = 0
        var rate = 0
        var mediaUs = 0L
        /** The sound before this piece is not the one that came before it. */
        var fresh = false
    }

    private val free = ArrayBlockingQueue<Piece>(PIECES).apply { repeat(PIECES) { add(Piece()) } }
    private val waiting = ArrayBlockingQueue<Piece>(PIECES)

    // The playback thread's.
    private var piece: Piece? = null
    private var rate = 0
    private var startUs = 0L
    private var frames = 0L
    private var fresh = true

    val droppedUs = AtomicLong()
    val heardUs = AtomicLong()
    val doneUs = AtomicLong()
    val stretches = AtomicLong()
    val tokens = AtomicLong()
    val cpuMs = AtomicLong()
    /** Where in the film the last sound recognised ends; -1 before any. */
    val mediaUs = AtomicLong(-1)
    val queuedUs get() = heardUs.get() - doneUs.get()
    @Volatile var loadedMs = -1L
        private set
    @Volatile private var open = true

    override fun start(mediaUs: Long, rate: Int) {
        hand()
        startUs = mediaUs
        this.rate = rate
        frames = 0
        fresh = true
    }

    override fun feed(frame: FloatArray, channels: Int) = feed(dialogue(frame, channels))

    override fun feed(mono: Float) {
        if (rate == 0) return
        val to = piece ?: free.poll()?.also {
            it.count = 0
            it.rate = rate
            it.mediaUs = startUs + frames * 1_000_000 / rate
            it.fresh = fresh
            fresh = false
            piece = it
        }
        frames++
        if (to == null) {
            lost++
            if (lost == SAMPLES) countLost()
            fresh = true
            return
        }
        if (lost > 0) countLost()
        to.samples[to.count++] = mono
        if (to.count == SAMPLES) hand()
    }

    private var lost = 0
    private fun countLost() {
        droppedUs.addAndGet(lost * 1_000_000L / rate)
        lost = 0
    }

    private fun hand() {
        val full = piece ?: return
        piece = null
        heardUs.addAndGet(full.count * 1_000_000L / full.rate)
        waiting.offer(full)
    }

    override fun stop() = hand()

    fun close() {
        open = false
    }

    fun begin() = Thread(::work, "words").start()

    private fun work() {
        Process.setThreadPriority(priority)
        val group = runCatching { File("/proc/self/task/${Process.myTid()}/cgroup").readText().lines().filter { it.isNotBlank() }.joinToString("|") }.getOrDefault("unread")
        Log.i(WORDS_LOG, "thread priority=${Process.getThreadPriority(Process.myTid())} cgroup=$group")
        var recognizer: OnlineRecognizer? = null
        var stream: OnlineStream? = null
        try {
            val began = SystemClock.elapsedRealtime()
            val ready = wordsRecognizer(folder)
            recognizer = ready
            loadedMs = SystemClock.elapsedRealtime() - began
            val loadCpu = SystemClock.currentThreadTimeMillis()
            Log.i(WORDS_LOG, "loaded ms=$loadedMs cpu_ms=$loadCpu")
            while (open) {
                val next = waiting.poll(200, TimeUnit.MILLISECONDS) ?: continue
                if (next.fresh || stream == null) {
                    stream?.release()
                    stream = ready.createStream()
                    stretches.incrementAndGet()
                }
                val now = stream!!
                now.acceptWaveform(if (next.count == SAMPLES) next.samples else next.samples.copyOf(next.count), next.rate)
                val lengthUs = next.count * 1_000_000L / next.rate
                val endUs = next.mediaUs + lengthUs
                free.offer(next)
                tokens.addAndGet(ready.read(now).toLong())
                mediaUs.set(endUs)
                doneUs.addAndGet(lengthUs)
                cpuMs.set(SystemClock.currentThreadTimeMillis() - loadCpu)
            }
        } catch (error: Throwable) {
            // Only the kind: a message could hold a path.
            Log.w(WORDS_LOG, "broke kind=${error.javaClass.simpleName}")
        } finally {
            stream?.release()
            recognizer?.release()
            Log.i(WORDS_LOG, "released")
        }
    }

    companion object {
        /** 0.1 s at 48 kHz. */
        const val SAMPLES = 4800
        /** 10 s at 48 kHz, 1.9 MB. */
        const val PIECES = 100
    }
}

/** Recognises all that is ready, as the feature would, and gives how many tokens a finished utterance had. */
internal fun OnlineRecognizer.read(stream: OnlineStream): Int {
    var decoded = false
    while (isReady(stream)) {
        decode(stream)
        decoded = true
    }
    if (!decoded) return 0
    val said = getResult(stream).tokens.size
    if (!isEndpoint(stream)) return 0
    reset(stream)
    return said
}
