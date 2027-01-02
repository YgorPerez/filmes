package cloud.temestudo.finder

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultAllocator
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.video.VideoRendererEventListener
import java.net.SocketTimeoutException

/** A file getting ready beside the film in play. */
internal interface Trial {
    /** Its time is up: a file that got ready is given as it is, or once the film gets to where it waits. Gives whether one was, or
     * will be; it then answers soon, whatever the film does. */
    fun hurry(): Boolean
    fun cancel()
}

/** Where the film in play is, and whether it goes on from there now, at which [speed]. */
internal data class FilmPlace(val at: Long, val moving: Boolean, val speed: Float = 1f)

/**
 * A file got ready beside the film in play (#3915): it opens where [film] is and holds the next seconds, and [done] gets
 * its tracks, or what stopped it. It shows and decodes nothing, for a device with no room for a [FileBeside]; what it
 * reads through [video] the disk keeps, and the player that takes over begins from there.
 *
 * That player has to decode from the last whole picture before its place, which may be seconds back (#3916). So while the
 * film plays, the file waits at its next whole picture and is ready as the film gets there.
 */
internal class FileTrial(
    context: Context, url: String, video: DataSource.Factory?,
    /** None once the film is gone: nothing is waited for then. */
    private val film: () -> FilmPlace?,
    /** Told why the disk keeps nothing of it: it opens all the same. */
    uncached: (Throwable) -> Unit,
    /** How long it has to open. */
    limitMs: Long = PICK_FILE_LIMIT_MS,
    /** The film's file is slow: this one takes over only if it keeps up (#4999). */
    private val slow: SlowTrial? = null,
    private val done: (Result<Ready>) -> Unit
) : Trial {
    private val main = Handler(Looper.getMainLooper())
    private val file = video ?: runCatching { VideoCache.factory(context, url) }.onFailure(uncached).getOrNull()
    private val player: ExoPlayer = ExoPlayer.Builder(context) { _, _, _, _, _ ->
        arrayOf<Renderer>(Waiting(C.TRACK_TYPE_VIDEO, pictures(context)), Waiting(C.TRACK_TYPE_AUDIO))
    }.setLoadControl(Held(slow))
        .setMediaSourceFactory((if (file != null) DefaultMediaSourceFactory(file, PictureExtractors()) else DefaultMediaSourceFactory(context, PictureExtractors()))
            .setLoadErrorHandlingPolicy(OnceIfRefused()))
        .build()
    private var over = false
    private val late = Runnable { if (opened) finish(null) else end(Result.failure(Stuck())) }

    /** It opened no further in its time. */
    open class Stuck : Exception()

    /** The file opens, but cannot take over at the current position. */
    class CannotResume : Exception()

    /** The file is ready, for a player that starts at [at], or with none where the film was last. [player] already shows it. */
    class Ready(val tracks: Tracks, val at: Long?, val player: FileBeside.Shown? = null)

    private var sentAt = 0L
    /** What the last read took. */
    private var tookMs = 0L
    /** Where the player waits, once it was sent: exactly there, or with [toWhole] at the first whole picture after it. */
    private var aim = film()?.at ?: 0
    private var toWhole = false
    private var aims = 0
    /** It got ready at least once: the file opens, wherever the film is. */
    private var opened = false
    private val follow = Runnable { join() }

    init {
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state != Player.STATE_READY || over) return
                // READY can mean the start of an unindexed stream. Even hurry() must not
                // hand that file to the player and replace the saved position with zero.
                if (!player.isCurrentMediaItemSeekable || player.duration <= 0)
                    return end(Result.failure(CannotResume()))
                if (slow?.isOther(player.duration) == true) return end(Result.failure(SlowTrial.WrongLength()))
                val first = !waiting
                opened = true
                if (first && toWhole) tookMs = SystemClock.elapsedRealtime() - sentAt
                waiting = true
                join(first)
            }
            override fun onTracksChanged(tracks: Tracks) {
                if (slow?.isOther(player.duration) == true) return end(Result.failure(SlowTrial.WrongLength()))
                noPicture(tracks)?.let { return end(Result.failure(it)) }
                val place = film()
                if (tracks.groups.isNotEmpty() && aims == 0 && place?.moving == true && player.isCurrentMediaItemSeekable) {
                    ahead(place)
                }
            }
            override fun onPlayerError(error: PlaybackException) = end(Result.failure(error))
        })
        TitlePlayback(null).apply { restore(aim.toInt(), false) }.open(player, url)
        player.prepare()
        main.postDelayed(late, limitMs)
        slow?.start(player, film) { end(Result.failure(SlowTrial.TooSlow())) }
    }

    override fun hurry(): Boolean {
        if (opened) finish(null)
        return opened
    }

    private var waiting = false

    /** Waits at the first whole picture the film gets to once the file has read it. */
    private fun ahead(place: FilmPlace) {
        // The film already advanced while the tracks opened. Adding that time again can skip a
        // whole keyframe interval. Only lead by a measured seek after the film outruns it (#4549).
        val lead = if (aims == 0) 0L else (tookMs + NEAR_MS).coerceAtMost(MOST_LEAD_MS)
        aims++
        send(place.at + (lead * place.speed).toLong(), whole = true)
    }

    private fun send(place: Long, whole: Boolean) {
        main.removeCallbacks(follow)
        waiting = false
        sentAt = SystemClock.elapsedRealtime()
        aim = place
        toWhole = whole
        slow?.sent()
        player.setSeekParameters(if (whole) SeekParameters.NEXT_SYNC else SeekParameters.EXACT)
        player.seekTo(place)
    }

    /** The file is ready where it waits: is the film there? [first] is the first look since it was sent there. */
    private fun join(first: Boolean = false) {
        if (over || !waiting) return
        val place = film() ?: return finish(null)
        if (slow?.mayEnter(place) == false) {
            main.postDelayed(follow, LOOK_MS)
            return
        }
        if (!place.moving) return if (!toWhole && aim == place.at) finish(aim) else send(place.at, whole = false)
        // No whole picture is near: it was sent to where the film is, and goes from there.
        if (!toWhole) return finish(null)
        // Media3 rounds a place down, and one before the whole picture would decode from the one before it.
        val whole = player.currentPosition + 1
        val left = ((whole - place.at) / place.speed).toLong()
        when {
            left in -PAST_MS..NEAR_MS -> finish(if (left < -NEAR_MS) null else whole)
            left in 0..FAR_MS -> main.postDelayed(follow, LOOK_MS)
            // The film jumped, or was faster than the read.
            aims < AIMS && !(first && left > FAR_MS) -> ahead(place)
            else -> send(place.at, whole = false)
        }
    }

    private fun finish(at: Long?) = end(if (slow?.mayEnter(film()) == false) Result.failure(SlowTrial.TooSlow())
        else Result.success(Ready(player.currentTracks, at)))

    private fun end(result: Result<Ready>) {
        if (over) return
        over = true
        main.removeCallbacks(late)
        main.removeCallbacks(follow)
        slow?.stop()
        // Not from inside its own callback. Released first: what it was writing is kept for the next player.
        main.post {
            player.release()
            if (!cancelled) done(result)
        }
    }

    private var cancelled = false

    override fun cancel() {
        if (cancelled) return
        cancelled = true
        main.removeCallbacks(late)
        main.removeCallbacks(follow)
        slow?.stop()
        if (!over) player.release()
        over = true
    }

    /**
     * Ready once its track has something to read, which it never reads. It takes what one of [real] would, or any of its
     * type with none: those are only asked, and never open a decoder.
     */
    private class Waiting(type: Int, private val real: List<Renderer>? = null) : BaseRenderer(type) {
        override fun getName() = "Waiting"
        override fun supportsFormat(format: Format): Int = RendererCapabilities.create(when {
            real != null -> real.maxOfOrNull { RendererCapabilities.getFormatSupport(it.capabilities.supportsFormat(format)) }
                ?: C.FORMAT_UNSUPPORTED_TYPE
            MimeTypes.getTrackType(format.sampleMimeType) == trackType -> C.FORMAT_HANDLED
            else -> C.FORMAT_UNSUPPORTED_TYPE
        })
        override fun render(positionUs: Long, elapsedRealtimeUs: Long) = Unit
        override fun isReady() = isSourceReady
        override fun isEnded() = false
    }

    /** The next seconds alone: the film in play holds most of the memory. */
    private class Held(private val slow: SlowTrial?) : DefaultLoadControl(
        DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE), HELD_MS, HELD_MS, SWITCH_BUFFER_MS, SWITCH_BUFFER_MS, HELD_BYTES,
        false, DEFAULT_BACK_BUFFER_DURATION_MS, DEFAULT_RETAIN_BACK_BUFFER_FROM_KEYFRAME) {
        override fun shouldContinueLoading(parameters: LoadControl.Parameters) =
            (slow?.waits != true || parameters.bufferedDurationUs < SlowTrial.LEAST_US) && super.shouldContinueLoading(parameters)
    }

    private companion object {
        const val HELD_MS = TRIAL_BUFFER_MS
        const val HELD_BYTES = 16 * 1024 * 1024
        const val MOST_LEAD_MS = 8_000L
        const val AIMS = 3
        /** The film goes on this long for a whole picture; a file with one further away is decoded up to its place. */
        const val FAR_MS = 12_000L
        /** The film is there: what is left is what this player takes to close. */
        const val NEAR_MS = 100L
        /** This far past it, the new player decodes a second at most. */
        const val PAST_MS = 1_000L
        const val LOOK_MS = 50L

        /** What the player that takes over would show a picture with. */
        fun pictures(context: Context): List<Renderer> = TitleRenderers(context, null)
            .createRenderers(Handler(Looper.getMainLooper()), object : VideoRendererEventListener {},
                object : AudioRendererEventListener {}, { }, { })
            .filter { it.trackType == C.TRACK_TYPE_VIDEO }
    }
}

