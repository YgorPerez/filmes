package cloud.temestudo.finder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks
import androidx.media3.common.MediaItem
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.WrappingMediaSource
import androidx.media3.exoplayer.source.preload.PreloadException
import androidx.media3.exoplayer.source.preload.PreloadMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.trackselection.TrackSelector
import androidx.media3.exoplayer.upstream.Allocation
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.ui.PlayerView
import java.util.concurrent.atomic.AtomicInteger

// THROWAWAY (#5002). Never merged. How long the picture stands when the new file's next seconds are in memory and only
// the decoder is swapped, in the player that shows the film. Everything it logs is under PROTO.

internal const val PROTO = "PROTO5002"

internal fun proto(what: String) { Log.i(PROTO, "t=${SystemClock.elapsedRealtime()} $what") }

/** How the next pick changes the file: `warm` (this prototype), `1145` (as released) or `trial` (1145's one decoder, always). */
internal object ProtoWay { @Volatile var way = "1145" }

/** `adb shell am broadcast -a finder.proto --es do pick --ei height 2160 --es way warm`; also `seek` (--ei ms), `play`, `pause`, `state`. */
internal class ProtoRemote(private val act: (Intent) -> Unit) : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        intent.getStringExtra("way")?.let { ProtoWay.way = it }
        act(intent)
    }
    fun listen(context: Context) = ContextCompat.registerReceiver(context, this, IntentFilter("finder.proto"), ContextCompat.RECEIVER_EXPORTED)
}

private fun Format?.short() = if (this == null) "none" else "${width}x$height ${sampleMimeType} ${codecs} ${colorInfo?.colorTransfer} ${bitrate / 1000}k"

/** Logs what one player shows and plays. A frame later than [GAP_MS] after the one before is a gap. */
internal class ProtoProbe(private val player: ExoPlayer) : AnalyticsListener {
    private val name = Integer.toHexString(System.identityHashCode(player)).takeLast(4)
    private var last = 0L
    private var lastPts = 0L
    private var frames = 0
    private var size = ""
    init {
        proto("$name player created ${memory()}")
        player.addAnalyticsListener(this)
        // Called on the playback thread as each picture is let go to the screen.
        player.setVideoFrameMetadataListener { pts, releaseNs, format, _ ->
            val now = SystemClock.elapsedRealtime() + (releaseNs - System.nanoTime()) / 1_000_000
            val here = "${format.width}x${format.height}"
            frames++
            if (last == 0L || now - last > GAP_MS || here != size)
                proto("$name frame at=$now $here gap=${if (last == 0L) -1 else now - last} lastold=$last pts=${pts / 1000} before=${lastPts / 1000}")
            size = here
            last = now
            lastPts = pts
        }
    }
    private fun say(what: String) = proto("$name $what")
    override fun onVideoDecoderInitialized(t: AnalyticsListener.EventTime, decoder: String, at: Long, tookMs: Long) = say("video decoder $decoder init=$tookMs")
    override fun onVideoDecoderReleased(t: AnalyticsListener.EventTime, decoder: String) = say("video decoder released lastold=$last")
    override fun onVideoInputFormatChanged(t: AnalyticsListener.EventTime, format: Format, reuse: DecoderReuseEvaluation?) =
        say("video input ${format.short()} reuse=${reuse?.result} why=${reuse?.discardReasons}")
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
    override fun onPlaybackStateChanged(t: AnalyticsListener.EventTime, state: Int) = say("state=$state pos=${player.currentPosition} held=${player.totalBufferedDuration} ${memory()}")
    override fun onIsPlayingChanged(t: AnalyticsListener.EventTime, playing: Boolean) = say("playing=$playing pos=${player.currentPosition}")
    override fun onPlayerError(t: AnalyticsListener.EventTime, error: PlaybackException) = say("PLAYER ERROR ${error.errorCodeName} ${error.cause?.javaClass?.simpleName}")
    override fun onPlayerReleased(t: AnalyticsListener.EventTime) = say("player released lastold=$last frames=$frames")

