package cloud.temestudo.finder

import org.json.JSONObject

/**
 * The player settings one Finder playback uses, from the Perfil de reprodução of whoever chose
 * the film (the designated chooser, #1859). Language codes are the player's (`pt-br`, `en`).
 *
 * [subtitlesOnlyWhenAudioDiffers] is the player's forced-subtitle mode: when the audio is in the
 * subtitle language, only forced subtitles show; otherwise the full ones do.
 */
data class FinderPlaybackPlan(
    val audioLanguage: String,
    val fallbackAudioLanguage: String,
    val subtitleLanguage: String,
    val subtitlesOnlyWhenAudioDiffers: Boolean,
    val subtitleSizePercent: Int,
    /** A `finder_subtitle_*` colour resource (DESIGN.md: the same over the video in any theme). */
    val subtitleColor: Int,
    /** Her other subtitle languages, in order (#2047): tried when none is in [subtitleLanguage]. */
    val subtitleFallbacks: List<String> = emptyList()
) {
    /** The player's second audio choice; none when it repeats the first. */
    val secondaryAudioLanguage: String?
        get() = fallbackAudioLanguage.takeIf { it != audioLanguage }

    companion object {
        fun of(chooser: JSONObject): FinderPlaybackPlan {
            return FinderPlaybackPlan(
                audioLanguage = playerLanguage(chooser.getString("preferredAudioLanguage")),
                fallbackAudioLanguage = playerLanguage(chooser.getString("fallbackAudioLanguage")),
                subtitleLanguage = playerLanguage(chooser.getString("subtitleLanguage")),
                subtitlesOnlyWhenAudioDiffers = chooser.getBoolean("subtitlesOnlyWhenAudioDiffers"),
                subtitleSizePercent = when (chooser.getString("subtitleSize")) {
                    "small" -> 80
                    "large" -> 130
                    else -> 100
                },
                subtitleColor = when (chooser.getString("subtitleStyle")) {
                    "yellow" -> R.color.finder_subtitle_yellow
                    "cyan" -> R.color.finder_subtitle_cyan
                    "green" -> R.color.finder_subtitle_green
                    else -> R.color.finder_subtitle_white
                },
                subtitleFallbacks = chooser.optJSONArray("subtitleFallbacks")
                    ?.let { list -> List(list.length()) { playerLanguage(list.optString(it)) } }.orEmpty()
            )
        }

        /** `pt-BR` is the player's `pt-br`; the other Finder codes are already its own. */
        private fun playerLanguage(code: String) = code.trim().lowercase()
    }
}
