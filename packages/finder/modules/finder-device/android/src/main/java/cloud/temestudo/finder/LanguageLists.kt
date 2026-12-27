package cloud.temestudo.finder

import org.json.JSONObject

/** The item of her audio list that stands for the languages a title was made in. */
internal const val ORIGINAL = "original"

/** The languages a file is taken to speak, of the [audio] it says. English that the server only [assumed] is none on a
 * title made in another language. */
internal fun spokenAudio(audio: List<String>, assumed: Boolean, original: List<String>): List<String> =
    if (assumed && original.none { language(it) == language("en") }) emptyList() else audio

/**
 * Her two language lists (#3937): which audio and which subtitles start by themselves, and in what order. "Só estes"
 * ([onlyAudio], [onlySubtitles]) leaves no other language to start. The website has the same rule
 * (packages/finder/language-lists.ts), and both tests read language-lists-golden.json.
 */
data class LanguageLists(
    /** `original` or a language, as Reprodução lists them. */
    val audio: List<String>,
    val onlyAudio: Boolean = false,
    val subtitles: List<String> = emptyList(),
    val onlySubtitles: Boolean = false,
) {
    /** Her audio languages for one title: `original` gives its place to the ones it was made in, none when nobody knows them. */
    fun audioOrder(original: List<String>): List<String> =
        audio.flatMap { if (it == ORIGINAL) original.filter(::namesLanguage) else listOf(it) }.distinctBy(::language)

    /** Whether audio in one of the languages [spoken] may start by itself. With none it does only with "Só estes" off. */
    fun acceptsAudio(spoken: List<String>, original: List<String>): Boolean =
        !onlyAudio || audioOrder(original).any { code -> spoken.any { namesLanguage(it) && language(it) == language(code) } }

    /** The same for a subtitle, a forced one too. */
    fun acceptsSubtitle(tag: String): Boolean = !onlySubtitles || subtitles.any { language(it) == language(tag) }

    companion object {
        /** The lists of a Perfil de reprodução; one the server or the phone kept from before has only the pair of audio languages. */
        fun of(profile: JSONObject?): LanguageLists {
            fun one(field: String) = listOfNotNull(profile?.optString(field)?.takeIf { it.isNotBlank() })
            return LanguageLists(
                profile?.optJSONArray("audioLanguages")?.strings()
                    ?: (one("preferredAudioLanguage") + one("fallbackAudioLanguage")).distinct(),
                profile?.optBoolean("onlyAudioLanguages") == true,
                one("subtitleLanguage") + profile?.optJSONArray("subtitleFallbacks").strings(),
                profile?.optBoolean("onlySubtitleLanguages") == true,
            )
        }
    }
}
