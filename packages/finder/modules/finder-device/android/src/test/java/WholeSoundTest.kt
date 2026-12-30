package cloud.temestudo.finder

import android.app.Application
import android.media.AudioTrack
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowAudioTrack

/** The decoder is flushed while Media3's own sink still holds a part of its last buffer (#5520). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [WholeSoundTest.Busy::class])
class WholeSoundTest {
    /** An output that takes half of what it is given at once, as one that is almost full. */
    @Implements(AudioTrack::class)
    class Busy : ShadowAudioTrack() {
        @Implementation override fun native_write_native_bytes(buffer: ByteBuffer, from: Int, size: Int, format: Int, wait: Boolean) =
            if (size > 4_000) size / 8 * 4 else size
    }

    private val pcm = Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
        .setChannelCount(2).setSampleRate(48_000).build()

    private fun sound(bytes: Int) = ByteBuffer.allocateDirect(bytes).order(ByteOrder.LITTLE_ENDIAN)

    private fun media3() = DefaultAudioSink.Builder(RuntimeEnvironment.getApplication()).build().also { it.configure(pcm, 0, null) }

    /** Leaves [sink] with a part of a buffer, and says when the next one is due. */
    private fun fill(sink: AudioSink): Long {
        // The first goes whole into the sink's own processing, and holds back the second.
        sink.handleBuffer(sound(48_000), 0, 1)
        assertFalse(sink.handleBuffer(sound(48_000), 250_000, 1))
        return 500_000
    }

    @Test fun media3AloneRefusesTheNextBuffer() {
        val sink = media3()
        val next = fill(sink)
        assertThrows(IllegalArgumentException::class.java) { sink.handleBuffer(sound(480), next, 1) }
    }

    @Test fun theSoundGoesOnFromTheNextBuffer() {
        var restarts = 0
        val sink = WholeSound(media3()) { restarts++ }
        val next = fill(sink)
        assertTrue(sink.handleBuffer(sound(480), next, 1))
        assertEquals(1, restarts)
        assertTrue(sink.handleBuffer(sound(480), next + 2_500, 1))
        assertEquals(1, restarts)
    }

    @Test fun aSeekIsNoRestart() {
        var restarts = 0
        val sink = WholeSound(media3()) { restarts++ }
        fill(sink)
        sink.flush()
        assertTrue(sink.handleBuffer(sound(480), 0, 1))
        assertEquals(0, restarts)
    }

    @Test fun theSameBufferGoesOn() {
        var restarts = 0
        var flushes = 0
        var full = true
        val sink = WholeSound(object : ForwardingAudioSink(media3()) {
            override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int) = !full
            override fun flush() { flushes++ }
        }) { restarts++ }
        val buffer = sound(480)
        repeat(3) { sink.handleBuffer(buffer, 0, 1) }
        full = false
        assertTrue(sink.handleBuffer(buffer, 0, 1))
        assertTrue(sink.handleBuffer(sound(480), 2_500, 1))
        assertEquals(0 to 0, restarts to flushes)
    }

    /** The stream info of a film's FLAC: frames of 4096 samples, 8 channels of 24 bits at 48 kHz. */
    private val info = "fLaC".toByteArray() + byteArrayOf(0x80.toByte(), 0, 0, 34, 0x10, 0, 0x10, 0, 0, 0, 0, 0, 0, 0,
        0x0B, 0xB8.toByte(), 0x0F, 0x70) + ByteArray(20)

    @Test fun theDecoderHasRoomForTheLargestFlacSample() {
        val flac = Format.Builder().setSampleMimeType(MimeTypes.AUDIO_FLAC).setInitializationData(listOf(info)).build()
        // The one that stopped the film had 36751 bytes, for 32768 of room.
        assertEquals(4096 * 8 * 3 + 1024, flacInput(flac))
        assertNull(flacInput(flac.buildUpon().setInitializationData(emptyList()).build()))
        assertNull(flacInput(pcm))
    }
}
