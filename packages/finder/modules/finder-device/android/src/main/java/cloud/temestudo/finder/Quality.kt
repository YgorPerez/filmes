package cloud.temestudo.finder

import android.content.Context
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil

/** The TV's quality setting: highest resolution, HDR or not, and a size cap (0 is none). */
data class FinderQualityPreference(
    val maxResolution: Int = 2160,
    val hdr: Boolean = true,
    val maxSizeGb: Double = 0.0
) {
    /** The Pessoa's Qualidade (`maxResolution` of her playback profile) can only
     * lower the device's limit; 0 is Auto, the device's own. */
    fun limit(profile: Int) = if (profile > 0) minOf(profile, maxResolution) else maxResolution
}

/** The resolutions the device settings offer (`MAX_QUALITIES` in settings.ts). */
val MAX_RESOLUTIONS = setOf(2160, 1080, 720, 480)

/**
 * The highest resolution this device starts with, until someone sets one (#4094): Full HD where no hardware decoder says
 * it reads a 4K film. Those files are nearly all HEVC, and in software they play at about a frame a second. A device
 * with no hardware decoder at all says nothing of itself.
 */
internal fun startingResolution(): Int {
    fun hardware(mime: String) = try {
        MediaCodecUtil.getDecoderInfos(mime, false, false).filter { it.hardwareAccelerated }
    } catch (_: MediaCodecUtil.DecoderQueryException) {
        // The device did not answer: it is as one that says nothing, and the player tells why a file does not play.
        emptyList()
    }
    val hevc = hardware(MimeTypes.VIDEO_H265)
    val reads = hevc.any { it.isVideoSizeAndRateSupportedV21(3840, 2160, 24.0) }
    return if (reads || hevc.isEmpty() && hardware(MimeTypes.VIDEO_H264).isEmpty()) 2160 else 1080
}

class FinderQualitySettings(context: Context) {
    private val prefs = context.getSharedPreferences("finder_quality", Context.MODE_PRIVATE)

    fun read() = FinderQualityPreference(
        maxResolution = if (prefs.contains(MAX_RESOLUTION)) prefs.getInt(MAX_RESOLUTION, 2160) else startingResolution(),
        hdr = prefs.getBoolean(HDR, true),
        maxSizeGb = prefs.getFloat(MAX_SIZE_GB, 0f).toDouble()
    )

    fun write(value: FinderQualityPreference) {
        val saved = prefs.edit()
            .putInt(MAX_RESOLUTION, value.maxResolution)
            .putBoolean(HDR, value.hdr)
            .putFloat(MAX_SIZE_GB, value.maxSizeGb.toFloat())
            .commit()
        check(saved) { "Device quality could not be saved" }
    }

    private companion object {
        const val MAX_RESOLUTION = "max_resolution"
        const val HDR = "hdr"
        const val MAX_SIZE_GB = "max_size_gb"
    }
}
