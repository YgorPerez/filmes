package cloud.temestudo.finder

import android.content.Context
import org.json.JSONArray

// The lines of Qualidade (#3653, spec #3644): Automática, then each quality the title has here. The port of
// packages/finder/quality-list.ts and kept-quality.ts; QualityListTest reads the web's examples, quality-list-golden.json.

/** What this play knows of a quality (#4672): its picture came, the debrid still prepares every copy of it that is left,
 * or only its sources say that they have it. The port of packages/finder/quality-proof.ts. */
internal enum class QualityProof(val words: String) { PLAYED("já tocou"), PREPARING("preparando"), ANNOUNCED("a confirmar") }

internal data class QualityLine(
    /** The height it asks for; none is Automática. */
    val quality: Int? = null,
    /** `4K`, `1080p`... */
    val label: String,
    /** Of the source it would open. */
    val size: String? = null,
    /** `só em inglês`, or what Automática plays now. */
    val note: String? = null,
    /** The language `só em` names: this playback alone asks for it (#4669). */
    val language: String? = null,
    /** None of Automática, nor while the title opens. */
    val proof: QualityProof? = null
) {
    /** What its row says under the name, besides the [size]. */
    fun said(): String? = listOfNotNull(note, proof?.words).joinToString(" · ").ifEmpty { null }
}

/**
 * What a play asks for: the quality [picked] for the title, none being Automática, and the audio [languages], where
 * `original` stands for the title's own. With [anyAudio] she picked it for this very play: the ones above it have an order.
 */
internal data class AskedQuality(
    val picked: Int? = null, val languages: List<String> = emptyList(), val original: List<String> = emptyList(),
    val anyAudio: Boolean = false
) {
    private val hers = languages.flatMap { if (it == "original") original else listOf(it) }.map(::languageBase)

    /** Whether [detail] speaks a language she asks for; every one does when she asks for none. */
    fun speaks(detail: SourceDetail) = hers.isEmpty() || detail.audio.any { languageBase(it) in hers }

    /** How far [detail] is from them: 0 has one, 1 names none and may have hers (#3778), 2 names only others. */
    fun distance(detail: SourceDetail) = if (speaks(detail)) 0 else if (detail.audio.none(::namesLanguage)) 1 else 2
}

internal const val AUTOMATIC = "Automática"

/** While the title opens nobody knows what it has: what she can ask for. */
internal fun openingQualities(ceiling: Int): List<QualityLine> = listOf(QualityLine(label = AUTOMATIC)) +
    listOf(2160, 1080, 720).filter { it <= ceiling }.map { QualityLine(it, resolutionLabel(it)) }

/** The qualities of [details] that play here, up to the [ceiling] of Ajustes. [playing] is the source on screen, by its
 * number, [blocked] are those that do not play and [preparing] those the debrid still prepares. [shown] are the heights
 * whose picture this play showed. A recording is picked in Fonte only (#4331). */
internal fun qualityLines(
    details: List<SourceDetail>, playing: Int?, blocked: Set<Int>, ceiling: Int, asked: AskedQuality,
    preparing: Set<Int> = emptySet(), shown: Set<Int> = emptySet()
): List<QualityLine> {
    val opens = mutableMapOf<Int, SourceDetail>()
    // One that may open now keeps its quality from being only prepared.
    val ready = mutableSetOf<Int>()
    for (detail in details.sortedBy { it.next }) {
        val height = detail.resolution ?: continue
        if (height > ceiling || ((detail.unplayable || detail.camera || detail.next in blocked) && detail.next != playing)) continue
        if (detail.next !in preparing) ready += height
        val best = opens[height]
        if (best == null || asked.distance(detail) < asked.distance(best)) opens[height] = detail
    }
    val now = details.find { it.next == playing }?.resolution
    val automatic = QualityLine(label = AUTOMATIC,
        note = now?.takeIf { asked.picked == null }?.let { "agora em " + resolutionLabel(it) })
    return listOf(automatic) + opens.entries.sortedByDescending { it.key }.map { (height, detail) ->
        val other = detail.audio.firstOrNull(::namesLanguage).takeIf { asked.distance(detail) == 2 }
        QualityLine(height, resolutionLabel(height), detail.size?.let(::sizeLabel),
            other?.let { "só em " + languageInWords(it) }, other,
            when (height) {
                in shown -> QualityProof.PLAYED
                in ready -> QualityProof.ANNOUNCED
                else -> QualityProof.PREPARING
            })
    }
}

/** Whether the title has the quality she picked in a language this play takes, only in another, or not at all.
 * [MISLABELED]: what plays was listed in it, and its picture is of another. */
