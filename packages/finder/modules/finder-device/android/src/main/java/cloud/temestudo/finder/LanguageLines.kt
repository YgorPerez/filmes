package cloud.temestudo.finder

// Legenda and Voz with one line per language (#3939, spec #3936): a tap turns on the best of it, and the other versions
// are behind its arrow. The port of packages/finder/language-lines.ts; LanguageLinesTest reads the web's examples,
// language-lines-golden.json.

/** One track of a language. [spoken] is its label with the language told in full: `Espanhol latino 1`. */
internal data class LanguageVersion(val value: String, val label: String, val note: String? = null,
                                    val spoken: String = label, val mark: LanguageMark? = null)

/**
 * One language. Its [value], [note] and [mark] are those of the version that is on, or else of the one a tap turns on.
 * [versions] has two or more, or none.
 */
internal data class LanguageLine(
    val value: String, val label: String, val note: String? = null, val spoken: String = label, val mark: LanguageMark? = null,
    val versions: List<LanguageVersion> = emptyList(),
    /** The language of a voice or subtitle, without the region; blank when the file does not say it. */
    val language: String = "",
    /** The language to look for in another file; none when the file that plays has a track of it to switch to. */
    val search: String? = null,
    /** The best file that says it has that language, by its number; none when only the file that plays says so. */
    val source: Int? = null
)

private fun <T> severalOf(versions: List<T>) = versions.takeIf { it.size > 1 }.orEmpty()

/**
 * Legenda: her languages in her order, then the others by name. "Só estes" leaves out the others, forced ones too, but
 * not the track that is [on].
 */
internal fun subtitleLines(tracks: List<ListedTrack>, lists: LanguageLists, on: String?): List<LanguageLine> {
    val byValue = tracks.associateBy { it.value }
    return subtitleSections(tracks, lists.subtitles).mapNotNull { (name, entries) ->
        val requested = lists.subtitles.firstOrNull { language(it) == language(entries.first().language) }.orEmpty()
        val mixed = entries.any { it.language.trim().lowercase() in listOf("pt", "por") }
        val listed = entries.filter { it.value == on || lists.acceptsSubtitle(it.language) }.map {
            if (mixed && brazilian(it.language)) it.copy(short = listOfNotNull("PT-BR", it.short).joinToString(" · ")) else it
        }
        val stands = listed.firstOrNull { it.value == on } ?: listed.minByOrNull { byValue.getValue(it.value).caption.rank(requested) } ?: return@mapNotNull null
        fun mark(entry: SubtitleEntry) = entry.language.takeIf { it.isNotEmpty() }?.let(::languageMark)
        LanguageLine(stands.value, name, stands.short, stands.spoken.removeSuffix(stands.label.removePrefix(name)), mark(stands),
            severalOf(listed.map { LanguageVersion(it.value, it.label, it.short, it.spoken, mark(it)) }), language = baseOf(stands.language))
    }
}

/** The one voice of a file whose tracks nobody listed. */
private const val CURRENT_VOICE = "current"
/** What a line with no track of its own is known by. */
private const val SEARCH = "source:"

/** A track of the file, by what a pick of it is known by. */
internal class FileVoice(val value: String, val track: VoiceTrack)

internal class Voices(
    /** The file's own tracks, once they are known. */
    val tracks: List<FileVoice> = emptyList(),
    /** The track that plays. */
    val on: String? = null,
    /** What the file says it speaks, for one whose tracks are not known. */
    val said: List<String> = emptyList(),
    /** The language of its only track. */
    val heard: String? = null,
    /** The audio it was opened for: `original` or a language. */
    val asked: String? = null,
    /** The other files that may play, the best first, each by its number with its languages. */
    val sources: List<Pair<Int, List<String>>> = emptyList(),
    val lists: LanguageLists,
    /** The languages the title was made in. */
    val original: List<String> = emptyList(),
    /** The language she picked in another file, while that one opens. */
    val opening: String? = null
)

internal class VoiceLines(val lines: List<LanguageLine>, val on: String?)

