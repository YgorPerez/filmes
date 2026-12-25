package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.Tracks

/** An audio track's technical name, for Detalhes (#2097, #3185): `Faixa 2 · Inglês · 5.1 · AC-3`. */
internal fun audioName(format: Format, position: Int): String = audioTrackLabel(position, format.language, format.label,
    format.channelCount.takeIf { it != Format.NO_VALUE }, format.sampleMimeType)

/**
 * The audio and subtitle sections of the side panel, read from what Media3 is playing now. The time of the
 * subtitle that is on comes before the tracks (#3549).
 * A pick sets the same override [LiveTracks] would; [TitlePlayback.remember] keeps it, and [told]
 * gets the notice that says it (#2097).
 */
internal fun trackSections(
    media: Player?, playback: TitlePlayback?, told: (String) -> Unit = {},
    voice: (List<Track>, PanelSection) -> PanelSection = { _, file -> file }, picked: () -> Unit
): List<PanelSection> {
    if (media == null) return emptyList()
    val tracks = media.currentTracks
    fun choose(type: Int, track: Track?) {
        val settings = media.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
            .setTrackTypeDisabled(type, track == null)
        if (track != null) settings.setOverrideForType(track.override())
        // A result can arrive before Media3 reports the new tracks.
        if (track == null || !track.group.isTrackSelected(track.index)) playback?.speechSync?.select(Tracks.EMPTY)
        media.trackSelectionParameters = settings.build()
        picked()
    }
    val sections = mutableListOf<PanelSection>()
    val audio = tracks.available(C.TRACK_TYPE_AUDIO)
    sections += voice(audio, audioSection(audio) { track, name ->
        val already = track.group.isTrackSelected(track.index)
        choose(C.TRACK_TYPE_AUDIO, track)
        if (!already) told(switchNotice(Switch.Audio(name)))
    })
    val text = tracks.available(C.TRACK_TYPE_TEXT)
    val chosen = text.firstOrNull { it.group.isTrackSelected(it.index) }
    if (playback != null && chosen != null) {
        sections += PanelSection("delay", "Atraso da legenda", stepper = PanelStepper(
            delayLabel(playback.subtitleDelayMs), "−0,1 s", "+0,1 s",
            { playback.shiftSubtitles(-100) }, { playback.shiftSubtitles(100) }) { delayLabel(playback.subtitleDelayMs) },
            note = "Para mais tarde, +; para antes, −.")
        syncSection(media, playback, chosen.format.id, picked)?.let { sections += it }
    }
    sections += SubtitlePanel(media, playback) { track, label ->
        val on = media.currentTracks.available(C.TRACK_TYPE_TEXT).firstOrNull { it.group.isTrackSelected(it.index) }
        choose(C.TRACK_TYPE_TEXT, track)
        if (track != on) told(switchNotice(Switch.Subtitle(label)))
    }.first()
    return sections
}

/**
 * Detalhes › Em reprodução (#2055, #2057), as the web's `playingFacts`: the source [playing], the
 * subtitle [media] plays, named as Legenda names it, and its audio by its technical name (#3185); the
 * audio is the source's when Media3 lists none, and the delay shows when it is not zero.
 */
internal fun playingFacts(playing: PlayingDetails, media: Player?, playback: TitlePlayback?): List<PanelFact> {
    val tracks = media?.currentTracks
    val audio = tracks?.available(C.TRACK_TYPE_AUDIO)?.withIndex()
        ?.firstOrNull { (_, track) -> track.group.isTrackSelected(track.index) }
        ?.let { (i, track) -> audioName(track.format, i + 1) }
    val text = tracks?.available(C.TRACK_TYPE_TEXT).orEmpty()
    val on = text.firstOrNull { it.group.isTrackSelected(it.index) }?.key(text)
    val subtitle = subtitleSections(listedSubtitles(text, playback), emptyList()).flatMap { it.entries }.firstOrNull { it.value == on }
    val delay = playback?.subtitleDelayMs ?: 0L
    return listOf(
        PanelFact(playing.picture, "Fonte", listOfNotNull(playing.provider, playing.release)),
        PanelFact(audio ?: playing.audio ?: audioTrackLabel(1), "Voz"),
        PanelFact(subtitle?.label ?: "Sem legendas", "Legenda",
            listOfNotNull(subtitle?.note, if (subtitle?.note != null && delay != 0L) "Atraso de " + delayLabel(delay) else null))
    )
}

internal fun delayLabel(ms: Long): String {
    if (ms == 0L) return "0,0 s"
    val sign = if (ms > 0) "+" else "−"
    val tenths = kotlin.math.abs(ms) / 100
    return "$sign${tenths / 10},${tenths % 10} s"
}

/**
 * Voz, as the web's (#2098, #3185): the file's tracks by language, or, when Media3 lists none
 * it can play, the one the source plays, so a source without subtitles still shows its audio.
 */
internal fun audioSection(audio: List<Track>, choose: (Track, String) -> Unit) = PanelSection("audio", "Voz",
    if (audio.isEmpty()) listOf(PanelChoice(SOURCE_AUDIO, true) {})
    else audio.zip(voiceRows(audio.mapIndexed { i, track -> VoiceTrack.of(track.format, i + 1) })) { track, row ->
        PanelChoice(row.label, track.group.isTrackSelected(track.index), row.note) { choose(track, row.name) }
    })

private fun fixed(track: Track) = track.format.sampleMimeType in setOf("application/pgs", "application/dvbsubs", "application/vobsub")

