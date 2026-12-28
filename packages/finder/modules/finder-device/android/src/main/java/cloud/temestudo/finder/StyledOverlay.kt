package cloud.temestudo.finder

import android.graphics.Canvas
import android.view.View
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.ui.PlayerView
import java.util.concurrent.Executors

/** A recurring miss of the 30 fps drawing deadline or a burst of video drops.
 * Ignore the decoder history before this track and isolated slow font/scene changes. */
internal class StyledBudget {
    private var since = -1L
    private var baseline = 0
    private var misses = 0
    fun tooHeavy(nowMs: Long, dropped: Int, renderMs: Long): Boolean {
        if (since < 0 || nowMs - since >= 1000 || dropped < baseline) {
            since = nowMs
            baseline = dropped
        }
        misses = if (renderMs > 33) misses + 1 else 0
        return misses >= 3 || dropped - baseline >= 3
    }
}

/** Keep the authored drawing over the picture. Media3's transcript stays live underneath
 * for speech synchronization, the dialogue in her look and a lossless switch to plain text. */
internal class StyledOverlay(
    private val root: PlayerView,
    private val media: ExoPlayer,
    private val playback: TitlePlayback,
    private val player: PlayerFile,
) : View(root.context), Player.Listener, AnalyticsListener, Runnable {
    private val worker = Executors.newSingleThreadExecutor()
    /** The one in play: the player may go on with another (#5003). */
    private var file = player.styled
    private var renderer: StyledRenderer? = null
    private var rendering: StyledTrack? = null
    private var current: StyledTrack? = null
    private var pending = false
    private var started = false
    private var failed = false
    private var images = emptyList<Ink>()
    private var lastTime = -1L
    private var lastWidth = 0
    private var lastHeight = 0
    private var budget = StyledBudget()
    private var scale = 1f
    private var hidden = emptySet<String>()

    fun attach() {
        media.addListener(this)
        media.addAnalyticsListener(this)
        // A player that got ready beside the film already has its tracks.
        onTracksChanged(media.currentTracks)
    }

    override fun onTracksChanged(tracks: Tracks) {
        if (file !== player.styled) {
            file = player.styled
            failed = false
        }
        val id = tracks.available(C.TRACK_TYPE_TEXT).firstOrNull { it.group.isTrackSelected(it.index) }?.format?.id
        val next = id?.let { file?.tracks?.get(it) }
        if (current === next || failed) return
        budget = StyledBudget()
        current = next
        clear()
        if (next != null) {
            root.findViewById<android.view.ViewGroup>(androidx.media3.ui.R.id.exo_content_frame)?.addView(this)
            playback.overlay = this
            postOnAnimation(this)
        }
    }

    private fun clear() {
        removeCallbacks(this)
        (parent as? android.view.ViewGroup)?.removeView(this)
        lastTime = -1L
        images = emptyList()
        hidden = emptySet()
        if (playback.overlay === this) {
            playback.overlay = null
            playback.cues?.again()
        }
    }

    override fun onPlayerReleased(eventTime: AnalyticsListener.EventTime) {
        current = null
        clear()
        if (started) worker.execute { renderer?.close() }
        worker.shutdown()
    }

    fun visible(cues: List<Cue>) = cues.filterNot { it.text?.toString()?.replace('\n', ' ') in hidden }

    override fun run() {
        val script = current ?: return
        val file = file ?: return
        if (failed) return
        postOnAnimation(this)
        if (pending || width <= 0 || height <= 0) return
        val delayed = media.currentPosition - playback.subtitleDelayMs
        val time = playback.fit?.let { ((delayed - it.offset) / it.ratio).toLong() } ?: delayed
        val factor = maxOf(1f, width / 1920f, height / 1080f)
        val w = (width / factor).toInt()
        val h = (height / factor).toInt()
        if (lastTime == time && lastWidth == w && lastHeight == h && scale == factor) return
        lastWidth = w
        lastHeight = h
        lastTime = time
        val counts = media.videoDecoderCounters
        counts?.ensureUpdated()
        val dropped = counts?.droppedBufferCount ?: 0
        val cost = budget
        pending = true
        started = true
        worker.execute {
            val result = runCatching {
                if (rendering !== script) {
                    renderer?.close()
                    renderer = null
                    rendering = script
                }
                val engine = renderer ?: StyledRenderer(file).also { renderer = it }
                val start = System.nanoTime()
                val drawn = engine.frame(script, time, w, h)
                check(!cost.tooHeavy(start / 1_000_000, dropped, (System.nanoTime() - start) / 1_000_000)) { "ass_too_slow" }
                drawn
            }
            root.post {
                pending = false
                if (current !== script) return@post
                result.fold({ frame ->
                    val drawn = frame.images
                    if (images !== drawn || scale != factor) {
                        scale = factor
                        images = drawn
                        invalidate()
                    }
                    val covered = frame.covered
                    if (covered != hidden) {
                        hidden = covered
                        playback.cues?.again()
                    }
                }, { error ->
                    failed = true
                    clear()
                    worker.execute {
                        renderer?.close()
                        renderer = null
                    }
                    val reason = error.message?.takeIf { it in setOf("ass_no_fonts", "ass_font_invalid", "ass_too_slow") }
                    playback.subtitleFailure(reason ?: "ass_renderer")
                })
            }
        }
    }

    override fun onDraw(canvas: Canvas) {
        canvas.scale(scale, scale)
        for (ink in images) canvas.drawBitmap(ink.bitmap, ink.left.toFloat(), ink.top.toFloat(), null)
    }
}
