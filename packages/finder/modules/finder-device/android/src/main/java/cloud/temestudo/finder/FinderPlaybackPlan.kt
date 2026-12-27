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
    /** The Aparência da legenda (#2057). */
    val appearance: SubtitleAppearance = SubtitleAppearance(),
    /** Her other subtitle languages, in order (#2047): tried when none is in [subtitleLanguage]. */
    val subtitleFallbacks: List<String> = emptyList(),
    /** Her languages in order, with "Só estes" (#3937). */
    val lists: LanguageLists = LanguageLists(listOf(audioLanguage, fallbackAudioLanguage).distinct(),
        subtitles = (listOf(subtitleLanguage) + subtitleFallbacks).filter { it.isNotBlank() }),
) {
    companion object {
        fun of(chooser: JSONObject): FinderPlaybackPlan {
            return FinderPlaybackPlan(
                audioLanguage = playerLanguage(chooser.getString("preferredAudioLanguage")),
                fallbackAudioLanguage = playerLanguage(chooser.getString("fallbackAudioLanguage")),
                subtitleLanguage = playerLanguage(chooser.getString("subtitleLanguage")),
                subtitlesOnlyWhenAudioDiffers = chooser.getBoolean("subtitlesOnlyWhenAudioDiffers"),
                appearance = SubtitleAppearance.of(chooser),
                subtitleFallbacks = chooser.optJSONArray("subtitleFallbacks")
                    ?.let { list -> List(list.length()) { playerLanguage(list.optString(it)) } }.orEmpty(),
                lists = LanguageLists.of(chooser),
            )
        }

        /** `pt-BR` is the player's `pt-br`; the other Finder codes are already its own. */
        private fun playerLanguage(code: String) = code.trim().lowercase()
    }
}
