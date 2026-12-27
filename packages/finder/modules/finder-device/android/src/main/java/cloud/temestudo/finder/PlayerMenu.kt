package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import java.text.NumberFormat
import java.util.Locale

/**
 * A row of Opções (#2053), as the web's `MenuRow`: its label, its current value at the right,
 * and either the [list] it opens as a submenu or what it does at once ([act]). A row with neither
 * only tells, as Baixar while the download runs.
 */
internal class MenuRow(
    val label: String,
    val icon: Int,
    val value: String? = null,
    list: PanelSection? = null,
    val act: (() -> Unit)? = null,
    /** A submenu of several lists, such as Aparência da legenda's presets and Personalizar. */
    val lists: List<PanelSection> = listOfNotNull(list)
) {
    val opens get() = lists.isNotEmpty()
}

/** The speeds of Velocidade, the web player's (Video.js) defaults. */
internal val PLAYBACK_SPEEDS = listOf(.5f, .75f, 1f, 1.25f, 1.5f, 1.75f, 2f)

/** `Normal`, or the speed as the web writes it: `0,5×`, `1,25×`, `2×`. */
internal fun speedLabel(speed: Float): String =
    if (speed == 1f) "Normal"
    else NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-BR")).apply { maximumFractionDigits = 2 }
        .format(speed.toDouble()) + "×"

internal fun speedSection(current: Float, choose: (Float) -> Unit) = PanelSection("speed", "Velocidade",
    PLAYBACK_SPEEDS.map { speed -> PanelChoice(speedLabel(speed), speed == current) { choose(speed) } })

/** The menu's own name, in the bar and in a phone's remote. */
internal const val OPTIONS = "Opções"

/** The page of Qualidade with every source of the title. */
internal const val SOURCES = "Fonte"

/**
 * Qualidade (#3653): its [lines], the one she [picked] marked, over the way to the page of all the [sources]. [choose]
 * gets the line she took.
 */
internal fun qualitySection(lines: List<QualityLine>, picked: Int?, sources: PanelSection?, choose: (QualityLine) -> Unit): PanelSection {
    val all = sources?.let {
        val label = "Ver todas as fontes (${it.choices.size})"
        PanelChoice(label, false, page = PanelPage(SOURCES, label) { listOf(it) }) {}
    }
    return PanelSection("quality", PlayerOptions.QUALITY, lines.map { line ->
        PanelChoice(line.label, line.quality == picked, note = listOfNotNull(line.size, line.note).joinToString(" · ").ifEmpty { null }) { choose(line) }
    } + listOfNotNull(all))
}

/**
 * The rows of Opções and the bar's buttons, in the order and with the labels of
 * packages/finder/player-options.ts, which the web uses too (#2098); PlayerMenuTest holds them to
 * its player-options-golden.json.
 */
internal object PlayerOptions {
    val rows = listOf(
        "speed" to "Velocidade",
        "picture" to "Imagem",
        "download" to "Baixar",
        "float" to "Janela flutuante",
        "cast" to "Transmitir",
        "tv" to "Ver na TV",
        "guide" to "Finder na sua TV",
        "connect" to "Conectar celular",
        "remote" to "Controles conectados",
        "settings" to "Você › Reprodução",
        "report" to "Relatar problema"
    )
    /** The button that says the quality playing now, and its panel. */
    const val QUALITY = "Qualidade"

    /**
     * The bar's buttons at the right: Velocidade is only in Opções, on phone and TV alike. Volume is the TV's: the
     * phone has mute and the level at the left (#3649).
     */
    val bar = listOf(TitleVolume.LABEL, QUALITY, "Voz", "Legenda", "Episódios", "Próximo episódio", OPTIONS)

    fun label(key: String) = rows.first { it.first == key }.second
}

/**
 * The rows of Opções, in the shared order: Velocidade, Imagem, then the rows that act at once,
 * Baixar on a phone ([download], #2973), Ver na TV there too ([tv], #3768) or, with no TV open, the [guide] of them (#4027), Conectar celular
 * ([connect]) and Controles conectados ([remote]) on a TV, the way out of the player and Relatar problema. Transmitir ([cast], #4030) leads to Chrome, since the app itself does not cast. A row this viewing cannot
 * offer is left out, such as [float] on a phone without the floating window. Qualidade and Fonte are the bar's (#3653).
 */
