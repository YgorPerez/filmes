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
 * gets the notice that says it (#2097). [voice] is Voz of the file's audio tracks, whose pick it is given.
 */
internal fun trackSections(
    media: Player?, playback: TitlePlayback?, told: (String) -> Unit = {},
    voice: (() -> List<Track>, (Track, String) -> Unit) -> PanelSection = { audio, take ->
        audioSection(audio, playback?.plan?.lists, playback?.originalAudio.orEmpty(), take)
    }, look: () -> MenuRow? = { null }, heard: (String) -> Unit = {}, picked: () -> Unit
): List<PanelSection> {
    if (media == null) return emptyList()
    val tracks = playback?.listed(media.currentTracks) ?: media.currentTracks
    fun choose(type: Int, track: Track?) {
        if (type == C.TRACK_TYPE_TEXT && playback?.late != null) {
            playback.pickText(media, track)
            picked()
            return
        }
        val settings = media.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
            .setTrackTypeDisabled(type, track == null)
        if (track != null) settings.setOverrideForType(track.override())
        // A result can arrive before Media3 reports the new tracks.
        if (track == null || !track.group.isTrackSelected(track.index)) playback?.speechSync?.select(Tracks.EMPTY)
        media.trackSelectionParameters = settings.build()
        picked()
    }
    val sections = mutableListOf<PanelSection>()
    sections += voice({ media.currentTracks.available(C.TRACK_TYPE_AUDIO) }) { track, name ->
        val already = track.group.isTrackSelected(track.index)
        choose(C.TRACK_TYPE_AUDIO, track)
        heard(track.language)
        if (!already) told(switchNotice(Switch.Audio(name)))
    }
    val text = tracks.available(C.TRACK_TYPE_TEXT)
    val chosen = text.firstOrNull { it.group.isTrackSelected(it.index) }
    sections += subtitlePanel(media, playback) { track, label ->
        val on = (playback?.listed(media.currentTracks) ?: media.currentTracks).available(C.TRACK_TYPE_TEXT).firstOrNull { it.group.isTrackSelected(it.index) }
        choose(C.TRACK_TYPE_TEXT, track)
        if (track != on) told(switchNotice(Switch.Subtitle(label)))
    }
    if (text.isNotEmpty()) sections += subtitleOptions(
        if (playback != null && chosen != null) timePage(media, playback, chosen.format.id, picked) else null, look)
    return sections
}

/**
 * What Detalhes tells of what plays: the source's [detail], the audio [media] plays by its technical name (#3185), and
 * the subtitle as Legenda names it, with its delay.
 */
internal fun nowPlaying(detail: SourceDetail, listener: Listener, media: Player?, playback: TitlePlayback?,
                        downloaded: Boolean = false, previous: PlaybackRecovery.LeftSource? = null): NowPlaying {
    val tracks = media?.currentTracks?.let { playback?.listed(it) ?: it }
    val audio = tracks?.available(C.TRACK_TYPE_AUDIO)?.withIndex()
        ?.firstOrNull { (_, track) -> track.group.isTrackSelected(track.index) }
        ?.let { (i, track) -> audioName(track.format, i + 1) }
    val text = tracks?.available(C.TRACK_TYPE_TEXT).orEmpty()
    val on = text.firstOrNull { it.group.isTrackSelected(it.index) }?.key(text)
    val subtitle = subtitleSections(listedSubtitles(text, playback), emptyList()).flatMap { it.entries }.firstOrNull { it.value == on }
    return NowPlaying(detail, listener, downloaded, previous, audio,
        subtitle?.let { SubtitleInPlay(it.label, it.note, playback?.subtitleDelayMs ?: 0) })
}

internal fun delayLabel(ms: Long): String {
    if (ms == 0L) return "0,0 s"
    val sign = if (ms > 0) "+" else "−"
    val tenths = kotlin.math.abs(ms) / 100
    return "$sign${tenths / 10},${tenths % 10} s"
}

/**
 * The rows of what [read] gives, the line and the value that is on, that one checked. The arrow of a line with versions
 * opens their page, with its [credit], which reads them again after each pick. [pick] gets the line or the version she
 * picked. The rows are grey when [unsure].
 */
internal fun lineChoices(read: () -> Pair<List<LanguageLine>, String?>, unsure: Boolean = false, credit: (List<String>) -> PanelLink? = { null },
                         pick: (LanguageVersion) -> Unit): List<PanelChoice> {
    val (lines, on) = read()
    fun row(it: LanguageVersion, on: String?, versions: PanelPage? = null, line: LanguageLine? = null) =
        PanelChoice(it.label, it.value == on, it.note, unsure = unsure,
            language = it.mark?.let { mark -> SpokenLanguage(mark, it.spoken) }, versions = versions, key = line?.label, line = line) { pick(it) }
    return lines.map { line ->
        val page = PanelPage(line.label, "Versões: ${line.label}") {
            val (now, playing) = read()
            val versions = now.firstOrNull { it.label == line.label }?.versions.orEmpty()
            if (versions.isEmpty()) emptyList()
            else listOf(PanelSection("versions", line.label, versions.map { row(it, playing) }, credit = credit(versions.map { it.value })))
        }
        row(LanguageVersion(line.value, line.label, line.note, line.spoken, line.mark), on, page.takeIf { line.versions.isNotEmpty() }, line)
    }
}

/** Offer one combination per preferred voice first, then its alternative with subtitles on or off.
 * Keep the current combination among the three even after a change from a remote or the full panel. */
internal fun languagePresets(
    sections: List<PanelSection>, plan: FinderPlaybackPlan, original: List<String>,
    afterSwitch: (String) -> Unit = {}
): List<PanelChoice> {
    fun choices(key: String) = sections.firstOrNull { it.key == key }?.choices.orEmpty()
    val voices = choices("audio").filterNot { it.unsure }
    val ordered = plan.lists.audioOrder(original).mapNotNull { code ->
        voices.firstOrNull { it.line?.language == languageBase(code) }
    }
    val subtitles = choices("subtitles")
    val off = subtitles.firstOrNull()
    val captions = plan.lists.subtitles.mapNotNull { code ->
        subtitles.firstOrNull { it.line?.language == languageBase(code) }
    }
    val caption = captions.firstOrNull()
    val activeCaption = captions.firstOrNull { it.selected }
    fun combination(voice: PanelChoice, withCaption: Boolean): PanelChoice {
        val line = requireNotNull(voice.line)
        // One "com legenda" per voice. Keep her pick on the playing voice only.
        val subtitle = when {
            !withCaption -> off
            voice.selected -> activeCaption ?: caption
            else -> caption
        }
        val name = spokenName(line.language)
        val label = if (withCaption) "$name com legenda" else name
        return PanelChoice(label, voice.selected && subtitle?.selected != false) {
            voice.pick()
            if (line.search != null) afterSwitch(subtitle?.line?.language ?: NO_CAPTIONS)
            else subtitle?.pick?.invoke()
        }
    }
    fun prefersCaption(voice: PanelChoice) = caption != null &&
        (!plan.subtitlesOnlyWhenAudioDiffers || voice.line?.language != caption.line?.language)
    val first = ordered.map { combination(it, prefersCaption(it)) }
    val rest = if (caption == null) emptyList() else ordered.map { combination(it, !prefersCaption(it)) }
    val all = first + rest
    if (all.size < 2) return emptyList()
    val active = all.drop(3).firstOrNull { it.selected }
    return if (active == null) all.take(3) else all.take(2) + active
}

/** The [audio] tracks as Voz takes them. */
internal fun fileVoices(audio: List<Track>) = audio.mapIndexed { i, track -> FileVoice("$i", VoiceTrack.of(track.format, i + 1)) }

/** The value of the one of [audio] that plays. */
internal fun voiceOn(audio: List<Track>) = audio.indexOfFirst { it.group.isTrackSelected(it.index) }.toString()

/** Voz of a file alone, as a Download: its [audio] tracks by language, or that nobody knows which one it speaks. */
internal fun audioSection(audio: () -> List<Track>, lists: LanguageLists? = null, original: List<String> = emptyList(),
                          choose: (Track, String) -> Unit) = PanelSection("audio", "Voz", lineChoices({
    val now = audio()
    val voices = voiceLines(Voices(fileVoices(now), voiceOn(now), lists = lists ?: NO_LISTS, original = original))
    voices.lines to voices.on
}) { version -> version.trackOf(audio())?.let { choose(it, version.name) } })

/** The one of [tracks] the version is; none for a language of another file. */
internal fun LanguageVersion.trackOf(tracks: List<Track>) = value.toIntOrNull()?.let(tracks::getOrNull)

/** The version in one line, for the notice after a switch. */
internal val LanguageVersion.name get() = VoiceRow(label, note).name

/** Nobody's languages, as in a play without a Perfil de reprodução. */
internal val NO_LISTS = LanguageLists(emptyList())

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
    // The order the player starts one by ([TitlePlayback.selectTracks]).
    val chosenBy = ExternalSubtitle.origin(track.format.id)
    val note = if (!forced && Caption(track.language, chosenBy, label = track.format.label).partial()) "só letreiros"
        else subtitleNote(origin, forced, fixed(track), synced, subtitle?.sameRelease == true)
    ListedTrack(track.key(text), track.language.takeUnless { it == "und" }.orEmpty(), description.joinToString(" · "),
        note, chosenBy, forced, track.format.label)
}

