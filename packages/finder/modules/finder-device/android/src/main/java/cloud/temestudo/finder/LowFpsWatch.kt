package cloud.temestudo.finder

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.view.FrameMetrics
import android.view.Window
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import org.json.JSONObject

/** Measured UI frame metrics for a `page/low_fps` report (#4420, #4423). */
internal data class FpsReport(
    val route: String,
    val low: Double,
    val mean: Int,
    val worst: Long,
    val ms: Long,
    val frames: Int,
    val late: Int,
    /** Milliseconds since the app was launched, and since the screen opened. */
    val launch: Long,
    val open: Long,
    /** The screen's own, in Hz. */
    val refresh: Float?,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("operation", "page")
        .put("code", "low_fps")
        .put("route", route)
        .put(
            "fps",
            JSONObject()
                .put("low", low)
                .put("mean", mean)
                .put("worst", worst)
                .put("ms", ms)
                .put("frames", frames)
                .put("late", late)
                .put("launch", launch)
                .put("open", open)
                .put("refresh", refresh?.roundToInt()),
        )
}

/**
 * Active-window UI FPS evaluator (#4420, #4423): accumulates frames over at least [MIN_WINDOW_MS] of continuous
 * interaction/animation, ignores idle/background gaps above [MAX_GAP_MS], and emits `page/low_fps` when 1% low FPS
 * falls below [LOW_FPS_THRESHOLD], at most once per route per session. [launchedAt] is the app's launch on [clock], and
 * [refresh] the screen's rate, when it is known. Runs on the main thread.
 */
internal class LowFpsWatch(
    private val launchedAt: Long,
    private val clock: () -> Long,
    private val refresh: () -> Float?,
    private val emit: (FpsReport) -> Unit,
) {
    private var currentRoute: String? = null
    private val reportedRoutes = mutableSetOf<String>()
    private val frames = mutableListOf<Double>()
    private var late = 0
    private var windowMs = 0.0
    private var lastAt: Long? = null
    /** When the last frame got to the screen. */
    private var shownAt: Double? = null
    private var openedAt = 0L

    /** The screen moved to [next]; resets any in-progress window so frames from two routes never mix. */
    fun route(next: String?) {
        val normalized = next?.takeIf { it.isNotBlank() }
        if (normalized == currentRoute) return
        currentRoute = normalized
        openedAt = clock()
        resetWindow()
    }

    /** The app went to background or video playback opened: drop the in-progress window. */
    fun pause() = resetWindow()

    /**
     * Records a rendered UI frame at monotonic timestamp [nowMs]. When [durationMs] is supplied (e.g. Android
     * `FrameMetrics.TOTAL_DURATION`), slow intentional timers with short frame work do not count as jank.
     */
    fun frame(nowMs: Long, durationMs: Double? = null) {
        val route = currentRoute ?: return
        val prev = lastAt
        val isLate = comesLate(nowMs, durationMs)
        if (prev == null) {
            lastAt = nowMs
            return
        }
        val gap = nowMs - prev
        if (gap <= 0L) return
        if (gap > MAX_GAP_MS) {
            resetWindow()
            lastAt = nowMs
            return
        }
        lastAt = nowMs
        val frameMs = if (durationMs != null) maxOf(durationMs, minOf(gap.toDouble(), MIN_FRAME_MS)) else gap.toDouble()
        frames += frameMs
        if (isLate) late++
        windowMs += gap.toDouble()
        if (windowMs >= MIN_WINDOW_MS) evaluate(route)
    }

    /**
     * Whether it got to the screen more than a frame and a half after the one before it, or after its own turn when the
     * screen rested. How long it took says nothing alone: the next ones are drawn meanwhile (#5290). With no
     * [durationMs], it is on the screen at [nowMs].
     */
    private fun comesLate(nowMs: Long, durationMs: Double?): Boolean {
        val before = shownAt
        val shown = nowMs + (durationMs ?: 0.0)
        shownAt = shown
        val due = when {
            durationMs == null -> before ?: shown
            before == null -> nowMs.toDouble()
            else -> maxOf(nowMs.toDouble(), before)
        }
        return shown - due > LATE_FRAMES * 1000 / (refresh() ?: USUAL_HZ)
    }

    private fun evaluate(route: String) {
        val samples = frames.sorted()
        val elapsed = windowMs
        val lateFrames = late
        frames.clear()
        late = 0
        windowMs = 0.0
        if (samples.isEmpty() || route in reportedRoutes) return
        val p99Index = (ceil(samples.size * 0.99).toInt() - 1).coerceIn(0, samples.lastIndex)
        val p99Ms = samples[p99Index]
        if (p99Ms <= 0.0) return
        val low = 1000.0 / p99Ms
        if (low >= LOW_FPS_THRESHOLD) return
        val totalMs = samples.sum()
        val mean = if (totalMs > 0.0) (samples.size * 1000.0 / totalMs).roundToInt() else 0
        reportedRoutes += route
        emit(
            FpsReport(
                route = route,
                low = round1(low),
                mean = mean,
                worst = samples.last().roundToLong(),
                ms = elapsed.roundToLong(),
                frames = samples.size,
                late = lateFrames,
                launch = clock() - launchedAt,
                open = clock() - openedAt,
                refresh = refresh(),
            ),
        )
    }

    private fun resetWindow() {
        frames.clear()
        late = 0
        windowMs = 0.0
        lastAt = null
        shownAt = null
    }

    private fun round1(value: Double) = (value * 10.0).roundToLong() / 10.0

    companion object {
        const val MIN_WINDOW_MS = 2_000L
        const val MAX_GAP_MS = 500L
        const val LOW_FPS_THRESHOLD = 30.0
        private const val MIN_FRAME_MS = 1000.0 / 60.0
        private const val LATE_FRAMES = 1.5
        /** Of a screen that does not say its own. */
        private const val USUAL_HZ = 60f
    }
}

