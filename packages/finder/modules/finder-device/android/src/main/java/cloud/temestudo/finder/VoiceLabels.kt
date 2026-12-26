package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Format
import java.util.Locale

// The rows of Voz (#3185, spec #3166, D12): each says its language, and only two that would read the
// same say what differs, in plain words. The port of packages/finder/voice-labels.ts; PlayLabelsTest
// reads the web's examples, play-labels-golden.json. The technical name is in Detalhes.

private val portuguese = Locale.forLanguageTag("pt-BR")

/** What plays, when neither the file nor its source says the language. */
internal const val SOURCE_AUDIO = "Áudio desta fonte"

/** What a track is for besides the dialogue, as the file or its name says it. */
internal enum class AudioRole(val word: String) { COMMENTARY("comentário"), DESCRIPTION("audiodescrição") }

private val COMMENTARY = Regex("comment|kommentar|coment[aá]rio", RegexOption.IGNORE_CASE)
private val DESCRIPTION = Regex("audio\\s*descri|audiodeskription|audiodescri[cç][aã]o|descriptive", RegexOption.IGNORE_CASE)
/** "AD", in capitals: "ad" is a word in other languages. */
private val AD = Regex("\\bAD\\b")

/** The role in a track's own name, as `audioRole` in packages/finder/embedded-audio.ts. */
internal fun audioRole(name: String?): AudioRole? = when {
    name == null -> null
    COMMENTARY.containsMatchIn(name) -> AudioRole.COMMENTARY
    DESCRIPTION.containsMatchIn(name) || AD.containsMatchIn(name) -> AudioRole.DESCRIPTION
    else -> null
}

/** Whether [tag] says a language, and not that there is none or many. */
internal fun namesLanguage(tag: String?) = !tag.isNullOrBlank() && language(tag) !in setOf("", "und", "mul", "zxx")

internal data class VoiceTrack(val position: Int, val language: String? = null, val channels: Int? = null, val role: AudioRole? = null) {
    /** Whether the file says which language the track speaks. */
    val namesLanguage get() = namesLanguage(language)

    val label get() = if (namesLanguage) spokenName(language!!) else UNKNOWN_LANGUAGE.replaceFirstChar { it.titlecase(portuguese) }

    /** What can tell two tracks of one language apart, in the order it is said. */
    val differences get() = listOf(role?.word,
        language?.let { Locale.forLanguageTag(it).getDisplayCountry(portuguese) }?.takeIf { it.isNotBlank() }, channelsLabel(channels))

    companion object {
        fun of(format: Format, position: Int) = VoiceTrack(position, format.language,
            format.channelCount.takeIf { it != Format.NO_VALUE },
            when {
                format.roleFlags and C.ROLE_FLAG_COMMENTARY != 0 -> AudioRole.COMMENTARY
                format.roleFlags and C.ROLE_FLAG_DESCRIBES_VIDEO != 0 -> AudioRole.DESCRIPTION
                else -> audioRole(format.label)
            })
    }
}

/** A row of Voz; [name] is the row in one line, for the notice after a switch: `Alemão · comentário`. */
internal data class VoiceRow(val label: String, val note: String? = null) {
    val name get() = listOfNotNull(label, note).joinToString(" · ")
}

private val ISO_639_1 by lazy { Locale.getISOLanguages().associateBy { Locale.forLanguageTag(it).isO3Language } }

/** A language's tag without its region: `ger`, `deu` and `de-DE` are all `de`. */
internal fun languageBase(tag: String) = ISO_639_1[language(tag)] ?: tag.substringBefore('-')

/** A language without its region, by name: `ger`, `deu` and `de-DE` are all `Alemão`. */
internal fun spokenName(tag: String) = languageName(languageBase(tag))

/** What each track of one language says that the others do not; those still alike give their number. */
private fun notesOf(alike: List<VoiceTrack>): List<String?> {
    val said = alike.map { it.differences }
    val notes = said.map { parts ->
        parts.filterIndexed { i, part -> part != null && said.any { it[i] != part } }.joinToString(" · ")
    }
    return notes.mapIndexed { i, note ->
        if (notes.count { it == note } == 1) note.ifEmpty { null }
        else listOf(note, "faixa ${alike[i].position}").filter { it.isNotEmpty() }.joinToString(" · ")
    }
}

/** The rows of a file's tracks, in their order. */
internal fun voiceRows(tracks: List<VoiceTrack>): List<VoiceRow> {
    val notes = tracks.groupBy { it.label }.values.flatMap { it.zip(notesOf(it)) }.associate { (track, note) -> track.position to note }
    return tracks.map { VoiceRow(it.label, notes[it.position]) }
}
