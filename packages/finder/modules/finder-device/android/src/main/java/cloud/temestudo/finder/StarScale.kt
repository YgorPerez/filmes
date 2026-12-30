package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.ceil

/** The Notas of the scale, half a star each, as they are stored. */
private val HALVES = 1..10

/** Where the remote starts: the middle of the row, 3 stars. */
private const val MIDDLE = 6

/** A Nota of the scale in stars: 9 is "4,5". */
internal fun starsText(rating: Int) = "${rating / 2}" + if (rating % 2 == 1) ",5" else ""

/** "4,5 de 5 estrelas", as `starsLabel` of packages/finder/stars.ts. */
internal fun starsLabel(rating: Int) = "${starsText(rating)} de 5 estrelas"

/** Asks for her Nota of [title], which [rate] takes as 1 to 10; Sem nota gives none. */
internal fun Activity.askNota(title: String, rate: (Int) -> Unit): AlertDialog {
    lateinit var dialog: AlertDialog
    val scale = StarScale(this) { rating ->
        rate(rating)
        dialog.dismiss()
    }
    scale.setPadding(scale.dp(24), scale.dp(12), scale.dp(24), 0)
    dialog = AlertDialog.Builder(this).setTitle("Sua nota · $title").setView(scale)
        .setNegativeButton("Sem nota", null).show().cinemaDialog()
    // Once the window is up: it gives its first focus to the first half.
    if (isTelevision()) scale.post { scale.land() }
    return dialog
}

/**
 * The scale of a Nota in stars, as packages/finder/star-scale.tsx draws it on
 * the React Native screens (#2967): tap a half, drag across, or walk it with
 * the remote, where OK gives the half she stands on. [choose] takes 1 to 10.
 */
internal class StarScale(context: Context, private val choose: (Int) -> Unit) : LinearLayout(context) {
    private val halves = HALVES.map { Half(it) }
    private val number = text(R.color.finder_fg, R.dimen.finder_text_title_m, "archivo-strong").apply { gravity = Gravity.END }

    init {
        orientation = VERTICAL
        // The first half's ring stands out of the margin.
        clipToPadding = false
        val row = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val stars = Stars()
        for (half in halves) stars.addView(half, LayoutParams(0, dp(48), 1f))
        row.addView(stars, LayoutParams(0, -2, 1f))
        row.addView(number, LayoutParams(dp(40), -2))
        // The first star stands on the title's margin, not its half's edge.
        addView(row, LayoutParams(dp(328), -2).apply { marginStart = -dp(11) })
        val ends = LinearLayout(context).apply { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        for (end in listOf("não gostei", "adorei")) {
            ends.addView(text(R.color.finder_fg2, R.dimen.finder_text_body_m, "archivo-regular").apply {
                text = end
                if (ends.childCount == 1) gravity = Gravity.END
            }, LayoutParams(0, -2, 1f))
        }
        addView(ends, LayoutParams(dp(266), -2))
        show(null)
    }

    /** The remote starts on the scale. */
    fun land() = halves[MIDDLE - 1].requestFocus()

    private fun text(color: Int, size: Int, font: String) = TextView(context).apply {
        typeface = cinemaFont(font)
        setTextColor(token(color))
        textToken(size)
    }

    private fun show(rating: Int?) {
        number.text = rating?.let(::starsText).orEmpty()
        for (half in halves) half.filled = rating != null && half.rating <= rating
    }

    /** The row, which takes the finger from the halves once it drags. */
    private inner class Stars : LinearLayout(context) {
        private var downX = 0f
        private var downY = 0f

        override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
            if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                downX = event.x
                downY = event.y
            }
            val across = abs(event.x - downX)
            return event.actionMasked == MotionEvent.ACTION_MOVE &&
                across > ViewConfiguration.get(context).scaledTouchSlop && across > abs(event.y - downY)
        }

        @SuppressLint("ClickableViewAccessibility") // The halves are the buttons.
        override fun onTouchEvent(event: MotionEvent): Boolean {
            val under = ceil(event.x / width * HALVES.last).toInt().coerceIn(HALVES)
            when (event.actionMasked) {
                MotionEvent.ACTION_MOVE -> show(under)
                MotionEvent.ACTION_UP -> choose(under)
                MotionEvent.ACTION_CANCEL -> show(null)
            }
            return true
        }
    }

    private inner class Half(val rating: Int) : View(context) {
        private val left = rating % 2 == 1
        private val outline = star("star", R.color.finder_line_strong)
        private val full = star("star-full", R.color.finder_brand)
        private val ring = GradientDrawable().apply {
            cornerRadius = dp(8).toFloat()
            setStroke(dp(3), token(R.color.finder_fg))
        }
        var filled = false
            set(value) {
                field = value
                invalidate()
            }

        init {
            isFocusable = true
            if (Build.VERSION.SDK_INT >= 26) defaultFocusHighlightEnabled = false
            contentDescription = starsLabel(rating)
            setOnClickListener { choose(rating) }
            setOnFocusChangeListener { _, focused -> if (focused) show(rating) else if (halves.none { it.isFocused }) show(null) }
        }

        override fun getAccessibilityClassName(): CharSequence = Button::class.java.name

        private fun star(name: String, color: Int) =
            context.assets.open("$name.png").use { requireNotNull(Drawable.createFromStream(it, name)) }.apply { setTint(token(color)) }

        /** The star's half on this side, against its other half. */
        override fun onDraw(canvas: Canvas) {
            val size = dp(36)
            val edge = if (left) width - size / 2 else -size / 2
            val top = (height - size) / 2
            canvas.save()
            canvas.clipRect(Rect(0, 0, width, height))
            (if (filled) full else outline).apply { setBounds(edge, top, edge + size, top + size) }.draw(canvas)
            canvas.restore()
            if (isFocused) ring.apply { setBounds(0, 0, width, height) }.draw(canvas)
        }
    }
}