/**
 * Attaches Android `Window.OnFrameMetricsAvailableListener` to the main app window (never [ViewingActivity]) and
 * forwards active UI frames to [LowFpsWatch] (#4423).
 */
internal class UiFrameMonitor(
    private val send: (report: JSONObject, watchers: List<String>, guest: Boolean) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var watchers: List<String> = emptyList()
    private var guest = false
    private var attachedWindow: Window? = null
    private val watch = LowFpsWatch(
        launchedAt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) Process.getStartElapsedRealtime() else SystemClock.elapsedRealtime(),
        clock = SystemClock::elapsedRealtime,
        refresh = { attachedWindow?.decorView?.display?.refreshRate?.takeIf { it > 0 } },
    ) { report -> send(report.toJson(), watchers, guest) }
    private val listener = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        Window.OnFrameMetricsAvailableListener { _, frameMetrics, _ ->
            val vsyncNs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                frameMetrics.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
            } else 0L
            val nowMs = if (vsyncNs > 0L) vsyncNs / 1_000_000L else SystemClock.elapsedRealtime()
            val totalMs = frameMetrics.getMetric(FrameMetrics.TOTAL_DURATION) / 1_000_000.0
            watch.frame(nowMs, totalMs)
        }
    } else null

    fun place(route: String?, people: List<String>, isGuest: Boolean) {
        main.post {
            watchers = people
            guest = isGuest
            watch.route(route)
        }
    }

    fun attach(window: Window?) {
        val activeListener = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) listener else null
        if (activeListener == null) return
        main.post {
            if (window == null || window === attachedWindow) return@post
            detachNow()
            // Android throws IllegalArgumentException if the window is not hardware-accelerated or already gone.
            runCatching {
                window.addOnFrameMetricsAvailableListener(activeListener, main)
                attachedWindow = window
            }
        }
    }

    fun detach() {
        main.post { detachNow() }
    }

    private fun detachNow() {
        val activeListener = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) listener else null
        if (activeListener != null) {
            attachedWindow?.let { win ->
                // Android throws IllegalArgumentException if the listener is already detached or the window is gone.
                runCatching { win.removeOnFrameMetricsAvailableListener(activeListener) }
            }
        }
        attachedWindow = null
        watch.pause()
    }
}
