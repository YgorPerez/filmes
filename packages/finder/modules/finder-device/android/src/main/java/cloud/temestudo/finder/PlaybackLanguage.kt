package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * The audio language one play asks the resolver for (#2607), in the web's order (`preferredFirst`, #2578).
 * An automatic play asks for the profile's language first; once its files run out, and only if one of
 * them was tried, the list is refreshed once for it; then any language plays, with the profile's still
 * the one the resolver ranks first. A Perfil that asks for the original asks for the title's own
 * language from the moment an answer says which it is ([learn], #2702).
 * A language she [picked] in the player (#2636) takes the profile's place in that order.
 */
internal class PlaybackLanguage(profile: JSONObject?, val picked: String? = null) {
    /** The profile's audio language, sent on every resolve so the resolver ranks by it. */
    val profile: String? = profile?.optString("preferredAudioLanguage")?.takeIf { it.isNotBlank() }
    /** The language the play looks for first: the one she picked, else the profile's, unless it is the original. */
    val preferred: String? get() = picked ?: profile?.takeIf { it != "original" } ?: original
    private var original: String? = null

    private enum class Step { PREFERRED, REFRESHED, ANY }
    private var step = if (preferred == null) Step.ANY else Step.PREFERRED
    private var tried = false

    /** The language the next automatic request asks for; none once it ran out. */
    val requested: String? get() = preferred?.takeIf { step != Step.ANY }

    /**
     * Puts the languages on a resolver request. With [asking] false (a source she picks herself, or
     * the file that played last) the request asks for no language.
     */
    fun write(body: JSONObject, asking: Boolean): JSONObject {
        profile?.let { body.put("audio", it) }
        if (asking) requested?.let { body.put("requestedAudio", it) }
        avoided?.let { body.put("avoidAudio", it) }
        return body
    }

    /**
     * The title's original languages, as the resolver told them: a play that asks for the original
     * looks for the one its files speak. False when it learned nothing.
     */
    fun learn(codes: JSONArray?, details: JSONArray?): Boolean {
        if (picked != null || profile != "original" || original != null) return false
        val known = List(codes?.length() ?: 0) { codes!!.optString(it) }.filter { it.isNotBlank() }
        original = known.firstOrNull { spokenBy(details, it) } ?: known.firstOrNull() ?: return false
        step = Step.PREFERRED
        return true
    }

    /** No file speaks it: any language plays. */
    fun giveUp() {
        step = Step.ANY
    }

    /** The language she stopped waiting for: its files go behind the others in this play. */
    var avoided: String? = null
        private set

    /** "Assistir em outro idioma" (#2703). */
    fun avoid() {
        avoided = preferred
        giveUp()
    }

    /** A file was offered to the device: one the request [asked] in the language, or one whose [audio] speaks it. */
    fun offered(asked: Boolean, audio: JSONArray?) {
        if (step != Step.PREFERRED) return
        if (asked || speaks(audio)) tried = true
    }

    /**
     * The requested language has no file left. True when the list is to be refreshed once for it:
     * a file in it was tried and it was not refreshed yet. Otherwise any language plays from now on.
     */
    fun ranOut(): Boolean {
        if (step == Step.PREFERRED && tried) {
            step = Step.REFRESHED
            return true
        }
        step = Step.ANY
        return false
    }

    /** The refreshed list, read: whether it brought a new file in the language. With none, any language plays. */
    fun refreshed(details: JSONArray?, excluded: Set<String>): Boolean {
        val unseen = details != null && (0 until details.length()).any { i ->
            val detail = details.optJSONObject(i) ?: return@any false
            val file = detail.optString("fileId")
            file.isNotBlank() && file !in excluded && speaks(detail.optJSONArray("audio"))
        }
        if (!unseen) step = Step.ANY
        return unseen
    }

    fun speaks(audio: JSONArray?) = preferred?.let { speaksLanguage(audio, it) } == true

    /** Whether one of the listed files speaks [code]. */
    fun spokenBy(details: JSONArray?, code: String) = (0 until (details?.length() ?: 0)).any {
        speaksLanguage(details!!.optJSONObject(it)?.optJSONArray("audio"), code)
    }
}

/** The engine's `AUDIO_LANGUAGES`, the languages Idioma do áudio offers (`LANGUAGES` in packages/finder/settings.ts). */
internal val AUDIO_LANGUAGES = listOf("pt-BR", "en", "es", "fr", "de", "it", "ja", "ko", "zh", "ru", "hi", "ar")

/**
 * Idioma do áudio (#2636): the languages a play can ask the resolver for, the one it asks for now
 * checked; a pick asks for it. What this file and the other sources have is above, in Voz (#3185).
 */
internal fun languageSection(wanted: String?, pick: (String) -> Unit): PanelSection {
    val chosen = wanted?.let(::language)
    return PanelSection("language", "Idioma do áudio", AUDIO_LANGUAGES.map { code ->
        PanelChoice(languageName(code), language(code) == chosen) { pick(code) }
    }, note = "Escolha o idioma e o Finder procura uma fonte com ele.")
}

/**
 * Legenda before the title opens (#3466): the file's tracks are not known yet, so she chooses a language, the
 * profile's first, or none. It holds for this viewing.
 */
internal fun captionSection(playback: TitlePlayback, pick: (String) -> Unit): PanelSection {
    val hers = playback.plan?.let { listOf(it.subtitleLanguage) + it.subtitleFallbacks }.orEmpty()
    val off = playback.subtitleChoice == NO_CAPTIONS
    val chosen = (playback.askedCaption ?: hers.firstOrNull())?.takeUnless { off }?.let(::language)
    return PanelSection("subtitles", "Legenda", listOf(PanelChoice("Desligada", off) { pick(NO_CAPTIONS) }) +
        (hers + AUDIO_LANGUAGES).filter { it.isNotBlank() }.distinctBy(::language).map { code ->
            PanelChoice(languageName(code), language(code) == chosen) { pick(code) }
        }, note = "Vale assim que o vídeo começar.")
}
