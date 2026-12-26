package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.widget.SeekBar
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * The player's seek bar (#3763). A finger moves only the thumb, by the rule of [SeekDrag], and the title goes there once,
 * when she lets go. The keys and the screen reader stay the SeekBar's own.
 */
@SuppressLint("ViewConstructor") // Made only in code, never from a layout.
internal class TitleBar(
    context: Context,
    /** Where the finger is; from the first move of a drag on, with the place it began. */
    private val touched: (at: Int, from: Int?) -> Unit,
    /** The finger left: the point to go to, or none when the title stays. */
    private val letGo: (to: Int?) -> Unit,
) : SeekBar(context) {
    private class Press(val finger: Int, val x: Float, val y: Float, val from: Int, var drag: SeekDrag)
    private var press: Press? = null
    /** A finger is on it. A press on the player around it reaches `isPressed` too. */
    val touching get() = press != null

    /** The place she was at, while she looks for another. */
    var mark: Int? = null
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }
    private val markPaint = Paint().apply { color = token(R.color.finder_fg) }

    private val track get() = (width - paddingLeft - paddingRight).coerceAtLeast(1)
    private fun x(at: Int) = paddingLeft + track * (at / max.coerceAtLeast(1).toFloat())
    /** The finger's place on the track. */
    private fun onTrack(x: Float) = x.coerceIn(paddingLeft.toFloat(), (paddingLeft + track).toFloat())
    private fun at(x: Float) = (max * ((onTrack(x) - paddingLeft).toDouble() / track)).roundToInt()
    /** In dp, as the rule wants it. */
    private fun fromMark(x: Float, from: Int) = (onTrack(x) - x(from)) / resources.displayMetrics.density

    @SuppressLint("ClickableViewAccessibility") // The screen reader moves it by its own actions.
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!isEnabled) return false
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                press = Press(event.getPointerId(0), event.x, event.y, progress, SeekDrag.press(fromMark(event.x, progress)))
                isPressed = true
                parent?.requestDisallowInterceptTouchEvent(true)
                touched(at(event.x), null)
            }
            MotionEvent.ACTION_MOVE -> press?.let { follow(it, event) }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> press?.let {
                if (event.getPointerId(event.actionIndex) != it.finger) return true
                val to = follow(it, event)
                end(if (it.drag.held) null else to)
            }
            MotionEvent.ACTION_CANCEL -> drop()
        }
        return true
    }

    /** Takes the thumb where the finger of [press] is now, or to the mark that holds it. */
    private fun follow(press: Press, event: MotionEvent): Int {
        val index = event.findPointerIndex(press.finger)
        if (index < 0) return progress
        val x = event.getX(index)
        val moved = hypot(x - press.x, event.getY(index) - press.y) / resources.displayMetrics.density
        press.drag = press.drag.to(fromMark(x, press.from), moved)
        val to = if (press.drag.held) press.from else at(x)
        if (press.drag.back) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        if (press.drag.dragging) {
            progress = to
            touched(to, press.from)
        }
        return to
    }

    /** Forgets the finger on it: the title stays where it is. */
    fun drop() = end(null)

    private fun end(to: Int?) {
        val from = press?.from ?: return
        press = null
        isPressed = false
        progress = to ?: from
        letGo(to)
    }

    override fun setEnabled(enabled: Boolean) {
        super.setEnabled(enabled)
        // The title under the finger went away.
        if (!enabled) drop()
    }

    override fun onDraw(canvas: Canvas) {
        // Under the thumb, which covers it while it holds.
        mark?.let {
            val x = x(it)
            canvas.drawRect(x - dp(3) / 2f, height / 2f - dp(8), x + dp(3) / 2f, height / 2f + dp(8), markPaint)
        }
        super.onDraw(canvas)
    }
}