internal enum class HasQuality { HERS, OTHER, NONE, MISLABELED }

/** Which of them it is. A quality of a source that names no language is not only in another (#3778). */
internal fun qualityHas(details: List<SourceDetail>, asked: AskedQuality): HasQuality {
    val files = details.filter { it.resolution == asked.picked && !it.camera }
    return when {
        files.isEmpty() -> HasQuality.NONE
        files.any { asked.distance(it) < 2 } -> HasQuality.HERS
        else -> HasQuality.OTHER
    }
}

/** The quality of a picture of [width] by [height]. Widescreen releases often crop the black bars: 1280 x 544 is 720p,
 * and 854 x 364 is 480p. */
internal fun pictureQuality(width: Int, height: Int): Int = maxOf(height, when (width) {
    7680 -> 4320
    3840 -> 2160
    2560 -> 1440
    1920 -> 1080
    1280 -> 720
    1024 -> 576
    in 848..854 -> 480
    640 -> 360
    else -> 0
})

/** What the player says when it plays another quality than the one she [picked]. */
internal fun qualityNotice(picked: Int?, playing: Int?, has: HasQuality): String? {
    if (picked == null || picked == playing) return null
    val label = resolutionLabel(picked)
    val why = when (has) {
        HasQuality.HERS -> "Nenhuma fonte em $label abriu."
        HasQuality.OTHER -> "$label aqui só em outro idioma."
        HasQuality.NONE -> "Sem fonte em $label aqui."
        HasQuality.MISLABELED -> "A fonte de $label tem outra qualidade."
    }
    return "$why Tocando em ${playing?.let(::resolutionLabel) ?: "outra qualidade"}."
}

/** The quality marked in the list: the one she [picked], until a higher one is [playing] for want of it and of any
 * below (#4669). What she picked is still what the next play asks for. */
internal fun qualityShown(picked: Int?, playing: Int?) = if (picked != null && playing != null && playing > picked) playing else picked

/** Where [detail] is in the order of a play with a quality picked, part by part: her language, whether it is ready, the
 * height from the picked one down, then up. All the same in Automática. */
private fun AskedQuality.place(detail: SourceDetail): List<Int> {
    if (picked == null) return listOf(0)
    if (detail.unplayable) return listOf(Int.MAX_VALUE)
    val height = detail.resolution ?: 0
    val away = distance(detail)
    val above = height > picked
    // What the debrid has to download comes after what is ready in its language, and before any other language (#4669).
    return listOf(away / 2, if (detail.toFetch) 1 else 0, if (above) Int.MAX_VALUE else picked - height, if (anyAudio && above) height else 0, away)
}

private val inTurn = Comparator<List<Int>> { a, b ->
    a.zip(b).firstOrNull { (one, other) -> one != other }?.let { (one, other) -> one.compareTo(other) } ?: 0
}

/** Whether a file that opened takes the place of the film in play, once she picked a quality over it: when it goes before
 * the film in the order. One above her pick does only over a film in another language; in the film's own, it stays
 * (#4669). */
internal fun replacesFilm(asked: AskedQuality, opened: SourceDetail, playing: SourceDetail): Boolean {
    val picked = asked.picked ?: return true
    val order = asked.copy(anyAudio = false)
    // The film is there, however it came to be, and the quality she picked herself is waited for over it.
    val waited = opened.resolution == picked
    val place = order.place(if (waited) opened.copy(toFetch = false) else opened)
    val film = order.place(playing.copy(toFetch = false))
    val turn = inTurn.compare(place, film)
    val above = (opened.resolution ?: 0) > picked
    return turn <= 0 && (waited || turn < 0 && !(above && place.first() == film.first()))
}

/** Whether the list says enough of a file to leave it out unseen: its height, and a language that is no guess. */
internal val SourceDetail.wellKnown get() =
    resolution != null && !ambiguousAudio && !assumedAudio && audio.any(::namesLanguage)

/**
 * The files of a play in the order they are tried, each tier whole before the next one. In Automática there is one.
 * With a quality picked, its files come first, then the next qualities down, then the ones above it, all in her language
 * before any in another (#4669). Above one picked for this play the nearest goes first; one kept from another play has no
 * order there. In a height, what names no language comes after hers (#3778). What nothing plays here comes after every
 * other.
 */
internal fun fallbackTiers(details: List<SourceDetail>, asked: AskedQuality): List<List<SourceDetail>> =
    details.groupBy(asked::place).entries.sortedWith(compareBy(inTurn) { it.key })
        .map { (_, files) -> files.sortedWith(compareBy({ !it.selfSufficient }, { it.next })) }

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
