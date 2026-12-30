package cloud.temestudo.finder

// What Detalhes says, in order (#3761, spec #3758): the film, then what plays as the card of a Fonte, then "Dados
// técnicos", closed. The port of packages/finder/details-panel.ts; DetailsPanelTest reads the site's examples,
// details-panel-golden.json.

internal const val SEARCH_DETAILS = "Detalhes da busca"

internal fun searchDetails(reasons: List<String>) =
    listOf(PanelSection("search", SEARCH_DETAILS, facts = reasons.map { PanelFact(it) }))

private const val TECHNICAL = "Dados técnicos"

/** The subtitle on screen as Legenda names it, and how much she moved it. */
internal class SubtitleInPlay(val label: String, val note: String? = null, val delayMs: Long = 0)

internal class NowPlaying(
    val detail: SourceDetail,
    val listener: Listener,
    /** A Download, on this device: no source of a list. */
    val downloaded: Boolean = false,
    /** Why the player left by itself the source this one took the place of. */
    val previous: PlaybackRecovery.LeftSource? = null,
    /** The audio track in play, by its technical name ([audioTrackLabel]). */
    val track: String? = null,
    /** None: the subtitles are off. */
    val subtitle: SubtitleInPlay? = null
)

/** Every language of the source, in the card's order. */
private fun everyLanguage(playing: NowPlaying): String? {
    val names = inOneBreath(hersFirst(playing.detail.audio, playing.listener).map(::languageInWords)).ifEmpty { return null }
    return if (playing.detail.assumedAudio) "Talvez $names" else names.replaceFirstChar { it.uppercase() }
}

internal fun technicalFacts(playing: NowPlaying): List<PanelFact> {
    val detail = playing.detail
    val subtitle = playing.subtitle
    fun fact(label: String, value: String?, vararg notes: String?, kind: PanelFact.Kind = PanelFact.Kind.BODY) =
        value?.ifBlank { null }?.let { PanelFact(it, label, notes.filterNotNull(), kind) }
    return listOfNotNull(
        fact("Fonte", if (playing.downloaded) null else sourceNumber(detail.next),
            when (playing.previous) {
                PlaybackRecovery.LeftSource.UNOPENED -> "no lugar de uma fonte que não abriu"
                PlaybackRecovery.LeftSource.STOPPED -> "no lugar de uma fonte que parou de carregar"
                PlaybackRecovery.LeftSource.SLOW -> "no lugar de uma fonte lenta"
                null -> null
            }),
        fact("Arquivo", detail.release, kind = PanelFact.Kind.FILE),
        fact("Add-ons", providerLabel(detail)),
        fact("Vídeo", (listOfNotNull(detail.codec) + detail.hdr).joinToString(" · ")),
        fact("Idiomas", everyLanguage(playing)),
        fact("Voz", playing.track),
        fact("Legenda", subtitle?.label ?: "Sem legendas", subtitle?.note,
            subtitle?.delayMs?.takeIf { it != 0L }?.let { "Atraso de " + delayLabel(it) }))
}

/** The panel's sections. Without [playing], as while the title opens, only the film. It is read again with the page open. */
internal fun detailsPanel(film: FilmFacts, episode: String?, reasons: List<String> = emptyList(), playing: (() -> NowPlaying)?): List<PanelSection> {
    val sections = listOf(PanelSection("film", "Detalhes", facts = filmFacts(film, episode)))
    val now = playing?.invoke() ?: return sections
    val technical = PanelPage(TECHNICAL, TECHNICAL) { listOf(PanelSection("technical", TECHNICAL, facts = technicalFacts(playing()))) }
    return sections + PanelSection("playing", "Em reprodução",
        card = sourceCard(now.detail, now.listener, if (now.downloaded) listOf("baixado neste aparelho") else emptyList()),
        choices = buildList {
            add(PanelChoice(TECHNICAL, false, page = technical, checks = false) {})
            if (!now.downloaded && reasons.isNotEmpty()) {
                val search = PanelPage(SEARCH_DETAILS, SEARCH_DETAILS) { searchDetails(reasons) }
                add(PanelChoice(SEARCH_DETAILS, false, page = search, checks = false) {})
            }
        })
}
