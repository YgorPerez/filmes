package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.AlertDialog
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.StateListDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.*
import androidx.core.widget.TextViewCompat
import kotlin.math.roundToInt

internal fun View.dp(value: Int) = (value * resources.displayMetrics.density).roundToInt()
private val fonts = mutableMapOf<String, Typeface>()
/** The app's font [name], read from the assets once. */
internal fun View.cinemaFont(name: String) = fonts.getOrPut(name) { Typeface.createFromAsset(context.assets, "fonts/$name.ttf") }
internal fun View.shade(bottom: Boolean) = token(R.color.finder_canvas).let { canvas ->
    GradientDrawable(
        if (bottom) GradientDrawable.Orientation.BOTTOM_TOP else GradientDrawable.Orientation.TOP_BOTTOM,
        // The last stretch is clear, so no row at the band's edge is drawn over the video: a
        // gradient that reaches nothing only at its very edge left a 1 px line there.
        intArrayOf(canvas.seenThrough(.94f), canvas.seenThrough(.74f), canvas.seenThrough(.44f),
            canvas.seenThrough(.14f), canvas.seenThrough(0f), canvas.seenThrough(0f))
    ).apply { setDither(true) }
}

internal fun pill(fill: Int, radius: Int) = GradientDrawable().apply {
    cornerRadius = radius.toFloat()
    setColor(fill)
}

private val focus = intArrayOf(android.R.attr.state_focused)
private val press = intArrayOf(android.R.attr.state_pressed)
private val normal = intArrayOf()

internal fun Button.cinemaStyle(primary: Boolean = false) {
    minWidth = 0
    minimumWidth = 0
    minHeight = 0
    minimumHeight = 0
    isAllCaps = false
    elevation = 0f
    stateListAnimator = null
    backgroundTintList = null
    val brand = token(R.color.finder_brand)
    val fg = token(R.color.finder_fg)
    background = StateListDrawable().apply {
        addState(press, pill(brand, dp(30)))
        addState(focus, pill(fg, dp(30)))
        addState(normal, pill(if (primary) brand else fg.seenThrough(.25f), dp(30)))
    }
    setTextColor(ColorStateList(arrayOf(press, focus, normal), intArrayOf(token(R.color.finder_on_brand), token(R.color.finder_canvas), fg)))
    typeface = cinemaFont("archivo-strong")
    textToken(R.dimen.finder_text_control_m)
    setSingleLine()
    setPadding(dp(15), 0, dp(15), 0)
    layoutParams = LinearLayout.LayoutParams(-2, dp(48)).apply { marginStart = dp(8) }
}

/**
 * A round icon button over the frame (#1941): only the icon, the white disc of the focus on TV,
 * the brand disc when pressed. [number] is drawn inside the icon. With a [disc], as wide as it says,
 * the icon always has a dark circle behind it, for the middle of the picture (#3648).
 */
internal fun Button.iconStyle(icon: Int, size: Int, label: String, number: String? = null, disc: Int = 0) {
    minWidth = 0
    minimumWidth = 0
    minHeight = 0
    minimumHeight = 0
    elevation = 0f
    stateListAnimator = null
    backgroundTintList = null
    text = ""
    contentDescription = label
    val fg = token(R.color.finder_fg)
    fun circle(fill: Int) = pill(fill, size).let { if (disc == 0) it else InsetDrawable(it, (size - disc) / 2) }
    background = StateListDrawable().apply {
        addState(press, circle(token(R.color.finder_brand)))
        addState(focus, circle(fg))
        addState(normal, circle(if (disc == 0) Color.TRANSPARENT else token(R.color.finder_canvas).seenThrough(.6f)))
    }
    setTextColor(ColorStateList(arrayOf(press, focus, normal), intArrayOf(token(R.color.finder_on_brand), token(R.color.finder_canvas), fg)))
    layoutParams = LinearLayout.LayoutParams(size, size)
    setIcon(icon, number)
}

/** A card over the player keeps the touches on it, between its buttons too; the remote's focus passes it by. */
internal fun View.holdTouches() {
    isClickable = true
    isFocusable = false
}

/** Swaps the icon of an [iconStyle] button, centred. */
internal fun Button.setIcon(icon: Int, number: String? = null) {
    // By its height: a crowded bar narrows its buttons, not their icons.
    val side = (layoutParams?.height ?: dp(56)) * 11 / 20
    val base = requireNotNull(context.getDrawable(icon)).mutate()
    val drawable = if (number == null) base else Numbered(base, number, cinemaFont("archivo-strong"))
    drawable.setBounds(0, 0, side, side)
    setCompoundDrawables(drawable, null, null, null)
    compoundDrawableTintList = textColors
    setPadding(((layoutParams?.width ?: dp(56)) - side) / 2, 0, 0, 0)
}