    companion object {
        const val GAP_MS = 120
        fun memory(): String {
            val java = Runtime.getRuntime()
            return "java=${(java.totalMemory() - java.freeMemory()) shr 20}/${java.maxMemory() shr 20}M native=${Debug.getNativeHeapAllocatedSize() shr 20}M"
        }
    }
}

/** The film's own memory, counting what the new file took of it. */
private class Share(private val all: Allocator) : Allocator {
    private val taken = AtomicInteger()
    val bytes get() = taken.get() * individualAllocationLength
    override fun allocate(): Allocation = all.allocate().also { taken.incrementAndGet() }
    override fun release(allocation: Allocation) { taken.decrementAndGet(); all.release(allocation) }
    override fun release(node: Allocator.AllocationNode) {
        var at: Allocator.AllocationNode? = node
        while (at != null) { taken.decrementAndGet(); at = at.next() }
        all.release(node)
    }
    override fun trim() = all.trim()
    override fun getTotalBytesAllocated() = all.totalBytesAllocated
    override fun getIndividualAllocationLength() = all.individualAllocationLength
}

/** Gives the file's period, which knows where its whole pictures are. */
private class Seen(source: MediaSource) : WrappingMediaSource(source) {
    @Volatile var period: MediaPeriod? = null
    override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startPositionUs: Long): MediaPeriod =
        super.createPeriod(id, allocator, startPositionUs).also { period = it }
    override fun releasePeriod(mediaPeriod: MediaPeriod) {
        if (period === mediaPeriod) period = null
        super.releasePeriod(mediaPeriod)
    }
}

/**
 * The new file's samples in memory, from a whole picture ahead of the film, through Media3's [PreloadMediaSource] on the
 * film's own playback thread and allocator. As the film gets there [done] is told, and [swap] hands them to its player.
 */
