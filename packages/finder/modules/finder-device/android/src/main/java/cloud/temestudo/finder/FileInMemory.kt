package cloud.temestudo.finder

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.LoadingInfo
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.source.WrappingMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.trackselection.TrackSelector
import androidx.media3.exoplayer.upstream.Allocation
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.ui.PlayerView
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger

/**
 * A file whose next seconds wait in memory while the film plays (#5003), for a change with one decoder: to or from 4K, or
 * on a device with no room for a [FileBeside]. The film's own player goes on with it, so only the decoder changes, and the
 * old picture stays until the new one comes.
 *
 * It is opened once. What it holds begins at a whole picture, and the player may take it at any place from there on: a
 * little past that picture, it decodes up to its place first, which the TV does many times faster than the film plays.
 *
 * One [kept] from a [FileBeside] whose decoder failed is not opened again (#5004): it waits in that player, which goes on
 * with it once the film's decoder is gone, or takes over at the film's last point when it is the film that is gone.
 */
internal class FileInMemory(
    private val playback: TitlePlayback, private val view: PlayerView, private val player: ExoPlayer, private val url: String,
    video: DataSource.Factory?, subtitles: List<ExternalSubtitle>, private val audioHint: String?,
    /** None once the film is gone. */
    private val film: () -> FilmPlace?,
    /** How long it has to hold enough. */
    limitMs: Long,
    /** The film's file is slow: this one takes over only if it keeps up (#4999). */
    private val slow: SlowTrial? = null,
    val kept: FileBeside.Kept? = null,
    private val done: (Result<FileTrial.Ready>) -> Unit,
) : Trial {
    /** What is held, for the main thread to look at. */
    private class Held(val from: Long, val to: Long, val full: Boolean)

    private val main = Handler(Looper.getMainLooper())
    /** The film's playback thread: the file's reading is only touched there. */
    private val loader = Handler(player.playbackLooper)
    private val file = checkNotNull(if (kept != null) kept.backstage.file else playback.file)
    /** The two files stay within half of the app's memory. */
    private val most = maxOf(LEAST_BYTES, memoryAhead(view.context) / 2)
    private val share = Share(file.control.allocator)
    private val bytes get() = if (kept != null) file.control.allocator.totalBytesAllocated else share.bytes
    @Volatile private var taken = false
    private val ahead = if (kept != null) null else (video ?: runCatching { VideoCache.factory(view.context, url) }.onFailure { playback.unread(it) }.getOrNull())
        ?.let { filmAhead(it, url, playback) }
    private val styled = StyledFile()
    private val sources = titleSources(view.context, ahead, styled).setLoadErrorHandlingPolicy(OnceIfRefused { !taken })
    private val source = kept?.source ?: KeptSource(sources.createMediaSource(playback.itemOf(url, subtitles)))
    private val meter = playback.arrivals.over(DefaultBandwidthMeter.getSingletonInstance(view.context)) { taken }
    private val capabilities = Array<RendererCapabilities>(player.rendererCount) { player.getRenderer(it).capabilities }

    // On the playback thread.
    private var selector: DefaultTrackSelector? = null
    private var timeline: Timeline = Timeline.EMPTY
    private var period: KeptPeriod? = null
    private var gone = false
    /** Where what is held begins, a whole picture's place in microseconds, or -1 before the tracks were chosen. */
    private var from = -1L
    private var sentAt = 0L
    private var aims = 0
    private var measured = false
    /** Where the reading under way began. */
    private var began = 0L
    /** When its first bytes came, or 0. */
    private var flowsAt = 0L
    private var large = false
    private val caller = MediaSource.MediaSourceCaller { _, now ->
        timeline = now
        loader.post(::opened)
    }

    // On the main thread.
    @Volatile private var held: Held? = null
    private var tracks = kept?.tracks ?: Tracks.EMPTY
    private var over = false
    /** It held enough at least once: the file opens, wherever the film is. */
    private var ready = false
    private var still = -1L
    private var stillSince = 0L
    /** Its time is up, and it only waits for the film to get to it. */
    private var awaits = false
    /** The film went away with what was held for it. */
    var isLost = false
        private set
    /** It holds enough in a player of its own, which the film's end takes nothing from. */
    val opened get() = kept != null && ready
    private val late = Runnable { if (!gives() && !comes()) fail(FileTrial.Stuck()) }
    private val look = object : Runnable {
        override fun run() {
            if (over) return
            val place = place() ?: return lost()
            held?.let { if (it.to - it.from >= READY_US) ready = true }
            if (slow != null && !timed(slow) && film() != null) return fail(SlowTrial.TooSlow())
            val now = SystemClock.elapsedRealtime()
            if (place.moving || place.at != still) {
                still = if (place.moving) -1 else place.at
                stillSince = now
            }
            // A film that only stops for a moment goes on to where this one waits.
            val stands = !place.moving && (now - stillSince >= STILL_MS || film() == null)
            if (place.moving || stands) loader.post { follow(place) }
            main.postDelayed(this, LOOK_MS)
        }
    }

    init {
        if (kept == null) file.control.beside = { share.bytes }
        loader.post {
            sentAt = SystemClock.elapsedRealtime()
            source.given = { loader.post(::given) }
            if (kept == null) source.prepareSource(caller, meter.transferListener, PlayerId.UNSET) else goOn()
        }
        main.postDelayed(late, limitMs)
        main.post(look)
    }

    /** Where the film is, or where it broke, for a file that is not in its player. */
    private fun place() = film() ?: kept?.let { FilmPlace(playback.positionMs, moving = false) }

    /** What the player with the failed decoder held is there, and more is read after it. */
    private fun goOn() {
        val left = source.kept ?: return
        period = left
        left.more = { loader.post { if (!gone) read() } }
        from = left.from
        began = left.end()
        // What came before says nothing of how long a file takes.
        measured = true
        if (left.cut) send(from)
        read()
    }

    private fun timed(slow: SlowTrial): Boolean {
        held?.let { slow.look((it.to - it.from).coerceIn(0, MOST_US) / 1000, it.full || it.to == Long.MAX_VALUE) }
        return slow.keeps != false
    }

    private fun opened() {
        if (gone || period != null || timeline.isEmpty) return
        val id = MediaSource.MediaPeriodId(timeline.getUidOfPeriod(0))
        period = KeptPeriod(source.open(id, share)).also {
            it.more = { loader.post { if (!gone) read() } }
            source.kept = it
            it.open(::prepared)
        }
    }

    /** Its tracks are known. Which of them the title plays is the main thread's to say. */
    private fun prepared() {
        val groups = checkNotNull(period).trackGroups
        val read = Tracks((0 until groups.length).map { at ->
            val group = groups[at]
            Tracks.Group(group, false, IntArray(group.length) { track ->
                capabilities.maxOf { RendererCapabilities.getFormatSupport(it.supportsFormat(group.getFormat(track))) }
            }, BooleanArray(group.length))
        })
        val window = timeline.getWindow(0, Timeline.Window())
        main.post {
            if (over) return@post
            if (slow?.isOther(window.durationUs / 1000) == true) return@post fail(SlowTrial.WrongLength())
            // Whether the file has a picture this device shows at all is the other trial's to say.
            if (noPicture(read) != null) return@post fail(FileBeside.NoRoom())
            if (!window.isSeekable || window.durationUs <= 0) return@post fail(FileTrial.CannotResume())
            val place = film() ?: return@post lost()
            tracks = read
            large = Measure.deadlineProbe || read.groups.filter { it.type == C.TRACK_TYPE_VIDEO }.any { !SecondPicture.small(it.getTrackFormat(0)) }
            val choice = playback.choiceBeside(player, read, audioHint)
            loader.post { if (!gone) choose(choice, place) }
        }
    }

    private fun choose(choice: DefaultTrackSelector.Parameters, place: FilmPlace) {
        Measure.say("memory opened film=${place.at} large=$large")
        val period = checkNotNull(period)
        val chooser = DefaultTrackSelector(view.context).also {
            it.init(object : TrackSelector.InvalidationListener { override fun onTrackSelectionsInvalidated() = Unit }, meter)
            it.setParameters(choice)
            selector = it
        }
        try {
            val chosen = chooser.selectTracks(capabilities, period.trackGroups, MediaSource.MediaPeriodId(timeline.getUidOfPeriod(0)), timeline)
            from = begins(place)
            began = from
            sentAt = SystemClock.elapsedRealtime()
            period.hold(chosen.selections, from)
        } catch (error: ExoPlaybackException) {
            main.post { fail(error) }
        }
        read()
    }

    /** How long it should take to hold enough: by what came so far, or as the last file of its size. */
    private fun needs(): Long {
        if (Measure.deadlineProbe && large) return 10_000_000L
        val usual = (if (large) usualLargeMs else usualMs) * 1000
        // The film was faster than what came: a little more this time.
        return if (aims > 0 && came() > 0) maxOf(usual, took() * READY_US / came()) * 5 / 4 else usual
    }

    /** What the reading under way brought, and how long it took. */
    private fun came() = (checkNotNull(period).end() - began).coerceAtMost(MOST_US)
    private fun took() = (SystemClock.elapsedRealtime() - sentAt) * 1000

    /** Whether to begin further ahead holds enough sooner than to go on beside the film, of which [held] is left. */
    private fun gainsLittle(held: Long, speed: Float): Boolean {
        // The wait for its first bytes is no pace.
        val flowed = (SystemClock.elapsedRealtime() - flowsAt) * 1000
        if (flowsAt == 0L || flowed < PACE_US) return false
        val gain = came().toDouble() / flowed - speed
        return gain * took() * READY_US / came() < READY_US * speed - held
    }

    private fun whole(at: Long, by: SeekParameters) = checkNotNull(period).getAdjustedSeekPositionUs(at, by)

    /** How much of the film the decoder may take before its place: a large picture costs it four times as much. */
    private val mostBefore get() = if (large) LARGE_BEFORE_US else BEFORE_US

    /** The whole picture to read from, for a film at [place]: the one before it when that is near, or the next. */
    private fun begins(place: FilmPlace): Long {
        val at = place.at * 1000
        val before = whole(at, SeekParameters.PREVIOUS_SYNC).coerceAtMost(at)
        if (!place.moving) return before
        // A large one takes as long to read as to wait for, and does not fit from far behind.
        val lead = if (large || aims > 0) (needs() * place.speed).toLong().coerceAtMost(FAR_US) else 0
        val next = whole(at + lead, SeekParameters.NEXT_SYNC)
        val quick = (QUICK_US * place.speed).toLong()
        return when {
            // After the last one, the index gives the very place it was asked for.
            whole(next, SeekParameters.PREVIOUS_SYNC) != next || next - at - lead > FAR_US -> before
            !large && next - at > quick && at - before + quick <= mostBefore -> before
            else -> next
        }
    }

    private fun send(to: Long) {
        val period = checkNotNull(period)
        // What it holds of another place may already have it.
        val here = to > from && to < period.end() && !period.cut
        Measure.say("memory sent to=${to / 1000} here=$here aims=$aims film=${filmAt / 1000}")
        from = to
        slow?.sent()
        if (!here) {
            sentAt = SystemClock.elapsedRealtime()
            began = to
            flowsAt = 0
            measured = false
        }
        period.seekToUs(to)
        period.discardBuffer(to, true)
        read()
    }

    private fun KeptPeriod.end() = bufferedPositionUs.let { if (it == C.TIME_END_OF_SOURCE) Long.MAX_VALUE else it }

    private val full get() = bytes >= most

    private fun read() {
        val period = period ?: return
        if (from < 0) return
        val held = period.end() - maxOf(from, filmAt)
        if (full || held >= HELD_US || slow?.waits == true && held >= SlowTrial.LEAST_US) return
        period.continueLoading(LoadingInfo.Builder().setPlaybackPositionUs(from).build())
    }

    /** Where the film was last. */
    private var filmAt = 0L

    /** The film is at [place]: is what is held enough to go on from there? */
    private fun follow(place: FilmPlace) {
        if (gone) return
        try {
            source.maybeThrowSourceInfoRefreshError()
            period?.maybeThrow()
        } catch (error: IOException) {
            return Unit.also { main.post { fail(playbackError(error)) } }
        }
        val period = period ?: return
        if (from < 0) return
        val at = place.at * 1000
        filmAt = at
        read()
        val end = period.end()
        held = Held(from, end, full)
        if (flowsAt == 0L && end > began) flowsAt = SystemClock.elapsedRealtime()
        if (!measured && end - began >= READY_US) {
            measured = true
            Measure.say("memory holds=${(end - from) / 1000} in=${SystemClock.elapsedRealtime() - sentAt} from=${from / 1000} bytes=${bytes shr 20} pool=${file.control.allocator.totalBytesAllocated shr 20} ${Measure.memory()}")
            val took = SystemClock.elapsedRealtime() - sentAt
            if (large) usualLargeMs = took else usualMs = took
            Log.i(TAG, "4 s held in $took ms, ${share.bytes shr 20} MB")
        }
        // The film jumped back, or stays before this place.
        if (at < from) return if (!place.moving || from - at > 2 * FAR_US) again(place) else Unit
        val last = whole(at, SeekParameters.PREVIOUS_SYNC).coerceIn(from, at)
        val enough = enough(end - at, place.speed, full)
        when {
            enough && (!place.moving || !waits(last, place)) -> main.post(::join)
            enough -> Unit
            !full && gainsLittle(end - at, place.speed) -> again(place)
            last > from && last < end -> send(last)
            // It holds all it may, or the film is too far past the picture it begins from and what it reads does not get there.
            full || at - from > mostBefore && end - at < (if (large) READY_US / 2 else 0L) -> again(place)
        }
    }

    /** Whether the film should first get to a whole picture that is near, for the decoder has much to take before its place. */
    private fun waits(last: Long, place: FilmPlace): Boolean {
        val before = filmAt - last
        val next = whole(filmAt, SeekParameters.NEXT_SYNC) - filmAt
        return before > SHORT_US && next > 0 && (if (before > mostBefore) FAR_US else NEAR_US) * place.speed > next
    }

    private fun enough(held: Long, speed: Float, full: Boolean) = held >= READY_US * speed || full && held >= LEAST_US

    private fun again(place: FilmPlace) {
        aims++
        val to = begins(place)
        when {
            // From the same picture it would hold the same.
            aims > AIMS || full && to == from -> main.post { fail(FileBeside.NoRoom()) }
            to == from -> aims--
            else -> send(to)
        }
    }

    /** The film may have gone on since it was looked at. */
    private fun join() {
        if (over) return
        val held = held ?: return
        val place = place() ?: return lost()
        val at = place.at * 1000
        if (at < held.from || !enough(held.to - at + LOOK_MS * 2000, place.speed, held.full)) return
        if (keepsUp) finish(this)
    }

    /** With no film left, any that opens will do. */
    private val keepsUp get() = slow?.mayEnter(film()) != false

    /** [memory] goes on in the film's player, or with none the file opens again where the film is. */
    private fun finish(memory: FileInMemory?) {
        if (over) return
        if (!keepsUp) return fail(SlowTrial.TooSlow())
        over = true
        stop()
        if (memory == null) release()
        done(Result.success(FileTrial.Ready(tracks, null, memory?.let { FileBeside.Shown(view, player, kept?.backstage, it) })))
    }

    private fun fail(error: Throwable) {
        if (over) return
        Measure.say("memory FAILED ${error.javaClass.simpleName}")
        over = true
        stop()
        release()
        main.post { if (!cancelled) done(Result.failure(error)) }
    }

    /** The film's player goes, and what is held with it: the file gets ready in one of its own. */
    fun lost() {
        if (kept != null || over) return
        isLost = true
        fail(FileBeside.NoRoom())
    }

    private fun stop() {
        main.removeCallbacks(late)
        main.removeCallbacks(look)
    }

    private fun release() {
        if (kept == null) file.control.beside = null
        loader.post {
            if (gone) return@post
            gone = true
            if (kept == null) {
                source.drop()
                source.releaseSource(caller)
                selector?.release()
            }
        }
        kept?.close()
    }

    override fun hurry(): Boolean {
        Measure.say("HURRY ready=$ready from=${(held?.from ?: -1) / 1000} to=${(held?.to ?: -1) / 1000} film=${filmAt / 1000}")
        return !over && (awaits || gives() || comes())
    }

    /** It takes over where the film is, if it can. One in play is never closed to open this file again. */
    private fun gives(): Boolean {
        val held = held
        val at = (place() ?: return false).at * 1000
        val here = held != null && at >= held.from && enough(held.to - at, 1f, held.full)
        if (!here && (!ready || film() != null)) return false
        finish(this.takeIf { here })
        return true
    }

    /** It is ready, and the film is on its way there: it has the time that takes, once. A film that pauses or jumps meanwhile may be
     * joined where it went, and one that is not by then goes on without this file. */
    private fun comes(): Boolean {
        val place = film() ?: return false
        val left = (held?.from ?: return false) / 1000 - place.at
        if (awaits || !ready || !place.moving || left !in 1..FAR_US / 1000) return false
        awaits = true
        main.removeCallbacks(late)
        main.postDelayed(late, (left / place.speed).toLong() + LOOK_MS)
        return true
    }

    private var cancelled = false

    override fun cancel() {
        if (cancelled) return
        cancelled = true
        if (taken) return
        // One given and not taken still holds its seconds.
        over = true
        stop()
        release()
    }

    /** The player goes on with this file, from where the title is. On the main thread. */
    fun take(waiting: Boolean) {
        taken = true
        Measure.say("memory swap at=${playback.positionMs} begins=${(held?.from ?: 0) / 1000} holds=${(held?.to ?: 0) / 1000 - playback.positionMs} kept=${kept != null} bytes=${bytes shr 20} pool=${file.control.allocator.totalBytesAllocated shr 20} ${Measure.memory()}")
        if (kept == null) {
            view.setKeepContentOnPlayerReset(true)
            playback.turnTo(player, playback.choiceBeside(player, tracks, audioHint))
            file.turnTo(sources, ahead, styled)
            playback.ahead = ahead
        }
        if (waiting) player.playWhenReady = false
        player.setMediaSource(source, playback.positionMs)
        if (!waiting) player.playWhenReady = playback.playWhenReady
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
    }

    /** The player has what was held, and the source is its own from here on. */
    private fun given() {
        if (gone) return
        gone = true
        if (kept != null) source.leave() else source.releaseSource(caller)
        selector?.release()
    }

    private companion object {
        const val TAG = "FinderChange"
        const val LEAST_BYTES = 16 * 1024 * 1024
        /** What it holds ahead of the film before it takes over, and at most. */
        const val READY_US = SWITCH_BUFFER_MS * 1000L
        const val HELD_US = 8_000_000L
        const val MOST_US = 60_000_000L
        /** With no room for more, this is enough: Media3 starts with no less. */
        const val LEAST_US = 2_500_000L
        /** What a picture up to 1080p usually takes to hold enough. */
        const val QUICK_US = 2_500_000L
        /** The film goes on this long for a whole picture. */
        const val FAR_US = 12_000_000L
        /** Decoded before its place at most, up to 1080p and above it. */
        const val BEFORE_US = 3_000_000L
        const val LARGE_BEFORE_US = 2_500_000L
        /** Less than this before its place costs next to nothing. For more, a whole picture this near is waited for. */
        const val SHORT_US = 1_000_000L
        /** Read for less than this, its pace says nothing yet. */
        const val PACE_US = 2_000_000L
        const val NEAR_US = 2_000_000L
        const val LOOK_MS = 50L
        const val STILL_MS = 400L
        const val AIMS = 4
        /** What the last file took to hold enough, on this device and connection, up to 1080p and above it. */
        @Volatile var usualMs = 2_500L
        @Volatile var usualLargeMs = 4_000L
    }
}

