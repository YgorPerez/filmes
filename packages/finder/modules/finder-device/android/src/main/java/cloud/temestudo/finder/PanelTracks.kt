package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.Tracks

/** An audio track's technical name, for Detalhes (#2097, #3185): `Faixa 2 · Inglês · 5.1 · AC-3`. */
internal fun audioName(format: Format, position: Int): String = audioTrackLabel(position, format.language, format.label,
    format.channelCount.takeIf { it != Format.NO_VALUE }, format.sampleMimeType)

/**
 * The audio and subtitle sections of the side panel, read from what Media3 is playing now. After the
 * subtitles come the pages of the time of the one that is on and of the [look] (#3655).
 * A pick sets the same override [LiveTracks] would; [TitlePlayback.remember] keeps it, and [told]
 * gets the notice that says it (#2097).
 */
internal fun trackSections(
    media: Player?, playback: TitlePlayback?, told: (String) -> Unit = {},
    voice: (List<Track>, PanelSection) -> PanelSection = { _, file -> file }, look: () -> MenuRow? = { null }, picked: () -> Unit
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
    sections += SubtitlePanel(media, playback) { track, label ->
        val on = media.currentTracks.available(C.TRACK_TYPE_TEXT).firstOrNull { it.group.isTrackSelected(it.index) }
        choose(C.TRACK_TYPE_TEXT, track)
        if (track != on) told(switchNotice(Switch.Subtitle(label)))
    }.first()
    if (text.isNotEmpty()) sections += subtitleOptions(
        if (playback != null && chosen != null) timePage(media, playback, chosen.format.id, picked) else null, look)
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
 * Legenda's tracks (#3549), in pages: the first has Desligada, what [subtitlePages] puts there and the lines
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
                add(PanelChoice("Desligada", on == null) { choose(null, null) })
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
        PanelChoice(entry.label, track.group.isTrackSelected(track.index), entry.short,
            language = SpokenLanguage(languageMark(entry.language), entry.spoken).takeIf { entry.language.isNotEmpty() }) { choose(track, entry.label) }
    }

    private fun credit(entries: List<SubtitleEntry>, tracks: List<Track>) = OPENSUBTITLES_CREDIT.takeIf {
        val listed = entries.map { it.value }.toSet()
        tracks.any { it.key(tracks) in listed && playback?.subtitleOf(it.format.id)?.provider == "OpenSubtitles" }
    }

    private fun opening(title: String, count: Int, of: String, page: () -> List<PanelSection>) =
        PanelChoice("$title ($count)", false, page = PanelPage(title, "$title, $count $of" + if (count == 1) "" else "s", page)) {}
}

/** The page that moves the subtitle in time. */
private const val OUT_OF_TIME = "Legenda fora de tempo?"

/** The end of Legenda (#3655): the page of the [time] of the subtitle that is on, then the [look]'s. */
internal fun subtitleOptions(time: PanelPage?, look: () -> MenuRow?) = PanelSection("options", "Legenda", listOfNotNull(
    time?.let { PanelChoice(it.title, false, page = it) {} },
    look()?.let { row ->
        PanelChoice(row.label, false, row.value, page = PanelPage(row.label, "${row.label}, ${row.value}") { look()?.lists.orEmpty() }) {}
    }
))

/**
 * "Legenda fora de tempo?" (#3655): the delay in steps, Sincronização automática (#2048) of a subtitle that has it, and
 * the time it came with. It is about [opened] while Media3 lists no track, as when a synchronized file is read again.
 */
private fun timePage(media: Player, playback: TitlePlayback, opened: String?, picked: () -> Unit) = PanelPage(OUT_OF_TIME, OUT_OF_TIME) {
    val text = media.currentTracks.available(C.TRACK_TYPE_TEXT)
    val on = text.firstOrNull { it.group.isTrackSelected(it.index) }
    if (on == null && text.isNotEmpty()) return@PanelPage emptyList()
    val id = if (on == null) opened else on.format.id
    val sync = playback.syncControls(id)
    listOf(
        PanelSection("delay", OUT_OF_TIME, stepper = PanelStepper(delayLabel(playback.subtitleDelayMs), "−", "+",
            { playback.shiftSubtitles(-100) }, { playback.shiftSubtitles(100) },
            "Adiantar a legenda 0,1 segundo", "Atrasar a legenda 0,1 segundo") { delayLabel(playback.subtitleDelayMs) },
            note = "Legenda atrasada, −; adiantada, +."),
        PanelSection("sync", OUT_OF_TIME, listOfNotNull(
            PanelChoice("Sincronizar automaticamente", false, "sincronizada".takeIf { sync == SyncState.SYNCED }) {
                playback.syncAgain(media, id)
                picked()
            }.takeIf { sync != null },
            PanelChoice("Voltar ao tempo original", false) {
                if (playback.subtitleDelayMs != 0L) playback.shiftSubtitles(-playback.subtitleDelayMs)
                if (playback.syncControls(id).let { it != null && it != SyncState.RAW }) playback.undoSync(media, id)
                picked()
            }
        ))
    )
}
