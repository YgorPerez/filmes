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
    sections += subtitleSection(text, playback) { choose(C.TRACK_TYPE_TEXT, it) }
    val chosen = text.firstOrNull { it.group.isTrackSelected(it.index) }
    if (playback != null && chosen != null) syncSection(media, playback, chosen.format.id, picked)?.let { sections += it }
    if (playback != null && text.isNotEmpty()) {
        sections += PanelSection("delay", "Atraso da legenda", stepper = PanelStepper(
            delayLabel(playback.subtitleDelayMs), "−0,1 s", "+0,1 s",
            { playback.shiftSubtitles(-100) }, { playback.shiftSubtitles(100) }),
            note = "Para mais tarde, +; para antes, −.")
        sections += PanelSection("size", "Tamanho da legenda", listOf(80 to "Pequena", 100 to "Média", 130 to "Grande").map { (size, label) ->
            PanelChoice(label, playback.subtitleSizePercent == size) {
                playback.subtitleSizePercent = size
                picked()
            }
        })
        sections += PanelSection("color", "Cor da legenda", listOf(
            R.color.finder_subtitle_white to "Branca", R.color.finder_subtitle_yellow to "Amarela",
            R.color.finder_subtitle_cyan to "Ciano", R.color.finder_subtitle_green to "Verde"
        ).map { (color, label) ->
            PanelChoice(label, playback.subtitleColor == color) {
                playback.subtitleColor = color
                picked()
            }
        })
    }
    return sections
}

internal fun delayLabel(ms: Long): String {
    if (ms == 0L) return "0,0 s"
    val sign = if (ms > 0) "+" else "−"
    val tenths = kotlin.math.abs(ms) / 100
    return "$sign${tenths / 10},${tenths % 10} s"
}

/**
 * Legendas as the web lists them (#2056): Sem legendas, then by language, her languages first and
 * the rest folded, each entry numbered with what it is ([ExternalSubtitle.label], or "embutida").
 */
private fun subtitleSection(text: List<Track>, playback: TitlePlayback?, choose: (Track?) -> Unit): PanelSection {
    val listed = text.mapIndexed { i, track ->
        val subtitle = playback?.subtitleOf(track.format.id)
        val description = if (subtitle != null) listOfNotNull(subtitle.label,
            "sincronizada automaticamente".takeIf { playback.syncState(track.format.id) == SyncState.SYNCED }).joinToString(" · ")
        else listOfNotNull("embutida", track.format.label?.takeIf { it.isNotBlank() },
            "forçada".takeIf { track.format.selectionFlags and C.SELECTION_FLAG_FORCED != 0 }).joinToString(" · ")
        ListedTrack(i.toString(), track.language.takeUnless { it == "und" }.orEmpty(), description)
    }
    val plan = playback?.plan
    val languages = plan?.let { listOf(it.subtitleLanguage) + it.subtitleFallbacks }.orEmpty()
    val choices = subtitleSections(listed, languages).flatMap { section ->
        section.entries.map { entry ->
            val track = text[entry.value.toInt()]
            // Without her languages, nothing is "other".
            PanelChoice(entry.label, track.group.isTrackSelected(track.index), entry.note, section = section.name,
                folded = section.folded && languages.isNotEmpty()) { choose(track) }
        }
    }
    val off = text.none { it.group.isTrackSelected(it.index) }
    return PanelSection("subtitles", "Legendas",
        if (choices.isEmpty()) emptyList() else listOf(PanelChoice("Sem legendas", off) { choose(null) }) + choices,
        note = if (text.isEmpty()) "Nenhuma legenda disponível nesta fonte." else null)
}

/** Sincronização (#2048) of the chosen subtitle, when the server aligned it: Desfazer, Sincronizar de novo. */
private fun syncSection(media: Player, playback: TitlePlayback, formatId: String?, picked: () -> Unit): PanelSection? {
    val state = playback.syncState(formatId) ?: return null
    val synced = state == SyncState.SYNCED
    return PanelSection("sync", "Sincronização", listOfNotNull(
        PanelChoice("Desfazer", false) {
            playback.undoSync(media, formatId)
            picked()
        }.takeIf { synced },
        PanelChoice("Sincronizar de novo", false) {
            playback.syncAgain(media, formatId)
            picked()
        }
    ), note = (if (synced) "Sincronizada automaticamente" else "No tempo original da legenda") +
        "\nSincronizar de novo acerta a legenda pelo trecho que está passando.")
}
