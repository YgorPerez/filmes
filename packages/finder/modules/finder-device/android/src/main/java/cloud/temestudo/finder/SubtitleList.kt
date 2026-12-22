package cloud.temestudo.finder

import java.text.Collator
import java.util.Locale

// Legendas grouped by language (#2056, map #2041): the port of `subtitleSections` in
// packages/finder/subtitles.ts, so the TV and the phone list what the web lists, in its order.

/** A subtitle track as the list gets it: [description] is the [ExternalSubtitle.label], or "embutida" for the file's own. */
internal data class ListedTrack(val value: String, val language: String, val description: String)
internal data class SubtitleEntry(val value: String, val label: String, val note: String)

/** One language of the list; [folded] when it is not one of hers, under "Outros idiomas". */
internal data class SubtitleSection(val name: String, val folded: Boolean, val entries: List<SubtitleEntry>)

private val portuguese = Locale.forLanguageTag("pt-BR")

private fun base(tag: String) = tag.lowercase().substringBefore('-').takeUnless { it == "und" }.orEmpty()

/** A language code by its name in Portuguese: `Inglês`. */
internal fun languageName(code: String): String {
    val name = Locale.forLanguageTag(code).getDisplayLanguage(portuguese)
    return if (name.isBlank()) code else name.replaceFirstChar { it.titlecase(portuguese) }
}

/** A note without a part that only names the language ("embutida · Português" under Português). */
private fun withoutLanguage(note: String, code: String): String {
    if (code.isEmpty()) return note
    val names = listOf(languageName(code), Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH), code)
        .map { it.lowercase(portuguese) }
    return note.split(" · ").filter { it.lowercase(portuguese) !in names }.joinToString(" · ")
}

/**
 * The subtitle list grouped by language: her [languages] first, in her order, then the others by
 * name, folded; each entry numbered within its language (Português 1, 2…), so no two share a label.
 */
internal fun subtitleSections(tracks: List<ListedTrack>, languages: List<String>): List<SubtitleSection> {
    val hers = languages.map(::base)
    val groups = tracks.groupBy { base(it.language) }
    val byName = Collator.getInstance(portuguese)
    return groups.map { (code, list) ->
        val name = if (code.isEmpty()) "Sem idioma" else languageName(code)
        val entries = list.mapIndexed { i, track -> SubtitleEntry(track.value, "$name ${i + 1}", withoutLanguage(track.description, code)) }
        Triple(if (code in hers) hers.indexOf(code) else hers.size, name, SubtitleSection(name, code !in hers, entries))
    }.sortedWith(compareBy<Triple<Int, String, SubtitleSection>> { it.first }.thenComparator { a, b -> byName.compare(a.second, b.second) })
        .map { it.third }
}
