package cloud.temestudo.finder

import java.text.Collator
import java.util.Locale

// Legendas grouped by language (#2056, map #2041): the port of `subtitleSections` in
// packages/finder/subtitles.ts, so the TV and the phone list what the web lists, in its order.

/**
 * A subtitle track as the list gets it: [description], all that Detalhes says of it, is the [ExternalSubtitle.label],
 * or "embutida" for the file's own; [short] is the one note of its line in Legenda.
 */
internal data class ListedTrack(val value: String, val language: String, val description: String, val short: String? = null)
/** A track of the list. [spoken] is its [label] with the language told in full: `Espanhol latino 1`. */
internal data class SubtitleEntry(val value: String, val label: String, val note: String, val short: String? = null,
                                  val language: String = "", val spoken: String = label)

/** One language of the list; [folded] when it is not one of hers. */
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
        val entries = list.mapIndexed { i, track ->
            val spoken = if (code.isEmpty()) name else languageInWords(track.language).replaceFirstChar { it.titlecase(portuguese) }
            SubtitleEntry(track.value, "$name ${i + 1}", withoutLanguage(track.description, code), track.short, track.language, "$spoken ${i + 1}")
        }
        Triple(if (code in hers) hers.indexOf(code) else hers.size, name, SubtitleSection(name, code !in hers, entries))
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

/** The most tracks of her languages on Legenda's first page, beside the one that is on. */
private const val PREFERRED = 3

/**
 * Where each track is in Legenda (#3549): [first] is the first page, [more] the rest of her languages,
 * each behind its "Mais em <idioma>", and [others] the languages behind Outros idiomas.
 */
internal class SubtitlePages(val first: List<SubtitleEntry>, val more: List<SubtitleSection>, val others: List<SubtitleSection>)

/**
 * The pages of Legenda, the rule subtitle-pages-golden.json holds for every player. The first page has the
 * track [on], in any language, and up to three more of her [languages]; no other page repeats them. Without
 * languages of hers, those of the first three tracks stand for them.
 */
internal fun subtitlePages(tracks: List<ListedTrack>, languages: List<String>, on: String?): SubtitlePages {
    val groups = subtitleSections(tracks, languages)
    val known = languages.isNotEmpty()
    val preferred = groups.filter { !known || !it.folded }.flatMap { it.entries }.filter { it.value != on }.take(PREFERRED)
    val first = groups.flatMap { it.entries }.filter { it.value == on || it in preferred }
    val (hers, others) = groups.partition { group -> if (known) !group.folded else group.entries.any { it in preferred } }
    fun rest(list: List<SubtitleSection>) = list.map { it.copy(entries = it.entries - first.toSet()) }.filter { it.entries.isNotEmpty() }
    return SubtitlePages(first, rest(hers), rest(others))
}
