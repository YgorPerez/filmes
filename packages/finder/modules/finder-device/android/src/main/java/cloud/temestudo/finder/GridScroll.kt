package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.content.Context
import android.os.Build
import android.widget.OverScroller
import android.widget.ScrollView

/**
 * Explorar uses ScrollView.arrowScroll, not React Native's snap animator. Let Android choose the focus and
 * the exact offset (including fading edges), then draw that same trip with its own easing before the next
 * tap at 150 ms. A new arrow starts from where the previous one was going (#4878).
 */
internal class GridScroll(context: Context) {
    private val motion = OverScroller(context)
    private var moving: ScrollView? = null

    fun step(page: ScrollView, held: Boolean, dispatch: () -> Boolean): Boolean {
        val start = page.scrollY
        page.isSmoothScrollingEnabled = false
        val handled = try {
            dispatch()
        } finally {
            page.isSmoothScrollingEnabled = true
        }
        val distance = page.scrollY - start
        if (handled && distance != 0 && !held && (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())) {
            moving = page
            motion.startScroll(0, start, 0, distance, 120)
            page.invalidate()
        }
        return handled
    }

    /** Before the first draw too: the final offset never flashes on screen. */
    fun frame() {
        val page = moving ?: return
        if (!page.hasFocus() || !page.isShown) return end()
        motion.computeScrollOffset()
        page.scrollTo(page.scrollX, motion.currY)
        if (motion.isFinished) moving = null else page.postInvalidateOnAnimation()
    }

    fun end() {
        val page = moving ?: return
        moving = null
        motion.abortAnimation()
        page.scrollTo(page.scrollX, motion.finalY)
    }
}
