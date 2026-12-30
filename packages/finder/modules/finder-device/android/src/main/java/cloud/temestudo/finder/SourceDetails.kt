package cloud.temestudo.finder

import java.text.NumberFormat
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

// What the player says of each Fonte de reprodução (#2056, map #2041): the port of
// packages/finder/source-details.ts. The resolver sends `sourceDetails` beside the sources'
// numbers, and Qualidade › Fonte lists them as cards (SourceCard.kt). Every label here is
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
    /** Nobody named the language: the server assumed English (#3645). */
    val assumedAudio: Boolean = false,
    /** A browser plays it as it is; every file here does (`fallbackTiers`). */
    val selfSufficient: Boolean = false,
    /** Nothing of the Casa or the device plays it here: no quality is offered for its sake, and it is tried last. */
    val unplayable: Boolean = false,
    /** The debrid has to download it before it plays (#4669): the server asks for that, for one file at a time, and
     * nothing here prepares it beside others. */
    val toFetch: Boolean = false,
    /** Recorded in a cinema: CAM, telesync or telecine. It plays only when she picks it (#4331). */
    val camera: Boolean = false,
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
                assumedAudio = item.optBoolean("assumedAudio"),
                selfSufficient = item.optBoolean("selfSufficient"),
                unplayable = item.optBoolean("unplayable"),
                toFetch = item.optBoolean("toFetch"),
                camera = item.optBoolean("camera"),
                channels = text("channels"),
                addons = texts("addons"),
                fileId = text("fileId")
            )
        }
    }
}

/** What tells a recording from a copy in every list (packages/finder/cinema-recording.ts). */
internal const val RECORDING = "gravação de cinema"

/** The recordings of [files], once no copy that plays here is among them: the ones to offer. [files] leaves out what
 * failed. */
internal fun recordingsLeft(files: List<SourceDetail>): List<SourceDetail> =
    if (files.any { !it.camera && !it.unplayable }) emptyList() else files.filter { it.camera }

/** Whether the file of [data], as the resolver gave it, is a recording. */
internal fun isRecording(data: JSONObject): Boolean {
    val file = data.optString("fileId")
    return SourceDetail.list(data.optJSONArray("sourceDetails")).any { it.camera && it.fileId == file }
}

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

internal fun sizeLabel(bytes: Long): String {
    val gb = bytes / 1024.0 / 1024 / 1024
    val (amount, unit) = if (gb >= 1) gb to "GB" else bytes / 1024.0 / 1024 to "MB"
    // Making a format costs a TV some milliseconds, and a film has dozens of sources (#5292).
    return synchronized(sizes) {
        sizes.maximumFractionDigits = if (unit == "GB") 1 else 0
        sizes.format(amount)
    } + " " + unit
}

private val sizes = NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-BR"))

internal fun providerLabel(detail: SourceDetail): String? =
    detail.addons.joinToString(" + ") { ADDONS[it] ?: it }.ifEmpty { null }

/**
 * Voz, one list (#3185, #3572, #3939): the lines of [voiceLines], of the file's [tracks], or of its source's languages
 * when it has no two to switch, and of the other sources; then, in grey, the languages nothing is sure of: those only a
 * guess gives, and the rest of what the app can look for. A source known to be [blocked], by its file, does not count.
 * [take] plays a track of the file, and [stay] is a pick of the one voice of a file with none to switch. A line of
 * another file [ask]s for the language, so the play keeps to it when a source fails; without [ask], or in a language
 * it can't ask for, it plays the best source listed with it. [opening] is the language being asked for now, and
 * [asked] the one that what plays was opened for.
 */
