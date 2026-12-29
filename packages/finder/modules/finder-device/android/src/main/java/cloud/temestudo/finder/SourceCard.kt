package cloud.temestudo.finder

// The card of a Fonte de reprodução in the list (#3646, spec #3644): the port of packages/finder/source-card.ts.
// SourceCardTest reads the web's examples, source-card-golden.json. The number, codec, addons and release name are
// in Detalhes ([technicalFacts]).

/** Whom the card is for: the profile's audio [languages], the first wanted first, where `original` stands for the
 * title's own, and the title's [original] languages, when they are known. */
internal data class Listener(val languages: List<String>, val original: List<String> = emptyList())

internal data class SourceCard(
    /** `4K`, `1080p`... */
    val quality: String,
    val hdr: String?,
    val size: String?,
    /** At most three; [more] counts the ones left out. */
    val languages: List<LanguageMark>,
    val more: Int,
    /** The language is only a guess: the release names none. */
    val guessed: Boolean,
    val dubbed: Boolean,
    /** `5.1`, `estéreo`... */
    val channels: String?,
    /** [RECOMMENDED] on the best ranked, [PLAYING] on the one playing. */
    val notes: List<String>,
    /** The whole card in words, for a screen reader. */
    val spoken: String
)

internal const val RECOMMENDED = "recomendada"
internal const val PLAYING = "em reprodução"

private const val SHOWN = 3
private val CHANNELS = mapOf("1.0" to "mono", "2.0" to "estéreo")

/** `inglês, russo e mais 4`. */
internal fun inOneBreath(names: List<String>) =
    if (names.size < 2) names.joinToString() else names.dropLast(1).joinToString(", ") + " e " + names.last()

/** One tag for each language the card would show apart, hers first, in her order; the others as the server lists them. */
internal fun hersFirst(audio: List<String>, listener: Listener): List<String> {
    val hers = listener.languages.flatMap { if (it == "original") listener.original else listOf(it) }.map(::languageBase)
    return audio.filter(::namesLanguage).distinctBy { languageMark(it).code }
        .sortedBy { tag -> hers.indexOf(languageBase(tag)).let { if (it < 0) hers.size else it } }
}

/** Portuguese the source states, shown or left out, on a title known to be made in another language. */
private fun isDubbed(detail: SourceDetail, listener: Listener): Boolean {
    fun portuguese(tag: String) = languageBase(tag) == "pt"
    val made = listener.original.filter(::namesLanguage)
    return !detail.assumedAudio && detail.audio.any(::portuguese) && made.isNotEmpty() && made.none(::portuguese)
}

/** With nothing said of a source, only its number tells it from the others. */
private fun qualityOf(detail: SourceDetail): String = when {
    detail.resolution != null -> resolutionLabel(detail.resolution)
    detail.hdr.isNotEmpty() || detail.size != null || detail.audio.isNotEmpty() || detail.channels != null -> "Qualidade não informada"
    else -> sourceNumber(detail.next)
}

internal fun sourceCard(detail: SourceDetail, listener: Listener, place: List<String> = emptyList()): SourceCard {
    val notes = listOfNotNull(RECORDING.takeIf { detail.camera }) + place
    val audio = hersFirst(detail.audio, listener)
    val shown = audio.take(SHOWN)
    val more = audio.size - shown.size
    val guessed = detail.assumedAudio && shown.isNotEmpty()
    val dubbed = isDubbed(detail, listener)
    val quality = qualityOf(detail)
    val hdr = if ("DV" in detail.hdr) "Dolby Vision" else "HDR".takeIf { detail.hdr.isNotEmpty() }
    val size = detail.size?.let(::sizeLabel)
    val channels = detail.channels?.let { CHANNELS[it] ?: it }
    val heard = inOneBreath(shown.map(::languageInWords) + listOfNotNull("mais $more".takeIf { more > 0 }))
    val spoken = listOfNotNull(quality, hdr, size,
        heard.ifEmpty { null }?.let { (if (guessed) "talvez áudio em " else "áudio em ") + it },
        "dublado".takeIf { dubbed }, channels) + notes
    return SourceCard(quality, hdr, size, shown.map(::languageMark), more, guessed, dubbed, channels, notes, spoken.joinToString(", "))
}

/** A source as the list shows it. */
internal data class SourceRow(val next: Int, val card: SourceCard)
internal data class SourceGroup(val label: String, val rows: List<SourceRow>)

/** The sources by resolution, the highest first and the unknown last; in a group, the server's rank. */
internal fun sourceGroups(details: List<SourceDetail>, playing: Int, listener: Listener): List<SourceGroup> {
    val best = details.filterNot { it.camera }.minOfOrNull { it.next }
    val sorted = details.sortedWith(compareByDescending<SourceDetail> { it.resolution ?: -1 }.thenBy { it.next })
    return sorted.groupBy { resolutionLabel(it.resolution) }.map { (label, group) ->
        SourceGroup(label, group.map { detail ->
            SourceRow(detail.next, sourceCard(detail, listener,
                listOfNotNull(RECOMMENDED.takeIf { detail.next == best }, PLAYING.takeIf { detail.next == playing })))
        })
    }
}

/** Qualidade › Fonte (#2056): a heading per resolution, each source a card; [choose] gets its number. */
internal fun sourceSection(details: List<SourceDetail>, playing: Int, listener: Listener, choose: (Int) -> Unit) = PanelSection("source", SOURCES,
    sourceGroups(details, playing, listener).flatMap { group ->
        group.rows.map { (next, card) ->
            PanelChoice(card.spoken, next == playing, section = group.label, card = card) { choose(next) }
        }
    })