/** Media3's own code for what stopped the reading, as its player gives it. */
private fun playbackError(error: IOException): PlaybackException = ExoPlaybackException.createForSource(error, when (error) {
    is DataSourceException -> error.reason
    is ParserException -> if (error.contentIsMalformed) PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED
        else PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED
    else -> PlaybackException.ERROR_CODE_IO_UNSPECIFIED
})

/** The film's own memory, counting what the new file took of it. */
private class Share(private val all: Allocator) : Allocator by all {
    private val taken = AtomicInteger()
    val bytes get() = taken.get() * all.individualAllocationLength
    override fun allocate(): Allocation = all.allocate().also { taken.incrementAndGet() }
    override fun release(allocation: Allocation) {
        taken.decrementAndGet()
        all.release(allocation)
    }
    override fun release(node: Allocator.AllocationNode) {
        taken.addAndGet(-generateSequence(node) { it.next() }.count())
        all.release(node)
    }
}

/**
 * Gives the player that prepares it the period that was opened before. With a [backstage], the player opens it, and until
 * that is live what it holds outlives the player's use of it (#5004). On the playback thread.
 */
internal class KeptSource(source: MediaSource, private val backstage: Backstage? = null) : WrappingMediaSource(source) {
    var kept: KeptPeriod? = null
    private var stays = false
    private val caller = MediaSource.MediaSourceCaller { _, _ -> }
    @Volatile private var opened: KeptPeriod? = null

