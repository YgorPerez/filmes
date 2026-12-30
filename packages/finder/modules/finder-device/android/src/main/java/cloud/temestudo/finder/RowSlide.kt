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
 * is late with a step: the row brings the next card to the spot by itself, in the frame the ring gets to it, and the
 * others slide to where they will be with that card open (#5023). React Native opens it there, and nothing moves.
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

    /** The card she stepped to along the row is about to open, and the ones after it leave it the room. With the arrow
     * held none opens (#3963). */
    private var opening = false

    /** She stepped to Ver todos, which has nothing to open: it stays beside the last title, open in the spot. */
    private var beside = false

    /** How wide the open card is. */
    private var wide = 0

    init {
        root.viewTreeObserver.addOnPreDrawListener {
            look()
            true
        }
    }

    /** The remote got to `piece`. `held`: so soon after the last step that nothing slides. `repeats`: it is the key
     * that repeats, and no card opens. */
    fun stepTo(piece: View?, held: Boolean, repeats: Boolean) {
        val scroll = generateSequence(piece?.parent) { it.parent }.filterIsInstance<HorizontalScrollView>()
            .firstOrNull { it.tag == ROW }
        val next = scroll?.getChildAt(0) as? ViewGroup
        end()
        val along = next != null && next === row
        if (!along) {
            row = next
            places = seen()
        }
        open = generateSequence(piece) { it.parent as? View }.firstOrNull { it.parent === next }
        stepped = next != null && !held
        opening = along && !repeats
        beside = opening && (piece?.tag as? String)?.endsWith(SEE_ALL) == true
        keepInSpot()
    }

    /** On a Home shelf the next mounted poster is unambiguous. Let Android search
     * normally at an edge, on a spacer, or when the card cannot take focus. */
    fun right(from: View?): Boolean {
        val track = row ?: return false
        val card = open ?: return false
        if (from == null || !isPoster(from) || from.nextFocusRightId != View.NO_ID ||
            card.parent !== track || track.layoutDirection != View.LAYOUT_DIRECTION_LTR ||
            generateSequence(from) { it.parent as? View }.none { it === card }) return false
        val next = track.getChildAt(track.indexOfChild(card) + 1) ?: return false
        if (next.left <= card.left || next.width == 0) return false
        val target = poster(next) ?: return false
        return target.isShown && target.isEnabled && target.requestFocus(View.FOCUS_RIGHT)
    }

    private fun isPoster(view: View): Boolean {
        val key = view.tag as? String ?: return false
        return key.startsWith("poster/") && !key.endsWith(SEE_ALL)
    }

    private fun poster(view: View): View? {
        if (isPoster(view)) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) poster(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    /** The card the remote is on has others before it in its row, drawn or not: React leaves them their room. */
    fun hasBefore() = (open?.takeIf { it.parent === row }?.left ?: 0) > 0

    /** What React Native still says of the row's place is of a step before this one. */
    private fun keepInSpot() {
        val scroll = row?.parent as? View ?: return
        val card = open?.takeIf { it.parent === row } ?: return
        val was = scroll.scrollX
        if (beside || was == card.left) return
        scroll.scrollTo(card.left, 0)
        if (scroll.scrollX != was) scroll.invalidate()
    }

    /** The cards are where they go, in this frame. */
    fun end() {
        stepped = false
        opening = false
        if (slide.isStarted) slide.end()
        place()
    }

    private fun cards() = row?.let { row -> List(row.childCount, row::getChildAt) }.orEmpty()

    private fun seen(): Map<View, Place> {
        val along = (row?.parent as? View)?.scrollX ?: return emptyMap()
        return cards().associateWith { Place(it.left - along, it.width) }
    }

    /** How wide a closed card is. */
    private fun closed() = cards().minOfOrNull { it.width } ?: 0

    /** The room the ones after the card leave it to open in: none once it is open, or while the one that closes is
     * still there, as wide. */
    private fun room(): Int {
        val open = open?.takeIf { opening } ?: return 0
        val closed = closed()
        if (cards().any { it.width > closed && it.left >= open.left }) return 0
        return maxOf(wide - closed, 0)
    }

    private fun look() {
        if (row == null) return
        cards().maxOfOrNull { it.width }?.let { if (it > closed()) wide = it }
        keepInSpot()
        val now = seen()
        if (now == places) return
        val was = places
        places = now
        // Android draws a new scroll one frame late, and the open card would show there out of its spot.
        (row?.parent as? View)?.invalidate()
        if (stepped && !off()) begin(was, now)
        place()
    }

    /** The slide, from where the cards were to where they are. */
    private fun begin(was: Map<View, Place>, now: Map<View, Place>) {
        // A card that was closed and still is tells how far the row went.
        val closed = closed()
        val (card, here) = now.entries.lastOrNull { (card, here) ->
            card !== open && here.width == closed && was[card]?.width == closed
        } ?: return
        val left = open?.left ?: return
        shift = was.getValue(card).x - here.x - if (card.left > left) room() else 0
        if (shift == 0) return
        stepped = false
        slide.start()
    }

    /** The system's animations are off, and one would still draw its first frame. */
    private fun off() = Build.VERSION.SDK_INT >= 26 && !ValueAnimator.areAnimatorsEnabled()

    private fun place() {
        val along = if (slide.isRunning) shift * (slide.animatedValue as Float) else 0f
        val open = open ?: return
        val room = room()
        for (card in cards()) {
            if (card === open) {
                // It may have been on its way as one of the others.
                card.translationX = 0f
                card.clipBounds = null
                continue
            }
            val at = along + if (card.left > open.left) room else 0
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

        /** The tag of a row's Ver todos ends so (`SeeAllCard`). */
        const val SEE_ALL = "/ver-todos"
        const val SLIDE_MS = 250L
    }
}
