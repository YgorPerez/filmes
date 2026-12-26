package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * A [SourceCard] in two lines (#3646), as the web's `SourceList`: the picture with the size at the right, then the
 * languages and the channels. The check marks the one [playing]. [ink] is a color as the row's focus and press change it.
 * With no [playing], the card only tells what plays, in Detalhes: no check and no pick.
 * A screen reader stops on the card once and hears it in words.
 */
internal class SourceCardView(context: Context, card: SourceCard, private val playing: Boolean?, television: Boolean,
                              private val ink: (Int) -> ColorStateList) : LinearLayout(context) {
    /** The size of what stands around the picture and the size: smaller on the phone, where the panel is narrow. */
    private val small = if (television) R.dimen.finder_text_body_m else R.dimen.finder_text_caption

    init {
        isFocusable = true
        isSelected = playing == true
        contentDescription = card.spoken
        minimumHeight = dp(48)
        setPadding(dp(10), dp(8), dp(10), dp(8))
        if (playing != null) addView(word("✓", R.dimen.finder_text_body_l, "archivo-strong").apply {
            if (!playing) visibility = INVISIBLE
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LayoutParams(-2, -2).apply { marginEnd = dp(6) })
        addView(LinearLayout(context).apply {
            orientation = VERTICAL
            isDuplicateParentStateEnabled = true
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            addView(first(card))
            baselineAlignedChildIndex = 0
            second(card).takeIf { it.childCount > 0 }?.let { addView(it, LayoutParams(-1, -2).apply { topMargin = dp(4) }) }
        }, LayoutParams(0, -2, 1f))
    }

    override fun getAccessibilityClassName(): CharSequence = (if (playing == null) View::class.java else Button::class.java).name

    private fun first(card: SourceCard) = WrappingLine(context, card.size?.let { size ->
        word(size, R.dimen.finder_text_body_l).apply {
            maxLines = 1
            fontFeatureSettings = "tnum"
        }
    }).apply {
        add(word(card.quality, R.dimen.finder_text_title_m, "archivo-title"))
        card.hdr?.let { add(badge(it)) }
        // The check marks the one playing. The app's pick wears its light (DESIGN, Two Lights).
        if (RECOMMENDED in card.notes) add(word(RECOMMENDED, small, "archivo-strong", R.color.finder_mark_ink))
    }

    private fun second(card: SourceCard) = WrappingLine(context).apply {
        val language = ink(if (card.guessed) R.color.finder_fg2 else R.color.finder_fg)
        for (mark in card.languages) add(languageMarkView(context, mark, language, small, card.guessed))
        if (card.more > 0) add(word("+${card.more}", small, color = R.color.finder_fg2))
        if (card.dubbed) add(badge("Dublado"))
        card.channels?.let { add(word(it, small, color = R.color.finder_fg2)) }
        // The check says which one plays, and the first line which is recommended.
        for (note in card.notes) if (note != RECOMMENDED && note != PLAYING) add(word(note, small, color = R.color.finder_fg2))
    }

    private fun word(value: String, size: Int, font: String = "archivo-regular", color: Int = R.color.finder_fg) = TextView(context).apply {
        text = value
        typeface = cinemaFont(font)
        textToken(size)
        setTextColor(ink(color))
        isDuplicateParentStateEnabled = true
    }

    private fun badge(value: String) = word(value, small).apply {
        setPadding(dp(5), 0, dp(5), 0)
        background = GradientDrawable().apply {
            cornerRadius = resources.getDimension(R.dimen.finder_radius_xs)
            setStroke(dp(1), ink(R.color.finder_fg2))
        }
    }
}

/**
 * Words side by side that go to the next line whole, on one baseline. [end] stands at the right of the first line, or
 * under the others when the first word leaves it no room, as with a large font on a narrow phone.
 */
internal class WrappingLine(context: Context, private val end: View? = null) : ViewGroup(context) {
    private val gap = dp(6)
    private val words = mutableListOf<View>()

    init {
        isDuplicateParentStateEnabled = true
        end?.let(::addView)
    }

    fun add(word: View) {
        word.isDuplicateParentStateEnabled = true
        words += word
        addView(word)
    }

    /** Puts each word in its place in [width]; the height they take. */
    private fun arrange(width: Int, place: (View, Int, Int) -> Unit): Int {
        val beside = end != null && words.first().measuredWidth + gap + end.measuredWidth <= width
        val lines = mutableListOf(mutableListOf<Pair<View, Int>>())
        var x = 0
        for (word in words) {
            val room = if (beside && lines.size == 1) width - gap - end!!.measuredWidth else width
            if (x > 0 && x + word.measuredWidth > room) {
                lines += mutableListOf<Pair<View, Int>>()
                x = 0
            }
            lines.last() += word to x
            x += word.measuredWidth + gap
        }
        if (end != null) {
            if (!beside && x + end.measuredWidth > width) lines += mutableListOf<Pair<View, Int>>()
            (if (beside) lines.first() else lines.last()) += end to width - end.measuredWidth
        }
        var top = 0
        for (line in lines.filter { it.isNotEmpty() }) {
            val baseline = line.maxOf { (word, _) -> word.baseline }
            for ((word, left) in line) place(word, left, top + baseline - word.baseline)
            top += baseline + line.maxOf { (word, _) -> word.measuredHeight - word.baseline }
        }
        return top
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        measureChildren(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
        setMeasuredDimension(width, arrange(width) { _, _, _ -> })
    }

    /** The first line's, which the check stands on. */
    override fun getBaseline() = words.firstOrNull()?.let { it.top + it.baseline } ?: -1

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        arrange(r - l) { word, left, top -> word.layout(left, top, left + word.measuredWidth, top + word.measuredHeight) }
    }
}
