package cloud.temestudo.finder

import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Active-window UI 1% low FPS monitor (#4420, #4423). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LowFpsWatchTest {
    private val reports = mutableListOf<FpsReport>()
    private var now = 1_000L
    private var refresh: Float? = 60f
    private val watch = LowFpsWatch(launchedAt = 400, clock = { now }, refresh = { refresh }) { reports += it }

    private fun tick(count: Int, stepMs: Long, durationMs: Double? = null) {
        repeat(count) {
            now += stepMs
            watch.frame(now, durationMs)
        }
    }

    @Test fun idleGapsAbove500msNeverEmit() {
        watch.route("/explorar")
        watch.frame(now)
        tick(20, 600L)
        assertTrue(reports.isEmpty())
    }

    @Test fun shortJankyBurstUnder2sNeverEmits() {
        watch.route("/explorar")
        watch.frame(now)
        tick(35, 50L) // 1,750 ms < 2,000 ms
        assertTrue(reports.isEmpty())
    }

    @Test fun smooth60FpsWindowNeverEmits() {
        watch.route("/explorar")
        watch.frame(now)
        tick(150, 16L) // 2,400 ms @ ~62.5 fps
        assertTrue(reports.isEmpty())
    }

    @Test fun jankyWindowBelow30OnePercentLowEmitsWithMetrics() {
        watch.route("/explorar")
        watch.frame(now)
        // 100 smooth frames (1,600 ms) + 4 janky frames at 80 ms (320 ms) + 10 smooth frames (160 ms) = 2,080 ms
        tick(100, 16L)
        tick(4, 80L)
        tick(10, 16L)
        val report = reports.single()
        assertEquals("/explorar", report.route)
        assertEquals(12.5, report.low, 0.1)
        assertTrue(report.mean > 50.0)
        assertEquals(80L, report.worst)
        assertEquals(2_000L, report.ms)

        val json = report.toJson()
        assertEquals("page", json.getString("operation"))
        assertEquals("low_fps", json.getString("code"))
        assertEquals("/explorar", json.getString("route"))
        val fps = json.getJSONObject("fps")
        assertEquals(12.5, fps.getDouble("low"), 0.1)
        assertEquals(80L, fps.getLong("worst"))
        assertEquals(2_000L, fps.getLong("ms"))
        assertEquals(109, fps.getInt("frames"))
        assertEquals(4, fps.getInt("late"))
        assertEquals(2_600L, fps.getLong("launch"))
        assertEquals(2_000L, fps.getLong("open"))
        assertEquals(60, fps.getInt("refresh"))
    }

    /** Each frame takes 40 ms from its beginning to the screen, and one gets there every 16 ms. */
    @Test fun aLongPipelineThatDeliversOnTimeHasNoLateFrame() {
        watch.route("/voce")
        watch.frame(now, 40.0)
        tick(125, 16L, durationMs = 40.0)
        val report = reports.single()
        assertEquals(125, report.frames)
        assertEquals(0, report.late)
    }

    @Test fun aSlowFrameAfterARestIsLateAndTheRestIsNot() {
        watch.route("/voce")
        watch.frame(now, 5.0)
        tick(4, 400L, durationMs = 5.0)
        tick(1, 400L, durationMs = 45.0)
        val report = reports.single()
        assertEquals(5, report.frames)
        assertEquals(1, report.late)
    }

    @Test fun aFrameIsLateByTheScreensOwnRate() {
        refresh = 24f
        watch.route("/voce")
        watch.frame(now, 40.0)
        tick(50, 42L, durationMs = 40.0)
        assertEquals(0, reports.single().late)

        refresh = null
        watch.route("/explorar")
        watch.frame(now, 40.0)
        tick(50, 42L, durationMs = 40.0)
        assertEquals(48, reports.last().late)
        assertFalse(reports.last().toJson().getJSONObject("fps").has("refresh"))
    }

    @Test fun aReportSaysHowLongTheAppAndTheScreenWereOpen() {
        watch.route("/")
        now += 60_000
        watch.route("/voce")
        now += 3_000
        // The same screen, told again.
        watch.route("/voce")
        watch.frame(now, 90.0)
        tick(23, 90L, durationMs = 90.0)
        val report = reports.single()
        assertEquals(23, report.late)
        assertEquals(3_000L + 23 * 90, report.open)
        assertEquals(600L + 60_000 + 3_000 + 23 * 90, report.launch)
    }

    @Test fun slowIntentionalTimerWithFastFrameWorkDoesNotFalsePositive() {
        watch.route("/explorar")
        watch.frame(now, 5.0)
        // 10 ticks every 250 ms (2,500 ms), each taking only 5 ms of UI/RenderThread work
        tick(10, 250L, durationMs = 5.0)
        assertTrue(reports.isEmpty())
    }

    @Test fun frameMetricsJankAbove33msTriggersReport() {
        watch.route("/filme/\$id")
        watch.frame(now, 8.0)
        tick(100, 16L, durationMs = 8.0)
        tick(4, 50L, durationMs = 45.0)
        tick(15, 16L, durationMs = 8.0)
        val report = reports.single()
        assertEquals("/filme/\$id", report.route)
        assertEquals(22.2, report.low, 0.1)
        assertEquals(45L, report.worst)
    }

    @Test fun cappedAtOneReportPerRoutePerSession() {
        watch.route("/explorar")
        watch.frame(now)
        tick(50, 50L)
        tick(50, 50L)
        assertEquals(1, reports.size)

        watch.route("/filme/\$id")
        watch.frame(now)
        tick(50, 50L)
        assertEquals(listOf("/explorar", "/filme/\$id"), reports.map { it.route })

        // Returning to /explorar does not emit again in the same session.
        watch.route("/explorar")
        watch.frame(now)
        tick(50, 50L)
        assertEquals(2, reports.size)
    }

    @Test fun pauseClearsInProgressWindow() {
        watch.route("/explorar")
        watch.frame(now)
        tick(30, 50L) // 1,500 ms
        watch.pause()
        now += 100L
        watch.frame(now)
        tick(30, 50L) // 1,500 ms again; should not combine with before pause
        assertTrue(reports.isEmpty())
    }
}
