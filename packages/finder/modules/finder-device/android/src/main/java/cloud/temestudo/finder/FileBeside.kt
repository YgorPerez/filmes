package cloud.temestudo.finder

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.nio.ByteBuffer
import kotlin.math.abs

/** What a player that gets ready beside the film would tell the title's [TitlePlayback], which is the film's until this is [live]. */
internal class Backstage(context: Context, private val slow: SlowTrial? = null, val uhd: SecondPicture.Uhd? = null) {
    /** Half of what the film may hold, so the two stay within half of the app's memory. */
    private val most = maxOf(HELD_BYTES, memoryAhead(context) / 2)
    /** What of its player belongs to the file. */
    var file: PlayerFile? = null
    /** Whether there is room to keep what its decoder took already, for one that has to begin again (#5004). */
    val keeps get() = file!!.control.allocator.totalBytesAllocated < most
    /**
     * Its picture came. Until then it may have to read far: what comes before the first whole picture is of no use, but
     * Media3 keeps those bytes until a picture it can use (#4808). Stopping at [HELD_BYTES] would be for good.
     */
    @Volatile var ready = false
    /** It holds all it may, and its picture did not come: it reads no more until the decoder takes some. */
    val full get() = stopped && !ready
    @Volatile private var stopped = false
    /** Of what it holds, what is before its place: its decoder took it already. */
    @Volatile var before = 0
    val room get() = if (ready) minOf(HELD_BYTES + before, most) else most

    /** Whether it reads on, with [heldUs] ahead of its place and [bytes] in memory. */
    fun reads(heldUs: Long, bytes: Int): Boolean {
        val fits = bytes < room
        val most = if (live || slow == null) HELD_US else slow.mostMs * 1000L
        stopped = !fits && heldUs < most
        if (slow?.waits == true && (heldUs >= SlowTrial.LEAST_US || bytes >= HELD_BYTES)) return false
        return fits && heldUs < most
    }

    @Volatile var live = false
        private set
    private val waiting = mutableListOf<() -> Unit>()

    /** Tells it now, or once this is live. */
    fun tell(what: () -> Unit) {
        synchronized(this) { if (!live) return Unit.also { waiting += what } }
        what()
    }

    /**
     * What was read around the film's place stays for the jump there. Only its player's thread ends it, once that jump
     * was made: sooner, the sound before the place it waits at would go, and all of the file be read again (#5403).
     */
    @Volatile var holds = true
        private set

    /** The film's player is gone, and the title is [player]'s, already sent to its place. On the main thread. */
    fun enter(player: ExoPlayer) {
        Handler(player.playbackLooper).post { holds = false }
        val told = synchronized(this) {
            live = true
            waiting.toList().also { waiting.clear() }
        }
        told.forEach { it() }
    }

