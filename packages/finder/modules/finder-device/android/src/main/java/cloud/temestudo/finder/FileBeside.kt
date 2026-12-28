package cloud.temestudo.finder

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.ViewGroup
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.nio.ByteBuffer
import kotlin.math.abs

/** What a player that gets ready beside the film would tell the title's [TitlePlayback], which is the film's until this is [live]. */
internal class Backstage(context: Context) {
    /** Until its picture: half of what the film may hold, so the two stay within half of the app's memory. */
    private val most = maxOf(HELD_BYTES, memoryAhead(context) / 2)
    /**
     * Its picture came. Until then it may have to read far: what comes before the first whole picture is of no use, but
     * Media3 keeps those bytes until a picture it can use (#4808). Stopping at [HELD_BYTES] would be for good.
     */
    @Volatile var ready = false
    /** It holds all it may, and its picture did not come: it reads no more until the decoder takes some. */
    val full get() = stopped && !ready
    @Volatile private var stopped = false
    /** DIAGNOSTIC (#4809): what the file holds in memory, and its first whole picture read since the last jump. */
    @Volatile var allocated = 0
    @Volatile var keyframeUs = C.TIME_UNSET
    val room get() = if (ready) HELD_BYTES else most

    /** Whether it reads on, with [heldUs] ahead of its place and [bytes] in memory. */
    fun reads(heldUs: Long, bytes: Int): Boolean {
        val fits = bytes < room
        allocated = bytes
        stopped = !fits && heldUs < HELD_US
        return fits && heldUs < HELD_US
    }

    @Volatile var live = false
        private set
    private val waiting = mutableListOf<() -> Unit>()

    /** Tells it now, or once this is live. */
    fun tell(what: () -> Unit) {
        synchronized(this) { if (!live) return Unit.also { waiting += what } }
        what()
    }

    /** The film's player is gone, and the title is this one's. On the main thread. */
    fun enter() {
        val told = synchronized(this) {
            live = true
            waiting.toList().also { waiting.clear() }
        }
        told.forEach { it() }
    }

    companion object {
        /** Held of the file meanwhile: the film in play holds most of the memory. */
        private const val HELD_US = 8_000_000L
        private const val HELD_BYTES = 16 * 1024 * 1024
    }
}

internal fun Backstage?.told(what: () -> Unit) = if (this == null) what() else tell(what)

/** Takes no sound until its player is the title's: a sound passed on undecoded has one way out, and the film has it. */
internal class HeldSink(sink: AudioSink, private val backstage: Backstage) : ForwardingAudioSink(sink) {
    override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int) =
        backstage.live && super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
}

/** Whether the device shows two pictures at once (#4616). */
internal object SecondPicture {
    /** On the TCL a second picture up to here cost the film nothing, and with one in 4K the film broke or stopped for a second. */
    const val WIDTH = 1920
    const val HEIGHT = 1088
    /** A decoder it had promised did not open, since the app did. */
    @Volatile private var refused = false

    fun refuse() { refused = true }

    private fun small(format: Format) = format.width <= WIDTH && format.height <= HEIGHT

    /** The size of [film] is known, unlike what a file says of itself before it opens. */
    fun fits(context: Context, film: Format?): Boolean {
        if (refused || film == null || film.height <= 0 || !small(film)) return false
        val memory = context.getSystemService(ActivityManager::class.java)
        if (memory.isLowRamDevice || ActivityManager.MemoryInfo().also(memory::getMemoryInfo).lowMemory) return false
        return MediaCodecUtil.getDecoderInfos(MimeTypes.VIDEO_H264, false, false)
            .any { it.hardwareAccelerated && it.maxSupportedInstances >= 2 }
    }

    /** One of [tracks] is a picture, and none is small enough. */
    fun tooLarge(tracks: Tracks): Boolean {
        val pictures = tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }
        return pictures.isNotEmpty() && pictures.none { group -> (0 until group.length).any { small(group.getTrackFormat(it)) } }
    }
}

/**
 * A file that already shows its picture beside the film in play (#4616), in a [view] too small to see: paused a little
 * ahead of the film, with no sound. As the film gets there, [done] has the player, and the picture changes with no wait.
 *
 * [FileTrial] waits for a whole picture of the file, up to twelve seconds away, because the player after it decodes from
 * there. This one decodes from the one before while the film plays. It takes a second decoder: [NoRoom] says there is none.
 */
