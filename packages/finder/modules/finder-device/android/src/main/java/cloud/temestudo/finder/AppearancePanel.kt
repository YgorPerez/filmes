package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

/** Legenda's line, and its page in the panel (#3655). */
internal const val APPEARANCE = "Aparência"
private const val OTHER_COLOR = "Outra cor"
private const val PICTURES = "Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo."

internal class SubtitlePreset(val label: String, val values: SubtitleAppearance)

private val PADRAO = SubtitleAppearance()

/** The ready-made looks; Padrão is orange yellow with a black outline (#3944). */
internal val SUBTITLE_PRESETS = listOf(
    SubtitlePreset("Padrão", PADRAO),
    SubtitlePreset("Branca", PADRAO.copy(color = SubtitleColors.WHITE)),
    SubtitlePreset("Grande e legível", PADRAO.copy(scale = 150f, background = 50)),
    SubtitlePreset("Amarelo clássico", PADRAO.copy(color = SubtitleColors.YELLOW, edge = "shadow")),
    SubtitlePreset("Com fundo", PADRAO.copy(edge = "none", background = 75))
)

/** One control of Personalizar: the profile's [field] and its name. */
internal sealed class LookControl(val field: String, val label: String) {
    /** A slider of whole numbers, [parts] of which make one percent. */
    class Range(field: String, label: String, val range: IntRange, val step: Int, val parts: Int = 1,
                val read: (SubtitleAppearance) -> Int, val write: SubtitleAppearance.(Int) -> SubtitleAppearance) : LookControl(field, label)
    /** One of a few; the [colors] are ready ones, with "Outra cor" beside them. */
    class Listed(field: String, label: String, val options: List<Pair<String, String>>, val colors: Boolean,
                 val read: (SubtitleAppearance) -> String, val write: SubtitleAppearance.(String) -> SubtitleAppearance) : LookControl(field, label)
}

/** What Personalizar changes, in order, as `LOOK_CONTROLS` of packages/finder/subtitle-appearance.ts. */
internal val LOOK_CONTROLS: List<LookControl> = listOf(
    LookControl.Range("subtitleScale", "Tamanho", 500..2000, 25, 10, { Math.round(it.scale * 10) }) { copy(scale = it / 10f) },
    LookControl.Range("subtitlePosition", "Altura da legenda", 5..80, 1, read = { it.height }) {
        copy(position = if (it == PADRAO.height) PADRAO.position else "$it%")
    },
    LookControl.Listed("subtitleFont", "Fonte", listOf("sans" to "Sem serifa", "serif" to "Com serifa", "mono" to "Monoespaçada"), false,
        { it.font }) { copy(font = it) },
    LookControl.Listed("subtitleColor", "Cor do texto", SubtitleColors.TEXT, true, { it.color }) { copy(color = it) },
    LookControl.Listed("subtitleEdge", "Borda", listOf("outline" to "Contorno", "shadow" to "Sombra", "raised" to "Relevo", "none" to "Nenhuma"),
        false, { it.edge }) { copy(edge = it) },
    LookControl.Range("subtitleEdgeWidth", "Espessura do contorno", 25..300, 5, read = { it.edgeWidth }) { copy(edgeWidth = it) },
    LookControl.Listed("subtitleEdgeColor", "Cor da borda", SubtitleColors.DARK, true, { it.edgeColor }) { copy(edgeColor = it) },
    LookControl.Range("subtitleBackground", "Opacidade do fundo", 0..100, 1, read = { it.background }) { copy(background = it) },
    LookControl.Listed("subtitleBackgroundColor", "Cor do fundo", SubtitleColors.DARK, true, { it.backgroundColor }) { copy(backgroundColor = it) }
)

/** The controls that change this look: what it does not draw has none. */
internal fun SubtitleAppearance.controls() = LOOK_CONTROLS.filter {
    when (it.field) {
        "subtitleEdgeWidth" -> edge == "outline"
        "subtitleEdgeColor" -> edge != "none"
        "subtitleBackgroundColor" -> background > 0
        else -> true
    }
}

/** The page [title] of the panel changes the look: a sample line stands in while no cue shows. */
internal fun changesTheLook(title: String?) =
    title == APPEARANCE || LOOK_CONTROLS.any { it is LookControl.Listed && it.colors && it.label == title }

