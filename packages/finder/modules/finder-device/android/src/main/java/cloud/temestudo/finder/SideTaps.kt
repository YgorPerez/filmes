package cloud.temestudo.finder

import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import kotlin.math.hypot

/**
 * Two taps at a side of the phone's player move the title (#3650), and each one after them moves it further, until they
 * stop. The first acts at once, as a tap alone does ([single]). It may bring controls up under the finger, so the
 * second is still the pair's over any of them: [goesOn] takes it before they do.
 */
internal class SideTaps(
    private val view: View,
    /** The side of a point: −1 at the left, 1 at the right, 0 in the middle. */
    private val sideAt: (x: Float) -> Int,
    /** Whether a control on screen is at the point: no pair begins there. */
    private val onControl: (x: Float, y: Float) -> Boolean,
    private val single: () -> Unit,
    /** The second tap at a side, and each one after it. */
    private val move: (side: Int) -> Unit,
    /** No other tap came: the title goes where they left it. */
    private val stopped: () -> Unit,
) {
    /** The side of the taps so far; 0 with none. */
    private var side = 0
    private var moving = false
    private var lastUp = 0L
    private var pressed = 0
    /** The touch goes on from a tap before it. */
    private var next = false
    private var smeared = false
    private var downX = 0f
    private var downY = 0f
    /** The touch these taps last heard of: one they did not is on a control over them. */
    private var heard = -1L
    private val over = Runnable(::finish)

    /** Whether the touch [down] is one more of the taps so far: at their side, and soon enough. */
    fun goesOn(down: MotionEvent) =
        side != 0 && sideAt(down.x) == side && down.eventTime - lastUp <= if (moving) MORE_MS else PAIR_MS

    /** Whether the touch is a side's; any other is the view's own. */
    fun touch(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                heard = event.downTime
                next = goesOn(event)
                if (next) view.removeCallbacks(over) else end()
                pressed = if (next || !onControl(event.x, event.y)) sideAt(event.x) else 0
                smeared = false
                downX = event.x
                downY = event.y
            }
            MotionEvent.ACTION_MOVE ->
                if (hypot(event.x - downX, event.y - downY) > ViewConfiguration.get(view.context).scaledTouchSlop) smeared = true
            MotionEvent.ACTION_POINTER_DOWN -> smeared = true
            MotionEvent.ACTION_UP -> if (pressed != 0) return true.also { up(event.eventTime) }
            MotionEvent.ACTION_CANCEL -> if (pressed != 0) return true.also {
                pressed = 0
                end()
            }
        }
        return pressed != 0
    }

    private fun up(at: Long) {
        val tapped = pressed
        pressed = 0
        when {
            // A slide is no part of a pair, and alone still shows or hides the controls.
            smeared -> {
                end()
                if (!next) single()
            }
            next -> {
                moving = true
                lastUp = at
                move(side)
                view.postDelayed(over, MORE_MS)
            }
            else -> {
                side = tapped
                lastUp = at
                single()
            }
        }
    }

    private fun finish() {
        drop()
        stopped()
    }

    /** After each touch down in the player: one on a button, the bar, the panel or an offer ends the taps before it. */
    fun after(down: MotionEvent) {
        if (down.downTime != heard) end()
    }

    /** No tap goes on from these: the title goes where they left it. */
    fun end() = if (moving) finish() else drop()

    /** Forgets the taps so far, and any jump. */
    fun drop() {
        view.removeCallbacks(over)
        side = 0
        moving = false
    }

    private companion object {
        /** How soon the second tap comes. */
        val PAIR_MS = ViewConfiguration.getDoubleTapTimeout().toLong()
        /** How long after a tap the next one still adds to the jump. */
        const val MORE_MS = 500L
    }
}
