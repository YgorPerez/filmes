package cloud.temestudo.finder

import android.content.Context
import org.json.JSONObject

/** A manual voice applies across episodes, never across profiles or shows. The local copy
 * covers the next episode while the server and the list of profiles catch up. */
internal class AnimeAudio(context: Context, person: String, private val show: String?) {
    private val preferences = context.getSharedPreferences("anime-audio", Context.MODE_PRIVATE)
    private val key = "$person/$show"
    private var shared: String? = null

    fun profile(base: JSONObject): JSONObject {
        shared = show?.let { base.optJSONObject("animeVoices")?.optString(it) }?.takeIf { it.isNotBlank() }
        val saved = if (show == null || preferences.getString("$key/shared", null) != shared) null else preferences.getString(key, null)
        val default = if (base.optString("animeAudio") == "dubbed") base.getString("subtitleLanguage") else "original"
        return JSONObject(base.toString()).put("preferredAudioLanguage", saved ?: shared ?: default).put("animePlayback", true)
    }

    fun synced(language: String) {
        if (show != null && preferences.getString(key, null) == language)
            preferences.edit().remove(key).remove("$key/shared").apply()
    }

    fun keep(language: String) {
        if (show != null) preferences.edit().putString(key, language).putString("$key/shared", shared).apply()
    }
}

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
    val animeAudio: Boolean = false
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
                appearance = SubtitleAppearance.of(chooser),
                animeAudio = chooser.optBoolean("animePlayback"),
                subtitleFallbacks = chooser.optJSONArray("subtitleFallbacks")
                    ?.let { list -> List(list.length()) { playerLanguage(list.optString(it)) } }.orEmpty()
            )
        }

        /** `pt-BR` is the player's `pt-br`; the other Finder codes are already its own. */
        private fun playerLanguage(code: String) = code.trim().lowercase()
    }
}
