package cloud.temestudo.finder

import java.text.Collator
import java.util.Locale

// Legendas grouped by language (#2056, map #2041): the port of `subtitleSections` in
// packages/finder/subtitles.ts, so the TV and the phone list what the web lists, in its order.

/**
 * A subtitle track as the list gets it: [description], all that Detalhes says of it, is the [ExternalSubtitle.label],
 * or "embutida" for the file's own; [short] is the one note of its line in Legenda. The player starts one of its
 * language by its [origin], and a [forced] one last.
 */
internal data class ListedTrack(val value: String, val language: String, val description: String, val short: String? = null,
                                val origin: SubtitleOrigin = SubtitleOrigin.EMBEDDED, val forced: Boolean = false, val label: String? = null) {
    val caption get() = Caption(language, origin, forced, label)
}
/** A track of the list. [spoken] is its [label] with the language told in full: `Espanhol latino 1`. */
internal data class SubtitleEntry(val value: String, val label: String, val note: String, val short: String? = null,
                                  val language: String = "", val spoken: String = label)

/** One language of the list. */
internal data class SubtitleSection(val name: String, val entries: List<SubtitleEntry>)

private val portuguese = Locale.forLanguageTag("pt-BR")

/** `por` and `pt-BR` are both `pt`; none when the file does not say it. */
private fun base(tag: String) = if (tag.isBlank()) "" else languageBase(tag).lowercase().takeUnless { it == "und" }.orEmpty()

private val names = OfTag { code ->
    val name = nameOfOurs(code) ?: Locale.forLanguageTag(code).getDisplayLanguage(portuguese)
    if (name.isBlank()) code else name.replaceFirstChar { it.titlecase(portuguese) }
}

/** A language code by its name in Portuguese: `Inglês`. */
internal fun languageName(code: String): String = names(code)

/** What a note may call a language: its name in Portuguese, in English, or its code. */
private val calledAs = OfTag { code ->
    listOf(languageName(code), Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH), code).map { it.lowercase(portuguese) }
}

/** A note without a part that only names the language ("embutida · Português" under Português). */
private fun withoutLanguage(note: String, code: String): String {
    if (code.isEmpty()) return note
    val called = calledAs(code)
    return note.split(" · ").filter { it.lowercase(portuguese) !in called }.joinToString(" · ")
}

/**
 * The subtitle list grouped by language: her [languages] first, in her order, then the others by
 * name; each entry numbered within its language (Português 1, 2…), so no two share a label.
 */
internal fun subtitleSections(tracks: List<ListedTrack>, languages: List<String>): List<SubtitleSection> {
    val hers = languages.map(::base)
    val groups = tracks.groupBy { base(it.language) }
    val byName = Collator.getInstance(portuguese)
    return groups.map { (code, list) ->
        val name = if (code.isEmpty()) "Sem idioma" else languageName(code)
        val entries = list.mapIndexed { i, track ->
            val spoken = if (code.isEmpty()) name else languageInWords(track.language).replaceFirstChar { it.titlecase(portuguese) }
            SubtitleEntry(track.value, "$name ${i + 1}", withoutLanguage(track.description, code), track.short, track.language, "$spoken ${i + 1}")
        }
        Triple(if (code in hers) hers.indexOf(code) else hers.size, name, SubtitleSection(name, entries))
    }.sortedWith(compareBy<Triple<Int, String, SubtitleSection>> { it.first }.thenComparator { a, b -> byName.compare(a.second, b.second) })
        .map { it.third }
}

/**
 * What sets a track apart, in one short note (#3549): forced or image, then why it fits what plays,
 * the surest reason first. None for one found only by the title.
 */
internal fun subtitleNote(
    origin: SubtitleOrigin, forced: Boolean = false, image: Boolean = false, synced: Boolean = false, sameRelease: Boolean = false
): String? = when {
    forced && image -> "forçada em imagem"
    forced -> "forçada"
    image -> "imagem"
    origin == SubtitleOrigin.HASH -> "combina com este arquivo"
    synced -> "sincronizada"
    sameRelease -> "mesmo lançamento"
    origin == SubtitleOrigin.EMBEDDED -> "embutida"
    else -> null
}
