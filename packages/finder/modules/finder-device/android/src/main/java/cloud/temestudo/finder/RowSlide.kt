package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.graphics.Rect
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.HorizontalScrollView

/**
 * The cards beside the open one, on the TV's Início, come to their new places in one movement (#3957). React Native
 * puts them there at once, layout and scroll together: before that frame is drawn, they go back to where they were in
 * the last one, and slide from there. The open card stays in the spot, with the focus ring.
 */
internal class RowSlide(private val root: View) {
    private val slide = ValueAnimator.ofFloat(1f, 0f).apply {
        duration = SLIDE_MS
        interpolator = PathInterpolator(0.16f, 1f, 0.3f, 1f)
        addUpdateListener { place() }
    }
    private var row: ViewGroup? = null

    /** The card with the focus, which is the one that opens. */
    private var open: View? = null

    /** Where each card of the row was in the last frame, on the row's own part of the screen. */
    private var places = mapOf<View, Place>()
    private var shift = 0

    /** She stepped to another card, whose opening is still to come. */
    private var stepped = false

    /** With the arrow held the row goes along with the focus by itself (#3963): React Native, busy, moved it some
     * steps late, and the ring ran ahead of the spot. Not on quick presses: each card opens there, and the closed one
     * showed in the spot before it did (#4180). */
    private var follows = false

    init {
        root.viewTreeObserver.addOnPreDrawListener {
            look()
            true
        }
    }

    /** The remote got to `piece`. `held`: on its way past it, so nothing slides. `repeats`: it is the key that
     * repeats, and no card opens. */
    fun stepTo(piece: View?, held: Boolean, repeats: Boolean) {
        val scroll = generateSequence(piece?.parent) { it.parent }.filterIsInstance<HorizontalScrollView>()
            .firstOrNull { it.tag == ROW }
        val next = scroll?.getChildAt(0) as? ViewGroup
        end()
        if (next !== row) {
            row = next
            places = seen()
        }
        open = generateSequence(piece) { it.parent as? View }.firstOrNull { it.parent === next }
        stepped = next != null && !held
        follows = repeats
        keepInSpot()
    }

    /** The card the remote is on has others before it in its row, drawn or not: React leaves them their room. */
    fun hasBefore() = (open?.takeIf { it.parent === row }?.left ?: 0) > 0

    /** What React Native still says of the row's place is of a step before this one. */
    private fun keepInSpot() {
        val scroll = row?.parent as? View ?: return
        val card = open?.takeIf { it.parent === row } ?: return
        val was = scroll.scrollX
        if (!follows || was == card.left) return
        scroll.scrollTo(card.left, 0)
        if (scroll.scrollX != was) scroll.invalidate()
    }

    /** The cards are where they go, in this frame. */
    fun end() {
        stepped = false
        slide.end()
    }

    private fun cards() = row?.let { row -> List(row.childCount, row::getChildAt) }.orEmpty()

    private fun seen(): Map<View, Place> {
        val along = (row?.parent as? View)?.scrollX ?: return emptyMap()
        return cards().associateWith { Place(it.left - along, it.width) }
    }

    private fun look() {
        if (row == null) return
        keepInSpot()
        val now = seen()
        if (now == places) return
        val was = places
        places = now
        // Android draws a new scroll one frame late, and the open card would show there out of its spot.
        (row?.parent as? View)?.invalidate()
        if (!stepped || off()) return
        // A card that was closed and still is tells how far the row went.
        val closed = cards().minOfOrNull { it.width } ?: return
        val (card, here) = now.entries.lastOrNull { (card, here) ->
            card !== open && here.width == closed && was[card]?.width == closed
        } ?: return
        shift = was.getValue(card).x - here.x
        if (shift == 0) return
        stepped = false
        slide.start()
        place()
    }

    /** The system's animations are off, and one would still draw its first frame. */
    private fun off() = Build.VERSION.SDK_INT >= 26 && !ValueAnimator.areAnimatorsEnabled()

    private fun place() {
        val at = shift * (slide.animatedValue as Float)
        val open = open ?: return
        for (card in cards()) {
            if (card === open) continue
            card.translationX = at
            // It passes under the open card: React Native draws the cards in their order, whatever their elevation.
            val left = card.left + at.toInt()
            val hidden = if (card.left > open.left) open.right - left else left + card.width - open.left
            card.clipBounds = if (at == 0f || hidden <= 0) null
            else if (card.left > open.left) Rect(hidden, 0, card.width, card.height)
            else Rect(0, 0, maxOf(card.width - hidden, 0), card.height)
        }
    }

    private data class Place(val x: Int, val width: Int)

    companion object {
        /** `ShelfScroll` in cinema.tsx. */
        const val ROW = "shelf-row"
        const val SLIDE_MS = 250L
    }
}