    /** How much of what is held, up to [end], comes before [at], both in ms. */
    fun share(at: Long, end: Long): Double {
        val from = (opened?.from ?: return .0) / 1000
        return if (from < 0 || end <= from) .0 else ((at - from).toDouble() / (end - from)).coerceIn(.0, 1.0)
    }
    /** A player took it. */
    var given: () -> Unit = {}

    fun open(id: MediaSource.MediaPeriodId, allocator: Allocator): MediaPeriod = super.createPeriod(id, allocator, 0)

    /** It stays open without a player, until it is to [leave]. */
    fun stay() {
        stays = true
        prepareSource(caller, null, PlayerId.UNSET)
    }

    fun leave() {
        if (!stays) return
        stays = false
        drop()
        releaseSource(caller)
    }

    /** No player has it, and there is something to go on from. */
    val holds get() = kept != null

    override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startPositionUs: Long): MediaPeriod =
        kept?.also {
            kept = null
            given()
        } ?: super.createPeriod(id, allocator, startPositionUs).let { if (backstage == null) it else KeptPeriod(it, backstage).also { period -> opened = period } }

    override fun releasePeriod(mediaPeriod: MediaPeriod) {
        if (stays && mediaPeriod is KeptPeriod && mediaPeriod.isLeft()) kept = mediaPeriod
        else super.releasePeriod((mediaPeriod as? KeptPeriod)?.real ?: mediaPeriod)
    }

    /** Nobody took it. */
    fun drop() {
        kept?.let { super.releasePeriod(it.real) }
        kept = null
    }

    override fun releaseSourceInternal() {
        drop()
        super.releaseSourceInternal()
    }
}

