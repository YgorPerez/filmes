package cloud.temestudo.finder

import android.app.ActivityManager
import android.content.Context
import android.media.MediaFormat
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime
import androidx.media3.exoplayer.video.VideoFrameMetadataListener

/**
 * Synthetic trials only (#5702). From packages/finder/android after prebuild, run
 * ./gradlew --offline -PfinderNoEngine :finder-device:testDebugUnitTest --tests '*.AndroidPlaybackTraceTest'
 *
 * Replay callbacks without replacing PlaybackStarts' frame listener. atMs dates callback receipt to
 * millisecond precision. FilmEye can retrospectively date stillness to the last moving frame. Neither
 * a scheduled frame nor an advancing audio position proves physical output. DROPPED spans the batch
 * reported by Media3. UNDERRUN carries time since the last feed, not a measured silence length.
 * Supply frame IDs only from a known synthetic PTS map and track facts from the fixture. A missing
 * drop notification cannot distinguish zero drops from lost notifications. No device was sampled.
 */
internal class AndroidPlaybackTrace(
    private val device: Device,
    private val clock: () -> Long = SystemClock::elapsedRealtime,
) {
    enum class Device { PHONE, ANDROID_TV, FIRE_TV }
    enum class Audio { ORIGINAL, DUB, UNKNOWN }
    enum class Kind {
        PLAY, SWITCH, FRAME, MOVING, STILL, AUDIO_ADVANCING, AUDIO_WRITE, AUDIO_STOPPED,
        BUFFERING, READY, DROPPED, UNDERRUN, REMOTE, FOCUS, RESOURCES
    }

    data class Resources(val availableBytes: Long, val processCpuMs: Long, val thermalStatus: Int?) {
        companion object {
            // Sample outside renderer callbacks. CPU is cumulative across all threads of the process.
            fun sample(context: Context): Resources {
                val memory = ActivityManager.MemoryInfo()
                context.getSystemService(ActivityManager::class.java)!!.getMemoryInfo(memory)
                val thermal = if (Build.VERSION.SDK_INT >= 29)
                    context.getSystemService(PowerManager::class.java)!!.currentThermalStatus else null
                return Resources(memory.availMem, Process.getElapsedCpuTime(), thermal)
            }
        }
    }

    data class Event(
        val kind: Kind,
        val atMs: Long,
        val mediaMs: Long? = null,
        val frameId: Long? = null,
        val count: Int? = null,
        val durationMs: Long? = null,
        val audio: Audio? = null,
        val ptBr: Boolean? = null,
        val resources: Resources? = null,
        val commandId: Int? = null,
    )

    data class Report(
        val device: Device,
        val events: List<Event>,
        val gaps: List<String>,
        val incompatibleAudio: Boolean,
        val version: Int = 1,
        val origin: String = "elapsedRealtime since play (ms)",
        val source: String = "synthetic",
        val build: String = "unit-test",
        val hardwareVerified: Boolean = false,
    )

    private val events = mutableListOf<Event>()
    private val pending = mutableMapOf<Int, Long>()
    private val gaps = mutableListOf<String>()
    private var start = 0L
    private var current: Source? = null
    private var last = 0L
    private fun now(): Long {
        val at = clock() - start
        require(at >= last) { "elapsed time went backwards" }
        last = at
        return at
    }

    @Synchronized fun open(mediaMs: Long, audio: Audio, ptBr: Boolean, frameId: (Long) -> Long? = { null }): Source {
        val previous = current
        if (previous == null) start = clock()
        else gaps += previous.missing()
        val kind = if (previous == null) Kind.PLAY else Kind.SWITCH
        events += Event(kind, now(), mediaMs, audio = audio, ptBr = ptBr)
        return Source(events.size, frameId).also { current = it }
    }

    /** A new listener for each source keeps late callbacks from crediting its successor. */
    inner class Source(private val first: Int, private val identify: (Long) -> Long?) :
        AnalyticsListener, VideoFrameMetadataListener {
        private val eye = FilmEye { event ->
            when (event) {
                is StartEvent.Picture -> events += Event(if (event.moving) Kind.MOVING else Kind.STILL, event.at)
                is StartEvent.Sound -> if (event.state == StartSound.STOPPED) events += Event(Kind.AUDIO_STOPPED, event.at)
                else -> Unit
            }
        }

        private inline fun observe(block: (Long) -> Unit) = synchronized(this@AndroidPlaybackTrace) {
            if (current === this) block(now())
        }

        override fun onVideoFrameAboutToBeRendered(
            presentationTimeUs: Long, releaseTimeNs: Long, format: Format, mediaFormat: MediaFormat?,
        ) = observe { at ->
            events += Event(Kind.FRAME, at, presentationTimeUs / 1000, identify(presentationTimeUs))
            eye.frame(presentationTimeUs, at)
        }

        override fun onAudioPositionAdvancing(eventTime: EventTime, playoutStartSystemTimeMs: Long) = observe { at ->
            events += Event(Kind.AUDIO_ADVANCING, at, eventTime.currentPlaybackPositionMs)
            eye.playing(at)
        }

        fun audioWrite() = observe { at ->
            events += Event(Kind.AUDIO_WRITE, at)
            eye.heard(at)
        }

        fun look() = observe { eye.look(it, silent = false) }

        override fun onPlaybackStateChanged(eventTime: EventTime, state: Int) = observe { at ->
            val kind = when (state) {
                Player.STATE_BUFFERING -> Kind.BUFFERING
                Player.STATE_READY -> Kind.READY
                else -> return@observe
            }
            events += Event(kind, at, eventTime.currentPlaybackPositionMs)
        }

        override fun onDroppedVideoFrames(eventTime: EventTime, droppedFrames: Int, elapsedMs: Long) = observe { at ->
            events += Event(Kind.DROPPED, at, eventTime.currentPlaybackPositionMs, count = droppedFrames, durationMs = elapsedMs)
        }

        override fun onAudioUnderrun(eventTime: EventTime, bufferSize: Int, bufferSizeMs: Long, elapsedSinceLastFeedMs: Long) =
            observe { at ->
                events += Event(Kind.UNDERRUN, at, eventTime.currentPlaybackPositionMs, durationMs = elapsedSinceLastFeedMs)
            }

        fun missing(): List<String> {
            val segment = events.drop(first)
            val kinds = segment.map { it.kind }.toSet()
            return buildList {
                for (kind in listOf(Kind.FRAME, Kind.MOVING, Kind.AUDIO_ADVANCING, Kind.AUDIO_WRITE, Kind.READY))
                    if (kind !in kinds) add("at ${events[first - 1].atMs}ms: missing $kind")
                if (segment.lastOrNull { it.kind == Kind.BUFFERING || it.kind == Kind.READY }?.kind == Kind.BUFFERING)
                    add("buffer still open")
                if (events[first - 1].audio == Audio.UNKNOWN) add("unverified original audio")
            }
        }
    }

    @Synchronized fun remote(id: Int) {
        checkNotNull(current)
        require(id !in pending)
        val at = now()
        pending[id] = at
        events += Event(Kind.REMOTE, at, commandId = id)
    }

    @Synchronized fun focus(id: Int) {
        checkNotNull(current)
        val at = now()
        val sent = pending.remove(id)
        if (sent == null) gaps += "unmatched focus $id"
        events += Event(Kind.FOCUS, at, durationMs = sent?.let { at - it }, commandId = id)
    }

    @Synchronized fun sample(resources: Resources) {
        checkNotNull(current)
        events += Event(Kind.RESOURCES, now(), resources = resources)
    }

    @Synchronized fun report(): Report {
        val missing = buildList {
            addAll(gaps)
            addAll(requireNotNull(current).missing())
            if (device != Device.PHONE && events.none { it.kind == Kind.REMOTE }) add("missing remote")
            pending.keys.forEach { add("missing focus $it") }
            if (events.none { it.resources != null }) add("missing resources")
            if (events.none { it.resources?.thermalStatus != null }) add("thermal unavailable")
        }
        // FilmEye dates a stop back to the last moving frame.
        return Report(device, events.sortedBy { it.atMs }, missing, events.any { it.audio == Audio.DUB })
    }
}
