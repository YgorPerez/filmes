package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.widget.ScrollView
import android.widget.Scroller
import com.facebook.react.views.scroll.ReactScrollView

/**
 * Explorar uses ScrollView.arrowScroll, not React Native's snap animator. Let Android choose the focus and
 * the exact offset (including fading edges), then draw that same trip with its own easing before the next
 * tap at 150 ms. A new arrow starts from where the previous one was going (#4878).
 */
internal class GridScroll(context: Context) {
    private val motion = Scroller(context)
    private var moving: ScrollView? = null

    fun step(page: ScrollView, held: Boolean, dispatch: () -> Boolean): Boolean {
        // Down from the filters may still be scrolling. Disabling smooth scrolling
        // only affects the next arrow, so stop the previous trip before dispatch.
        (page as? ReactScrollView)?.abortAnimation()
        val start = page.scrollY
        val smooth = page.isSmoothScrollingEnabled
        // Start the clock before focus moves. Scroller lets us supply Android's
        // exact destination afterwards without restarting the easing at zero.
        if (smooth && !held) motion.startScroll(0, start, 0, 0, 120)
        page.isSmoothScrollingEnabled = false
        val handled = try {
            dispatch()
        } finally {
            page.isSmoothScrollingEnabled = smooth
        }
        if (handled && page.scrollY != start && smooth && !held && animationsEnabled(page)) {
            moving = page
            motion.finalY = page.scrollY
            page.invalidate()
        }
        return handled
    }

    private fun animationsEnabled(page: ScrollView) =
        if (Build.VERSION.SDK_INT >= 26) ValueAnimator.areAnimatorsEnabled()
        else Settings.Global.getFloat(page.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f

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
