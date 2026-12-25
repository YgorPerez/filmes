package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import androidx.media3.common.text.Cue
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import org.json.JSONObject

/**
 * The Aparência da legenda (#2045, #2057): how a subtitle looks, saved in the Perfil de reprodução
 * and the same on the web, the phone and the TV. A port of packages/finder/subtitle-appearance.ts;
 * the values are the engine's `SubtitleAppearance`.
 */
data class SubtitleAppearance(
    val size: String = "medium",
    val color: String = "white",
    val edge: String = "outline",
    /** The box behind the text: its opacity, 0 to 100. */
    val background: Int = 0,
    val font: String = "sans",
    val position: String = "bottom"
) {
    /** The preset that looks like this; none for a Personalizada one. */
    internal val preset get() = SUBTITLE_PRESETS.firstOrNull { it.values == this }

    /** The text size against Média. */
    val scale get() = SCALES[size] ?: 1f

    internal fun fields() = JSONObject().also { item ->
        for ((field, _, _) in APPEARANCE_CHOICES)
            item.put(field, if (field == "subtitleBackground") background else value(field))
    }

    /** The value of the Personalizar [field] (`subtitleSize`...), as the profile writes it. */
    fun value(field: String) = when (field) {
        "subtitleSize" -> size
        "subtitleStyle" -> color
        "subtitleEdge" -> edge
        "subtitleBackground" -> background.toString()
        "subtitleFont" -> font
        else -> position
    }

    fun with(field: String, value: String) = when (field) {
        "subtitleSize" -> copy(size = value)
        "subtitleStyle" -> copy(color = value)
        "subtitleEdge" -> copy(edge = value)
        "subtitleBackground" -> copy(background = value.toIntOrNull() ?: background)
        "subtitleFont" -> copy(font = value)
        else -> copy(position = value)
    }

    /** Media3's style for these cues: the colour, the box in the edge colour, the edge and the font. */
    fun captionStyle(text: Int, edgeColor: Int) = CaptionStyleCompat(
        text,
        edgeColor.seenThrough(background / 100f),
        Color.TRANSPARENT,
        when (edge) {
            "none" -> CaptionStyleCompat.EDGE_TYPE_NONE
            "shadow" -> CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
            "raised" -> CaptionStyleCompat.EDGE_TYPE_RAISED
            else -> CaptionStyleCompat.EDGE_TYPE_OUTLINE
        },
        edgeColor,
        typeface
    )

    /** The `finder_subtitle_*` colour of the text (DESIGN.md: the same over the video in any theme). */
    val colorToken get() = when (color) {
        "yellow" -> R.color.finder_subtitle_yellow
        "cyan" -> R.color.finder_subtitle_cyan
        "green" -> R.color.finder_subtitle_green
        else -> R.color.finder_subtitle_white
    }

    /**
     * Where the lines sit, as the web's `placement` in subtitle-cue.tsx: near the bottom, a little
     * higher or at the top. While the controls show, in the [room] they leave (#3184): on the bar
     * when play is in the middle of the picture, else only above it.
     */
    fun placement(room: CaptionRoom? = null): CuePlacement {
        if (position == "top") return CuePlacement(SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION, maxOf(0.06f, room?.top ?: 0f))
        // No higher than three lines fit (#3419): Media3 lets the first ones out of the picture.
        val base = minOf(height / 100f, 1 - EDGE - lines(3) * SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale)
        if (room == null) return CuePlacement(base, null)
        val bottom = maxOf(if (room.ceiling == null) base else minOf(base, SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION), room.bottom)
        return CuePlacement(bottom, null, room.ceiling?.let { (it - bottom) / lines(2) })
    }

    /** The Altura da legenda she chose, in percent; "No alto" is the highest. */
    val height get() = when (position) {
        "top" -> 80
        "higher" -> 22
        else -> position.removeSuffix("%").toIntOrNull()?.coerceIn(5, 80) ?: Math.round(SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION * 100)
    }

    /** The height of [count] lines of text of size 1, as Media3 lays them out. */
    private fun lines(count: Int) = Paint().apply {
        typeface = this@SubtitleAppearance.typeface
        textSize = 100f
    }.fontMetrics.let { (it.bottom - it.top + (count - 1) * (it.descent - it.ascent)) / 100f }

    private val typeface get() = when (font) {
        "serif" -> Typeface.SERIF
        "mono" -> Typeface.MONOSPACE
        else -> Typeface.SANS_SERIF
    }

    companion object {
        /** What stays free over the lines, of the picture's height. */
        private const val EDGE = .03f
        private val SCALES = mapOf("x-small" to .75f, "small" to .875f, "medium" to 1f, "large" to 1.25f, "x-large" to 1.5f)

        /** The profile's look; a field an older profile lacks is Padrão's. */
        fun of(profile: JSONObject?): SubtitleAppearance {
            val padrao = SubtitleAppearance()
            if (profile == null) return padrao
            fun text(key: String, fallback: String) = profile.optString(key).takeIf { it.isNotBlank() } ?: fallback
            return SubtitleAppearance(
                text("subtitleSize", padrao.size),
                text("subtitleStyle", padrao.color),
                text("subtitleEdge", padrao.edge),
                profile.optInt("subtitleBackground", padrao.background).coerceIn(0, 100),
                text("subtitleFont", padrao.font),
                text("subtitlePosition", padrao.position)
            )
        }
    }
}

