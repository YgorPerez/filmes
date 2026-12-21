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
    val seeds: Int? = null,
    val addons: List<String> = emptyList(),
    val ambiguousAudio: Boolean = false,
    val site: String? = null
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
                seeds = if (item.has("seeds")) item.optInt("seeds") else null,
                addons = texts("addons"),
                site = text("site")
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

private fun providerLabel(detail: SourceDetail): String? {
    val names = detail.addons.joinToString(" + ") { ADDONS[it] ?: it }
    return listOf(names, detail.site.orEmpty()).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { null }
}

private fun baseLanguage(code: String) = code.lowercase().substringBefore('-')

/** When the file has no switchable tracks, offer one authorized source per other language. */
internal fun sourceAudioSection(data: JSONObject, choices: List<Int>, active: Int, track: Track?,
                                switch: (Int) -> Unit): PanelSection? {
    val details = SourceDetail.list(data.optJSONArray("sourceDetails")).filter { it.next in choices }
    val playing = details.find { it.next == active }
    val tags = data.optJSONArray("audio")
    val heard = playing?.audio.orEmpty().ifEmpty { List(tags?.length() ?: 0) { tags!!.optString(it) } }
    val current = spokenLabel(heard, playing?.channels)
    val seen = heard.map(::language).toMutableSet()
    track?.language?.let { seen.add(language(it)) }
    val rows = mutableListOf(PanelChoice(current ?: track?.let { audioName(it.format, 1) } ?: "Áudio desta fonte", true) {})
    for (detail in details.sortedBy { it.next }) {
        if (detail.next == active) continue
        for (code in detail.audio.map(::baseLanguage)) {
            if (code.isBlank() || !seen.add(language(code))) continue
            rows += PanelChoice("Outras fontes com áudio em " + languageName(code), false, sourceSummary(detail)) {
                switch(detail.next)
            }
        }
    }
    if (rows.size == 1 && current == null) return null
    return PanelSection("audio", "Áudio", rows)
}

/** The languages a source speaks, by name, then its channels: `Inglês e Português 7.1`. */
internal fun spokenLabel(audio: List<String>, channels: String? = null): String? {
    val names = audio.map(::baseLanguage).distinct().map(::languageName)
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
    detail.seeds?.let { "$it seeds" },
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
