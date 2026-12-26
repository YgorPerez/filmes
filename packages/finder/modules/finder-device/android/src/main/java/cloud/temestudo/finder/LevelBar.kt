package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.widget.SeekBar
import androidx.core.view.ViewCompat
import kotlin.math.abs
import kotlin.math.sign

/**
 * The level of the film's own sound in the phone's controls (#3649), from 0% to 200%, with a mark at 100% that holds
 * the finger. [move] is told each level she asks for. While the sound goes undecoded it only says why, by [explain].
 */
@SuppressLint("ViewConstructor") // Made only in code, never from a layout.
internal class LevelBar(context: Context, private val move: (Int) -> Unit, private val explain: () -> Unit) : SeekBar(context) {
    private var shown: TitleVolume? = null
    private val undecoded get() = shown?.undecoded == true
    private val mark = Paint().apply { color = token(R.color.finder_fg) }

    /** Whether the controls have a place for it: a phone sideways with no panel open. */
    var wanted = true
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }

    init {
        contentDescription = TitleVolume.FULL_NAME
        max = TitleVolume.MAX / TitleVolume.STEP
        keyProgressIncrement = 1
        setOnSeekBarChangeListener(object : OnSeekBarChangeListener {
            override fun onStartTrackingTouch(bar: SeekBar) = Unit
            override fun onStopTrackingTouch(bar: SeekBar) = Unit
            override fun onProgressChanged(bar: SeekBar, value: Int, user: Boolean) {
                if (!user) return
                if (undecoded) {
                    // A key or the screen reader: back to where it was.
                    shown?.let(::show)
                    return explain()
                }
                if (isPressed && value == max / 2) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                move(value * TitleVolume.STEP)
            }
        })
    }

    fun show(volume: TitleVolume) {
        shown = volume
        progress = volume.level / TitleVolume.STEP
        ViewCompat.setStateDescription(this, if (undecoded) TitleVolume.UNDECODED else volume.said)
    }

    @SuppressLint("ClickableViewAccessibility") // The screen reader moves it by its own actions, and hears why it does not.
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (undecoded) {
            if (event.actionMasked == MotionEvent.ACTION_DOWN) explain()
            return true
        }
        val held = MotionEvent.obtain(event)
        held.setLocation(held(event.x), event.y)
        return super.onTouchEvent(held).also { held.recycle() }
    }

    /** Where on the track a finger at [x] is: at 100% for a while to each side of the mark, and at the ends as it is. */
    private fun held(x: Float): Float {
        val half = (width - paddingLeft - paddingRight) / 2f
        val middle = paddingLeft + half
        val hold = dp(HOLD_DP).toFloat()
        val off = abs(x - middle)
        return if (off <= hold || half <= hold) middle else middle + sign(x - middle) * (off - hold) * half / (half - hold)
    }

    override fun onDraw(canvas: Canvas) {
        // Under the thumb, which covers it at 100%.
        val middle = paddingLeft + (width - paddingLeft - paddingRight) / 2f
        canvas.drawRect(middle - dp(1), height / 2f - dp(7), middle + dp(1), height / 2f + dp(7), mark)
        super.onDraw(canvas)
    }

    /** Takes what a row [width] wide has left over [taken], or steps aside where that is too short to aim at. */
    fun fit(width: Int, taken: Int) {
        val room = width - taken
        visibility = if (wanted && room >= dp(MIN_DP)) View.VISIBLE else View.GONE
        layoutParams.width = minOf(room, dp(MAX_DP)).coerceAtLeast(0)
    }

    private companion object {
        const val HOLD_DP = 8
        const val MIN_DP = 104
        const val MAX_DP = 144
    }
}
