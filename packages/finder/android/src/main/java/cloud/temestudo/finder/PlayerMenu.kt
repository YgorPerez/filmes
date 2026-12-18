package cloud.temestudo.finder

import java.text.NumberFormat
import java.util.Locale
import org.json.JSONArray

/**
 * A row of Opções (#2053), as the web's `MenuRow`: its label, its current value at the right,
 * and either the [list] it opens as a submenu or what it does at once ([act]).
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
 * The rows of Opções, in the web's order (#2041): Fonte, Velocidade, Qualidade, Aparência da
 * legenda (#2057), then the rows that act at once or leave the player, then the device's own
 * [extra] rows. Android does not cast. A row this viewing cannot offer is left out: no
 * [source] nor [quality] for a download, no [float] on a phone without the floating window.
 */
internal fun optionRows(
    source: PanelSection? = null,
    sourceValue: String? = null,
    speed: PanelSection,
    quality: PanelSection? = null,
    appearance: MenuRow? = null,
    float: (() -> Unit)? = null,
    settings: (() -> Unit)? = null,
    extra: List<MenuRow> = emptyList()
): List<MenuRow> = listOfNotNull(
    source?.let { MenuRow("Fonte", R.drawable.player_list, sourceValue ?: it.chosen(), list = it) },
    MenuRow("Velocidade", R.drawable.player_speed, speed.chosen(), list = speed),
    quality?.let { MenuRow("Qualidade", R.drawable.player_quality, it.chosen(), list = it) },
    appearance,
    float?.let { MenuRow("Janela flutuante", R.drawable.player_float, act = it) },
    settings?.let { MenuRow("Você › Reprodução", R.drawable.player_profile, act = it) }
) + extra

/** The label of the choice that is on. */
internal fun PanelSection.chosen() = choices.firstOrNull { it.selected }?.label

/** `4K`, `1080p`...: `resolutionLabel` in packages/finder/source-details.ts. */
internal fun resolutionLabel(height: Int) = when {
    height >= 4320 -> "8K"
    height >= 2160 -> "4K"
    else -> "${height}p"
}

/**
 * The playing source in short, for the Fonte row (`sourceSummary` in source-details.ts): its
 * picture, codec and first HDR format from the resolver's `sourceDetails`, else `Fonte N`.
 */
internal fun sourceSummary(details: JSONArray?, playing: Int): String? {
    if (playing <= 0) return null
    val detail = details?.let { list -> (0 until list.length()).map { list.optJSONObject(it) }.firstOrNull { it?.optInt("next") == playing } }
    val parts = listOfNotNull(
        detail?.optInt("resolution")?.takeIf { it > 0 }?.let(::resolutionLabel),
        detail?.optString("codec")?.takeIf { it.isNotBlank() },
        detail?.optJSONArray("hdr")?.optString(0)?.takeIf { it.isNotBlank() }
    )
    return if (parts.isEmpty()) "Fonte $playing" else parts.joinToString(" · ")
}
