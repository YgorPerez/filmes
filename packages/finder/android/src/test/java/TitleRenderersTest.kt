package cloud.temestudo.finder

import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.RendererCapabilities
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TitleRenderersTest {
    private class Recording : BaseRenderer(C.TRACK_TYPE_TEXT) {
        var at = -1L
        override fun getName() = "Recording"
        override fun render(positionUs: Long, elapsedRealtimeUs: Long) { at = positionUs }
        override fun isReady() = true
        override fun isEnded() = false
        override fun supportsFormat(format: Format) = RendererCapabilities.create(C.FORMAT_HANDLED)
    }

    @Test fun ffmpegPlaysTheAudioThePhoneCannot() {
        val renderers = TitleRenderers(RuntimeEnvironment.getApplication(), null)
            .createRenderers(Handler(Looper.getMainLooper()), object : androidx.media3.exoplayer.video.VideoRendererEventListener {},
                object : androidx.media3.exoplayer.audio.AudioRendererEventListener {}, {}, {})
        val names = renderers.map { it.javaClass.simpleName }
        assertTrue(names.toString(), "FfmpegAudioRenderer" in names)
        assertTrue(names.toString(), renderers.filter { it.trackType == C.TRACK_TYPE_TEXT }.all { it is DelayedText })
    }

    @Test fun theDelayedTextReadsTheClockLateOrEarly() {
        val playback = TitlePlayback(null)
        val inner = Recording()
        val text = DelayedText(inner) { playback.subtitleDelayMs }
        playback.shiftSubtitles(300)
        text.render(10_000_000, 0)
        assertEquals(9_700_000, inner.at)
        playback.shiftSubtitles(-500)
        text.render(10_000_000, 0)
        assertEquals(10_200_000, inner.at)
    }
}