/**
 * What the controls leave to the subtitle, in fractions of the picture's height: where the top bar
 * ends, from the top; where the bottom bar starts and, on the phone, where play ends, from the bottom.
 */
data class CaptionRoom(val top: Float, val bottom: Float, val ceiling: Float?)

/**
 * The bottom padding of the cues, the line from the top they start at when they sit at the top, and
 * the largest text whose two lines fit between the bar and play.
 */
data class CuePlacement(val bottomFraction: Float, val topLine: Float?, val largest: Float? = null) {
    /** [cues] moved to the top when this placement asks for it. */
    fun place(cues: List<Cue>): List<Cue> {
        var row = 0
        return cues.map { cue ->
            // SSA and WebVTT commonly anchor ordinary dialogue explicitly at bottom centre.
            // A vertical, off-centre, top or bitmap cue retains the authored location.
            val centered = cue.position == Cue.DIMEN_UNSET || kotlin.math.abs(cue.position - .5f) < .02f
            val bottom = cue.line == Cue.DIMEN_UNSET ||
                (cue.lineType == Cue.LINE_TYPE_FRACTION && cue.line >= .75f) ||
                (cue.lineType == Cue.LINE_TYPE_NUMBER && cue.line in -3f..-1f)
            if (cue.bitmap != null || cue.verticalType != Cue.TYPE_UNSET || !centered || !bottom) cue
            else {
                val text = cue.buildUpon().setText(cue.text.toString())
                    .setPosition(.5f).setPositionAnchor(Cue.ANCHOR_TYPE_MIDDLE)
                    .setSize(Cue.DIMEN_UNSET).clearWindowColor().setTextSize(Cue.DIMEN_UNSET, Cue.TYPE_UNSET)
                if (topLine != null) text.setLine(topLine + row++ * .07f, Cue.LINE_TYPE_FRACTION)
                    .setLineAnchor(Cue.ANCHOR_TYPE_START)
                else text.setLine(Cue.DIMEN_UNSET, Cue.TYPE_UNSET).setLineAnchor(Cue.ANCHOR_TYPE_END)
                text.build()
            }
        }
    }
}

/** Opções' row, and its page in the panel. */
internal const val APPEARANCE = "Aparência da legenda"

internal class SubtitlePreset(val id: String, val label: String, val values: SubtitleAppearance)

private val PADRAO = SubtitleAppearance()

/** The ready-made looks; Padrão is a streaming service's: white, medium, a dark outline, no box. */
internal val SUBTITLE_PRESETS = listOf(
    SubtitlePreset("padrao", "Padrão", PADRAO),
    SubtitlePreset("grande", "Grande e legível", PADRAO.copy(size = "x-large", background = 50)),
    SubtitlePreset("amarelo", "Amarelo clássico", PADRAO.copy(color = "yellow", edge = "shadow")),
    SubtitlePreset("fundo", "Com fundo", PADRAO.copy(edge = "none", background = 75))
)

/** Each choice of Personalizar: the field, its name and its options, smallest or plainest first. */
internal val APPEARANCE_CHOICES: List<Triple<String, String, List<Pair<String, String>>>> = listOf(
    Triple("subtitleSize", "Tamanho", listOf("x-small" to "Muito pequena", "small" to "Pequena", "medium" to "Média",
        "large" to "Grande", "x-large" to "Muito grande")),
    Triple("subtitleStyle", "Cor do texto", listOf("white" to "Branca", "yellow" to "Amarela", "cyan" to "Ciano", "green" to "Verde")),
    Triple("subtitleEdge", "Borda", listOf("outline" to "Contorno", "shadow" to "Sombra", "raised" to "Relevo", "none" to "Nenhuma")),
    Triple("subtitleBackground", "Fundo", listOf("0" to "Sem fundo", "25" to "25%", "50" to "50%", "75" to "75%", "100" to "Sólido")),
    Triple("subtitleFont", "Fonte", listOf("sans" to "Sem serifa", "serif" to "Com serifa", "mono" to "Monoespaçada")),
    Triple("subtitlePosition", "Posição", listOf("bottom" to "Embaixo", "higher" to "Um pouco acima", "top" to "No alto"))
)

/**
 * Opções › Aparência da legenda, as the web's `appearanceRow`: the presets, then Personalizar with
 * each option. Personalizar starts open when the look is no preset; [customize] opens it.
 */
internal fun appearanceRow(current: SubtitleAppearance, open: Boolean, customize: () -> Unit,
                           change: (SubtitleAppearance) -> Unit): MenuRow {
    val preset = current.preset
    val styles = SUBTITLE_PRESETS.map { PanelChoice(it.label, it === preset) { change(it.values) } } +
        (if (preset == null) listOf(PanelChoice("Personalizada", true) {}) else emptyList()) +
        (if (preset != null && !open) listOf(PanelChoice("Personalizar", false, pick = customize)) else emptyList())
    val fields = if (preset == null || open) APPEARANCE_CHOICES.map { (field, label, options) ->
        PanelSection(field, label, options.map { (value, text) ->
            PanelChoice(text, current.value(field) == value) { change(current.with(field, value)) }
        })
    } else emptyList()
    return MenuRow(APPEARANCE, R.drawable.player_text_size, preset?.label ?: "Personalizada",
        lists = listOf(PanelSection("appearance", APPEARANCE, styles,
            ruler = PanelRuler("Altura da legenda", "subtitle-height", 5..80, 1, current.height,
                { "$it%" }, { change(current.copy(position = "$it%")) }),
            note = "Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo.")) + fields)
}
