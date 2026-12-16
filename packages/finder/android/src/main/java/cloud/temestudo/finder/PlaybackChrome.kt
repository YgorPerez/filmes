package cloud.temestudo.finder

import android.app.AlertDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.View
import android.widget.*
import kotlin.math.roundToInt

internal fun View.dp(value: Int) = (value * resources.displayMetrics.density).roundToInt()
private val fonts = mutableMapOf<String, Typeface>()
/** The app's font [name], read from the assets once. */
internal fun View.cinemaFont(name: String) = fonts.getOrPut(name) { Typeface.createFromAsset(context.assets, "fonts/$name.ttf") }
internal fun View.shade(bottom: Boolean) = token(R.color.finder_canvas).let { canvas ->
    GradientDrawable(
        if (bottom) GradientDrawable.Orientation.BOTTOM_TOP else GradientDrawable.Orientation.TOP_BOTTOM,
        intArrayOf(canvas.seenThrough(.94f), canvas.seenThrough(.74f), canvas.seenThrough(.44f), Color.TRANSPARENT)
    )
}

private fun pill(fill: Int, radius: Int) = GradientDrawable().apply {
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
    typeface = cinemaFont("archivo-latin-650")
    textToken(R.dimen.finder_text_control_m)
    setSingleLine()
    setPadding(dp(15), 0, dp(15), 0)
    layoutParams = LinearLayout.LayoutParams(-2, dp(48)).apply { marginStart = dp(8) }
}

internal fun Button.skipButton(forward: Boolean) {
    cinemaStyle()
    contentDescription = if (forward) "Avançar 10 segundos" else "Voltar 10 segundos"
    text = if (forward) "+10 s" else "−10 s"
    layoutParams = LinearLayout.LayoutParams(dp(66), dp(48))
    setPadding(0, 0, 0, 0)
}

internal fun AlertDialog.cinemaDialog() = apply {
    window?.let { it.setBackgroundDrawable(pill(context.token(R.color.finder_raised).seenThrough(.98f), it.decorView.dp(18))) }
    findViewById<TextView>(android.R.id.message)?.apply {
        typeface = cinemaFont("archivo-latin-500")
        setTextColor(token(R.color.finder_fg))
        textToken(R.dimen.finder_text_body_l)
    }
    for (which in listOf(AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE)) {
        getButton(which)?.apply {
            isAllCaps = false
            minimumHeight = dp(48)
            typeface = cinemaFont("archivo-latin-650")
            setTextColor(token(if (which == AlertDialog.BUTTON_POSITIVE) R.color.finder_brand_ink else R.color.finder_fg))
        }
    }
}

internal fun AlertDialog.styleOptions() {
    cinemaDialog()
    listView.apply {
        divider = null
        setPadding(dp(8), dp(4), dp(8), dp(12))
        selector = pill(token(R.color.finder_brand), dp(12))
        setOnHierarchyChangeListener(object : android.view.ViewGroup.OnHierarchyChangeListener {
            override fun onChildViewAdded(parent: View, child: View) {
                (child as? TextView)?.apply {
                    typeface = cinemaFont("archivo-latin-650")
                    setTextColor(token(R.color.finder_fg))
                }
            }
            override fun onChildViewRemoved(parent: View, child: View) = Unit
        })
    }
}