/** The host's last word on a link: asked again it says the same. The others are its hurry, its load or its trouble. */
private fun isFinal(status: Int) = status in 400..499 && status != 408 && status != 425 && status != TOO_MANY

private const val TOO_MANY = 429

/**
 * Whether a file that failed with [error] by the engine's relay may open by its link, read by another client. Not one the
 * host says is gone, nor one this device does not decode. Nor a 429: the same account asks both times, and it is what has
 * too many. A 401 or a 403 may be of who asks, and the other client is asked once.
 */
internal fun readsDirectly(error: Throwable?): Boolean {
    if (error is PlaybackException && isOfThePicture(error)) return false
    val status = mediaStatus(error) ?: return true
    return status == 401 || status == 403 || !isFinal(status) && status != TOO_MANY
}

/**
 * Media3's tries, but one alone for a link its host refused for good, and what a busy host asks to wait, while the file is on [trial].
 * A torrent's piece may take longer than all of Media3's tries: the engine goes on with it between reads, and only the trial's
 * own limit ends the wait.
 */
internal class OnceIfRefused(private val trial: () -> Boolean = { true }) : DefaultLoadErrorHandlingPolicy() {
    /** The last read ended with no byte from the torrent engine in its time. */
    @Volatile private var awaitsPiece = false

    override fun getMinimumLoadableRetryCount(dataType: Int) =
        if (awaitsPiece && trial()) Int.MAX_VALUE else super.getMinimumLoadableRetryCount(dataType)

    override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
        awaitsPiece = VideoCache.identity(info.loadEventInfo.dataSpec.uri.toString()) != null &&
            generateSequence<Throwable>(info.exception) { it.cause }.take(8).any { it is SocketTimeoutException }
        val usual = super.getRetryDelayMsFor(info)
        val status = mediaStatus(info.exception)
        if (!trial() || status == null || usual == C.TIME_UNSET) return usual
        if (isFinal(status)) return C.TIME_UNSET
        if (status != TOO_MANY) return usual
        val asked = generateSequence<Throwable>(info.exception) { it.cause }.take(8)
            .filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.headerFields
            ?.entries?.firstOrNull { it.key.equals("Retry-After", ignoreCase = true) }?.value?.firstOrNull()?.toLongOrNull()
        return (asked?.times(1000) ?: usual).coerceIn(BUSY_MS, MOST_BUSY_MS)
    }

    private companion object {
        const val BUSY_MS = 1_000L
        const val MOST_BUSY_MS = 10_000L
    }
}