/**
 * A file's period that holds what was read of it while no player has it: open before there is one, or left by a player
 * whose decoder failed as it waited in the [backstage]. The next player takes what it holds.
 */
internal class KeptPeriod(val real: MediaPeriod, private val backstage: Backstage? = null) : MediaPeriod by real {
    private var player: MediaPeriod.Callback? = null
    private var opened: () -> Unit = {}
    /** More of it can be read, and no player is there to say so to. */
    var more: () -> Unit = {}
    private var selections: Array<ExoTrackSelection?>? = null
    private var streams = emptyArray<SampleStream?>()
    /** Where what is held begins, a whole picture's place, or -1 before its tracks were chosen. */
    @Volatile var from = -1L
        private set
    /** What comes right after [from] is gone. */
    var cut = false
        private set
    private var prepared = false
    /** No player has it. */
    private var waits = false
    /** A decoder took some of what is held. */
    private var taken = false
    private val behind get() = backstage?.live == false

    private fun begin(at: Long) = real.prepare(object : MediaPeriod.Callback {
        override fun onPrepared(period: MediaPeriod) {
            prepared = true
            player?.onPrepared(this@KeptPeriod) ?: opened()
        }
        override fun onContinueLoadingRequested(period: MediaPeriod) = player?.onContinueLoadingRequested(this@KeptPeriod) ?: more()
    }, at)