internal fun sourceAudioSection(
    data: JSONObject, choices: List<Int>, active: Int, tracks: () -> List<Track>, take: (Track, String) -> Unit = { _, _ -> },
    lists: LanguageLists = NO_LISTS, original: List<String> = emptyList(), asked: String? = null, opening: String? = null,
    blocked: Set<String> = emptySet(), stay: () -> Unit = {}, ask: ((String) -> Unit)? = null, switch: (Int) -> Unit
): PanelSection {
    val details = SourceDetail.list(data.optJSONArray("sourceDetails"))
    val mine = details.find { it.next == active }
    val (guessed, stated) = details.filter { it.next in choices && it.next != active && !it.camera && it.fileId !in blocked }
        .sortedBy { it.next }.partition { it.ambiguousAudio }
    val sought = opening?.let(::languageBase)
    fun voices(): VoiceLines {
        val now = tracks()
        val heard = now.singleOrNull()?.format?.language
        // The file knows better than a guess about it.
        val said = if (mine?.ambiguousAudio == true && namesLanguage(heard)) emptyList()
            else mine?.audio.orEmpty().ifEmpty { data.optJSONArray("audio").strings() }
        return voiceLines(Voices(if (now.size > 1) fileVoices(now) else emptyList(), voiceOn(now), said, heard, asked,
            stated.map { it.next to it.audio }, lists, original, opening))
    }

    val sure = voices()
    val seen = sure.lines.mapTo(mutableSetOf()) { it.language }
    val guesses = guessed.flatMap { detail -> detail.audio.map { it to detail.next } }
    val rest = if (ask == null) emptyList() else AUDIO_LANGUAGES.map { it to null }
    val unsure = (guesses + rest).filter { (code) ->
        namesLanguage(code) && (languageBase(code) == sought || lists.acceptsAudio(listOf(code), original)) && seen.add(languageBase(code))
    }.map { (code, source) -> searchLine(code, original, source) }
    // The language on its way is the one on, even one no source says it has.
    val coming = unsure.firstOrNull { it.language == sought }?.value

    val searches = (sure.lines + unsure).filter { it.search != null }.associateBy { it.value }
    fun pick(version: LanguageVersion) {
        val other = searches[version.value]
        val track = version.trackOf(tracks())
        val code = other?.let { AUDIO_LANGUAGES.firstOrNull { code -> language(code) == language(it.language) } }
        when {
            track != null -> take(track, version.name)
            other == null -> stay()
            ask != null && code != null -> ask(code)
            else -> other.source?.let(switch)
        }
    }
    return PanelSection("audio", "Voz",
        lineChoices({ voices().let { it.lines to (coming ?: it.on) } }, pick = ::pick) + lineChoices({ unsure to coming }, unsure = true, pick = ::pick),
        note = "Em cinza, o Finder ainda precisa procurar uma fonte.".takeIf { unsure.isNotEmpty() })
}

/** A source in short: `Fonte 2 · 1080p · HEVC · 2,8 GB`. */
internal fun sourceSummary(detail: SourceDetail): String = listOfNotNull(sourceNumber(detail.next),
    detail.resolution?.let(::resolutionLabel), detail.codec, detail.hdr.firstOrNull(), detail.size?.let(::sizeLabel),
    RECORDING.takeIf { detail.camera })
    .joinToString(" · ")

/** A source whole, as the notice after a switch names it: its summary, then who lists it. */
internal fun sourceLabel(detail: SourceDetail): String =
    listOfNotNull(sourceSummary(detail), providerLabel(detail)).joinToString(" · ")

/** What the resolver said of the playing source, else its number. */
internal fun playingDetail(details: JSONArray?, playing: Int) =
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

/**
 * What the remotes say of each source, without its number, which they say themselves. A list is read once, however often
 * it is told: the player reports every 2.5 s and twice in a press of play, on the thread of the keys, and a film may have
 * 200 sources (#4955, #4907). A list that changes is another array.
 */
internal class SourceNames {
    private var details: JSONArray? = null
    private var choices = emptyList<Int>()
    private var names = JSONArray()

    fun of(details: JSONArray, choices: List<Int>): JSONArray {
        if (details === this.details && choices == this.choices) return names
        val read = SourceDetail.list(details).asReversed().associateBy { it.next }
        names = JSONArray(choices.map { next ->
            sourceSummary(read[next] ?: SourceDetail(next)).removePrefix(sourceNumber(next)).removePrefix(" · ")
        })
        this.details = details
        this.choices = choices
        return names
    }
}
