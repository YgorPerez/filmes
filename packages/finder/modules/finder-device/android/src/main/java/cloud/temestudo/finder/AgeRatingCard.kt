package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.media3.common.text.Cue

/**
 * The Brazilian rating in the player's corner as the film starts (#3974), once for each title. It waits for the first
 * controls to go, and whatever comes over the film takes it away for good. It has no reasons: TMDB has a field for
 * them, `descriptors`, empty in every answer seen for Brazil. The remote never lands on it, and the screen reader says it as it appears.
 */
internal class AgeRatingCard(context: Context) {
    private val seal = TextView(context).apply {
        typeface = cinemaFont("archivo-title")
        textToken(R.dimen.finder_text_title_m)
        setTextColor(token(R.color.finder_fg))
        sealStyle()
        minWidth = dp(34)
    }
    private val card = LinearLayout(context).apply {
        tag = "age-rating"
        gravity = Gravity.CENTER_VERTICAL
        visibility = View.GONE
        isFocusable = false
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        setPadding(dp(10), dp(8), dp(14), dp(8))
        background = pill(token(R.color.finder_canvas).seenThrough(.6f), dp(12))
        addView(seal)
        addView(TextView(context).apply {
            typeface = cinemaFont("archivo-strong")
            textToken(R.dimen.finder_text_body_l)
            setTextColor(token(R.color.finder_fg))
            text = WORDS
        }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(10) })
        // One thing to hear, not two.
        for (index in 0 until childCount) getChildAt(index).importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    private val leaveLater = Runnable(::leave)
    private val shown get() = card.visibility == View.VISIBLE
    private var title: String? = null
    private var rating: String? = null
    /** When the title's picture came; its rating is of the start, not of the middle of the film. */
    private var since: Long? = null
    private var over = false
    private var atTop = true

    fun attach(root: FrameLayout, television: Boolean) {
        root.addView(card, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START).apply {
            // Inside the overscan, as the controls.
            val side = card.dp(if (television) 48 else 16)
            val edge = card.dp(if (television) 27 else 12)
            setMargins(side, edge, side, edge)
        })
    }

    /** [id] is on its way: another title has its own rating to show, and the same one again does not. */
    fun describe(id: String, badge: String?) {
        rating = badge
        if (id == title) return
        leave()
        title = id
        since = null
        over = false
    }

    /**
     * Follows the film: [clear] while it plays with nothing over it, under [captions], the ones on screen, which
     * [look] says where they stand.
     */
    fun follow(playing: Boolean, clear: Boolean, captions: List<Cue>, look: SubtitleAppearance) {
        if (over) return
        if (shown) {
            if (!clear) leave() else keepOff(captions, look)
            return
        }
        val now = SystemClock.uptimeMillis()
        val start = since ?: if (playing) now.also { since = it } else return
        if (now - start > START_MS) {
            over = true
            return
        }
        val rating = rating ?: return
        if (!clear) return
        val top = !look.high
        if (captions.any { it.reaches(top, look) }) return
        atTop = top
        (card.layoutParams as FrameLayout.LayoutParams).gravity = (if (top) Gravity.TOP else Gravity.BOTTOM) or Gravity.START
        seal.text = rating
        card.contentDescription = "$WORDS: ${ageRatingLabel(rating)}"
        card.visibility = View.VISIBLE
        card.postDelayed(leaveLater, SHOWN_MS)
    }

    /** New lines on screen: one that comes where the rating is takes its place. */
    fun keepOff(captions: List<Cue>, look: SubtitleAppearance) {
        if (shown && captions.any { it.reaches(atTop, look) }) leave()
    }

    /** Off the screen, and not back for this title. */
    fun leave() {
        if (!shown) return
        card.removeCallbacks(leaveLater)
        card.visibility = View.GONE
        over = true
    }

    private companion object {
        const val WORDS = "Classificação indicativa"
        const val SHOWN_MS = 5000L
        /** How long after the picture it may still appear, over controls or a question she stays on. */
        const val START_MS = 60_000L
    }
}

/** Lines of dialogue stand in the picture's upper half. */
private val SubtitleAppearance.high get() = height > 50

/** The line has its place in the upper half of the picture, or in the lower one. */
private fun Cue.reaches(top: Boolean, look: SubtitleAppearance): Boolean {
    if (verticalType != Cue.TYPE_UNSET) return true
    if (line == Cue.DIMEN_UNSET) return look.high == top
    if (lineType == Cue.LINE_TYPE_NUMBER) return (line >= 0) == top
    val height = bitmapHeight.takeIf { it != Cue.DIMEN_UNSET } ?: 0f
    val start = when (lineAnchor) {
        Cue.ANCHOR_TYPE_END -> line - height
        Cue.ANCHOR_TYPE_MIDDLE -> line - height / 2
        else -> line
    }
    return if (top) start < .5f else start + height >= .5f
}
