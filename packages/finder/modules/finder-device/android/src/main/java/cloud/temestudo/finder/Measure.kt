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
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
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
        val net = files.values.filter { it.came.get() > 0 }.joinToString(" ") { "${it.name}=${it.came.getAndSet(0) shr 10}k" }
        main.post {
            val late = SystemClock.elapsedRealtime() - asked
            say("TICK ${state()} late=$late net[$net] ${memory()}")
        }
    }

    // A source slowed on purpose.

    /** A file of the title, by what the server calls it. */
    class Known(val id: String, val height: Int?, @Volatile var bytes: Long) {
        val name = "${height ?: 0}p-${Integer.toHexString(id.hashCode()).takeLast(4)}"
        val came = AtomicLong()
        private var due = 0L

        /** Holds a reader that just had [count] bytes until they are due at [share] of the film's pace. */
        fun pace(count: Int, gone: () -> Boolean) {
            came.addAndGet(count.toLong())
            while (true) {
                val rate = rate(this) ?: return Unit.also { synchronized(this) { due = 0 } }
                val now = SystemClock.elapsedRealtimeNanos()
                val until = synchronized(this) {
                    // A sleep that ran long is made up for, up to this much.
                    due = maxOf(due, now - 250_000_000) + (count * 1_000_000_000.0 / rate).toLong()
                    due
                }
                var left = until - now
                while (left > 0 && !gone()) {
                    try {
                        Thread.sleep(minOf(left / 1_000_000 + 1, 50))
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        throw InterruptedIOException()
                    }
                    // Freed, or given another pace, it does not wait for what the old one asked.
                    if (rate(this) != rate) return
                    left = until - SystemClock.elapsedRealtimeNanos()
                }
                return
            }
        }
    }

    private val files = ConcurrentHashMap<String, Known>()
    private val byLink = ConcurrentHashMap<String, Known>()
    @Volatile var durationMs = 0L
    @Volatile private var slowFile: String? = null
    @Volatile private var slowHeight: Int? = null
    @Volatile private var share = 1.0

    /** The bytes a second [file] may have, or null for all there are. */
    private fun rate(file: Known): Double? {
        if (file.id != slowFile && (slowHeight == null || file.height != slowHeight)) return null
        if (file.bytes <= 0 || durationMs <= 0) return null
        return file.bytes * 1000.0 / durationMs * share
    }

    @Volatile var waitUntil = 0L
    @Volatile var deadlineProbe = false
    @Volatile var shortFirst = false

    fun slow(file: String?, height: Int?, share: Double) {
        slowFile = file
        slowHeight = height
        this.share = share
        val held = files.values.filter { rate(it) != null }.joinToString(" ") { "${it.name}:${(rate(it)!! / 1024).toLong()}k/s" }
        say("SLOW file=${file?.let { files[it]?.name }} height=$height share=$share holds[$held] unsized=${files.values.count { it.bytes <= 0 }} duration=$durationMs")
    }

    /** The server's answer that opens a file: its link leads to it from here on. */
    fun knows(data: JSONObject, next: Int) {
        if (!on) return
        val id = data.optString("fileId").ifBlank { return }
        val details = data.optJSONArray("sourceDetails")
        fun size(from: JSONObject?) = from?.optLong("size")?.takeIf { it > 0 }
        var bytes = size(data) ?: size(data.optJSONObject("file")) ?: data.optJSONObject("file")?.optLong("bytes")?.takeIf { it > 0 }
        for (at in 0 until (details?.length() ?: 0)) details!!.optJSONObject(at)?.takeIf { it.optString("fileId") == id }?.let { bytes = bytes ?: size(it) }
        val known = files[id]?.takeIf { it.bytes > 0 || bytes == null } ?: Known(id, playingResolution(data, next), bytes ?: 0).also {
            files[id] = it
            say("FILE ${it.name} bytes=${it.bytes shr 20}M torrent=${data.has("torrent")} next=$next")
        }
        for (link in listOf("url", "direct")) data.optString(link).takeIf { it.isNotBlank() }?.let { byLink[it] = known }
    }

    fun named(id: String?) = id?.let { files[it]?.name }

    /** What comes from the net through [source] for the file behind [link], at the pace it was given. */
    fun net(source: DataSource.Factory, link: () -> String): DataSource.Factory {
        if (!on) return source
        // The first link it had is the one the answer brought.
        val first = link()
        var known: Known? = null
        return DataSource.Factory {
            val real = source.createDataSource()
            object : DataSource by real {
                @Volatile private var closed = false
                override fun open(spec: DataSpec): Long {
                    closed = false
                    val length = real.open(spec)
                    val file = known ?: (byLink[first] ?: byLink[link()])?.also { known = it }
                    // The host knows the size better than the list.
                    if (length > 0 && spec.length < 0) file?.bytes = spec.position + length
                    return length
                }
                override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                    val file = known ?: (byLink[first] ?: byLink[link()])?.also { known = it }
                    // Little at a time, or one read would be seconds of a slow one.
                    val read = real.read(buffer, offset, if (file != null && rate(file) != null) minOf(length, 32 * 1024) else length)
                    if (read > 0) file?.pace(read) { closed }
                    return read
                }
                override fun getResponseHeaders() = real.responseHeaders
                override fun close() {
                    closed = true
                    real.close()
                }
            }
        }
    }

    // Media3 has one slot. Keep the start observer on the same playback thread as the probe.
    private val probes = java.util.WeakHashMap<ExoPlayer, WeakReference<Probe>>()
    fun watch(player: ExoPlayer, listener: VideoFrameMetadataListener) {
        val probe = probes[player]?.get() ?: return player.setVideoFrameMetadataListener(listener)
        probe.observer = listener
    }
    fun unwatch(player: ExoPlayer, listener: VideoFrameMetadataListener) {
        val probe = probes[player]?.get() ?: return player.clearVideoFrameMetadataListener(listener)
        if (probe.observer === listener) probe.observer = null
    }

    // The players.

    private val players = mutableListOf<WeakReference<ExoPlayer>>()

    fun probe(player: ExoPlayer) {
        if (!on) return
        players.removeAll { it.get() == null }
        players += WeakReference(player)
        probes[player] = WeakReference(Probe(player))
    }

    /** The player that gets ready beside [film]. */
    fun beside(film: Player?) = players.mapNotNull { it.get() }.lastOrNull { it !== film && !it.isReleased }

    fun name(player: Player?) = Integer.toHexString(System.identityHashCode(player)).takeLast(4)

    /** The picture's decoder of [player] fails as Media3 says it does (#5004's test does the same). */
    fun breaks(player: ExoPlayer, who: String) {
        say("BREAK $who ${name(player)} pos=${player.currentPosition} state=${player.playbackState}")
        player.createMessage { _, _ ->
            throw ExoPlaybackException.createForUnexpected(RuntimeException("Broken for #5005"), if (who == "search" || who == "trial") PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES else PlaybackException.ERROR_CODE_DECODING_FAILED)
        }.send()
    }

    /** Once a file beside [film] shows its picture, [who] breaks (`film`, `new` or `both`), or gives up after 60 s. */
    fun arm(who: String, afterMs: Long, film: () -> ExoPlayer?) {
        val until = SystemClock.elapsedRealtime() + 60_000
        val before = beside(film())
        main.post(object : Runnable {
            override fun run() {
                val here = film()
                val next = beside(here)
                if (SystemClock.elapsedRealtime() > until || here == null) return say("BREAK none came")
                if (next == null || next === before || next.playbackState != Player.STATE_READY) return Unit.also { main.postDelayed(this, 20) }
                main.postDelayed({
                    if (next.isReleased || film() !== here) return@postDelayed say("BREAK too late")
                    if (who != "film") breaks(next, "new")
                    if (who != "new") breaks(here, "film")
                }, afterMs)
            }
        })
    }

    private fun Format?.short() = if (this == null) "none" else "${width}x$height $sampleMimeType ${colorInfo?.colorTransfer} $language"

    /** Logs what one player shows and plays. A picture later than [GAP_MS] after the one before is a gap. */
    private class Probe(private val player: ExoPlayer) : AnalyticsListener {
        private val name = name(player)
        private var last = 0L
        private var lastPts = 0L
        @Volatile var observer: VideoFrameMetadataListener? = null
        private var frames = 0
        private var size = ""
        @Volatile private var jumped = false
        init {
            say("player created ${memory()}")
            player.addAnalyticsListener(this)
            // On the playback thread, as each picture is let go to the screen.
            player.setVideoFrameMetadataListener { pts, releaseNs, format, mediaFormat ->
                observer?.onVideoFrameAboutToBeRendered(pts, releaseNs, format, mediaFormat)
                val now = SystemClock.elapsedRealtime() + (releaseNs - System.nanoTime()) / 1_000_000
                val here = "${format.width}x${format.height}"
                frames++
                if (last == 0L || now - last > GAP_MS || here != size || jumped)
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
