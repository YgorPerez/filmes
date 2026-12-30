package cloud.temestudo.finder

import android.app.Application
import android.media.MediaFormat
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.mediacodec.MediaCodecRenderer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodecList
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TitleRenderersTest {
    @Test fun ffmpegPlaysTheAudioThePhoneCannot() {
        val renderers = TitleRenderers(RuntimeEnvironment.getApplication(), null)
            .createRenderers(Handler(Looper.getMainLooper()), object : androidx.media3.exoplayer.video.VideoRendererEventListener {},
                object : androidx.media3.exoplayer.audio.AudioRendererEventListener {}, {}, {})
        val names = renderers.map { it.name }
        assertTrue(names.toString(), "FfmpegAudioRenderer" in names)
        assertTrue(names.toString(), renderers.filter { it.trackType == C.TRACK_TYPE_TEXT }.all { it is DelayedText })
    }

    @Test fun mp3SkipsTheDecoderThatTakesThePictureDown() {
        for (backstage in listOf(null, Backstage(RuntimeEnvironment.getApplication()))) {
            soundDecoders("audio/mpeg", "c2.mtk.mp3.decoder", "c2.android.mp3.decoder")
            assertEquals(listOf("c2.android.mp3.decoder", "c2.mtk.mp3.decoder"), asked("audio/mpeg", backstage))
            // Alone, it still beats silence.
            soundDecoders("audio/mpeg", "c2.mtk.mp3.decoder")
            assertEquals(listOf("c2.mtk.mp3.decoder"), asked("audio/mpeg", backstage))
            // Any other keeps the phone's order.
            soundDecoders("audio/mp4a-latm", "c2.mtk.aac.decoder", "c2.android.aac.decoder")
            assertEquals(listOf("c2.mtk.aac.decoder", "c2.android.aac.decoder"), asked("audio/mp4a-latm", backstage))
        }
    }

    /** The decoders of [mime], in the order that the sound renderer of a player goes through them. */
    private fun asked(mime: String, backstage: Backstage?): List<String> {
        val sound = TitleRenderers(RuntimeEnvironment.getApplication(), null, backstage)
            .createRenderers(Handler(Looper.getMainLooper()), object : androidx.media3.exoplayer.video.VideoRendererEventListener {},
                object : androidx.media3.exoplayer.audio.AudioRendererEventListener {}, {}, {})
            .filterIsInstance<SoundRenderer>().map { ReflectionHelpers.getField<Renderer>(it, "renderer") }
            .filterIsInstance<MediaCodecRenderer>().single()
        val selector = ReflectionHelpers.getField<MediaCodecSelector>(sound, "mediaCodecSelector")
        return selector.getDecoderInfos(mime, false, false).map { it.name }
    }

    private fun soundDecoders(mime: String, vararg names: String) {
        ShadowMediaCodecList.reset()
        for (name in names) ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName(name).setIsHardwareAccelerated("mtk" in name)
            .setCapabilities(MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder()
                .setMediaFormat(MediaFormat.createAudioFormat(mime, 48_000, 2)).build()).build())
        MediaCodecUtil.clearDecoderInfoCache()
    }

    @After fun noDecoders() {
        ShadowMediaCodecList.reset()
        MediaCodecUtil.clearDecoderInfoCache()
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
