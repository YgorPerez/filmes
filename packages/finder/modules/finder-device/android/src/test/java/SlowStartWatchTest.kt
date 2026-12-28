package cloud.temestudo.finder

import org.junit.Assert.*
import org.junit.Test

/** Slow playback start (> 8 s to first frame or abandon) (#4423). */
class SlowStartWatchTest {
    private var now = 10_000L
    private val emitted = mutableListOf<Long>()
    private val watch = SlowStartWatch({ now }) { emitted += it }

    @Test fun emitsWhenFirstFrameExceeds8s() {
        watch.start()
        now += 8_001L
        watch.rendered()
        assertEquals(listOf(8_001L), emitted)
        // Leaving afterwards does not emit a second time.
        now += 20_000L
        watch.left()
        assertEquals(listOf(8_001L), emitted)
    }

    @Test fun emitsWhenViewerAbandonsAfter8sWithoutFirstFrame() {
        watch.start()
        now += 12_500L
        watch.left()
        assertEquals(listOf(12_500L), emitted)
        // A second leave is ignored.
        now += 10_000L
        watch.left()
        assertEquals(listOf(12_500L), emitted)
    }

    @Test fun silentWhenFirstFrameOrAbandonIsAtMost8s() {
        watch.start()
        now += 8_000L
        watch.rendered()
        watch.start()
        now += 8_000L
        watch.left()
        assertEquals(emptyList<Long>(), emitted)
    }

    @Test fun terminalFailureSuppressesSlowStartOnLaterLeave() {
        watch.start()
        now += 5_000L
        watch.failed()
        now += 10_000L
        watch.left()
        assertEquals(emptyList<Long>(), emitted)
    }

    @Test fun dropSuppressesSlowStart() {
        watch.start()
        now += 15_000L
        watch.drop()
        watch.left()
        assertEquals(emptyList<Long>(), emitted)
    }

    @Test fun aNewStartTracksTheNextPlay() {
        watch.start()
        now += 3_000L
        watch.rendered()
        assertEquals(emptyList<Long>(), emitted)

        watch.start()
        now += 9_200L
        watch.rendered()
        assertEquals(listOf(9_200L), emitted)
    }
}
