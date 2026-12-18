package cloud.temestudo.finder

import java.text.NumberFormat
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

// What the player says of each Fonte de reprodução (#2056, map #2041): the port of
// packages/finder/source-details.ts. The resolver sends `sourceDetails` beside the sources'
// numbers, and Opções › Fonte groups them by resolution, as the web does.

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
                channels = text("channels"),
                seeds = if (item.has("seeds")) item.optInt("seeds") else null,
                addons = texts("addons"),
                site = text("site")
            )
        }
    }
}

/** A source as Opções › Fonte lists it: what it is, its release, and `recomendada` / `em reprodução`. */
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

/** Detalhes uses the same source labels as Opções › Fonte. */
internal fun playingDetails(details: JSONArray?, playing: Int): PlayingDetails {
    val detail = SourceDetail.list(details).firstOrNull { it.next == playing } ?: return PlayingDetails("Fonte $playing")
    val picture = listOfNotNull(detail.resolution?.let(::resolutionLabel), detail.codec,
        detail.hdr.joinToString(" · ").ifEmpty { null }, detail.size?.let(::sizeLabel))
    return PlayingDetails(picture.joinToString(" · ").ifEmpty { "Fonte $playing" },
        providerLabel(detail), detail.release, audioLabel(detail.audio, detail.channels))
}

private fun badgesOf(detail: SourceDetail): List<String> {
    val badges = listOfNotNull(
        detail.codec,
        detail.hdr.joinToString(" · ").ifEmpty { null },
        detail.size?.let(::sizeLabel),
        audioLabel(detail.audio, detail.channels),
        detail.seeds?.let { "$it seeds" },
        providerLabel(detail)
    )
    // A source the server knows nothing of (a configured file) has its number.
    return if (badges.isNotEmpty() || detail.release != null) badges else listOf("Fonte ${detail.next}")
}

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

/** The source playing, in short, for the row of Opções that opens the list: `1080p · HEVC`. */
internal fun sourceSummary(detail: SourceDetail): String {
    val parts = listOfNotNull(detail.resolution?.let(::resolutionLabel), detail.codec, detail.hdr.firstOrNull())
    return if (parts.isEmpty()) "Fonte ${detail.next}" else parts.joinToString(" · ")
}

/** The playing source in short, from the resolver's `sourceDetails`, else `Fonte N`; none before one plays. */
internal fun sourceSummary(details: JSONArray?, playing: Int): String? {
    if (playing <= 0) return null
    return sourceSummary(SourceDetail.list(details).firstOrNull { it.next == playing } ?: SourceDetail(playing))
}

/** Opções › Fonte (#2056): a heading per resolution, each source with its badges, release and notes; [choose] gets its number. */
internal fun sourceSection(details: List<SourceDetail>, playing: Int, choose: (Int) -> Unit) = PanelSection("source", "Fonte",
    sourceGroups(details, playing).flatMap { group ->
        group.rows.map { row ->
            // A long release name breaks after its dots, not mid-word.
            PanelChoice(row.badges.joinToString(" · "), row.next == playing, row.release?.replace(".", ".\u200B"), row.notes, lit = "recomendada",
                section = group.label) { choose(row.next) }
        }
    })