private fun baseOf(tag: String?) = if (namesLanguage(tag)) languageBase(tag!!) else ""

/** [label], with what says that the title was made in [language]. */
internal fun namedVoice(label: String, language: String, original: List<String>) =
    if (language.isNotEmpty() && original.any { baseOf(it) == baseOf(language) }) "$label (original)" else label

/**
 * A file that says two languages, with no track to tell them apart, has a line for each. The one it was opened for
 * passes for the one that plays.
 */
private fun saidTracks(voices: Voices): List<FileVoice> {
    val heard = baseOf(voices.heard)
    val languages = voices.said.map(::baseOf).filter { it.isNotEmpty() }.distinct().ifEmpty { listOf(heard) }
    val order = voices.lists.run { copy(audio = listOfNotNull(voices.asked) + audio) }.audioOrder(voices.original)
    val playing = (listOf(heard) + order.map(::baseOf)).firstOrNull { it.isNotEmpty() && it in languages } ?: languages.first()
    return languages.mapIndexed { i, language ->
        FileVoice(if (language == playing) CURRENT_VOICE else SEARCH + language, VoiceTrack(i + 1, language))
    }
}

/** The track a tap on its language plays: the dialogue and not a commentary, in the country's version she asked for. */
private fun dialogue(tracks: List<FileVoice>, hers: List<String>): FileVoice {
    val spoken = tracks.filter { it.track.role == null }
    return spoken.firstOrNull { voice -> hers.any { it.equals(voice.track.language, ignoreCase = true) } }
        ?: spoken.firstOrNull() ?: tracks.first()
}

/**
 * Voz: the languages of the file, then those only other files have, each on one line. "Só estes" leaves out the
 * others, but not the one that plays, nor a track that does not say its language.
 */
internal fun voiceLines(voices: Voices): VoiceLines {
    val original = voices.original
    val tracks = voices.tracks.ifEmpty { saidTracks(voices) }
    val playing = if (voices.tracks.isEmpty()) CURRENT_VOICE else voices.on
    val opening = baseOf(voices.opening)
    val hers = voices.lists.audioOrder(original)
    fun accepted(language: String) = language.isEmpty() || language == opening || voices.lists.acceptsAudio(listOf(language), original)

    class Listed(val voice: FileVoice, val language: String, val row: VoiceRow)
    val listed = tracks.zip(voiceRows(tracks.map { it.track })) { voice, row -> Listed(voice, baseOf(voice.track.language), row) }
        .filter { it.voice.value == playing || accepted(it.language) }
    val elsewhere = voices.sources.flatMap { (_, audio) -> audio.map(::baseOf) }.filter { it.isNotEmpty() && accepted(it) }

    val lines = (listed.map { it.language } + elsewhere).distinct().map { language ->
        val own = listed.filter { it.language == language }
        val source = voices.sources.firstOrNull { (_, audio) -> audio.any { baseOf(it) == language } }?.first
        if (own.isEmpty()) return@map searchLine(language, original, source)
        val value = (own.firstOrNull { it.voice.value == playing }?.voice ?: dialogue(own.map { it.voice }, hers)).value
        val row = own.first { it.voice.value == value }.row
        val searches = value.startsWith(SEARCH)
        LanguageLine(value, namedVoice(row.label, language, original), row.note, language = language,
            versions = severalOf(own.map { LanguageVersion(it.voice.value, it.row.label, it.row.note) }),
            search = language.takeIf { searches }, source = source.takeIf { searches })
    }
    return VoiceLines(lines, lines.firstOrNull { it.search != null && it.search == opening }?.value ?: playing)
}

/** The line of a [language] the file has no track of: a tap looks for it, in the [source] that says it has it or in any. */
internal fun searchLine(language: String, original: List<String>, source: Int? = null): LanguageLine {
    val base = languageBase(language)
    return LanguageLine(SEARCH + base, namedVoice(spokenName(base), base, original), language = base, search = base, source = source)
}
