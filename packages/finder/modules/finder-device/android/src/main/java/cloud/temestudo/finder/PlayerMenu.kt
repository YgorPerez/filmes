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

/** Qualidade's caps, `PLAYBACK_QUALITIES` in packages/finder/settings.ts; 0 is Auto, the device's own limit. */
internal val PLAYBACK_QUALITIES = listOf(0 to "Auto", 2160 to "Até 4K", 1080 to "Até 1080p", 720 to "Até 720p")

internal fun qualitySection(current: Int, choose: (Int) -> Unit) = PanelSection("quality", "Qualidade",
    PLAYBACK_QUALITIES.map { (cap, label) -> PanelChoice(label, cap == current) { choose(cap) } })

/**
 * The rows of Opções and the bar's buttons, in the order and with the labels of
 * packages/finder/player-options.ts, which the web uses too (#2098); PlayerMenuTest holds them to
 * its player-options-golden.json.
 */
internal object PlayerOptions {
    val rows = listOf(
        "source" to "Fonte",
        "speed" to "Velocidade",
        "quality" to "Qualidade",
        "picture" to "Imagem",
        "appearance" to APPEARANCE,
        "download" to "Baixar",
        "float" to "Janela flutuante",
        "cast" to "Transmitir",
        "connect" to "Conectar celular",
        "remote" to "Controles conectados",
        "settings" to "Você › Reprodução",
        "report" to "Relatar problema"
    )
    /**
     * The bar's buttons at the right: Velocidade is only in Opções, on phone and TV alike. Volume is the TV's: the
     * phone has mute and the level at the left (#3649).
     */
    val bar = listOf("Próximo episódio", "Episódios", "Voz", "Legenda", TitleVolume.LABEL, "Opções")

    fun label(key: String) = rows.first { it.first == key }.second
}

/**
 * The rows of Opções, in the shared order: Fonte, Velocidade, Qualidade, Aparência da legenda
 * (#2057), then the rows that act at once, Baixar on a phone ([download], #2973), Conectar celular
 * ([connect]) and Controles conectados ([remote]) on a TV, the way out of the player and Relatar problema. Android does not cast. A row this viewing cannot
 * offer is left out: no [source] nor [quality] for a download, no [float] on a phone without the
 * floating window.
 */
internal fun optionRows(
    source: PanelSection? = null,
    sourceValue: String? = null,
    speed: PanelSection,
    quality: PanelSection? = null,
    appearance: MenuRow? = null,
    float: (() -> Unit)? = null,
    settings: (() -> Unit)? = null,
    connect: (() -> Unit)? = null,
    remote: MenuRow? = null,
    picture: PanelSection? = null,
    download: MenuRow? = null,
    report: (() -> Unit)? = null
): List<MenuRow> {
    val rows = mapOf(
        "source" to source?.let { MenuRow(PlayerOptions.label("source"), R.drawable.player_list, sourceValue ?: it.chosen(), list = it) },
        "speed" to MenuRow(PlayerOptions.label("speed"), R.drawable.player_speed, speed.chosen(), list = speed),
        "quality" to quality?.let { MenuRow(PlayerOptions.label("quality"), R.drawable.player_quality, it.chosen(), list = it) },
        "picture" to picture?.let { MenuRow(it.title, R.drawable.player_picture, it.chosen(), list = it) },
        "appearance" to appearance,
        "download" to download,
        "float" to float?.let { MenuRow(PlayerOptions.label("float"), R.drawable.player_float, act = it) },
        "connect" to connect?.let { MenuRow(PlayerOptions.label("connect"), R.drawable.player_connect, act = it) },
        "remote" to remote,
        "settings" to settings?.let { MenuRow(PlayerOptions.label("settings"), R.drawable.player_profile, act = it) },
        "report" to report?.let { MenuRow(PlayerOptions.label("report"), R.drawable.player_report, act = it) }
    )
    return PlayerOptions.rows.mapNotNull { (key, _) -> rows[key] }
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
