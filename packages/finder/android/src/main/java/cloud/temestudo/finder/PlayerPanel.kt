package cloud.temestudo.finder

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** One row of the side panel: a choice that is on or off. */
internal class PanelChoice(val label: String, val selected: Boolean, val pick: () -> Unit)

/** A value moved in steps, such as the subtitle delay. */
internal class PanelStepper(val value: String, val less: String, val more: String, val down: () -> Unit, val up: () -> Unit)

/** A titled group of the side panel. [key] lets a button open the panel on it. */
internal class PanelSection(
    val key: String,
    val title: String,
    val choices: List<PanelChoice> = emptyList(),
    val stepper: PanelStepper? = null,
    val note: String? = null
)

/**
 * The player's one side panel (#1941): audio, subtitles with delay and style, source and
 * quality, the same on phone and TV. It lives in the player's own layout, not in a dialog, so
 * the D-pad moves through its rows and Back closes it.
 */
internal class PlayerPanel(context: Context, private val closed: () -> Unit) : FrameLayout(context) {
    private val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(20), dp(20), dp(28))
    }
    private val scroll = ScrollView(context).apply {
        isFillViewport = true
        isVerticalScrollBarEnabled = false
        addView(body)
    }
    private var sections: () -> List<PanelSection> = { emptyList() }
    val isOpen get() = visibility == VISIBLE

    init {
        visibility = GONE
        setBackgroundColor(token(R.color.finder_raised))
        // Above the controls' buttons, whose own elevation would draw them over the panel.
        translationZ = dp(24).toFloat()
        isClickable = true
        addView(scroll, LayoutParams(-1, -1))
    }

    /** Opens on [focus]'s section, or the first one. [content] is read again after each pick. */
    fun open(content: () -> List<PanelSection>, focus: String? = null) {
        sections = content
        visibility = VISIBLE
        build(focus, null)
    }

    fun close() {
        if (!isOpen) return
        visibility = GONE
        body.removeAllViews()
        closed()
    }

    /** Rebuilds after the state changed, keeping the focus on the same row. */
    fun refresh() {
        if (!isOpen) return
        val focused = body.findFocus()?.tag as? String
        build(null, focused)
    }

    private fun build(section: String?, row: String?) {
        body.removeAllViews()
        body.addView(Button(context).apply {
            cinemaStyle()
            text = "Fechar"
            tag = "close"
            setOnClickListener { close() }
            layoutParams = LinearLayout.LayoutParams(-2, dp(48)).apply { gravity = Gravity.END; bottomMargin = dp(8) }
        })
        var target: View? = null
        for (group in sections()) {
            body.addView(heading(group.title))
            group.note?.let { body.addView(note(it)) }
            group.choices.forEachIndexed { index, choice ->
                val id = group.key + ":" + index
                val view = row(choice, id)
                body.addView(view)
                if (target == null && (id == row || (row == null && group.key == section && (choice.selected || index == 0))))
                    target = view
                if (row == null && group.key == section && choice.selected) target = view
            }
            group.stepper?.let { stepper ->
                val line = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
                fun step(label: String, id: String, action: () -> Unit) = Button(context).apply {
                    cinemaStyle()
                    text = label
                    tag = id
                    setOnClickListener {
                        action()
                        refresh()
                    }
                    layoutParams = LinearLayout.LayoutParams(-2, dp(48))
                }
                val down = step(stepper.less, group.key + ":less", stepper.down)
                val up = step(stepper.more, group.key + ":more", stepper.up)
                line.addView(down)
                line.addView(TextView(context).apply {
                    text = stepper.value
                    gravity = Gravity.CENTER
                    typeface = cinemaFont("archivo-latin-650")
                    textToken(R.dimen.finder_text_body_l)
                    setTextColor(token(R.color.finder_fg))
                    fontFeatureSettings = "tnum"
                    minWidth = dp(84)
                })
                line.addView(up)
                body.addView(line)
                if (row == group.key + ":less") target = down
                if (row == group.key + ":more") target = up
                if (target == null && row == null && group.key == section) target = down
            }
        }
        val first = target ?: body.getChildAt(1)?.takeIf { it.isFocusable } ?: body.getChildAt(0)
        first.requestFocus()
        if (target != null) post { scroll.smoothScrollTo(0, (first.top - dp(60)).coerceAtLeast(0)) }
    }

    private fun heading(label: String) = TextView(context).apply {
        text = label
        typeface = cinemaFont("archivo-latin-650")
        textToken(R.dimen.finder_text_overline)
        isAllCaps = true
        letterSpacing = .08f
        setTextColor(token(R.color.finder_fg2))
        setPadding(dp(4), dp(18), 0, dp(6))
    }

    private fun note(label: String) = TextView(context).apply {
        text = label
        typeface = cinemaFont("archivo-latin-500")
        textToken(R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg2))
        setPadding(dp(4), 0, 0, dp(6))
    }

    private fun row(choice: PanelChoice, id: String) = Button(context).apply {
        text = if (choice.selected) "✓  " + choice.label else choice.label
        tag = id
        isSelected = choice.selected
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        gravity = Gravity.CENTER_VERTICAL or Gravity.START
        typeface = cinemaFont(if (choice.selected) "archivo-latin-650" else "archivo-latin-500")
        textToken(R.dimen.finder_text_body_l)
        minHeight = dp(48)
        minimumHeight = dp(48)
        // Every label starts at the same place, with or without the check.
        val check = if (choice.selected) 0 else paint.measureText("✓  ").toInt()
        setPadding(dp(16) + check, dp(8), dp(16), dp(8))
        contentDescription = if (choice.selected) choice.label + ", escolhido" else choice.label
        val focus = intArrayOf(android.R.attr.state_focused)
        val press = intArrayOf(android.R.attr.state_pressed)
        val on = intArrayOf(android.R.attr.state_selected)
        fun fill(color: Int) = GradientDrawable().apply {
            cornerRadius = resources.getDimension(R.dimen.finder_radius_md)
            setColor(color)
        }
        backgroundTintList = null
        background = StateListDrawable().apply {
            addState(press, fill(token(R.color.finder_brand)))
            addState(focus, fill(token(R.color.finder_fg)))
            addState(on, fill(token(R.color.finder_brand_tint)))
            addState(intArrayOf(), fill(token(R.color.finder_raised).seenThrough(0f)))
        }
        setTextColor(ColorStateList(arrayOf(press, focus, on, intArrayOf()), intArrayOf(
            token(R.color.finder_on_brand), token(R.color.finder_canvas), token(R.color.finder_fg), token(R.color.finder_fg))))
        setOnClickListener {
            choice.pick()
            refresh()
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }
}
