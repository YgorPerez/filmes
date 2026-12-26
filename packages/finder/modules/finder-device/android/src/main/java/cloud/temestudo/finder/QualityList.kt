package cloud.temestudo.finder

import android.content.Context
import org.json.JSONArray

// The lines of Qualidade (#3653, spec #3644): Automática, then each quality the title has here. The port of
// packages/finder/quality-list.ts and kept-quality.ts; QualityListTest reads the web's examples, quality-list-golden.json.

internal data class QualityLine(
    /** The height it asks for; none is Automática. */
    val quality: Int? = null,
    /** `4K`, `1080p`... */
    val label: String,
    /** Of the source it would open. */
    val size: String? = null,
    /** `só em inglês`, or what Automática plays now. */
    val note: String? = null
)

/**
 * What a play asks for: the quality [picked] for the title, none being Automática, and the audio [languages], where
 * `original` stands for the title's own. With [anyAudio] she picked it for this very play, whatever language it has.
 */
internal data class AskedQuality(
    val picked: Int? = null, val languages: List<String> = emptyList(), val original: List<String> = emptyList(),
    val anyAudio: Boolean = false
) {
    private val hers = languages.flatMap { if (it == "original") original else listOf(it) }.map(::languageBase)

    /** Whether [detail] speaks a language she asks for; every one does when she asks for none. */
    fun speaks(detail: SourceDetail) = hers.isEmpty() || detail.audio.any { languageBase(it) in hers }
}

internal const val AUTOMATIC = "Automática"

/** While the title opens nobody knows what it has: what she can ask for. */
internal fun openingQualities(ceiling: Int): List<QualityLine> = listOf(QualityLine(label = AUTOMATIC)) +
    listOf(2160, 1080, 720).filter { it <= ceiling }.map { QualityLine(it, resolutionLabel(it)) }

/** The qualities of [details] that play here, up to the [ceiling] of Ajustes. [playing] is the source on screen, by its
 * number, and [blocked] are those that do not play. */
internal fun qualityLines(
    details: List<SourceDetail>, playing: Int?, blocked: Set<Int>, ceiling: Int, asked: AskedQuality
): List<QualityLine> {
    val opens = mutableMapOf<Int, SourceDetail>()
    for (detail in details.sortedBy { it.next }) {
        val height = detail.resolution ?: continue
        if (height > ceiling || ((detail.unplayable || detail.next in blocked) && detail.next != playing)) continue
        val best = opens[height]
        if (best == null || (asked.speaks(detail) && !asked.speaks(best))) opens[height] = detail
    }
    val now = details.find { it.next == playing }?.resolution
    val automatic = QualityLine(label = AUTOMATIC,
        note = now?.takeIf { asked.picked == null }?.let { "agora em " + resolutionLabel(it) })
    return listOf(automatic) + opens.entries.sortedByDescending { it.key }.map { (height, detail) ->
        val other = detail.audio.firstOrNull(::namesLanguage)
        QualityLine(height, resolutionLabel(height), detail.size?.let(::sizeLabel),
            other?.takeUnless { asked.speaks(detail) }?.let { "só em " + languageInWords(it) })
    }
}

/** Whether the title has the quality she picked in a language this play takes, only in another, or not at all. */
internal enum class HasQuality { HERS, OTHER, NONE }

/** What the player says when it plays another quality than the one she [picked]. */
internal fun qualityNotice(picked: Int?, playing: Int?, has: HasQuality): String? {
    if (picked == null || picked == playing) return null
    val label = resolutionLabel(picked)
    val why = when (has) {
        HasQuality.HERS -> "Nenhuma fonte em $label abriu."
        HasQuality.OTHER -> "$label aqui só em outro idioma."
        HasQuality.NONE -> "Sem fonte em $label aqui."
    }
    return "$why Tocando em ${playing?.let(::resolutionLabel) ?: "outra qualidade"}."
}

/**
 * The files of a play in the order they are tried, each tier whole before the next one. In Automática there is one.
 * With a quality picked, its files come first, then the next qualities down, then the ones above it; a quality kept
 * from another play goes down before it leaves her language. What nothing plays here comes after every other.
 */
internal fun fallbackTiers(details: List<SourceDetail>, asked: AskedQuality): List<List<SourceDetail>> {
    fun place(detail: SourceDetail): Pair<Int, Int> {
        val picked = asked.picked ?: return 0 to 0
        if (detail.unplayable) return Int.MAX_VALUE to Int.MAX_VALUE
        val height = detail.resolution ?: 0
        val other = if (asked.speaks(detail)) 0 else 1
        val down = if (height > picked) Int.MAX_VALUE else picked - height
        return if (asked.anyAudio) down to other else other to down
    }
    return details.groupBy(::place).entries.sortedWith(compareBy({ it.key.first }, { it.key.second }))
        .map { (_, files) -> files.sortedWith(compareBy({ !it.selfSufficient }, { it.next })) }
}

/**
 * The quality she picked for a title on this device: one for a profile and a title, and a série keeps one for all its
 * episodes. Automática erases it, and leaving the Casa erases them all.
 */
internal class KeptQualities(context: Context) {
    private val saved = context.getSharedPreferences("title_quality", Context.MODE_PRIVATE)
    private fun key(household: String, person: String, title: String) = JSONArray(listOf(household, person, title)).toString()

    fun of(household: String, person: String, title: String): Int? =
        saved.getInt(key(household, person, title), 0).takeIf { it > 0 }

    fun keep(household: String, person: String, title: String, height: Int?) = saved.edit().run {
        val key = key(household, person, title)
        if (height == null) remove(key) else putInt(key, height)
    }.apply()

    fun forget() = saved.edit().clear().apply()
}
