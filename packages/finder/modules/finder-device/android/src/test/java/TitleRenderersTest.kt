package cloud.temestudo.finder

import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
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
        var at = -1L
        val inner = Recording { at = it }
        val text = DelayedText(inner) { playback.subtitleDelayMs }
        playback.shiftSubtitles(300)
        text.render(10_000_000, 0)
        assertEquals(9_700_000, at)
        playback.shiftSubtitles(-500)
        text.render(10_000_000, 0)
        assertEquals(10_200_000, at)
    }
}

private class Recording(private val record: (Long) -> Unit) : BaseRenderer(C.TRACK_TYPE_TEXT) {
    override fun getName() = "Recording"
    override fun render(positionUs: Long, elapsedRealtimeUs: Long) = record(positionUs)
    override fun isReady() = true
    override fun isEnded() = false
    override fun supportsFormat(format: Format) = RendererCapabilities.create(C.FORMAT_HANDLED)
}

/** One-second lines through the same clock and cue placement as the player. */
internal class RecordedDialogue(playback: TitlePlayback, vararg startsMs: Long) {
    private var visible: String? = null
    private val output = PlacedCues({ visible = it.cues.firstOrNull()?.text?.toString() }) { playback }
    private val line = listOf(Cue.Builder().setText("Oi").build())
    private val track = Recording { positionUs ->
        val showing = startsMs.any { positionUs / 1000 in it until it + 1000 }
        output.onCues(CueGroup(if (showing) line else emptyList(), positionUs))
    }
    private val renderer = DelayedText(track, playback) { playback.subtitleDelayMs }

    fun at(positionUs: Long): String? {
        renderer.render(positionUs, 0)
        return visible
    }
}
