package cloud.temestudo.finder

import java.text.NumberFormat
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

// What the player says of each Fonte de reprodução (#2056, map #2041): the port of
// packages/finder/source-details.ts. The resolver sends `sourceDetails` beside the sources'
// numbers, and Opções › Fonte groups them by resolution, as the web does. Every label is
// numbered (#2097); PlayLabelsTest reads the web's examples, play-labels-golden.json.

/** A source as the server read it from the addons; only [next] is sure. */
internal data class SourceDetail(
    val next: Int,
    val resolution: Int? = null,
    val release: String? = null,
    val codec: String? = null,
    val hdr: List<String> = emptyList(),
    /** In bytes. */
    val size: Long? = null,
    val audio: List<String> = emptyList(),
    val channels: String? = null,
    val addons: List<String> = emptyList(),
    val ambiguousAudio: Boolean = false,
    val fileId: String? = null
) {
    companion object {
        /** The resolver's `sourceDetails`; an entry without its number is skipped. */
        fun list(values: JSONArray?): List<SourceDetail> = (0 until (values?.length() ?: 0)).mapNotNull { i ->
            values!!.optJSONObject(i)?.takeIf { it.optInt("next") > 0 }?.let(::read)
        }

        /** What the server said of [sources], or their numbers when it said nothing. */
        fun of(values: JSONArray?, sources: List<Int>): List<SourceDetail> =
            list(values).ifEmpty { sources.map { SourceDetail(it) } }

        private fun read(item: JSONObject): SourceDetail {
            fun text(key: String) = item.optString(key).takeIf { item.has(key) && it.isNotBlank() && it != "null" }
            fun texts(key: String) = item.optJSONArray(key)?.let { list -> List(list.length()) { list.optString(it) } }
                ?.filter { it.isNotBlank() }.orEmpty()
            return SourceDetail(
                next = item.getInt("next"),
                resolution = item.optInt("resolution").takeIf { it > 0 },
                release = text("release"),
                codec = text("codec"),
                hdr = texts("hdr"),
                size = item.optLong("size").takeIf { it > 0 },
                audio = texts("audio"),
                ambiguousAudio = item.optBoolean("ambiguousAudio"),
                channels = text("channels"),
                addons = texts("addons"),
                fileId = text("fileId")
            )
        }
    }
}

/** A source as Opções › Fonte lists it: its number and what it is, its release, and `recomendada` / `em reprodução`. */
internal data class SourceRow(val next: Int, val badges: List<String>, val release: String?, val notes: List<String>)
internal data class SourceGroup(val label: String, val rows: List<SourceRow>)

private val ADDONS = mapOf("torrentio" to "Torrentio", "mediafusion" to "MediaFusion", "comet" to "Comet", "brazuca" to "Brazuca")

/** `4K`, `1080p`...; a source of unknown height is in `Outras`. */
internal fun resolutionLabel(height: Int?) = when {
    height == null -> "Outras"
    height >= 4320 -> "8K"
    height >= 2160 -> "4K"
    else -> "${height}p"
}

/** `Fonte 2`: the number a source keeps in every list and notice. */
internal fun sourceNumber(next: Int) = "Fonte $next"

private fun sizeLabel(bytes: Long): String {
    val gb = bytes / 1024.0 / 1024 / 1024
    val (amount, unit) = if (gb >= 1) gb to "GB" else bytes / 1024.0 / 1024 to "MB"
    val format = NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-BR"))
    format.maximumFractionDigits = if (unit == "GB") 1 else 0
    return format.format(amount) + " " + unit
}

private fun audioLabel(audio: List<String>, channels: String?): String? {
    val languages = if (audio.size > 3) "${audio.size} idiomas" else audio.joinToString(" · ") { it.uppercase() }
    return listOf(languages, channels.orEmpty()).filter { it.isNotEmpty() }.joinToString(" ").ifEmpty { null }
}

private fun providerLabel(detail: SourceDetail): String? =
    detail.addons.joinToString(" + ") { ADDONS[it] ?: it }.ifEmpty { null }

/**
 * Voz, one list (#3185, #3572): the [file]'s own rows, or its source's languages when it has no [tracks]
 * to switch; then each language another source says it has; then, in grey, the ones nothing is sure of:
 * those only a guess gives, and the rest of what the app can look for. A source known to be [blocked],
 * by its file, does not count. A pick [ask]s for the language, so the play keeps to it when a source
 * fails; without [ask], or in a language it can't ask for, it plays the best source listed with it.
 */
internal fun sourceAudioSection(data: JSONObject, choices: List<Int>, active: Int, tracks: List<Track>, file: PanelSection,
                                blocked: Set<String> = emptySet(), ask: ((String) -> Unit)? = null, switch: (Int) -> Unit): PanelSection {
    val details = SourceDetail.list(data.optJSONArray("sourceDetails"))
    val tags = data.optJSONArray("audio")
    val mine = details.find { it.next == active }
    val spoken = tracks.mapNotNull { it.format.language }
    // The file knows better than a guess about it.
    val said = if (mine?.ambiguousAudio == true && spoken.any { VoiceTrack(1, it).namesLanguage }) emptyList()
        else mine?.audio.orEmpty().ifEmpty { List(tags?.length() ?: 0) { tags!!.optString(it) } }
    val switchable = tracks.size > 1
    val heard = if (switchable) spoken else said + spoken
    val playing = if (switchable) file.choices else listOf(PanelChoice(
        spokenLabel(said) ?: spoken.map { VoiceTrack(1, it) }.firstOrNull { it.namesLanguage }?.label ?: SOURCE_AUDIO, true) {})
    val seen = heard.map(::language).toMutableSet()
    val (guessed, stated) = details.filter { it.next in choices && it.next != active && it.fileId !in blocked }
        .sortedBy { it.next }.partition { it.ambiguousAudio }
    fun rows(sources: List<SourceDetail>, unsure: Boolean) = sources.flatMap { detail ->
        detail.audio.filter { it.isNotBlank() && seen.add(language(it)) }.map { code ->
            val asked = AUDIO_LANGUAGES.firstOrNull { language(it) == language(code) }
            PanelChoice(spokenName(code), false, unsure = unsure) {
                if (ask != null && asked != null) ask(asked) else switch(detail.next)
            }
        }
    }
    val others = rows(stated, false) + rows(guessed, true)
    val rest = if (ask == null) emptyList() else AUDIO_LANGUAGES.filter { seen.add(language(it)) }
        .map { code -> PanelChoice(languageName(code), false, unsure = true) { ask(code) } }
    val all = playing + others + rest
    return PanelSection("audio", "Voz", all,
        note = "Em cinza, o Finder ainda precisa procurar uma fonte.".takeIf { all.any { it.unsure } })
}

