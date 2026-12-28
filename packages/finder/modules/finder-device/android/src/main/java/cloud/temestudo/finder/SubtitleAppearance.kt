package cloud.temestudo.finder

import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.SpannableString
import android.text.Spanned
import android.text.TextPaint
import android.text.style.CharacterStyle
import androidx.media3.common.text.LanguageFeatureSpan
import androidx.media3.common.text.Cue
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import org.json.JSONObject

/**
 * The Aparência da legenda (#2045, #3945): how a subtitle looks, saved in the Perfil de reprodução and the same on the
 * web, the phone and the TV. A port of packages/finder/subtitle-appearance.ts, whose examples are in
 * subtitle-look-golden.json; the values are the engine's `SubtitleAppearance`.
 */
data class SubtitleAppearance(
    /** The letters, in percent of the standard size. */
    val scale: Float = 100f,
    val color: String = SubtitleColors.ORANGE,
    val edge: String = "outline",
    /** The outline's width, in percent of the standard one. */
    val edgeWidth: Int = 100,
    val edgeColor: String = SubtitleColors.BLACK,
    /** The box behind the text: its opacity, 0 to 100. */
    val background: Int = 0,
    val backgroundColor: String = SubtitleColors.BLACK,
    val font: String = "sans",
    val position: String = "bottom"
) {
    /** The preset that looks like this; none for a Personalizada one. */
    internal val preset get() = SUBTITLE_PRESETS.firstOrNull { it.values == this }

    /** What the profile keeps. The two names an app from before reads stay out: they would undo a slider (#3944). */
    internal fun fields(): JSONObject = JSONObject().put("subtitleScale", scale.toDouble()).put("subtitleColor", color)
        .put("subtitleEdge", edge).put("subtitleEdgeWidth", edgeWidth).put("subtitleEdgeColor", edgeColor)
        .put("subtitleBackground", background).put("subtitleBackgroundColor", backgroundColor)
        .put("subtitleFont", font).put("subtitlePosition", position)

    /** Media3's style for these cues: the colours, the box, the edge and the font. */
    fun captionStyle() = CaptionStyleCompat(
        SubtitleColors.ink(color),
        SubtitleColors.ink(backgroundColor).seenThrough(background / 100f),
        Color.TRANSPARENT,
        when (edge) {
            "none" -> CaptionStyleCompat.EDGE_TYPE_NONE
            "shadow" -> CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
            "raised" -> CaptionStyleCompat.EDGE_TYPE_RAISED
            else -> CaptionStyleCompat.EDGE_TYPE_OUTLINE
        },
        SubtitleColors.ink(edgeColor),
        typeface
    )

    /** [cues] with the outline as wide as she chose: Media3's own is 2 dp whatever the letters. */
    internal fun outlined(cues: List<Cue>): List<Cue> = if (edge != "outline") cues else cues.map { cue ->
        val text = cue.text ?: return@map cue
        cue.buildUpon().setText(SpannableString(text).apply {
            setSpan(OutlineSpan(OUTLINE_EM * edgeWidth / 100), 0, length, Spanned.SPAN_INCLUSIVE_EXCLUSIVE)
        }).build()
    }

    /**
     * Where the lines sit, as the web's `placement` in subtitle-cue.tsx: near the bottom, a little
     * higher or at the top. While the controls show, in the [room] they leave (#3184): on the bar
     * when play is in the middle of the picture, else only above it.
     */
    fun placement(room: CaptionRoom? = null): CuePlacement {
        if (position == "top") return CuePlacement(SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION, maxOf(0.06f, room?.top ?: 0f))
        // No higher than three lines fit (#3419): Media3 lets the first ones out of the picture.
        val base = minOf(height / 100f, 1 - EDGE - lines(3) * SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale / 100)
        if (room == null) return CuePlacement(base, null)
        val bottom = maxOf(if (room.ceiling == null) base else minOf(base, SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION), room.bottom)
        return CuePlacement(bottom, null, room.ceiling?.let { (it - bottom) / lines(2) })
    }

    /** The Altura da legenda she chose, in percent; "No alto" is the highest. */
    val height get() = when (position) {
        "top" -> 80
        "higher" -> 22
        else -> position.removeSuffix("%").toIntOrNull()?.takeIf { it in 5..80 } ?: 6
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

    /** The scenes this look is lost on: neither what is behind the letters nor their edge sets them apart, at WCAG's 3:1. */
    internal fun vanishesIn(): List<String> {
        val text = channels(color)
        if (edge != "none" && contrast(text, channels(edgeColor)) >= 3) return emptyList()
        val box = background / 100.0
        return listOf("claras" to 1.0, "escuras" to 0.0).filter { (_, scene) ->
            contrast(text, channels(backgroundColor).map { it * box + scene * (1 - box) }) < 3
        }.map { it.first }
    }

    companion object {
        /** The standard outline, in the letters' own size, as the site's. */
        private const val OUTLINE_EM = .1f
        /** What stays free over the lines, of the picture's height. */
        private const val EDGE = .03f
        /** What a look kept before the sliders called its size and its colour. White was the default: it has today's. */
        private val OLD_SCALES = mapOf("x-small" to 75f, "small" to 87.5f, "medium" to 100f, "large" to 125f, "x-large" to 150f)
        private val OLD_COLORS = mapOf("yellow" to SubtitleColors.YELLOW, "cyan" to SubtitleColors.CYAN, "green" to SubtitleColors.GREEN)

        /** The look of a profile, or of one kept on the device, from before the sliders too; what it lacks is Padrão's. */
        fun of(profile: JSONObject?): SubtitleAppearance {
            val padrao = SubtitleAppearance()
            if (profile == null) return padrao
            fun text(key: String, fallback: String) = profile.optString(key).takeIf { it.isNotBlank() } ?: fallback
            fun color(key: String, fallback: String) = profile.optString(key).takeIf { COLOR.matches(it) } ?: fallback
            fun share(key: String, fallback: Int, range: IntRange) = profile.optInt(key, fallback).coerceIn(range)
            return SubtitleAppearance(
                profile.optDouble("subtitleScale").takeUnless { it.isNaN() }?.toFloat()?.coerceIn(50f, 200f)
                    ?: OLD_SCALES[profile.optString("subtitleSize")] ?: padrao.scale,
                color("subtitleColor", OLD_COLORS[profile.optString("subtitleStyle")] ?: padrao.color),
                text("subtitleEdge", padrao.edge),
                share("subtitleEdgeWidth", padrao.edgeWidth, 25..300),
                color("subtitleEdgeColor", padrao.edgeColor),
                share("subtitleBackground", padrao.background, 0..100),
                color("subtitleBackgroundColor", padrao.backgroundColor),
                text("subtitleFont", padrao.font),
                text("subtitlePosition", padrao.position)
            )
        }

        private val COLOR = Regex("#[0-9A-Fa-f]{6}")
    }
}

/** Media3 draws the outline as one stroke under the letters: this sets how wide, in [em]. It drops every span of the file's but
 * this kind, which it takes for one of a language. */
private data class OutlineSpan(private val em: Float) : CharacterStyle(), LanguageFeatureSpan {
    override fun updateDrawState(paint: TextPaint) {
        if (paint.style != Paint.Style.FILL) paint.strokeWidth = paint.textSize * em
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
                // Media3 clamps an explicit anchor to the picture after wrapping. Bottom padding alone clips tall cues.
                else text.setLine(1f - bottomFraction, Cue.LINE_TYPE_FRACTION).setLineAnchor(Cue.ANCHOR_TYPE_END)
                text.build()
            }
        }
    }
}
