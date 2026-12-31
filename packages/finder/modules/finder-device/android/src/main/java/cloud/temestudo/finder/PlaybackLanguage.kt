package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * The audio language one play asks the resolver for (#2607), in the web's order (`preferredFirst`, #2578).
 * An automatic play asks for the profile's language first; once its files run out, and only if one of
 * them was tried, the list is refreshed once for it; then any language plays, with the profile's still
 * the one the resolver ranks first. A Perfil that asks for the original asks for the title's own
 * language from the moment an answer says which it is ([learn], #2702).
 * A language she [picked] in the player (#2636) takes the profile's place in that order. One she [accepted] when
 * none of hers was found (#3940) goes ahead of hers, and "Só estes" still leaves out all the others. So does one she
 * picked in an [earlier] title of this viewing (#3936), after what she accepted in this one.
 */
internal class PlaybackLanguage(profile: JSONObject?, picked: String? = null, private val accepted: String? = null,
                                private val earlier: Boolean = false) {
    val picked: String? = picked.takeUnless { earlier && accepted != null }
    /** The profile's audio language, sent on every resolve so the resolver ranks by it. */
    val profile: String? = profile?.optString("preferredAudioLanguage")?.takeIf { it.isNotBlank() }
    /** What the play was opened for, `original` too: Voz marks that language in a file that says two (#3939). */
    val asked: String? get() = picked ?: accepted ?: profile

    /** The one she picked or accepted in this title: a quality she picks after it keeps it, and no other plays (#4669). */
    val held: String? get() = picked.takeUnless { earlier } ?: accepted

    /** The language of a row marked `só em` that she picked: the first of this playback alone, before a voice of hers too,
     * and "Só estes" lets it in (#4669). */
    var marked: String? = null

    /** The language the play looks for first: the one she picked or accepted, else the profile's, unless it is the original. */
    val preferred: String? get() = picked ?: accepted ?: profile?.takeIf { it != "original" } ?: original
    private var original: String? = null

    private val lists = LanguageLists.of(profile).let { hers ->
        hers.copy(audio = (listOfNotNull(accepted, picked.takeIf { earlier }) + hers.audio).distinctBy(::language))
    }
    /** The title's original languages, once an answer said them. */
    var originals: List<String> = emptyList()
        private set
    /** Whether only her languages may start by themselves (#3937): "Só estes" is on, and she asked for no other in this title. */
    val onlyHers get() = lists.onlyAudio && (picked == null || earlier || marked != null) && !any
    val originalOnly get() = onlyHers && marked == null && lists.audio == listOf(ORIGINAL)
    /** Her languages for this title, in order. */
    val order get() = orderWith(originals)

    /** The same for a title made in [known]. */
    fun orderWith(known: List<String>) = (listOfNotNull(marked) + lists.audioOrder(known)).distinctBy(::language)

    /**
     * The languages the play cannot do without: a file with none of them is left for last (#4865). The one it looks for
     * or, when nobody knows the original it asks for, all of hers with "Só estes" on (#4864).
     */
    val needed: List<String> get() = preferred?.let(::listOf) ?: if (onlyHers) order else emptyList()

    /** Whether [file] may start by itself. */
    fun accepts(file: JSONObject): Boolean {
        if (!onlyHers || marked?.let { speaksLanguage(file.optJSONArray("audio"), it) } == true) return true
        val known = file.optJSONArray("originalAudio")?.strings() ?: originals
        return lists.acceptsAudio(spokenAudio(file.optJSONArray("audio").strings(), file.optBoolean("assumedAudio"), known), known)
    }

    /** Whether a file in [code] may start by itself. */
    fun acceptsVoice(code: String) = !onlyHers || lists.acceptsAudio(listOf(code), originals)

    /** With "Só estes", those of [files] in the first of her languages that has any; else all. */
    fun nextOf(files: List<JSONObject>): List<JSONObject> = if (!onlyHers) files else order.firstNotNullOfOrNull { code ->
        files.filter { speaksLanguage(it.optJSONArray("audio"), code) }.takeIf { it.isNotEmpty() }
    }.orEmpty()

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
        (marked ?: profile)?.let { body.put("audio", it) }
        if (asking && marked == null) requested?.let { body.put("requestedAudio", it) }
        // The server starts no other by itself either.
        if (onlyHers) body.put("acceptedAudio", JSONArray((listOfNotNull(marked) + lists.audio).distinctBy(::language)))
        if (originalOnly) body.put("verifiesOriginal", true)
        avoided?.let { body.put("avoidAudio", it) }
        return body
    }

    /**
     * The title's original languages, as the resolver told them: a play that asks for the original
     * looks for the one its files speak. False when it learned nothing.
     */
    fun learn(codes: JSONArray?, details: JSONArray?): Boolean {
        val known = codes.strings()
        if (known.isNotEmpty()) originals = known
        if (picked != null || accepted != null || profile != "original" || original != null) return false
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
    /** She asked for any other. A title whose original nobody knows has none to put behind. */
    private var any = false

    /** "Assistir em outro idioma" (#2703). */
    fun avoid() {
        avoided = preferred
        any = true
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

/** The engine's `AUDIO_LANGUAGES`, the languages Voz offers (`LANGUAGES` in packages/finder/settings.ts). */
internal val AUDIO_LANGUAGES = listOf("pt-BR", "en", "es", "fr", "de", "it", "ja", "ko", "zh", "ru", "hi", "ar")

/**
 * Voz before the title opens (#2636): the languages a play can ask the resolver for, the one it asks for now checked; a
 * pick asks for it. Nothing is known of the file yet, so none is grey (#3572). The languages the title was made in say
 * so once the server told them, and "Só estes" leaves out the ones that are not hers (#3939). [asked] is `original`
 * while nobody knows which one that is.
 */
internal fun languageSection(asked: String?, lists: LanguageLists, original: List<String>, pick: (String) -> Unit): PanelSection {
    val chosen = asked?.let(::languageBase)
    val listed = AUDIO_LANGUAGES.filter { languageBase(it) == chosen || lists.acceptsAudio(listOf(it), original) }
    val unknown = listOfNotNull(PanelChoice("Áudio original", true) {}.takeIf { asked == ORIGINAL })
    return PanelSection("audio", "Voz", unknown + listed.map { code ->
        PanelChoice(namedVoice(spokenName(code), code, original), languageBase(code) == chosen) { pick(code) }
    }, note = "Escolha o idioma e o Finder procura uma fonte com ele.")
}

/**
 * Legenda before the title opens (#3466): the file's tracks are not known yet, so she chooses a language, the
 * profile's first, or none. It holds for this viewing. "Só estes" leaves out the others here too (#3939).
 */
internal fun captionSection(playback: TitlePlayback, pick: (String) -> Unit): PanelSection {
    val lists = playback.plan?.lists ?: NO_LISTS
    val off = playback.subtitleChoice == NO_CAPTIONS
    val chosen = (playback.askedCaption ?: lists.subtitles.firstOrNull())?.takeUnless { off }?.let(::language)
    return PanelSection("subtitles", "Legenda", listOf(PanelChoice("Desligada", off) { pick(NO_CAPTIONS) }) +
        (lists.subtitles + AUDIO_LANGUAGES).distinctBy(::language).filter { language(it) == chosen || lists.acceptsSubtitle(it) }.map { code ->
            PanelChoice(spokenName(code), language(code) == chosen) { pick(code) }
        }, note = "Vale assim que o vídeo começar.")
}
