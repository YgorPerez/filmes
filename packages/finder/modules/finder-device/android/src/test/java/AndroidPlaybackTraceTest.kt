package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime
import cloud.temestudo.finder.AndroidPlaybackTrace.Audio
import cloud.temestudo.finder.AndroidPlaybackTrace.Device
import cloud.temestudo.finder.AndroidPlaybackTrace.Kind
import cloud.temestudo.finder.AndroidPlaybackTrace.Resources
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class AndroidPlaybackTraceTest {
    private var time = 8000L
    private val format = Format.Builder().build()
    private fun position(ms: Long) = EventTime(time, Timeline.EMPTY, 0, null, ms, Timeline.EMPTY, 0, null, ms, 0)

    private fun AndroidPlaybackTrace.Source.play(ms: Long) {
        onPlaybackStateChanged(position(ms), Player.STATE_BUFFERING)
        time += 150
        onPlaybackStateChanged(position(ms), Player.STATE_READY)
        onVideoFrameAboutToBeRendered(ms * 1000, 0, format, null)
        time += 20
        onAudioPositionAdvancing(position(ms), 0)
        audioWrite()
        time += 20
        onVideoFrameAboutToBeRendered((ms + 40) * 1000, 0, format, null)
        look()
    }

    // The offline runner accepts only the numeric summary from this invocation.
    @Test fun playbackLabControls() {
        val rows = mutableListOf<String>()
        for (device in Device.values()) for (impaired in listOf(false, true)) {
            val trace = AndroidPlaybackTrace(device) { time }
            trace.open(0, Audio.ORIGINAL, true) { it / 40000 }.play(0)
            if (device != Device.PHONE) {
                trace.remote(1)
                time += 32
                trace.focus(1)
            }
            val next = trace.open(800, Audio.ORIGINAL, false) { it / 40000 }
            next.play(800)
            if (impaired) next.onDroppedVideoFrames(position(840), 4, 160)
            trace.sample(Resources(512000, 200, 0))
            val report = trace.report()
            assertTrue(report.gaps.isEmpty())
            assertFalse(report.incompatibleAudio)
            val events = report.events
            assertEquals(false, events.single { it.kind == Kind.SWITCH }.ptBr)
            assertEquals(listOf(0L, 1L, 20L, 21L), events.filter { it.kind == Kind.FRAME }.map { it.frameId })
            val drops = events.sumOf { it.count ?: 0 }
            assertEquals(if (impaired) 4 else 0, drops)
            val focus = events.singleOrNull { it.kind == Kind.FOCUS }?.durationMs
            val motion = events.last { it.kind == Kind.MOVING }.atMs
            rows += "$device,$impaired,$motion,$drops,${focus ?: -1}"
        }
        System.getenv("PLAYBACK_LAB_ROWS")?.let { java.io.File(it).writeText(rows.joinToString("\n")) }
    }

    @Test fun phoneKeepsOriginalWithoutCaptionsAcrossSwitch() {
        val trace = AndroidPlaybackTrace(Device.PHONE) { time }
        val first = trace.open(0, Audio.ORIGINAL, true) { it / 40000 }
        first.play(0)
        trace.sample(Resources(512000, 200, 0))
        val next = trace.open(40, Audio.ORIGINAL, false)
        first.onDroppedVideoFrames(position(40), 8, 200)
        next.play(40)
        next.onDroppedVideoFrames(position(80), 2, 80)
        next.onAudioUnderrun(position(80), 1024, 40, 65)
        time += 1200
        next.look()
        val report = trace.report()
        assertEquals(1, report.version)
        assertFalse(report.hardwareVerified)
        assertFalse(report.incompatibleAudio)
        assertTrue(report.gaps.isEmpty())
        val events = report.events
        assertEquals(listOf(0L, 190L), events.filter { it.audio != null }.map { it.atMs })
        assertEquals(false, events.single { it.kind == Kind.SWITCH }.ptBr)
        val frames = events.filter { it.kind == Kind.FRAME }
        assertEquals(listOf(0L, 40L, 40L, 80L), frames.map { it.mediaMs })
        assertEquals(listOf(0L, 1L, null, null), frames.map { it.frameId })
        assertEquals(listOf(170L, 360L), events.filter { it.kind == Kind.AUDIO_ADVANCING }.map { it.atMs })
        assertEquals(listOf(150L, 340L), events.filter { it.kind == Kind.READY }.map { it.atMs })
        assertEquals(2, events.single { it.kind == Kind.DROPPED }.count)
        assertEquals(65L, events.single { it.kind == Kind.UNDERRUN }.durationMs)
        assertEquals(380L, events.single { it.kind == Kind.STILL }.atMs)
        assertEquals(Resources(512000, 200, 0), events.single { it.kind == Kind.RESOURCES }.resources)
    }

    @Test fun tvFocusLatencyDoesNotHideUnansweredInputOrAnInterruptedSwitch() {
        for (device in listOf(Device.ANDROID_TV, Device.FIRE_TV)) {
            val trace = AndroidPlaybackTrace(device) { time }
            trace.open(0, Audio.ORIGINAL, false).play(0)
            trace.remote(1)
            time += 10
            trace.remote(2)
            time += 32
            trace.focus(2)
            trace.sample(Resources(123, 20, null))
            trace.open(40, Audio.DUB, true).onPlaybackStateChanged(position(40), Player.STATE_BUFFERING)
            val report = trace.report()
            assertEquals(32L, report.events.single { it.kind == Kind.FOCUS }.durationMs)
            assertTrue(report.incompatibleAudio)
            assertTrue("missing focus 1" in report.gaps)
            assertTrue("thermal unavailable" in report.gaps)
            assertTrue("buffer still open" in report.gaps)
            assertTrue("at 232ms: missing FRAME" in report.gaps)
            assertTrue("at 232ms: missing AUDIO_ADVANCING" in report.gaps)
        }
    }

    @Test fun recoveryCannotFillTheFirstSourcesGapsOrMoveTheClockBackwards() {
        val trace = AndroidPlaybackTrace(Device.PHONE) { time }
        val first = trace.open(0, Audio.UNKNOWN, false)
        time += 100
        first.audioWrite()
        time += 50
        trace.open(0, Audio.ORIGINAL, false).play(0)
        val report = trace.report()
        assertTrue("unverified original audio" in report.gaps)
        assertTrue("at 0ms: missing AUDIO_ADVANCING" in report.gaps)
        assertTrue("missing resources" in report.gaps)
        assertTrue(report.events.zipWithNext().all { (a, b) -> a.atMs <= b.atMs })
        time--
        assertThrows(IllegalArgumentException::class.java) { trace.remote(3) }
    }
}
