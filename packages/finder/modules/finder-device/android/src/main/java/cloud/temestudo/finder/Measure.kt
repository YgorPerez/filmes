package cloud.temestudo.finder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Debug
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import java.io.File
import java.io.FileWriter
import java.io.InterruptedIOException
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONObject

// THROWAWAY (#5005). Never merged. Commands and logs to measure spec #4998 on a TV, in a debug build only:
// `adb shell am broadcast -p cloud.temestudo.finder.debug -a finder.measure --es do pick --ei height 2160 --es way now`.
// Each command answers with the player's state. The log is files/measure.log: logcat drops lines on the TCL.

internal object Measure {
    private const val TAG = "M5005"
    /** `now` is this version; `1145` changes with one decoder as 1145 did, and reads a Matroska index as it did. */
    @Volatile var way = "now"
    val old get() = way == "1145"

    @Volatile private var on = false
    private var out: FileWriter? = null
    private val writer by lazy { Handler(HandlerThread("measure").apply { start() }.looper) }

    fun say(what: String) {
        if (!on) return
        val line = "t=${SystemClock.elapsedRealtime()} $what"
        Log.i(TAG, line)
        writer.post { out?.run { write(line + "\n"); flush() } }
    }

    fun start(context: Context) {
        if (on || context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return
        on = true
        writer.post { out = FileWriter(File(context.filesDir, "measure.log"), true) }
        say("PROCESS pid=${android.os.Process.myPid()} wall=${System.currentTimeMillis()} ${memory()}")
        writer.post(object : Runnable {
            var ticks = 0
            override fun run() {
                val java = used()
                if (java > peak) peak = java
                if (ticks++ % 4 == 0) second()
                writer.postDelayed(this, 250)
            }
        })
    }

    // Memory and the collector.

    @Volatile private var peak = 0L
    private fun used() = Runtime.getRuntime().run { totalMemory() - freeMemory() }
    private fun stat(name: String) = Debug.getRuntimeStat("art.gc.$name").orEmpty().ifEmpty { "0" }
    fun memory(): String {
        val now = used()
        if (now > peak) peak = now
        return "java=${now shr 20} peak=${peak shr 20} max=${Runtime.getRuntime().maxMemory() shr 20} native=${Debug.getNativeHeapAllocatedSize() shr 20} " +
            "gc=${stat("gc-count")} gcms=${stat("gc-time")} blocks=${stat("blocking-gc-count")} blockms=${stat("blocking-gc-time")}"
    }

    // Once a second: the film, what came of each file, the memory, and how late the main thread is.

    private val main = Handler(Looper.getMainLooper())
    @Volatile var state: () -> String = { "" }
    private fun second() {
        val asked = SystemClock.elapsedRealtime()
        main.post { say("TICK ${state()} late=${SystemClock.elapsedRealtime() - asked}") }
    }
    fun tag(id: String?) = id?.takeIf { it.isNotEmpty() }?.let { Integer.toHexString(it.hashCode()).takeLast(4) } ?: "-"
    fun code(value: String?) = value?.takeIf { it.matches(Regex("[A-Za-z]{2,3}([-_][a-zA-Z0-9]{2,5})?")) } ?: "-"
    fun audio(d: JSONObject): String {
        val a = d.optJSONArray("audio") ?: return "-"
        return List(a.length()) { code(a.optString(it)) }.joinToString(",")
    }
    fun desc(item: Any?): String {
        val d = item as? JSONObject ?: return "-"
        return "${tag(d.optString("fileId"))}/${d.optInt("resolution")}"
    }
    private val players = mutableListOf<WeakReference<ExoPlayer>>()

    fun probe(player: ExoPlayer) {
        if (!on) return
        players.removeAll { it.get() == null }
        players += WeakReference(player)
        Probe(player)
    }
    fun name(player: Player?) = Integer.toHexString(System.identityHashCode(player)).takeLast(4)
    private fun Format?.short() = if (this == null) "none" else "${width}x$height $sampleMimeType ${colorInfo?.colorTransfer} ${code(language)}"

    /** Logs what one player shows and plays. A picture later than [GAP_MS] after the one before is a gap. */
    private class Probe(private val player: ExoPlayer) : AnalyticsListener {
        private val name = name(player)
        private var last = 0L
        private var lastPts = 0L
        private var frames = 0
        private var size = ""
        @Volatile private var jumped = false
        init {
            say("player created ${memory()}")
            player.addAnalyticsListener(this)
            // On the playback thread, as each picture is let go to the screen.
            player.setVideoFrameMetadataListener { pts, releaseNs, format, _ ->
                val now = SystemClock.elapsedRealtime() + (releaseNs - System.nanoTime()) / 1_000_000
                val here = "${format.width}x${format.height}"
                frames++
                if (frames <= 12 || last == 0L || now - last > GAP_MS || here != size || jumped)
                    say("frame at=$now $here gap=${if (last == 0L) -1 else now - last} lastold=$last pts=${pts / 1000} before=${lastPts / 1000}")
                jumped = false
                size = here
                last = now
                lastPts = pts
            }
        }
        private fun say(what: String) = Measure.say("$name $what")
        override fun onVideoDecoderInitialized(t: AnalyticsListener.EventTime, decoder: String, at: Long, tookMs: Long) = say("video decoder $decoder init=$tookMs")
        override fun onVideoDecoderReleased(t: AnalyticsListener.EventTime, decoder: String) = say("video decoder released lastold=$last")
        override fun onVideoInputFormatChanged(t: AnalyticsListener.EventTime, format: Format, reuse: DecoderReuseEvaluation?) =
            say("video input ${format.short()} reuse=${reuse?.result} why=${reuse?.discardReasons}")
        override fun onAudioInputFormatChanged(t: AnalyticsListener.EventTime, format: Format, reuse: DecoderReuseEvaluation?) = say("audio input ${format.short()}")
        override fun onRenderedFirstFrame(t: AnalyticsListener.EventTime, output: Any, at: Long) = say("first frame rendered at=$at")
        override fun onVideoCodecError(t: AnalyticsListener.EventTime, error: Exception) = say("VIDEO CODEC ERROR ${error.javaClass.simpleName}")
        override fun onAudioCodecError(t: AnalyticsListener.EventTime, error: Exception) = say("AUDIO CODEC ERROR ${error.javaClass.simpleName}")
        override fun onAudioSinkError(t: AnalyticsListener.EventTime, error: Exception) = say("AUDIO SINK ERROR ${error.javaClass.simpleName}")
        override fun onAudioUnderrun(t: AnalyticsListener.EventTime, size: Int, sizeMs: Long, elapsed: Long) = say("audio underrun")
        override fun onAudioTrackInitialized(t: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) = say("audio track on")
        override fun onAudioTrackReleased(t: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) = say("audio track off")
        override fun onAudioPositionAdvancing(t: AnalyticsListener.EventTime, startedAt: Long) =
            say("sound runs since=${startedAt - System.currentTimeMillis() + SystemClock.elapsedRealtime()}")
        override fun onDroppedVideoFrames(t: AnalyticsListener.EventTime, dropped: Int, elapsed: Long) = say("dropped $dropped in $elapsed")
        override fun onPlaybackStateChanged(t: AnalyticsListener.EventTime, state: Int) =
            say("state=$state pos=${player.currentPosition} held=${player.totalBufferedDuration} ${memory()}")
        override fun onIsPlayingChanged(t: AnalyticsListener.EventTime, playing: Boolean) = say("playing=$playing pos=${player.currentPosition}")
        override fun onPositionDiscontinuity(t: AnalyticsListener.EventTime, old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
            jumped = true
            say("jump why=$reason from=${old.positionMs} to=${new.positionMs}")
        }
        override fun onPlayerError(t: AnalyticsListener.EventTime, error: PlaybackException) = say("PLAYER ERROR ${error.errorCodeName} ${error.cause?.javaClass?.simpleName}")
        override fun onPlayerReleased(t: AnalyticsListener.EventTime) = say("player released lastold=$last frames=$frames")
    }

    private const val GAP_MS = 120

    /** Gives [act] each command, and its caller the state after it. */
    class Remote(private val act: (Intent) -> Unit) : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            intent.getStringExtra("way")?.let { way = it }
            act(intent)
            if (isOrderedBroadcast) resultData = "${state()} way=$way ${memory()}"
        }
        fun listen(context: Context) {
            start(context)
            if (on) ContextCompat.registerReceiver(context, this, IntentFilter("finder.measure"), ContextCompat.RECEIVER_EXPORTED)
        }
    }
}
