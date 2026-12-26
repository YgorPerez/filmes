package cloud.temestudo.finder

import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import kotlin.math.hypot

/**
 * Two taps at a side of the phone's player move the title (#3650), and each one after them moves it further, until they
 * stop. A tap alone is [single], once no other can follow it, so the first of a pair does not flash the controls.
 */
internal class SideTaps(
    private val view: View,
    /** The side of a point: −1 at the left, 1 at the right, 0 where a tap is only a tap. */
    private val sideAt: (x: Float, y: Float) -> Int,
    private val single: () -> Unit,
    /** The second tap at a side, and each one after it. */
    private val move: (side: Int) -> Unit,
    /** No other tap came: the title goes where they left it. */
    private val stopped: () -> Unit,
) {
    /** The side of the taps so far; 0 with none waiting. */
    private var side = 0
    private var moving = false
    private var pressed = 0
    private var smeared = false
    private var downX = 0f
    private var downY = 0f
    /** The touch these taps last heard of: one they did not is on a control over them. */
    private var heard = -1L
    private val over = Runnable(::finish)

    /** Whether the touch is a side's; any other is the view's own. */
    fun touch(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                heard = event.downTime
                pressed = sideAt(event.x, event.y)
                smeared = false
                downX = event.x
                downY = event.y
                if (pressed != side) finish() else view.removeCallbacks(over)
            }
            MotionEvent.ACTION_MOVE ->
                if (hypot(event.x - downX, event.y - downY) > ViewConfiguration.get(view.context).scaledTouchSlop) smeared = true
            MotionEvent.ACTION_POINTER_DOWN -> smeared = true
            MotionEvent.ACTION_UP -> if (pressed != 0) return true.also { up() }
            MotionEvent.ACTION_CANCEL -> if (pressed != 0) return true.also {
                pressed = 0
                finish()
            }
        }
        return pressed != 0
    }

    private fun up() {
        val at = pressed
        pressed = 0
        when {
            // A slide is no part of a pair, and alone still shows or hides the controls.
            smeared && moving -> finish()
            smeared -> {
                drop()
                single()
            }
            side == 0 -> {
                side = at
                view.postDelayed(over, PAIR_MS)
            }
            else -> {
                moving = true
                move(side)
                view.postDelayed(over, MORE_MS)
            }
        }
    }

    private fun finish() {
        val waiting = side != 0
        val moved = moving
        drop()
        if (moved) stopped() else if (waiting) single()
    }

    /** After each touch down in the player: one on a button, the bar, the panel or an offer ends the taps before it. */
    fun after(down: MotionEvent) {
        if (down.downTime != heard) end()
    }

    /** No tap goes on from these: the title goes where they left it, and one alone is forgotten. */
    fun end() = if (moving) finish() else drop()

    /** Forgets the taps so far, and any jump. */
    fun drop() {
        view.removeCallbacks(over)
        side = 0
        moving = false
    }

    private companion object {
        /** How long a tap waits for its pair. */
        val PAIR_MS = ViewConfiguration.getDoubleTapTimeout().toLong()
        /** How long after a tap the next one still adds to the jump. */
        const val MORE_MS = 500L
    }
}
