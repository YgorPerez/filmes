package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import java.util.Locale

private val portuguese = Locale.forLanguageTag("pt-BR")

/** How a track reads in the panel: its language, then the source's own label or the channels. */
internal fun trackName(format: Format, position: Int, audio: Boolean): String {
    val code = format.language?.takeUnless { it.isBlank() || it == "und" }
    val language = code?.let { Locale.forLanguageTag(it).getDisplayLanguage(portuguese) }?.takeIf { it.isNotBlank() }
        ?.replaceFirstChar { it.titlecase(portuguese) }
    val label = format.label?.takeUnless { it.isBlank() || it.equals(language, ignoreCase = true) }
    val channels = when (format.channelCount) {
        Format.NO_VALUE, 0 -> null
        1 -> "mono"
        2 -> "estéreo"
        6 -> "5.1"
        8 -> "7.1"
        else -> "${format.channelCount} canais"
    }.takeIf { audio && label == null }
    val forced = if (!audio && format.selectionFlags and C.SELECTION_FLAG_FORCED != 0) "forçada" else null
    val name = language ?: (if (audio) "Áudio" else "Legenda") + " $position"
    return listOfNotNull(name, label, channels, forced).joinToString(" · ")
}

/**
 * The audio and subtitle sections of the side panel, read from what Media3 is playing now.
 * A pick sets the same override [LiveTracks] would; [TitlePlayback.remember] keeps it.
 */
internal fun trackSections(media: Player?, playback: TitlePlayback?, picked: () -> Unit): List<PanelSection> {
    if (media == null) return emptyList()
    val tracks = media.currentTracks
    fun choose(type: Int, track: Track?) {
        val settings = media.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
            .setTrackTypeDisabled(type, track == null)
        if (track != null) settings.setOverrideForType(track.override())
        media.trackSelectionParameters = settings.build()
        picked()
    }
    val sections = mutableListOf<PanelSection>()
    val audio = tracks.available(C.TRACK_TYPE_AUDIO)
    if (audio.isNotEmpty()) sections += PanelSection("audio", "Áudio", audio.mapIndexed { i, track ->
        PanelChoice(trackName(track.format, i + 1, true), track.group.isTrackSelected(track.index)) {
            choose(C.TRACK_TYPE_AUDIO, track)
        }
    })
    val text = tracks.available(C.TRACK_TYPE_TEXT)
    val off = text.none { it.group.isTrackSelected(it.index) }
    sections += PanelSection("subtitles", "Legendas",
        listOf(PanelChoice("Desligadas", off) { choose(C.TRACK_TYPE_TEXT, null) }) +
            text.mapIndexed { i, track ->
                PanelChoice(trackName(track.format, i + 1, false), track.group.isTrackSelected(track.index)) {
                    choose(C.TRACK_TYPE_TEXT, track)
                }
            },
        note = if (text.isEmpty()) "Esta fonte não traz legendas." else null)
    if (playback != null && text.isNotEmpty()) {
        sections += PanelSection("delay", "Atraso da legenda", stepper = PanelStepper(
            delayLabel(playback.subtitleDelayMs), "−0,1 s", "+0,1 s",
            { playback.shiftSubtitles(-100) }, { playback.shiftSubtitles(100) }),
            note = "Para mais tarde, +; para antes, −.")
    }
    return sections
}

/**
 * Detalhes › Em reprodução (#2055, #2057), as the web's `playingFacts`: the source [playing], the
 * audio and the subtitle [media] plays, named as Áudio e legendas names them; the audio is the
 * source's when Media3 lists none, and the delay shows when it is not zero.
 */
internal fun playingFacts(playing: PlayingDetails, media: Player?, delayMs: Long): List<PanelFact> {
    val tracks = media?.currentTracks
    fun chosen(type: Int, audio: Boolean) = tracks?.available(type)?.withIndex()
        ?.firstOrNull { (_, track) -> track.group.isTrackSelected(track.index) }
        ?.let { (i, track) -> trackName(track.format, i + 1, audio) }
    val subtitle = chosen(C.TRACK_TYPE_TEXT, false)
    return listOf(
        PanelFact(playing.picture, "Fonte", listOfNotNull(playing.provider, playing.release)),
        PanelFact(chosen(C.TRACK_TYPE_AUDIO, true) ?: playing.audio ?: "Faixa do arquivo", "Áudio"),
        PanelFact(subtitle ?: "Sem legendas", "Legenda",
            listOfNotNull(if (subtitle != null && delayMs != 0L) "Atraso de " + delayLabel(delayMs) else null))
    )
}

internal fun delayLabel(ms: Long): String {
    if (ms == 0L) return "0,0 s"
    val sign = if (ms > 0) "+" else "−"
    val tenths = kotlin.math.abs(ms) / 100
    return "$sign${tenths / 10},${tenths % 10} s"
}