    companion object {
        /** Held of the file meanwhile: the film in play holds most of the memory. */
        private const val HELD_US = TRIAL_BUFFER_MS * 1000L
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
    /** How often a decoder it had promised did not open, since the app did. The system may only have needed it for a while. */
    @Volatile private var refusals = 0
    @Volatile private var refusedUntil = 0L
    private val refused get() = SystemClock.elapsedRealtime() < refusedUntil

    fun refuse() {
        refusals++
        refusedUntil = SystemClock.elapsedRealtime() + nextTurn(refusals)
    }

    /** Whether this device has a second decoder at all, whatever is free now. */
    fun has(context: Context) = !context.getSystemService(ActivityManager::class.java).isLowRamDevice &&
        MediaCodecUtil.getDecoderInfos(MimeTypes.VIDEO_H264, false, false).any { it.hardwareAccelerated && it.maxSupportedInstances >= 2 }

    /** It cannot be had now. */
    fun taken(context: Context) = refused || shortOfMemory(context)

    fun small(format: Format) = format.width <= WIDTH && format.height <= HEIGHT

    fun shortOfMemory(context: Context) = context.getSystemService(ActivityManager::class.java).let { memory ->
        memory.isLowRamDevice || ActivityManager.MemoryInfo().also(memory::getMemoryInfo).lowMemory
    }

    /** The size of [film] is known, unlike what a file says of itself before it opens. */
    fun fits(context: Context, film: Format?): Boolean {
        if (film == null || film.height <= 0 || !small(film)) return false
        return !taken(context) && has(context)
    }

    /** A published performance point must cover even the larger frame at the sum of both rates.
     * Reserve 32 four-byte surfaces per stream above the system's low-memory threshold. */
    fun pair(a: Format, b: Format, instances: Int, free: Long, covers: (Int, Int, Int) -> Boolean): Boolean {
        if (instances < 2 || a.sampleMimeType == null || a.sampleMimeType != b.sampleMimeType) return false
        if (listOf(a, b).any { it.width !in 1..3840 || it.height !in 1..2160 || it.frameRate !in 1f..120f ||
                it.drmInitData != null }) return false
        if (free < 128L * (a.width * a.height + b.width * b.height)) return false
        return covers(maxOf(a.width, b.width), maxOf(a.height, b.height), kotlin.math.ceil(a.frameRate + b.frameRate).toInt())
    }

    /** Check the foreground chip before Media3 is allowed to allocate the second instance. */
    class Uhd(private val context: Context, private val film: Format, private val decoder: String) {
        /** The chip never shows the two, however much memory is free. */
        @Volatile var unable = false
            private set

        fun allows(info: androidx.media3.exoplayer.mediacodec.MediaCodecInfo, other: Format): Boolean {
            if (refused || android.os.Build.VERSION.SDK_INT < 29 || info.name != decoder || !info.hardwareAccelerated ||
                info.mimeType != film.sampleMimeType || !info.isFormatSupported(film) || !info.isFormatSupported(other)) return false
            val memory = context.getSystemService(ActivityManager::class.java)
            val state = ActivityManager.MemoryInfo().also(memory::getMemoryInfo)
            if (memory.isLowRamDevice || state.lowMemory) return false
            val points = info.capabilities?.videoCapabilities?.supportedPerformancePoints.orEmpty()
            fun fits(free: Long) = pair(film, other, info.maxSupportedInstances, free) { width, height, rate ->
                val load = android.media.MediaCodecInfo.VideoCapabilities.PerformancePoint(width, height, rate)
                points.any { it.covers(load) }
            }
            unable = !fits(Long.MAX_VALUE)
            return !unable && fits(state.availMem - state.threshold)
        }
    }

    fun uhd(context: Context, film: Format, decoder: String?, output: Int): Uhd? =
        if (decoder == null || !hasUhd(context, decoder, output) || taken(context)) null else Uhd(context, film, decoder)

    /** As [has], for a picture in 4K. */
    fun hasUhd(context: Context, decoder: String?, output: Int) = decoder != null && output >= 2160 &&
        android.os.Build.VERSION.SDK_INT >= 29 && !context.getSystemService(ActivityManager::class.java).isLowRamDevice &&
        listOf(android.os.Build.MANUFACTURER, android.os.Build.BRAND, android.os.Build.MODEL).none { it.contains("TCL", true) }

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
    subtitles: List<ExternalSubtitle>, private val said: SaidAudio?,
    /** None once the film is gone: nothing is waited for then. */
    private val film: () -> FilmPlace?,
    /** How long it has to open. */
    limitMs: Long,
    /** How long until its first picture, when that is less: then it is [Silent]. */
    silentMs: Long = limitMs,
    /** The film's file is slow: this one takes over only if it keeps up (#4999). */
    private val slow: SlowTrial? = null,
    private val uhd: SecondPicture.Uhd? = null,
    private val done: (Result<FileTrial.Ready>) -> Unit,
) : Trial {
    /** The device has no room for a second picture, or not for this one. What the file already [held] outlives its decoder. */
    class NoRoom(cause: Throwable? = null, val held: Kept? = null) : Exception(cause)

    /**
     * What a file holds once its decoder failed (#5004): its [player] stays, with no decoder, for the file to go on in it
     * as soon as the film's is gone. [close] lets go of it all.
     */
    class Kept(val view: PlayerView, val player: ExoPlayer, val backstage: Backstage, val source: KeptSource, val tracks: Tracks) {
        fun close() = letGo(view, player, source)
    }

    /** It showed no picture in the time it had for one, and another file is left to try. */
    class Silent : FileTrial.Stuck()

    /** All it may hold came before the first picture it can begin from: more time would not help. */
    class TooFar : Exception()

    /**
     * The title is this [player]'s once its [backstage] is live. With [memory], it goes on with what is held there and has
     * no picture yet: the film's own player with no [backstage] (#5003), or the one whose decoder failed (#5004).
     */
    class Shown(val view: PlayerView, val player: ExoPlayer, val backstage: Backstage? = null, val memory: FileInMemory? = null) {
        var proof: (() -> String)? = null
    }

    private var comparison: RaceCancel? = null
    private var preview: Shown? = null

    private val main = Handler(Looper.getMainLooper())
    private val backstage = Backstage(view.context, slow, uhd)
    private val player = view.createTitlePlayer(playback, url, video, switching = false, backstage = backstage)
    // As the title's own, it is tried again as Media3 does.
    private val source = KeptSource(backstage.file!!.setLoadErrorHandlingPolicy(OnceIfRefused { !backstage.live })
        .createMediaSource(playback.itemOf(url, subtitles)), backstage)
    private var tracks = Tracks.EMPTY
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
    var opened = false
        private set
    private val listener: Player.Listener
    private val follow = Runnable { join() }
    // Some hosts take most of that to begin (#5304): one that arrives well since has the rest of its time.
    private val silent = Runnable { if (!opened && !pictured && slow?.waitsForPicture != true) end(Result.failure(Silent())) }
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
            val size = if (uhd == null) SecondPicture.WIDTH to SecondPicture.HEIGHT else 3840 to 2160
            it.setParameters(it.buildUponParameters().setMaxVideoSize(size.first, size.second)
                .setExceedVideoConstraintsIfNecessary(false))
        }
        // Any other shape would round one side of so small a view to nothing.
        view.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FILL
        listener = object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                if (over || tracks.groups.isEmpty()) return
                if (waiting && tracks != this@FileBeside.tracks) {
                    comparison?.cancel()
                    preview?.proof = null
                }
                this@FileBeside.tracks = tracks
                if (slow?.isOther(player.duration) == true) return end(Result.failure(SlowTrial.WrongLength()))
                // Whether the file has a picture this device shows at all is the other trial's to say.
                if ((uhd == null && SecondPicture.tooLarge(tracks)) || noPicture(tracks) != null) return end(Result.failure(NoRoom()))
                playback.selectBeside(player, tracks, said)
            }
            override fun onRenderedFirstFrame() {
                pictured = true
                look()
            }
            override fun onPlaybackStateChanged(state: Int) = look()
            override fun onPlayerError(error: PlaybackException) {
                if (error.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
                    error.errorCode == PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED) SecondPicture.refuse()
                if (isOfTheDevice(error)) keep(error) else end(Result.failure(error))
            }
        }
        player.addListener(listener)
        val place = film()
        aim = place?.let(::ahead) ?: 0
        aims = 1
        player.setMediaSource(source, aim)
        player.playWhenReady = false
        player.setPlaybackSpeed(playback.speed)
        player.prepare()
        // After the player's own.
        Handler(player.playbackLooper).post { source.stay() }
        if (silentMs < limitMs) main.postDelayed(silent, silentMs)
        main.postDelayed(late, limitMs)
        main.postDelayed(room, FULL_MS)
        slow?.start(player, film) { end(Result.failure(SlowTrial.TooSlow())) }
    }

    /** The decoder and the pace check run together. A seek starts both again (#5569). */
    private fun lead() = (maxOf(tookMs * 5 / 4, slow?.readingMs ?: 0L) + SPARE_MS).coerceAtMost(MOST_LEAD_MS)

    /** Where [place] is once a picture had that time. */
    private fun ahead(place: FilmPlace) = if (!place.moving) place.at else place.at + (lead() * place.speed).toLong()

    private fun look() {
        if (over || waiting || player.playbackState != Player.STATE_READY) return
        // As in the other trial: a file with no index would start over from its beginning.
        if (!player.isCurrentMediaItemSeekable || player.duration <= 0) return end(Result.failure(FileTrial.CannotResume()))
        if (slow?.isOther(player.duration) == true) return end(Result.failure(SlowTrial.WrongLength()))
        if (!pictured && player.currentTracks.isTypeSelected(C.TRACK_TYPE_VIDEO)) return
        // The place it was sent to is past the end.
        if (player.currentPosition < aim - NEAR_MS) return end(Result.failure(NoRoom()))
        tookMs = SystemClock.elapsedRealtime() - sentAt
        if (aims == 1) usualMs = tookMs
        opened = true
        waiting = true
        val held = source.share(aim, player.bufferedPosition)
        backstage.before = (backstage.file!!.control.allocator.totalBytesAllocated * held).toInt()
        backstage.ready = true
        if (pictured) slow?.compare?.let { check ->
            val shown = Shown(view, player, backstage)
            preview = shown
            comparison = RaceCancel().also { check(shown, it) }
        }
        join()
    }

    private fun send(place: Long) {
        main.removeCallbacks(follow)
        comparison?.cancel()
        preview = null
        waiting = false
        pictured = false
        backstage.ready = false
        aims++
        sentAt = SystemClock.elapsedRealtime()
        aim = place
        slow?.sent()
        player.seekTo(place)
    }

    /** Its picture is there: is the film? */
    private fun join() {
        if (over || !waiting) return
        val place = film() ?: return finish()
        if (slow?.mayEnter(place) == false) {
            main.postDelayed(follow, LOOK_MS)
            return
        }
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
            preview != null && left > 0 -> main.postDelayed(follow, minOf(left, LOOK_MS))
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
        if (slow?.mayEnter(film()) == false) return end(Result.failure(SlowTrial.TooSlow()))
        // Sent to another place, it shows nothing yet: the player after it begins where the film is.
        val shown = if (waiting) preview ?: Shown(view, player, backstage) else null
        end(Result.success(FileTrial.Ready(player.currentTracks, if (waiting) player.currentPosition else null, shown)))
    }

    /** Its decoder failed, and not the file: what it holds stays, when the player had begun with it. */
    private fun keep(error: PlaybackException) {
        if (over) return
        if (tracks.groups.isEmpty()) return end(Result.failure(NoRoom(error)))
        val held = Kept(view, player, backstage, source, tracks)
        Handler(player.playbackLooper).post {
            val holds = source.holds
            main.post { end(Result.failure(NoRoom(error, held.takeIf { holds }))) }
        }
    }

    private fun end(result: Result<FileTrial.Ready>) {
        if (over) return
        over = true
        player.removeListener(listener)
        main.removeCallbacks(silent)
        main.removeCallbacks(late)
        main.removeCallbacks(room)
        main.removeCallbacks(follow)
        comparison?.cancel()
        slow?.stop()
        // Not from inside its own callback.
        main.post {
            if (cancelled) return@post
            if (result.getOrNull()?.player != null) Handler(player.playbackLooper).post { source.leave() }
            else if ((result.exceptionOrNull() as? NoRoom)?.held == null) release()
            done(result)
        }
    }

    private fun release() = letGo(view, player, source)

    /** Once [done] was told, the player is not this one's any more. */
    override fun cancel() {
        if (cancelled) return
        cancelled = true
        over = true
        player.removeListener(listener)
        main.removeCallbacks(silent)
        main.removeCallbacks(late)
        main.removeCallbacks(room)
        main.removeCallbacks(follow)
        comparison?.cancel()
        slow?.stop()
        release()
    }

    companion object {
        /** The sides of its view in the player: some decoders give nothing with no surface. */
        const val SIDE = 2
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

        /** The [source] first, or it would keep open what the [player] leaves. */
        private fun letGo(view: PlayerView, player: ExoPlayer, source: KeptSource) {
            Handler(player.playbackLooper).post { source.leave() }
            view.player = null
            player.release()
            (view.parent as? ViewGroup)?.removeView(view)
        }

        /** The error is of a decoder or of the sound's way out, and not of the file. */
        fun isOfTheDevice(error: PlaybackException) = error.errorCode in OF_THE_DEVICE
    }
}
