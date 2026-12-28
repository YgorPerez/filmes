package cloud.temestudo.finder

import java.util.Locale

// A pick in Qualidade, Voz or Fonte that opens another file (#3915, spec #3911): what its button and the notice over
// the film say from the tap until it plays or fails, and which file may take the place of the one in play. The port of
// packages/finder/player-pick.ts; PlayerPickTest reads the web's examples, player-pick-golden.json.

/** What she asked for or what plays: what is known of it. Asked for, no [quality] is Automática. */
internal data class PickedFile(
    val quality: Int? = null,
    val language: String? = null,
    /** The source's number. */
    val source: Int? = null,
    /** The source whole, as the notice of a switch names it. */
    val label: String? = null
)

/** Where she picked it. */
internal enum class PickKind { QUALITY, VOICE, SOURCE }

internal data class PlayerPick(val kind: PickKind, val asked: PickedFile, val playing: PickedFile)

/** [CHANGED]: a file took over, of the quality asked for or a lower one. [CANCELLED]: she tapped what plays. After
 * [FAILED] or [CANCELLED] the film goes on untouched. */
internal enum class PickStage { ASKED, CHANGED, FAILED, CANCELLED }

/** How a pick found no source (#4866), with its [code] in the report: `PickEnding` of failure-report.ts. */
internal enum class PickEnding(val code: String) {
    SAME_FILE("same_file"), NOT_BETTER("not_better"), LEFT_LIST("left_list"), NO_LANGUAGE("no_language"), NOTHING_FOUND("nothing_found")
}

/** The file that took over, in a pick of Qualidade: its height, and whether the title [has] the one she asked for. */
internal data class OpenedPick(val quality: Int? = null, val has: HasQuality = HasQuality.HERS)

internal data class PickTold(
    /** What the button of Qualidade says, or in a pick of Voz, that one's; none when nobody knows the voice that plays. */
    val button: String?,
    /** The loading mark is on the button, and the notice stays. */
    val changing: Boolean,
    val notice: String
)

/** What the button of Qualidade says of a height. */
internal fun qualityButton(height: Int?) = height?.let(::resolutionLabel) ?: "Auto"

private fun voiceInWords(tag: String) = languageInWords(languageBase(tag))

/** What she asked for: by itself, and after "Mudando para". */
private fun PlayerPick.askedFor(): Pair<String, String> = when (kind) {
    PickKind.SOURCE -> sourceNumber(asked.source!!).let { it to "a $it" }
    PickKind.VOICE -> voiceInWords(asked.language!!).let { voice ->
        voice.replaceFirstChar { it.titlecase(Locale.forLanguageTag("pt-BR")) } to voice
    }
    PickKind.QUALITY -> if (asked.quality == null) "A qualidade automática" to "a qualidade automática"
        else resolutionLabel(asked.quality).let { it to it }
}

/** What plays goes on. */
private fun PlayerPick.goesOn() = when (kind) {
    PickKind.SOURCE -> playing.source?.let { "Continua na ${sourceNumber(it)}." }
    PickKind.VOICE -> playing.language?.let { "Continua em ${voiceInWords(it)}." }
    PickKind.QUALITY -> playing.quality?.let { "Continua em ${resolutionLabel(it)}." }
} ?: "O filme continua."

private fun PlayerPick.changedNotice(opened: OpenedPick) = when (kind) {
    PickKind.SOURCE -> switchNotice(Switch.Source(asked.label ?: sourceNumber(asked.source!!)))
    PickKind.VOICE -> switchNotice(Switch.Audio(spokenName(asked.language!!)))
    PickKind.QUALITY -> qualityNotice(asked.quality, opened.quality, opened.has)
        ?: "Tocando em ${opened.quality?.let(::resolutionLabel) ?: "outra qualidade"}."
}

/** What the player says of [pick] now. */
internal fun pickTold(pick: PlayerPick, stage: PickStage, opened: OpenedPick = OpenedPick()): PickTold {
    fun button(quality: Int?, language: String?) =
        if (pick.kind == PickKind.VOICE) language?.let(::spokenName) else qualityButton(quality)
    val asked = button(pick.asked.quality, pick.asked.language)
    val playing = button(pick.playing.quality, pick.playing.language)
    return when (stage) {
        PickStage.ASKED -> PickTold(asked, true, "Mudando para ${pick.askedFor().second}…")
        PickStage.CHANGED -> PickTold(if (pick.kind == PickKind.QUALITY) qualityButton(opened.quality) else asked, false, pick.changedNotice(opened))
        PickStage.FAILED -> PickTold(playing, false, "${pick.askedFor().first} não abriu. ${pick.goesOn()}")
        PickStage.CANCELLED -> PickTold(playing, false, pick.goesOn())
    }
}

/** Whether a file of the height [opened] may take the place of the one in play once she asked for [asked]: the
 * qualities are tried downwards from it ([fallbackTiers]), and stop at the one in play. */
internal fun takesOver(asked: Int?, opened: Int?, playing: Int?): Boolean {
    if (asked == null || opened == asked) return true
    fun down(height: Int?) = if ((height ?: 0) > asked) Int.MAX_VALUE else asked - (height ?: 0)
    return down(opened) < down(playing)
}

/** The quality kept for the title once a pick is at [stage]: the one she [asked] for, until a lower one [opened] in its
 * place, or nothing of it opened or she left it, which gives back the one [before] (#3916). A tap on the quality that
 * plays asks for that one. */
internal fun <T> choiceAfter(stage: PickStage, asked: T, before: T, opened: T = asked): T = when (stage) {
    PickStage.ASKED -> asked
    PickStage.CHANGED -> opened
    PickStage.FAILED, PickStage.CANCELLED -> before
}

/** How long a pick has to open a file, whatever is waited for: the server's answer, one file or several (#3916). Then the
 * film goes on as [PickStage.FAILED]. A file that got ready by then still takes over, and is the last one tried. */
internal const val PICK_LIMIT_MS = 60_000L
/** How long one file of them has, when others may come after it. */
internal const val PICK_FILE_LIMIT_MS = 20_000L
/** How long one that gets ready beside the film with a decoder of its own may show no picture, when another is left to
 * try (#4808). */
internal const val PICK_SILENT_LIMIT_MS = 10_000L
