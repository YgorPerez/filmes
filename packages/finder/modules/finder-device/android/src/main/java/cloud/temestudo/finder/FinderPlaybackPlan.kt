package cloud.temestudo.finder

import org.json.JSONObject

/**
 * The player settings one Finder playback uses, from the Perfil de reprodução of whoever chose
 * the film (the designated chooser, #1859).
 *
 * [subtitlesOnlyWhenAudioDiffers] is the player's forced-subtitle mode: when the audio is in the
 * subtitle language, only forced subtitles show; otherwise the full ones do.
 */
data class FinderPlaybackPlan(
    /** Her languages in order, with "Só estes" (#3937). */
    val lists: LanguageLists,
    val subtitlesOnlyWhenAudioDiffers: Boolean,
    /** The Aparência da legenda (#2057). */
    val appearance: SubtitleAppearance = SubtitleAppearance(),
) {
    companion object {
        fun of(chooser: JSONObject) = FinderPlaybackPlan(
            lists = LanguageLists.of(chooser),
            subtitlesOnlyWhenAudioDiffers = chooser.getBoolean("subtitlesOnlyWhenAudioDiffers"),
            appearance = SubtitleAppearance.of(chooser),
        )
    }
}
