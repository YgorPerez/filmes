package cloud.temestudo.finder

import android.media.MediaCodecInfo
import android.media.MediaFormat
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import org.junit.rules.ExternalResource
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodecList

/** The video decoders of the test's device: by default one of 8-bit H.264 in Full HD, as an old TV has. */
class Decoders : ExternalResource() {
    override fun before() = only("video/avc" to MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
    override fun after() = only()

    /** The device has [decoders] alone, each with the one profile. */
    fun only(vararg decoders: Pair<String, Int>) = have(false, 1920, 1080, *decoders)

    /** The same, in [hardware] and up to a size. */
    fun have(hardware: Boolean, width: Int, height: Int, vararg decoders: Pair<String, Int>) {
        ShadowMediaCodecList.reset()
        for ((mime, best) in decoders) ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName("decoder.$mime").setIsHardwareAccelerated(hardware)
            .setCapabilities(MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder()
                .setMediaFormat(MediaFormat.createVideoFormat(mime, width, height))
                .setColorFormats(intArrayOf(MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible))
                .setProfileLevels(arrayOf(MediaCodecInfo.CodecProfileLevel().apply {
                    profile = best
                    level = if (mime == "video/avc") MediaCodecInfo.CodecProfileLevel.AVCLevel41 else if (height > 1088) MediaCodecInfo.CodecProfileLevel.HEVCMainTierLevel51 else 1 shl 10
                })).build()).build())
        MediaCodecUtil.clearDecoderInfoCache()
    }
}