private fun percent(value: Int, parts: Int) = (value / parts.toFloat()).toBigDecimal().stripTrailingZeros().toPlainString().replace('.', ',') + "%"

private fun SubtitleAppearance.lost() = vanishesIn().takeIf { it.isNotEmpty() }?.let { "Esta legenda pode sumir em cenas ${it.joinToString(" e ")}." }

/** The page of "Outra cor": hue and brightness, and on the phone the saturation too. */
private fun colorPage(control: LookControl.Listed, look: () -> SubtitleAppearance, television: Boolean, change: (SubtitleAppearance) -> Unit): PanelPage {
    // Black and white have no hue: while the page is open the sliders keep the one she chose.
    var kept: Tint? = null
    return PanelPage(control.label, "${control.label}, $OTHER_COLOR") {
        val now = look()
        val color = control.read(now)
        val tint = kept?.takeIf { it.color() == color } ?: Tint.of(color)
        fun slider(key: String, name: String, range: IntRange, step: Int, value: Double, unit: String, note: String? = null, move: Tint.(Int) -> Tint) =
            PanelSection(key, control.label, note = note, ruler = PanelRuler(name, "${control.field}:$key", range, step, Math.round(value).toInt(),
                { "$it$unit" }, { to ->
                    // Read again: the slider stays on the screen from one move to the next.
                    val before = kept?.takeIf { it.color() == control.read(look()) } ?: Tint.of(control.read(look()))
                    val next = before.move(to)
                    kept = next
                    change(control.write(look(), next.color()))
                }, reshapes = true))
        listOfNotNull(
            slider("hue", "Matiz", 0..355, 5, tint.hue, "°", now.lost()) { turned(it) },
            if (television) null else slider("saturation", "Saturação", 0..100, 1, tint.saturation, "%") { copy(saturation = it.toDouble()) },
            slider("light", "Brilho", 0..100, 1, tint.light, "%") { copy(light = it.toDouble()) })
    }
}

/**
 * Legenda › Aparência, as the web's `appearanceRow`: the presets, then Personalizar with every slider, colour and list.
 * Personalizar starts open when the look is no preset; [customize] opens it, and keeps it open.
 */
internal fun appearanceRow(look: () -> SubtitleAppearance, open: Boolean, television: Boolean, customize: () -> Unit,
                           change: (SubtitleAppearance) -> Unit): MenuRow {
    val current = look()
    val preset = current.preset
    val shown = preset == null || open
    val styles = SUBTITLE_PRESETS.map { PanelChoice(it.label, it === preset) { change(it.values) } } +
        (if (preset == null) listOf(PanelChoice("Personalizada", true) {}) else emptyList()) +
        (if (!shown) listOf(PanelChoice("Personalizar", false, pick = customize)) else emptyList())
    // A slider may pass by a preset: the controls stay under her hand.
    fun set(next: SubtitleAppearance) {
        customize()
        change(next)
    }
    val fields = if (!shown) emptyList() else current.controls().map { control ->
        when (control) {
            is LookControl.Range -> PanelSection(control.field, APPEARANCE, ruler = PanelRuler(control.label, control.field, control.range,
                control.step, control.read(current), { percent(it, control.parts) }, { set(control.write(look(), it)) }, control.parts, reshapes = true))
            is LookControl.Listed -> {
                val value = control.read(current)
                val own = control.options.none { it.first == value }
                val ready = control.options.map { (id, text) ->
                    PanelChoice(text, id == value, swatch = if (control.colors) SubtitleColors.ink(id) else null) { set(control.write(look(), id)) }
                }
                val other = if (!control.colors) null else PanelChoice(if (own) "$OTHER_COLOR · $value" else OTHER_COLOR, own,
                    page = colorPage(control, look, television, ::set)) {}
                PanelSection(control.field, control.label, ready + listOfNotNull(other),
                    note = if (control.field == "subtitleColor") current.lost() else null)
            }
        }
    }
    return MenuRow(APPEARANCE, R.drawable.player_text_size, preset?.label ?: "Personalizada",
        lists = listOf(PanelSection("appearance", APPEARANCE, styles, note = PICTURES)) + fields)
}
