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
        val audio = saved ?: shared ?: default
        val order = listOf(audio) + LanguageLists.of(base).audio
        return JSONObject(base.toString()).put("preferredAudioLanguage", audio)
            .put("audioLanguages", org.json.JSONArray(order.distinct())).put("animePlayback", true)
    }

    companion object {
        /** Whether the title of this [card] has a voice of its own for this [profile]: Dublado or Legendado, for anime. */
        fun owns(card: JSONObject?, profile: JSONObject?) =
            card?.optBoolean("anime") == true && profile?.optString("animeAudio") in listOf("dubbed", "subtitled")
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
    val animeAudio: Boolean = false
) {
    companion object {
        fun of(chooser: JSONObject) = FinderPlaybackPlan(
            lists = LanguageLists.of(chooser),
            subtitlesOnlyWhenAudioDiffers = chooser.getBoolean("subtitlesOnlyWhenAudioDiffers"),
            appearance = SubtitleAppearance.of(chooser),
            animeAudio = chooser.optBoolean("animePlayback"),
        )
    }
}