    fun open(opened: () -> Unit) {
        this.opened = opened
        begin(0)
    }

    /** Holds the tracks of [chosen] from [at] on. */
    fun hold(chosen: Array<ExoTrackSelection?>, at: Long) {
        waits = true
        streams = arrayOfNulls(chosen.size)
        selections = chosen
        from = at
        real.selectTracks(chosen, BooleanArray(chosen.size), streams, BooleanArray(chosen.size), at)
    }

    /** Its player lets go of it. Gives whether there is something to go on from. */
    fun isLeft(): Boolean {
        if (!behind || selections == null) return false
        player = null
        waits = true
        taken = true
        return true
    }

    fun maybeThrow() {
        if (!prepared) real.maybeThrowPrepareError()
        streams.forEach { it?.maybeThrowError() }
    }

    /** Whether it may begin before [at]: a file with no index begins where it does. */
    private fun jumps(at: Long) = real.getAdjustedSeekPositionUs(at, SeekParameters.EXACT) == at

    private fun whole(at: Long) = real.getAdjustedSeekPositionUs(at, SeekParameters.PREVIOUS_SYNC).coerceAtMost(at)

    override fun seekToUs(positionUs: Long): Long {
        if (!waits && (!behind || !jumps(positionUs))) return real.seekToUs(positionUs)
        val start = if (waits) positionUs else whole(positionUs)
        taken = false
        // Inside what is held, no sound is there right at its beginning.
        if (start == from && !cut && !waits) real.seekToUs(positionUs)
        else {
            from = start
            cut = false
            real.seekToUs(start)
        }
        return positionUs
    }