/** What Legenda says when "Só estes" hides every subtitle there is, as on the web. */
private const val NONE_OF_HERS = "Nenhuma legenda nos seus idiomas nesta fonte."

/** Legenda's tracks (#3939): Desligada, then a line for each language, as [subtitleLines] puts them. */
private fun subtitlePanel(media: Player, playback: TitlePlayback?, choose: (Track?, String?) -> Unit): PanelSection {
    fun text() = (playback?.listed(media.currentTracks) ?: media.currentTracks).available(C.TRACK_TYPE_TEXT)
    fun on(tracks: List<Track>) = tracks.firstOrNull { it.group.isTrackSelected(it.index) }
    fun lines() = text().let { now ->
        val on = on(now)?.key(now)
        subtitleLines(listedSubtitles(now, playback), playback?.plan?.lists ?: NO_LISTS, on) to on
    }
    fun credit(listed: List<String>) = OPENSUBTITLES_CREDIT.takeIf {
        val now = text()
        now.any { it.key(now) in listed && playback?.subtitleOf(it.format.id)?.provider == "OpenSubtitles" }
    }
    val tracks = text()
    if (tracks.isEmpty()) return PanelSection("subtitles", "Legenda", note = "Nenhuma legenda disponível nesta fonte.")
    val (lines) = lines()
    val on = on(tracks)
    return PanelSection("subtitles", "Legenda",
        listOf(PanelChoice("Desligada", on == null) { choose(null, null) }) + lineChoices(::lines, credit = ::credit) { version ->
            text().let { now -> now.firstOrNull { it.key(now) == version.value } }?.let { choose(it, version.label) }
        },
        note = when {
            lines.isEmpty() -> NONE_OF_HERS
            on != null && fixed(on) && tracks.any { !fixed(it) } -> "Legenda em imagem. Escolha uma faixa de texto para ajustar a aparência."
            else -> null
        },
        credit = credit(lines.flatMap { line -> line.versions.map { it.value } + line.value }))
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
    val text = playback.listed(media.currentTracks).available(C.TRACK_TYPE_TEXT)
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
            PanelChoice("Voltar à legenda anterior", false) {
                playback.backToBefore(media)
                picked()
            }.takeIf { playback.tookPlace(id) },
            PanelChoice("Voltar ao tempo original", false) {
                if (playback.subtitleDelayMs != 0L) playback.shiftSubtitles(-playback.subtitleDelayMs)
                if (playback.syncControls(id).let { it != null && it != SyncState.RAW }) playback.undoSync(media, id)
                picked()
            }
        ))
    )
}