/** Which of [tracks] this is, the same after another track is picked. */
private fun Track.key(tracks: List<Track>) =
    group.mediaTrackGroup.id.takeIf { it.isNotEmpty() }?.let { "$it:$index" } ?: tracks.indexOf(this).toString()

/** The [text] tracks as the list takes them: what each is ([ExternalSubtitle.label], or "embutida") and its short note. */
private fun listedSubtitles(text: List<Track>, playback: TitlePlayback?) = text.map { track ->
    val subtitle = playback?.subtitleOf(track.format.id)
    val forced = track.format.selectionFlags and C.SELECTION_FLAG_FORCED != 0
    val synced = playback?.syncState(track.format.id) == SyncState.SYNCED
    val description = if (subtitle != null) listOfNotNull(subtitle.label, "sincronizada automaticamente".takeIf { synced })
        else listOfNotNull(if (fixed(track)) "imagem · estilo fixo" else "embutida", track.format.label?.takeIf { it.isNotBlank() },
            "forçada".takeIf { forced })
    val origin = subtitle?.takeIf { it.provider != "embedded" }?.origin ?: SubtitleOrigin.EMBEDDED
    ListedTrack(track.key(text), track.language.takeUnless { it == "und" }.orEmpty(), description.joinToString(" · "),
        subtitleNote(origin, forced, fixed(track), synced, subtitle?.sameRelease == true))
}

/**
 * Legenda's tracks (#3549), in pages: the first has Sem legendas, what [subtitlePages] puts there and the lines
 * that open the others. An open page keeps the tracks it opened with, so a pick only moves the check.
 */
private class SubtitlePanel(private val media: Player, private val playback: TitlePlayback?, private val choose: (Track?, String?) -> Unit) {
    private val text get() = media.currentTracks.available(C.TRACK_TYPE_TEXT)
    private val languages = playback?.plan?.let { listOf(it.subtitleLanguage) + it.subtitleFallbacks }.orEmpty().filter { it.isNotBlank() }
    private val on = text.let { now -> now.firstOrNull { it.group.isTrackSelected(it.index) }?.key(now) }
    private fun pages() = subtitlePages(listedSubtitles(text, playback), languages, on)

    fun first(): PanelSection {
        val tracks = text
        val pages = pages()
        val others = pages.others.size
        val image = tracks.any { fixed(it) && it.key(tracks) == on }
        return PanelSection("subtitles", "Legenda",
            if (tracks.isEmpty()) emptyList() else buildList {
                add(PanelChoice("Sem legendas", on == null) { choose(null, null) })
                addAll(rows(pages.first, tracks))
                for (language in pages.more) add(opening("Mais em ${language.name}", language.entries.size, "legenda") {
                    listOfNotNull(tracksOf("Mais em ${language.name}", pages().more, language.name))
                })
                if (others > 0) add(opening("Outros idiomas", others, "idioma", ::languages))
            },
            note = when {
                tracks.isEmpty() -> "Nenhuma legenda disponível nesta fonte."
                image && tracks.any { !fixed(it) } -> "Legenda em imagem. Escolha uma faixa de texto para ajustar a aparência."
                else -> null
            },
            credit = credit(pages.first, tracks))
    }

    /** Outros idiomas: a line for each language, which opens its tracks. */
    private fun languages() = listOfNotNull(pages().others.takeIf { it.isNotEmpty() }?.let { others ->
        PanelSection("languages", "Outros idiomas", others.map { language ->
            opening(language.name, language.entries.size, "legenda") { listOfNotNull(tracksOf(language.name, pages().others, language.name)) }
        })
    })

    private fun tracksOf(title: String, from: List<SubtitleSection>, language: String): PanelSection? {
        val entries = from.firstOrNull { it.name == language }?.entries ?: return null
        val tracks = text
        return PanelSection("tracks", title, rows(entries, tracks), credit = credit(entries, tracks))
    }

    private fun rows(entries: List<SubtitleEntry>, tracks: List<Track>) = entries.map { entry ->
        val track = tracks.first { it.key(tracks) == entry.value }
        PanelChoice(entry.label, track.group.isTrackSelected(track.index), entry.short) { choose(track, entry.label) }
    }

    private fun credit(entries: List<SubtitleEntry>, tracks: List<Track>) = OPENSUBTITLES_CREDIT.takeIf {
        val listed = entries.map { it.value }.toSet()
        tracks.any { it.key(tracks) in listed && playback?.subtitleOf(it.format.id)?.provider == "OpenSubtitles" }
    }

    private fun opening(title: String, count: Int, of: String, page: () -> List<PanelSection>) =
        PanelChoice("$title ($count)", false, page = PanelPage(title, "$title, $count $of" + if (count == 1) "" else "s", page)) {}
}

/** Sincronização (#2048) of the chosen subtitle: Desfazer, Sincronizar de novo. */
private fun syncSection(media: Player, playback: TitlePlayback, formatId: String?, picked: () -> Unit): PanelSection? {
    val state = playback.syncControls(formatId) ?: return null
    val synced = state == SyncState.SYNCED
    return PanelSection("sync", "Sincronização", listOfNotNull(
        PanelChoice("Desfazer", false) {
            playback.undoSync(media, formatId)
            picked()
        }.takeIf { state != SyncState.RAW },
        PanelChoice("Sincronizar de novo", false) {
            playback.syncAgain(media, formatId)
            picked()
        }
    ), note = (if (synced) "Sincronizada automaticamente" else "No tempo original da legenda") +
        "\nSincronizar de novo acerta a legenda pelo trecho que está passando.")
}