    override fun discardBuffer(positionUs: Long, toKeyframe: Boolean) {
        if (waits || !behind || from < 0) return real.discardBuffer(positionUs, toKeyframe)
        // The next decoder has to begin at that whole picture again.
        if (backstage!!.keeps) return real.discardBuffer(from, true)
        cut = true
        real.discardBuffer(positionUs, toKeyframe)
    }

    override fun prepare(callback: MediaPeriod.Callback, positionUs: Long) {
        player = callback
        if (prepared) callback.onPrepared(this) else begin(positionUs)
    }

    override fun selectTracks(selections: Array<ExoTrackSelection?>, mayRetainStreamFlags: BooleanArray, streams: Array<SampleStream?>,
                              streamResetFlags: BooleanArray, positionUs: Long): Long = when {
        waits -> takeOver(selections, streams, streamResetFlags, positionUs)
        behind && jumps(positionUs) -> {
            // What comes before its place is only decoded, and the sound there is held as well as the picture.
            if (from < 0 || whole(positionUs) != from) from = whole(positionUs)
            real.selectTracks(selections, mayRetainStreamFlags, streams, streamResetFlags, from)
            this.selections = selections.copyOf()
            this.streams = streams.copyOf()
            positionUs
        }
        else -> real.selectTracks(selections, mayRetainStreamFlags, streams, streamResetFlags, positionUs)
    }