internal class FileBeside(
    private val playback: TitlePlayback, private val view: PlayerView, url: String, video: DataSource.Factory?,
    subtitles: List<ExternalSubtitle>, private val audioHint: String?,
    /** None once the film is gone: nothing is waited for then. */
    private val film: () -> FilmPlace?,
    /** How long it has to open. */
    limitMs: Long,
    /** How long until its first picture, when that is less: then it is [Silent]. */
    silentMs: Long = limitMs,
    private val done: (Result<FileTrial.Ready>) -> Unit,
) : Trial {
    /** The device has no room for a second picture, or not for this one. */
    class NoRoom(cause: Throwable? = null) : Exception(cause)

    /** It showed no picture in the time it had for one, and another file is left to try. */
    class Silent : FileTrial.Stuck()

    /** All it may hold came before the first picture it can begin from: more time would not help. */
    class TooFar : Exception()

    /** The title is this [player]'s once its [backstage] is live. */
    class Shown(val view: PlayerView, val player: ExoPlayer, val backstage: Backstage)

    private val main = Handler(Looper.getMainLooper())
    private val began = SystemClock.elapsedRealtime()
    private val number = ++count
    private val backstage = Backstage(view.context)
    private val player = view.createTitlePlayer(playback, url, video, switching = false, backstage = backstage)
    private var over = false
    private var cancelled = false
    /** Where it waits for the film. */
    private var aim = 0L
    private var aims = 0
    /** It was brought nearer to the film, once: that is none of its [AIMS]. */
    private var nearer = false
    private var sentAt = SystemClock.elapsedRealtime()
    /** From where it was last sent, to its picture. */
    private var tookMs = usualMs
    private var pictured = false
    private var waiting = false
    /** It got ready at least once: the file opens, wherever the film is. */
    private var opened = false
    private val follow = Runnable { join() }
    // It is only told here, and goes on to its limit.
    private val silent = Runnable { if (!opened && !pictured) say("silent limit reached, goes on: ${now()}") }
    private val second = object : Runnable {
        override fun run() {
            if (over || opened) return
            say(now())
            main.postDelayed(this, 1_000)
        }
    }

    private fun say(what: String) { Log.i("FinderBeside", "#$number +${SystemClock.elapsedRealtime() - began} ms $what") }

    private fun now(): String {
        val video = player.videoDecoderCounters?.apply { ensureUpdated() }
        return "state=${state(player.playbackState)} loading=${player.isLoading} position-aim=${player.currentPosition - aim} " +
            "buffered-aim=${player.bufferedPosition - aim} bufferedFor=${player.totalBufferedDuration} " +
            "allocated=${backstage.allocated} of ${backstage.room} full=${backstage.full} keyframe-to-aim=${toAim()} " +
            if (video == null) "decoder=none" else "decoders=${video.decoderInitCount} in=${video.queuedInputBufferCount} " +
                "rendered=${video.renderedOutputBufferCount} dropped=${video.droppedBufferCount} skipped=${video.skippedOutputBufferCount}"
    }

    /** Seconds from the first whole picture read to the aim: below zero when it comes after. */
    private fun toAim() = backstage.keyframeUs.let { if (it == C.TIME_UNSET) "none" else "%.1fs".format(java.util.Locale.ROOT, aim / 1000.0 - it / 1e6) }

    /** DIAGNOSTIC (#4809), never to be merged. The bytes are known only as each load ends. */
    private val watch = object : AnalyticsListener {
        private fun load(what: String, info: LoadEventInfo, data: MediaLoadData) {
            if (!over && data.dataType == C.DATA_TYPE_MEDIA) say("load $what at byte ${info.dataSpec.position}: ${info.bytesLoaded} bytes in ${info.loadDurationMs} ms")
        }
        override fun onLoadCompleted(time: AnalyticsListener.EventTime, info: LoadEventInfo, data: MediaLoadData) = load("completed", info, data)
        override fun onLoadCanceled(time: AnalyticsListener.EventTime, info: LoadEventInfo, data: MediaLoadData) = load("canceled", info, data)
        override fun onLoadError(time: AnalyticsListener.EventTime, info: LoadEventInfo, data: MediaLoadData, error: java.io.IOException, canceled: Boolean) =
            load("failed ${error.kind()} ${error.status() ?: ""}", info, data)
        override fun onVideoDecoderInitialized(time: AnalyticsListener.EventTime, name: String, at: Long, took: Long) {
            if (!over) say("video decoder open: $name in $took ms")
        }
    }

    private fun state(state: Int) = when (state) {
        Player.STATE_IDLE -> "IDLE"
        Player.STATE_BUFFERING -> "BUFFERING"
        Player.STATE_READY -> "READY"
        else -> "ENDED"
    }

    private fun tell(tracks: Tracks) = tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }.forEach { group ->
        for (i in 0 until group.length) group.getTrackFormat(i).let {
            say("video track ${it.sampleMimeType} ${it.codecs} ${it.width}x${it.height} fps=${it.frameRate} bitrate=${it.bitrate} selected=${group.isTrackSelected(i)}")
        }
    }
    /** What the decoder had taken when it was last found with no room to read on, or -1. */
    private var taken = -1
    private val room = object : Runnable {
        override fun run() {
            val video = player.videoDecoderCounters?.apply { ensureUpdated() }
            // With a decoder still to open, what is held may yet be taken.
            val now = if (backstage.full && video != null && video.decoderInitCount > 0) video.queuedInputBufferCount else -1
            if (now >= 0 && now == taken) return if (opened) finish() else end(Result.failure(TooFar()))
            taken = now
            main.postDelayed(this, FULL_MS)
        }
    }
    private val late = Runnable { if (opened) finish() else end(Result.failure(FileTrial.Stuck())) }

    init {
        // A picture too large is not even begun: its decoder could take the film's.
        (player.trackSelector as? DefaultTrackSelector)?.let {
            it.setParameters(it.buildUponParameters().setMaxVideoSize(SecondPicture.WIDTH, SecondPicture.HEIGHT)
                .setExceedVideoConstraintsIfNecessary(false))
        }
        // Any other shape would round one side of so small a view to nothing.
        view.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FILL
        player.addAnalyticsListener(watch)
        player.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                if (over || tracks.groups.isEmpty()) return
                tell(tracks)
                // Whether the file has a picture this device shows at all is the other trial's to say.
                if (SecondPicture.tooLarge(tracks) || noPicture(tracks) != null) return end(Result.failure(NoRoom()))
                playback.selectBeside(player, tracks, audioHint)
            }
            override fun onRenderedFirstFrame() {
                pictured = true
                if (!over) say("first frame rendered: ${now()}")
                look()
            }
            override fun onPlaybackStateChanged(state: Int) {
                if (!over) say("state ${state(state)}: ${now()}")
                look()
            }
            override fun onPlayerError(error: PlaybackException) {
                if (error.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
                    error.errorCode == PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED) SecondPicture.refuse()
                end(Result.failure(if (error.errorCode in OF_THE_DEVICE) NoRoom(error) else error))
            }
        })
        val place = film()
        aim = place?.let(::ahead) ?: 0
        aims = 1
        playback.openBeside(player, url, subtitles, aim)
        player.setPlaybackSpeed(playback.speed)
        player.prepare()
        say("begins, film moving=${place?.moving} lead=${aim - (place?.at ?: 0)} limit=$limitMs silent=$silentMs")
        main.postDelayed(second, 1_000)
        if (silentMs < limitMs) main.postDelayed(silent, silentMs)
        main.postDelayed(late, limitMs)
        main.postDelayed(room, FULL_MS)
    }

    /** The time a picture is given to come, by what the last one took. */
    private fun lead() = (tookMs * 5 / 4 + SPARE_MS).coerceAtMost(MOST_LEAD_MS)

    /** Where [place] is once a picture had that time. */
    private fun ahead(place: FilmPlace) = if (!place.moving) place.at else place.at + (lead() * place.speed).toLong()

    private fun look() {
        if (over || waiting || player.playbackState != Player.STATE_READY) return
        // As in the other trial: a file with no index would start over from its beginning.
        if (!player.isCurrentMediaItemSeekable || player.duration <= 0) return end(Result.failure(FileTrial.CannotResume()))
        if (!pictured && player.currentTracks.isTypeSelected(C.TRACK_TYPE_VIDEO)) return
        // The place it was sent to is past the end.
        if (player.currentPosition < aim - NEAR_MS) return end(Result.failure(NoRoom()))
        tookMs = SystemClock.elapsedRealtime() - sentAt
        if (aims == 1) usualMs = tookMs
        say("READY with its picture, $tookMs ms since sent: ${now()}")
        opened = true
        waiting = true
        backstage.ready = true
        join()
    }

    private fun send(place: Long) {
        main.removeCallbacks(follow)
        waiting = false
        pictured = false
        backstage.ready = false
        aims++
        sentAt = SystemClock.elapsedRealtime()
        say("send $aims, ${place - aim} from the last aim, film-aim=${film()?.let { it.at - place }}")
        aim = place
        player.seekTo(place)
    }

    /** Its picture is there: is the film? */
    private fun join() {
        if (over || !waiting) return
        val place = film() ?: return finish()
        if (!place.moving) return if (abs(aim - place.at) <= STILL_MS) finish() else send(place.at)
        val left = ((aim - place.at) / place.speed).toLong()
        when {
            // The film jumped back, or was faster than the picture.
            left > MOST_LEAD_MS + SPARE_MS || left < -PAST_MS && aims < AIMS + (if (nearer) 1 else 0) -> send(ahead(place))
            // The first aim went by the last file, which was slower (#4808). A nearer place may be before all that is held,
            // and is then read from the host again: only with time for that twice is it never later than waiting here.
            !nearer && left > 2 * lead() -> {
                nearer = true
                send(ahead(place))
            }
            left > START_MS -> main.postDelayed(follow, minOf(left - START_MS, LOOK_MS))
            else -> finish()
        }
    }

    override fun hurry(): Boolean {
        if (opened) finish()
        return opened
    }

    private fun finish() {
        if (over) return
        // Sent to another place, it shows nothing yet: the player after it begins where the film is.
        val shown = if (waiting) Shown(view, player, backstage) else null
        end(Result.success(FileTrial.Ready(player.currentTracks, if (waiting) player.currentPosition else null, shown)))
    }

    private fun end(result: Result<FileTrial.Ready>) {
        if (over) return
        over = true
        player.removeAnalyticsListener(watch)
        say("ends ${result.fold({ "ready, shown=${it.player != null}" }, { ended(it) })}: ${now()}")
        main.removeCallbacks(second)
        main.removeCallbacks(silent)
        main.removeCallbacks(late)
        main.removeCallbacks(room)
        main.removeCallbacks(follow)
        // Not from inside its own callback.
        main.post {
            if (cancelled) return@post
            if (result.getOrNull()?.player == null) release()
            done(result)
        }
    }

    /** The kind and Media3's code alone: a message may carry an address. */
    private fun ended(error: Throwable) = error.kind() +
        ((error as? PlaybackException ?: error.cause as? PlaybackException)?.let { " ${it.errorCodeName}" } ?: "")

    private fun release() {
        view.player = null
        player.release()
        (view.parent as? ViewGroup)?.removeView(view)
    }

    /** Once [done] was told, the player is not this one's any more. */
    override fun cancel() {
        if (cancelled) return
        if (!over) say("cancelled: ${now()}")
        cancelled = true
        over = true
        main.removeCallbacks(second)
        main.removeCallbacks(silent)
        main.removeCallbacks(late)
        main.removeCallbacks(room)
        main.removeCallbacks(follow)
        release()
    }

    companion object {
        /** The sides of its view in the player: some decoders give nothing with no surface. */
        const val SIDE = 2
        private var count = 0
        /** What the last file took to show its picture, on this device and connection. */
        private var usualMs = 3_000L
        private const val SPARE_MS = 300L
        private const val MOST_LEAD_MS = 10_000L
        private const val AIMS = 3
        /** The sound takes this long to start, and the film goes on meanwhile. */
        private const val START_MS = 80L
        /** The film goes back this much at most, unless it outran each of the [AIMS]. */
        private const val PAST_MS = 400L
        private const val NEAR_MS = 500L
        /** A paused film is where it is, but for the rounding. */
        private const val STILL_MS = 50L
        private const val LOOK_MS = 50L
        /** With no room, a decoder that takes nothing for this long has nothing to take. */
        private const val FULL_MS = 1_000L
        /** Media3's codes of a decoder and of a sound that did not open, and not of the file's reading. */
        private val OF_THE_DEVICE = 4000..5999
    }
}