/** The languages a source speaks, by name, then its channels: `Inglês e Português 7.1`. */
internal fun spokenLabel(audio: List<String>, channels: String? = null): String? {
    val names = audio.map(::spokenName).distinct()
    if (names.isEmpty()) return null
    val joined = if (names.size == 1) names[0] else names.dropLast(1).joinToString(", ") + " e " + names.last()
    return listOfNotNull(joined, channels?.takeIf { it.isNotBlank() }).joinToString(" ")
}

/** Detalhes (#2055): the source's number, picture and size, who lists it, its release and its audio by language. */
internal fun playingDetails(details: JSONArray?, playing: Int): PlayingDetails {
    val detail = SourceDetail.list(details).firstOrNull { it.next == playing } ?: return PlayingDetails(sourceNumber(playing))
    val picture = listOfNotNull(sourceNumber(playing), detail.resolution?.let(::resolutionLabel), detail.codec,
        detail.hdr.joinToString(" · ").ifEmpty { null }, detail.size?.let(::sizeLabel))
    return PlayingDetails(picture.joinToString(" · "), providerLabel(detail), detail.release,
        spokenLabel(detail.audio, detail.channels))
}

private fun badgesOf(detail: SourceDetail): List<String> = listOfNotNull(
    sourceNumber(detail.next),
    detail.codec,
    detail.hdr.joinToString(" · ").ifEmpty { null },
    detail.size?.let(::sizeLabel),
    audioLabel(detail.audio, detail.channels),
    providerLabel(detail)
)

/** The sources by resolution, the highest first and the unknown last; in a group, the server's rank. */
internal fun sourceGroups(details: List<SourceDetail>, playing: Int): List<SourceGroup> {
    val best = details.minOfOrNull { it.next }
    val sorted = details.sortedWith(compareByDescending<SourceDetail> { it.resolution ?: -1 }.thenBy { it.next })
    return sorted.groupBy { resolutionLabel(it.resolution) }.map { (label, group) ->
        SourceGroup(label, group.map { detail ->
            SourceRow(detail.next, badgesOf(detail), detail.release, listOfNotNull(
                "recomendada".takeIf { detail.next == best },
                "em reprodução".takeIf { detail.next == playing }
            ))
        })
    }
}

/** A source in short, for the row of Opções that opens the list: `Fonte 2 · 1080p · HEVC · 2,8 GB`. */
internal fun sourceSummary(detail: SourceDetail): String = listOfNotNull(sourceNumber(detail.next),
    detail.resolution?.let(::resolutionLabel), detail.codec, detail.hdr.firstOrNull(), detail.size?.let(::sizeLabel))
    .joinToString(" · ")

/** A source whole, as the notice after a switch names it: its summary, then who lists it. */
internal fun sourceLabel(detail: SourceDetail): String =
    listOfNotNull(sourceSummary(detail), providerLabel(detail)).joinToString(" · ")

private fun playingDetail(details: JSONArray?, playing: Int) =
    SourceDetail.list(details).firstOrNull { it.next == playing } ?: SourceDetail(playing)

/** The release name of the playing source, when the resolver said it. */
internal fun playingRelease(details: JSONArray?, playing: Int): String? =
    playingDetail(details, playing).release?.takeIf { it.isNotBlank() }

/**
 * The height of what plays, which Continuar asks for again: the resolver's `resolution` when it says it,
 * else the playing source's line in `sourceDetails`, the only place it is since Qualidade became a cap (#2189).
 */
internal fun playingResolution(data: JSONObject, playing: Int): Int? =
    data.optInt("resolution").takeIf { it > 0 } ?: playingDetail(data.optJSONArray("sourceDetails"), playing).resolution

/** The playing source in short, from the resolver's `sourceDetails`, else `Fonte N`; none before one plays. */
internal fun sourceSummary(details: JSONArray?, playing: Int): String? =
    if (playing <= 0) null else sourceSummary(playingDetail(details, playing))

/** The playing source whole, for the notice after a switch; none before one plays. */
internal fun sourceLabel(details: JSONArray?, playing: Int): String? =
    if (playing <= 0) null else sourceLabel(playingDetail(details, playing))

/** Opções › Fonte (#2056): a heading per resolution, each source with its badges, release and notes; [choose] gets its number. */
internal fun sourceSection(details: List<SourceDetail>, playing: Int, choose: (Int) -> Unit) = PanelSection("source", "Fonte",
    sourceGroups(details, playing).flatMap { group ->
        group.rows.map { row ->
            // A long release name breaks after its dots, not mid-word.
            PanelChoice(row.badges.joinToString(" · "), row.next == playing, row.release?.replace(".", ".\u200B"), row.notes, lit = "recomendada",
                section = group.label) { choose(row.next) }
        }
    })