    /** The player's first choice takes the tracks already held, and any it changed meanwhile from what was read with them. */
    private fun takeOver(selections: Array<ExoTrackSelection?>, streams: Array<SampleStream?>, streamResetFlags: BooleanArray, positionUs: Long): Long {
        val held = checkNotNull(this.selections)
        waits = false
        this.selections = null
        this.streams.copyInto(streams)
        real.selectTracks(selections, BooleanArray(streams.size) { same(selections[it], held[it]) }, streams, streamResetFlags, from)
        streams.indices.forEach { if (streams[it] != null) streamResetFlags[it] = true }
        this.streams = emptyArray()
        // From the last whole picture before its place, when that is not the one it begins from. Else what is read before
        // its place is only decoded: a jump inside what is held would miss it, for the sound begins a little later. One that
        // a decoder took some of has to jump all the same.
        if (taken || real.getAdjustedSeekPositionUs(positionUs, SeekParameters.PREVIOUS_SYNC) > from) real.seekToUs(positionUs)
        return positionUs
    }

    private fun same(one: ExoTrackSelection?, other: ExoTrackSelection?) = one != null && other != null &&
        one.trackGroup == other.trackGroup && one.length() == other.length() &&
        (0 until one.length()).all { one.getIndexInTrackGroup(it) == other.getIndexInTrackGroup(it) }
}
