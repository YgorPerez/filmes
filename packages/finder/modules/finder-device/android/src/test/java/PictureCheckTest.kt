package cloud.temestudo.finder

import android.app.Application
import android.media.MediaCodecInfo.CodecProfileLevel
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Which pictures this device decodes, and how long one that does not come is waited for (#3916). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PictureCheckTest {
    @get:Rule val decoders = Decoders()

    private fun picture(mime: String, codecs: String?, width: Int = 1920, height: Int = 1080) =
        Format.Builder().setSampleMimeType(mime).setCodecs(codecs).setWidth(width).setHeight(height).build()

    @Test fun aDecoderOfEightBitsReadsNoMore() {
        decoders.only(MimeTypes.VIDEO_H264 to CodecProfileLevel.AVCProfileHigh, MimeTypes.VIDEO_H265 to CodecProfileLevel.HEVCProfileMain,
            MimeTypes.VIDEO_AV1 to CodecProfileLevel.AV1ProfileMain8, MimeTypes.VIDEO_VP9 to CodecProfileLevel.VP9Profile0)
        val said = mapOf(
            picture(MimeTypes.VIDEO_H264, "avc1.640028") to true,
            picture(MimeTypes.VIDEO_H264, "avc1.6E0028") to false,
            picture(MimeTypes.VIDEO_H265, "hvc1.1.6.L120.B0") to true,
            picture(MimeTypes.VIDEO_H265, "hvc1.2.4.L120.B0") to false,
            picture(MimeTypes.VIDEO_AV1, "av01.0.08M.08") to true,
            picture(MimeTypes.VIDEO_AV1, "av01.0.08M.10") to false,
            picture(MimeTypes.VIDEO_VP9, "vp09.00.40.08") to true,
            picture(MimeTypes.VIDEO_VP9, "vp09.02.40.10") to false)
        for ((format, reads) in said) assertEquals(format.codecs, reads, decodes(format))
    }

    @Test fun onlyDolbyVisionWithALayerForAnotherDecoderIsRead() {
        decoders.only(MimeTypes.VIDEO_H265 to CodecProfileLevel.HEVCProfileMain10)
        assertEquals(true, decodes(picture(MimeTypes.VIDEO_DOLBY_VISION, "dvhe.08.06")))
        assertEquals(false, decodes(picture(MimeTypes.VIDEO_DOLBY_VISION, "dvhe.05.06")))
        decoders.only()
        assertEquals(false, decodes(picture(MimeTypes.VIDEO_DOLBY_VISION, "dvhe.08.06")))
    }

    /** A size or a level above what the decoder says, a lower profile it does not name, or a file that names none. */
    @Test fun whatMayPlayIsTried() {
        for (format in listOf(picture(MimeTypes.VIDEO_H264, "avc1.640034", 3840, 2160), picture(MimeTypes.VIDEO_H264, "avc1.4D0028"),
            picture(MimeTypes.VIDEO_H264, "avc1.42E01E"), picture(MimeTypes.VIDEO_H264, null)))
            assertEquals("${format.codecs}", true, decodes(format))
        decoders.only(MimeTypes.VIDEO_H265 to CodecProfileLevel.HEVCProfileMain10HDR10)
        assertEquals(true, decodes(picture(MimeTypes.VIDEO_H265, "hvc1.2.4.L120.B0")))
    }

    private fun PictureWatch.after(ms: Long, playing: Boolean = false, held: Boolean = false) =
        (1L..ms / 500).firstNotNullOfOrNull { missing(it * 500, playing, held) }

    @Test fun soundAloneIsLeftInSecondsAndASlowDecoderIsWaitedFor() {
        assertNull(PictureWatch().after(5_000, playing = true))
        assertNotNull(PictureWatch().after(6_000, playing = true))
        assertNull(PictureWatch().after(15_000, held = true))
        assertNotNull(PictureWatch().after(16_000, held = true))
        assertNull(PictureWatch().after(60_000))
        assertNull(PictureWatch().apply { shown = true }.after(60_000, playing = true))
    }

    /** What [frames] drawn in each half second come to, over [seconds]. */
    private fun PictureWatch.draws(seconds: Int, from: Long = 0, frames: (Int) -> Int?): Any? {
        var drawn = 0
        return (1..seconds * 2).firstNotNullOfOrNull { look -> crawling(from + look * 500L, frames(look)?.let { drawn += it; drawn }) }
    }

    @Test fun aPictureThatDoesNotFollowTheSoundIsLeft() {
        fun watch() = PictureWatch().apply { shown = true }
        assertNull(watch().draws(9) { it % 2 })
        assertNotNull(watch().draws(12) { it % 2 })
        assertNull("a film", watch().draws(60) { 12 })
        assertNull("one that drops half its frames", watch().draws(60) { 6 })
        assertNull("a moment of trouble", watch().draws(60) { if (it in 20..28) 0 else 12 })
        assertNull("paused or out of sight", watch().draws(60) { null })
        assertNull("paused now and then", watch().draws(60) { if (it % 10 == 0) null else 0 })
    }

    @Test fun aDeviceStartsWithWhatItsHardwareReads() {
        val hevc = MimeTypes.VIDEO_H265 to CodecProfileLevel.HEVCProfileMain10
        val avc = MimeTypes.VIDEO_H264 to CodecProfileLevel.AVCProfileHigh
        decoders.have(true, 1920, 1088, hevc, avc)
        assertEquals(1080, startingResolution())
        decoders.have(true, 1920, 1088, avc)
        assertEquals(1080, startingResolution())
        decoders.have(true, 3840, 2160, hevc, avc)
        assertEquals(2160, startingResolution())
        decoders.only(hevc, avc)
        assertEquals("nothing in hardware", 2160, startingResolution())
    }
}