internal class WarmFile(
    private val playback: TitlePlayback, val view: PlayerView, private val player: ExoPlayer, private val url: String,
    video: DataSource.Factory?, private val subtitles: List<ExternalSubtitle>, private val audioHint: String?,
    private val film: () -> FilmPlace?, limitMs: Long, private val done: (Result<FileTrial.Ready>) -> Unit,
) : Trial, PreloadMediaSource.PreloadControl {
    private val main = Handler(Looper.getMainLooper())
    private val control = checkNotNull(playback.control)
    private val most = maxOf(LEAST_BYTES, memoryAhead(view.context) / 2)
    private val share = Share(control.allocator)
    private val file = video ?: runCatching { VideoCache.factory(view.context, url) }.getOrNull()
    private val ahead: FilmAhead? = file?.let { FilmAhead(it, VideoCache::ahead, kept = { it !is VideoCache.Phone || it.did == "answered" },
        film = { read -> read.toString() == url }, failed = { error -> playback.unread(error) }) }
    @Volatile private var swapped = false
    private val meter = playback.arrivals.over(DefaultBandwidthMeter.getSingletonInstance(view.context)) { swapped }
    private val selector = DefaultTrackSelector(view.context).apply {
        init(object : TrackSelector.InvalidationListener { override fun onTrackSelectionsInvalidated() = Unit }, meter)
        parameters = player.trackSelectionParameters as? DefaultTrackSelector.Parameters ?: parameters
    }
    private val capabilities = Array<RendererCapabilities>(player.rendererCount) { player.getRenderer(it).capabilities }
    private val factory = if (ahead != null) DefaultMediaSourceFactory(ahead) else DefaultMediaSourceFactory(view.context)
    @Volatile private lateinit var seen: Seen
    /** One for each aim: [PreloadMediaSource.clear] leaves what the period it lets go of had already asked to read, and that crashes. */
    @Volatile private lateinit var source: PreloadMediaSource
    private var tracks = Tracks.EMPTY
    private var over = false
    private var opened = false
    private var began = SystemClock.elapsedRealtime()
    private var aimedAt = began
    private var openMs = 0L
    /** Where the film changes to it, in ms: [aim] is read on the playback thread as well. */
    @Volatile private var aim = -1L
    private var aims = 0
    @Volatile private var held = 0L
    @Volatile private var full = false
    private val look = Runnable { look() }
    private val late: Runnable = Runnable { if (ready && waits++ < 3) main.postDelayed(late(), 10_000) else fail(FileTrial.Stuck()) }
    private var waits = 0
    private fun late(): Runnable = late

    init {
        make()
        proto("warm begins film=${film()?.at} most=${most shr 20}M pool=${control.allocator.totalBytesAllocated shr 20}M ${ProtoProbe.memory()}")
        source.preload((film()?.at ?: 0) * 1000)
        main.postDelayed(late, limitMs)
    }

    private fun make() {
        seen = Seen(factory.createMediaSource(playback.warmItem(url, subtitles)))
        source = PreloadMediaSource.Factory(factory, this, selector, meter, capabilities, share, player.playbackLooper)
            .createMediaSource(seen as MediaSource)
    }

    override fun onSourcePrepared(mediaSource: PreloadMediaSource) = true

    /** On the playback thread. The first time only says what the file has. */
    override fun onTracksSelected(mediaSource: PreloadMediaSource): Boolean {
        if (aim >= 0) return mediaSource === source
        val period = seen.period ?: return false
        val groups = period.trackGroups
        val read = Tracks((0 until groups.length).map { at ->
            val group = groups[at]
            Tracks.Group(group, false, IntArray(group.length) { track ->
                capabilities.maxOf { RendererCapabilities.getFormatSupport(it.supportsFormat(group.getFormat(track))) }
            }, BooleanArray(group.length))
        })
        main.post { known(read) }
        return false
    }

    private fun known(read: Tracks) {
        if (over) return
        noPicture(read)?.let { return fail(it) }
        tracks = read
        openMs = SystemClock.elapsedRealtime() - began
        val next = playback.warmChoice(player, read, audioHint)
        (selector as TrackSelector).parameters = next
        proto("warm opened in=$openMs film=${film()?.at} video=${read.groups.firstOrNull { it.type == C.TRACK_TYPE_VIDEO }?.getTrackFormat(0).short()}")
        aim()
    }

    /** Sends it to the next whole picture the film gets to once this one had time to be read. */
    private fun aim() {
        val place = film() ?: return fail(FileBeside.NoRoom())
        aims++
        // The second read opens the file again, and then takes the seconds it holds.
        val spent = SystemClock.elapsedRealtime() - aimedAt
        val need = when {
            aims == 1 -> maxOf(openMs + LEAD_MS, usualMs * 6 / 5)
            held > 0 -> spent * READY_MS / held * 6 / 5 + LEAD_MS / 2
            else -> spent * 2
        }.coerceAtMost(MOST_LEAD_MS)
        val lead = if (place.moving) (need * place.speed).toLong() else 0L
        val from = (place.at + lead) * 1000
        Handler(player.playbackLooper).post {
            val whole = runCatching { seen.period?.getAdjustedSeekPositionUs(from, SeekParameters.NEXT_SYNC) }.getOrNull() ?: from
            // A place is whole ms, rounded down; one before the whole picture would decode from the one before it.
            val at = if (whole in from..from + FAR_US) (whole + 999) / 1000 else from / 1000
            held = 0
            full = false
            aim = at
            proto("warm aims at=$at whole=${whole / 1000} wanted=${from / 1000} aims=$aims")
            aimedAt = SystemClock.elapsedRealtime()
            source.releasePreloadMediaSource()
            make()
            source.preload(at * 1000)
            main.removeCallbacks(look)
            main.post(look)
        }
    }

    override fun onContinueLoadingRequested(mediaSource: PreloadMediaSource, bufferedDurationUs: Long): Boolean {
        if (aim < 0 || mediaSource !== source) return false
        val before = held
        held = bufferedDurationUs / 1000
        if (before < READY_MS && held >= READY_MS) usualMs = SystemClock.elapsedRealtime() - aimedAt
        if (before < READY_MS && held >= READY_MS)
            proto("warm holds=$held in=${SystemClock.elapsedRealtime() - aimedAt} bytes=${share.bytes shr 20}M pool=${control.allocator.totalBytesAllocated shr 20}M ${ProtoProbe.memory()}")
        full = share.bytes >= most
        return !full && held < HELD_MS
    }

    override fun onUsedByPlayer(mediaSource: PreloadMediaSource) = proto("warm used by the player holds=$held bytes=${share.bytes shr 20}M")
    override fun onLoadedToTheEndOfSource(mediaSource: PreloadMediaSource) { full = true; proto("warm holds to the end") }
    override fun onPreloadError(error: PreloadException, mediaSource: PreloadMediaSource) {
        if (mediaSource === source) main.post { fail(error.cause as? Exception ?: error) }
    }

    private val ready get() = aim >= 0 && (held >= READY_MS || full)

    private fun look() {
        if (over) return
        val place = film() ?: return fail(FileBeside.NoRoom())
        val left = ((aim - place.at) / place.speed).toLong()
        when {
            !place.moving && ready -> finish()
            left > BACK_MS -> aim() // The film jumped back.
            left > 0 -> main.postDelayed(look, if (left < 60) left else LOOK_MS)
            ready && left > -PAST_MS -> finish()
            left > -WAIT_MS -> main.postDelayed(look, LOOK_MS)
            aims < AIMS -> aim()
            else -> fail(FileTrial.Stuck())
        }
    }

    private fun finish() {
        opened = true
        over = true
        main.removeCallbacks(late)
        proto("warm film is there film=${film()?.at} aim=$aim holds=$held bytes=${share.bytes shr 20}M pool=${control.allocator.totalBytesAllocated shr 20}M ${ProtoProbe.memory()}")
        done(Result.success(FileTrial.Ready(tracks, aim, FileBeside.Shown(view, player, Backstage(view.context), this))))
    }

    /** The film's player goes on with the new file. The old picture stays on the screen until the new one comes. */
    fun swap() {
        swapped = true
        view.setKeepContentOnPlayerReset(true)
        val choice = playback.warmChoice(player, tracks, audioHint)
        playback.warmApply(player, choice)
        control.disk = ahead
        playback.ahead = ahead
        player.setMediaSource(source, aim)
        player.playWhenReady = playback.playWhenReady
        proto("warm swap at=$aim")
    }

    private fun fail(error: Throwable) {
        if (over) return
        over = true
        proto("WARM FAILED ${error.javaClass.simpleName} ${mediaStatus(error)}")
        stop()
        main.post { if (!cancelled) done(Result.failure(error)) }
    }

    private fun stop() {
        main.removeCallbacks(late)
        main.removeCallbacks(look)
        source.releasePreloadMediaSource()
    }

    override fun hurry() = false
    private var cancelled = false
    override fun cancel() {
        if (cancelled || opened) return
        cancelled = true
        over = true
        stop()
    }

    private companion object {
        const val LEAST_BYTES = 16 * 1024 * 1024
        /** What it holds before it may take over, and at most. */
        const val READY_MS = SWITCH_BUFFER_MS.toLong()
        const val HELD_MS = 8_000L
        const val LEAD_MS = 1_500L
        const val MOST_LEAD_MS = 15_000L
        /** What the last file took to hold enough, on this device and connection. */
        @Volatile var usualMs = 0L
        const val FAR_US = 12_000_000L
        const val LOOK_MS = 30L
        /** The film may go back this much; later than that it waits a little, and is then sent on. */
        const val PAST_MS = 400L
        const val WAIT_MS = 400L
        const val BACK_MS = 25_000L
        const val AIMS = 5
    }
}