/** A round button of the bar with a word for an icon, such as "1080p": in smaller letters where it does not fit. */
internal fun Button.wordStyle(size: Int) {
    iconStyle(R.drawable.player_quality, size, "")
    setCompoundDrawables(null, null, null, null)
    setPadding(0, 0, 0, 0)
    isAllCaps = false
    gravity = Gravity.CENTER
    typeface = cinemaFont("archivo-strong")
    maxLines = 1
    val largest = resources.getDimensionPixelSize(R.dimen.finder_text_caption)
    TextViewCompat.setAutoSizeTextTypeUniformWithConfiguration(this, minOf(dp(6), largest - 1), largest, 1, TypedValue.COMPLEX_UNIT_PX)
}

/** The button of Volume says when the film is [silent]. */
internal fun Button.volumeIcon(silent: Boolean) {
    setIcon(if (silent) R.drawable.player_muted else R.drawable.player_volume)
    contentDescription = TitleVolume.LABEL + if (silent) ", mudo" else ""
}

/** A button of the bottom row: its icon over a short label, clear until focused or pressed. */
internal fun Button.barStyle(icon: Int, label: String) {
    minWidth = 0
    minimumWidth = 0
    minHeight = 0
    minimumHeight = 0
    isAllCaps = false
    elevation = 0f
    stateListAnimator = null
    backgroundTintList = null
    text = label
    val fg = token(R.color.finder_fg)
    background = StateListDrawable().apply {
        addState(press, pill(token(R.color.finder_brand), dp(12)))
        addState(focus, pill(fg, dp(12)))
        addState(normal, pill(Color.TRANSPARENT, dp(12)))
    }
    setTextColor(ColorStateList(arrayOf(press, focus, normal), intArrayOf(token(R.color.finder_on_brand), token(R.color.finder_canvas), fg)))
    typeface = cinemaFont("archivo-strong")
    textToken(R.dimen.finder_text_caption)
    setSingleLine()
    val drawable = requireNotNull(context.getDrawable(icon)).mutate().apply { setBounds(0, 0, dp(26), dp(26)) }
    setCompoundDrawables(null, drawable, null, null)
    compoundDrawablePadding = dp(4)
    compoundDrawableTintList = textColors
    setPadding(dp(12), dp(8), dp(12), dp(8))
    layoutParams = LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(4); marginEnd = dp(4) }
}

/** An icon with a number in its middle: the seconds of the skip buttons. */
private class Numbered(private val base: Drawable, private val number: String, font: Typeface) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = font
        textAlign = Paint.Align.CENTER
    }
    private var tint: ColorStateList? = null

    override fun draw(canvas: Canvas) {
        base.bounds = bounds
        base.draw(canvas)
        paint.textSize = bounds.height() * .25f
        // The replay arrow circles (12, 13) of its 24-unit box; the number sits a little low, clear of the arrowhead.
        canvas.drawText(number, bounds.exactCenterX(), bounds.top + bounds.height() * 13.6f / 24 + paint.textSize * .36f, paint)
    }

    override fun setTintList(list: ColorStateList?) {
        tint = list
        base.setTintList(list)
        onStateChange(state)
    }

    override fun isStateful() = true

    override fun onStateChange(state: IntArray): Boolean {
        base.state = state
        val color = tint?.getColorForState(state, paint.color) ?: return false
        if (color == paint.color) return false
        paint.color = color
        invalidateSelf()
        return true
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
        base.alpha = alpha
    }

    override fun setColorFilter(filter: ColorFilter?) {
        paint.colorFilter = filter
        base.colorFilter = filter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

internal fun AlertDialog.cinemaDialog() = apply {
    window?.let { it.setBackgroundDrawable(pill(context.token(R.color.finder_raised).seenThrough(.98f), it.decorView.dp(18))) }
    findViewById<TextView>(android.R.id.message)?.apply {
        typeface = cinemaFont("archivo-regular")
        setTextColor(token(R.color.finder_fg))
        textToken(R.dimen.finder_text_body_l)
    }
    for (which in listOf(AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE)) {
        getButton(which)?.apply {
            isAllCaps = false
            minimumHeight = dp(48)
            typeface = cinemaFont("archivo-strong")
            setTextColor(token(if (which == AlertDialog.BUTTON_POSITIVE) R.color.finder_brand_ink else R.color.finder_fg))
        }
    }
}
