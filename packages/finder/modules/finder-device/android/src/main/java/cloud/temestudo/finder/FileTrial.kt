package cloud.temestudo.finder

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory

/**
 * A file got ready beside the film in play (#3915): it opens at [at] and holds its first seconds, and [done] gets its
 * tracks, or what stopped it. It shows and decodes nothing, for a TV may have one decoder and the film has it; what it
 * reads through [video] the disk keeps, and the player that takes over begins from there.
 */
internal class FileTrial(
    context: Context, url: String, video: DataSource.Factory?, at: Long,
    /** Told why the disk keeps nothing of it: it opens all the same. */
    uncached: (Throwable) -> Unit,
    private val done: (Result<Tracks>) -> Unit
) {
    private val main = Handler(Looper.getMainLooper())
    private val file = video ?: runCatching { VideoCache.factory(context, url) }.onFailure(uncached).getOrNull()
    private val player: ExoPlayer = ExoPlayer.Builder(context) { _, _, _, _, _ ->
        arrayOf<Renderer>(Waiting(C.TRACK_TYPE_VIDEO), Waiting(C.TRACK_TYPE_AUDIO))
    }.setLoadControl(DefaultLoadControl.Builder()
        .setBufferDurationsMs(HELD_MS, HELD_MS, DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS, DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS)
        // The film in play holds most of the memory.
        .setTargetBufferBytes(HELD_BYTES).setPrioritizeTimeOverSizeThresholds(false).build())
        .apply { if (file != null) setMediaSourceFactory(DefaultMediaSourceFactory(file)) }
        .build()
    private var over = false
    private val late = Runnable { end(Result.failure(Stuck())) }

    /** It opened no further in [LIMIT_MS]. */
    class Stuck : Exception()

    init {
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY) end(Result.success(player.currentTracks))
            }
            override fun onPlayerError(error: PlaybackException) = end(Result.failure(error))
        })
        TitlePlayback(null).apply { restore(at.toInt(), false) }.open(player, url)
        player.prepare()
        main.postDelayed(late, LIMIT_MS)
    }

    private fun end(result: Result<Tracks>) {
        if (over) return
        over = true
        main.removeCallbacks(late)
        // Not from inside its own callback. Released first: what it was writing is kept for the next player.
        main.post {
            player.release()
            if (!cancelled) done(result)
        }
    }

    private var cancelled = false

    fun cancel() {
        if (cancelled) return
        cancelled = true
        main.removeCallbacks(late)
        if (!over) player.release()
        over = true
    }

    /** Ready once its track has something to read, which it never reads. */
    private class Waiting(type: Int) : BaseRenderer(type) {
        override fun getName() = "Waiting"
        override fun supportsFormat(format: Format): Int = RendererCapabilities.create(
            if (MimeTypes.getTrackType(format.sampleMimeType) == trackType) C.FORMAT_HANDLED else C.FORMAT_UNSUPPORTED_TYPE)
        override fun render(positionUs: Long, elapsedRealtimeUs: Long) = Unit
        override fun isReady() = isSourceReady
        override fun isEnded() = false
    }

    private companion object {
        const val HELD_MS = 5_000
        const val HELD_BYTES = 16 * 1024 * 1024
        /** As long as a film may stand still before the player leaves its source ([StallWatch]). */
        const val LIMIT_MS = 40_000L
    }
}
