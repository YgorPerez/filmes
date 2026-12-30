package cloud.temestudo.finder

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * The trial of #5957: plays a made-up film from the loopback in the app's own player, with the recogniser on or off,
 * writes numbers to the log and leaves by itself. Extras: do=prepare|bench|play|clean, film, words, priority, seconds.
 */
class WordsTrialActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val folder by lazy { File(filesDir, "words-trial") }
    private var player: ExoPlayer? = null
    private var words: WordsHeard? = null
    private var firstAt = 0L
    private var lastFrameNs = 0L
    private val gaps80 = AtomicInteger()
    private val gaps250 = AtomicInteger()
    private val longestMs = AtomicLong()
    private var stalls = 0
    private var underruns = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        when (intent.getStringExtra("do")) {
            "prepare" -> aside("prepared") { prepare() }
            "bench" -> aside("benched") { bench(intent.getIntExtra("priority", 0)) }
            "clean" -> aside("cleaned") { folder.deleteRecursively() }
            else -> play()
        }
    }

    private fun aside(said: String, work: () -> Unit) = worker.execute {
        val problem = runCatching(work).exceptionOrNull()?.javaClass?.simpleName
        Log.i(WORDS_LOG, "$said problem=$problem")
        main.post(::finish)
    }

    private fun prepare() {
        folder.mkdirs()
        for (name in assets.list("words").orEmpty()) assets.open("words/$name").use { from ->
            File(folder, name).outputStream().use { from.copyTo(it) }
        }
    }

    /** The recogniser alone, as fast as it goes, over 16 kHz speech and without a film. */
    private fun bench(priority: Int) {
        Process.setThreadPriority(priority)
        val bytes = File(folder, "speech.pcm").readBytes()
        val sound = java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        val began = SystemClock.elapsedRealtime()
        val recognizer = wordsRecognizer(folder)
        val loaded = SystemClock.elapsedRealtime()
        val cpu = SystemClock.currentThreadTimeMillis()
        val stream = recognizer.createStream()
        val piece = FloatArray(1600)
        var tokens = 0
        val seconds = sound.remaining() / 16000.0
        while (sound.remaining() >= piece.size) {
            for (i in piece.indices) piece[i] = sound.get() / 32768f
            stream.acceptWaveform(piece, 16000)
            tokens += recognizer.read(stream)
        }
        val wall = SystemClock.elapsedRealtime() - loaded
        Log.i(WORDS_LOG, "bench priority=$priority load_ms=${loaded - began} sound_s=$seconds wall_ms=$wall " +
            "cpu_ms=${SystemClock.currentThreadTimeMillis() - cpu} tokens=$tokens abi=${if (Process.is64Bit()) "64" else "32"}")
        stream.release()
        recognizer.release()
    }

    private fun play() {
        val film = intent.getStringExtra("film").orEmpty()
        // The test's own server and nothing else.
        if (!film.startsWith("http://127.0.0.1:")) return finish()
        AppCrashes.own(this, true)
        val on = intent.getIntExtra("words", 0) == 1
        val seconds = intent.getIntExtra("seconds", 150)
        val playback = TitlePlayback(null)
        // What the app hears today, in both halves of the comparison.
        val today = FilmSpeech {}
        playback.speech = today
        val view = titleView(this, playback)
        setContentView(view)
        // The TV's screensaver comes 10 minutes after the last key, over a film too.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        Log.i(WORDS_LOG, "start words=${if (on) 1 else 0} sdk=${Build.VERSION.SDK_INT} bits=${if (Process.is64Bit()) 64 else 32} " +
            "cores=${Runtime.getRuntime().availableProcessors()}")
        val exo = view.createTitlePlayer(playback, film)
        player = exo
        exo.setVideoFrameMetadataListener { _, releaseNs, _, _ ->
            val before = lastFrameNs
            lastFrameNs = releaseNs
            if (before > 0) {
                val gap = (releaseNs - before) / 1_000_000
                if (gap > 80) gaps80.incrementAndGet()
                if (gap > 250) gaps250.incrementAndGet().also { Log.i(WORDS_LOG, "stop ms=$gap t=${since()}") }
                if (gap > longestMs.get()) longestMs.set(gap)
            }
        }
        exo.addAnalyticsListener(object : AnalyticsListener {
            override fun onAudioTrackInitialized(time: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) {
                Log.i(WORDS_LOG, "output encoding=${config.encoding} rate=${config.sampleRate} tunneling=${config.tunneling}")
            }
            override fun onAudioUnderrun(time: AnalyticsListener.EventTime, size: Int, sizeMs: Long, since: Long) { underruns++ }
            override fun onVideoDecoderInitialized(time: AnalyticsListener.EventTime, name: String, at: Long, took: Long) {
                Log.i(WORDS_LOG, "decoder $name")
            }
        })
        exo.addListener(object : Player.Listener {
            override fun onRenderedFirstFrame() {
                if (firstAt > 0) return
                firstAt = SystemClock.elapsedRealtime()
                Log.i(WORDS_LOG, "picture")
                if (on) words = WordsHeard(folder, intent.getIntExtra("priority", Process.THREAD_PRIORITY_BACKGROUND)).also {
                    playback.speech = BothHear(today, it)
                    it.begin()
                }
                main.postDelayed(::tick, 1000)
                main.postDelayed(::measure, 20_000)
                main.postDelayed({ Log.i(WORDS_LOG, "end t=${since()}"); finish() }, seconds * 1000L)
            }
            override fun onPlaybackStateChanged(state: Int) {
                if (firstAt > 0 && state == Player.STATE_BUFFERING) stalls++.also { Log.i(WORDS_LOG, "buffering t=${since()}") }
                if (state == Player.STATE_ENDED) { Log.i(WORDS_LOG, "over t=${since()}"); finish() }
            }
            override fun onPlayerError(error: PlaybackException) {
                Log.w(WORDS_LOG, "error code=${error.errorCodeName}")
                finish()
            }
        })
        exo.setMediaItem(MediaItem.fromUri(film))
        exo.playWhenReady = true
        exo.prepare()
    }

    private fun since() = if (firstAt == 0L) -1 else SystemClock.elapsedRealtime() - firstAt

    private fun tick() {
        val exo = player ?: return
        val counters = exo.videoDecoderCounters?.also { it.ensureUpdated() }
        val run = Runtime.getRuntime()
        val at = exo.currentPosition
        val it = words
        val done = it?.mediaUs?.get() ?: -1
        Log.i(WORDS_LOG, "tick t=${since()} pos=$at rendered=${counters?.renderedOutputBufferCount} dropped=${counters?.droppedBufferCount} " +
            "skipped=${counters?.skippedOutputBufferCount} gaps80=$gaps80 gaps250=$gaps250 longest=$longestMs stalls=$stalls underruns=$underruns " +
            "cpu=${Process.getElapsedCpuTime()} heap_kb=${(run.totalMemory() - run.freeMemory()) / 1024} heap_max_kb=${run.maxMemory() / 1024} " +
            "native_kb=${Debug.getNativeHeapAllocatedSize() / 1024} buffered=${exo.totalBufferedDuration} " +
            "w_cpu=${it?.cpuMs ?: 0} w_done=${(it?.doneUs?.get() ?: 0) / 1000} w_lag=${if (done < 0) "" else at - done / 1000} " +
            "w_queue=${(it?.queuedUs ?: 0) / 1000} w_lost=${(it?.droppedUs?.get() ?: 0) / 1000} w_tokens=${it?.tokens ?: 0} w_stretches=${it?.stretches ?: 0}")
        main.postDelayed(::tick, 1000)
    }

    /** The whole process's memory, every 30 s and off the main thread. */
    private fun measure() {
        if (player == null) return
        worker.execute {
            val info = Debug.MemoryInfo().also(Debug::getMemoryInfo)
            Log.i(WORDS_LOG, "memory t=${since()} pss_kb=${info.totalPss} native_pss_kb=${info.nativePss} java_pss_kb=${info.dalvikPss} other_pss_kb=${info.otherPss}")
        }
        main.postDelayed(::measure, 30_000)
    }

    override fun onStop() {
        super.onStop()
        if (player != null && !isFinishing) Log.i(WORDS_LOG, "interrupted t=${since()}")
        finish()
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        words?.close()
        words = null
        if (player != null) AppCrashes.own(this, false)
        player?.release()
        player = null
        worker.shutdown()
        Log.i(WORDS_LOG, "left")
        super.onDestroy()
    }
}
