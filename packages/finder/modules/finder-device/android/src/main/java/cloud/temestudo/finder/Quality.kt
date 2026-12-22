package cloud.temestudo.finder

import android.content.Context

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

class FinderQualitySettings(context: Context) {
    private val prefs = context.getSharedPreferences("finder_quality", Context.MODE_PRIVATE)

    fun read() = FinderQualityPreference(
        maxResolution = prefs.getInt(MAX_RESOLUTION, 2160),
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
