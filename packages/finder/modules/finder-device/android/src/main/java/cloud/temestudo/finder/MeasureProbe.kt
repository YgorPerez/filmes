package cloud.temestudo.finder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.util.Log
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.exoplayer.ExoPlayer
import java.lang.ref.WeakReference

/**
 * Only in the builds that measure #5465, never merged. It says in the log, under FinderMeasure, each line as it shows with
 * the film's place, and twice a second the frames, the heap and the state of the player. A broadcast takes the film to a
 * place, so that no key has to be pressed: `am broadcast -a cloud.temestudo.finder.measure.SEEK --el ms 1200000`.
 */
internal object MeasureProbe {
    private const val LOG = "FinderMeasure"
    private var player = WeakReference<Player>(null)
    private var line: String? = null
    private var listening = false
    /** How often the reading of the speech asked, and how often each reason held it back. */
    private val asked = java.util.concurrent.atomic.AtomicIntegerArray(3)

    /** What the reading of the speech asks before each read: the same answer, with every reason counted. */
    fun waits(plenty: Boolean, network: Boolean): Boolean {
        listOf(true, !plenty, !network).forEachIndexed { at, holds -> if (holds) asked.incrementAndGet(at) }
        return !plenty || !network
    }

    /** What is held, in memory and on the disk ([heldMs]) and on the disk alone, the reasons now, and the counts since the last look. */
    fun reasons(at: Long, heldMs: Long, diskMs: Long, plenty: Boolean, network: Boolean, reads: Boolean) {
        val since = (0 until 3).map { asked.getAndSet(it, 0) }
        Log.i(LOG, "speech at $at held $heldMs disk $diskMs plenty $plenty network $network reads $reads " +
            "asked ${since[0]} short ${since[1]} offline ${since[2]}")
    }

    /** Times only, in ms of the film, over as many lines as they need: "speech LABEL N/M a-b a-b". */
    fun times(label: String, all: List<LongArray>) {
        val lines = all.map { "${it[0]}-${it[1]}" }.chunked(150)
        if (lines.isEmpty()) Log.i(LOG, "times $label 1/1")
        lines.forEachIndexed { i, some -> Log.i(LOG, "times $label ${i + 1}/${lines.size} ${some.joinToString(" ")}") }
    }

    fun stretch(label: String, one: SpokenStretch) = times("$label from ${one.from} to ${one.to} spans ${one.spans.size}", one.spans)

    fun ear(said: String) = Log.i(LOG, "ear $said")

    /** What one question to the server says of the speech, as it is sent. */
    private var questions = 0
    @Synchronized fun sent(heard: List<SpokenStretch>, previous: SpeechFit?, videoFps: Float?, releaseFps: Double?) {
        val n = ++questions
        Log.i(LOG, "sent $n previous ${previous?.ratio} ${previous?.offset} video $videoFps release $releaseFps")
        times("sent $n heard", heard.map { longArrayOf(it.from, it.to) })
        times("sent $n spans", heard.flatMap { it.spans })
    }

    fun part(number: Int, at: Long, spans: Int) = Log.i(LOG, "part $number at $at spans $spans")

    fun shown(at: Long?, cues: List<Cue>) {
        val text = cues.mapNotNull { it.text?.toString()?.replace('\n', ' ')?.take(24) }.joinToString("/")
        if (at == null || text == line) return
        line = text
        Log.i(LOG, "line $at ${text.ifEmpty { "-" }}")
    }

    fun look(context: Context, now: ExoPlayer?) {
        if (now == null) return
        player = WeakReference(now)
        listen(context.applicationContext)
        val counts = now.videoDecoderCounters?.also { it.ensureUpdated() }
        val heap = Runtime.getRuntime()
        Log.i(LOG, "look ${now.currentPosition} state ${now.playbackState} playing ${now.isPlaying} rendered ${counts?.renderedOutputBufferCount ?: 0} " +
            "dropped ${counts?.droppedBufferCount ?: 0} worst ${counts?.maxConsecutiveDroppedBufferCount ?: 0} held ${now.totalBufferedDuration} " +
            "heap ${(heap.totalMemory() - heap.freeMemory()) shr 10} most ${heap.maxMemory() shr 10}")
    }

    private fun listen(context: Context) {
        if (listening) return
        listening = true
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val ms = intent.getLongExtra("ms", -1)
                Log.i(LOG, "seek $ms")
                if (ms >= 0) player.get()?.seekTo(ms)
            }
        }
        val filter = IntentFilter("cloud.temestudo.finder.measure.SEEK")
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") context.registerReceiver(receiver, filter)
    }
}