internal fun optionRows(
    speed: PanelSection,
    float: (() -> Unit)? = null,
    settings: (() -> Unit)? = null,
    connect: (() -> Unit)? = null,
    remote: MenuRow? = null,
    picture: PanelSection? = null,
    download: MenuRow? = null,
    report: (() -> Unit)? = null,
    tv: (() -> Unit)? = null,
    guide: (() -> Unit)? = null,
    cast: (() -> Unit)? = null
): List<MenuRow> {
    val rows = mapOf(
        "speed" to MenuRow(PlayerOptions.label("speed"), R.drawable.player_speed, speed.chosen(), list = speed),
        "picture" to picture?.let { MenuRow(it.title, R.drawable.player_picture, it.chosen(), list = it) },
        "download" to download,
        "float" to float?.let { MenuRow(PlayerOptions.label("float"), R.drawable.player_float, act = it) },
        "cast" to cast?.let { MenuRow(PlayerOptions.label("cast"), R.drawable.player_cast, act = it) },
        "tv" to tv?.let { MenuRow(PlayerOptions.label("tv"), R.drawable.player_tv, act = it) },
        "guide" to guide?.let { MenuRow(PlayerOptions.label("guide"), R.drawable.player_tv, act = it) },
        "connect" to connect?.let { MenuRow(PlayerOptions.label("connect"), R.drawable.player_connect, act = it) },
        "remote" to remote,
        "settings" to settings?.let { MenuRow(PlayerOptions.label("settings"), R.drawable.player_profile, act = it) },
        "report" to report?.let { MenuRow(PlayerOptions.label("report"), R.drawable.player_report, act = it) }
    )
    return PlayerOptions.rows.mapNotNull { (key, _) -> rows[key] }
}

/**
 * Opções in a phone's remote (#3766): Velocidade, Imagem, the film's own [volume] and Relatar problema, each a page of
 * the panel. What only the TV can do, such as Conectar celular, stays in its own menu. [report] is made as its page opens.
 */
internal fun remoteOptions(
    speed: () -> PanelSection,
    picture: (() -> PanelSection)?,
    volume: TitleVolume?,
    report: () -> RemoteReport
): List<PanelSection> {
    fun line(label: String, value: String?, content: () -> List<PanelSection>) = PanelChoice(label, false, note = value,
        page = PanelPage(label, listOfNotNull(label, value).joinToString(", "), content), checks = false) {}
    fun list(section: () -> PanelSection) = section().let { line(it.title, it.chosen()) { listOf(section()) } }
    val problem by lazy(report)
    return listOf(PanelSection("options", OPTIONS, listOfNotNull(
        list(speed),
        picture?.let(::list),
        volume?.let { line(TitleVolume.FULL_NAME, it.said.takeUnless { _ -> it.undecoded }) { listOf(it.section(TitleVolume.FULL_NAME)) } },
        line(PlayerOptions.label("report"), null) { problem.sections() })))
}

/** Opções › Controles conectados, on a TV (#3035): the phones it remembers, each one to remove. */
internal fun remoteRow(remotes: List<Remote>, forget: (String) -> Unit): MenuRow {
    val label = PlayerOptions.label("remote")
    val list = PanelSection("remote", label,
        remotes.map { PanelChoice("Remover ${it.name}" + if (it.connected) " · conectado" else "", false) { forget(it.id) } },
        note = if (remotes.isEmpty()) "Nenhum celular. Use Conectar celular para ligar um a esta TV."
            else "Um celular removido só volta lendo o QR de novo.")
    val connected = remotes.count { it.connected }
    val value = when (connected) {
        0 -> "Nenhum"
        1 -> "1 conectado"
        else -> "$connected conectados"
    }
    return MenuRow(label, R.drawable.player_remote, value, list = list)
}

/** The label of the choice that is on. */
internal fun PanelSection.chosen() = choices.firstOrNull { it.selected }?.label
