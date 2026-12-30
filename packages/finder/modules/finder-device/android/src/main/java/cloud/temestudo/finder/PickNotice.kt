package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.widget.TextView

/**
 * What the player says of a pick over the film (#3915). It takes no touch and no focus, and is on the screen before its
 * first text: TalkBack reads what changes in a place it knows, once.
 */
internal class PickNotice(context: Context) : TextView(context) {
    private val clear = Runnable { say(null) }

    init {
        typeface = cinemaFont("archivo-strong")
        textToken(if (context.isTelevision()) R.dimen.finder_text_body_l else R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg))
        gravity = Gravity.CENTER
        setPadding(dp(14), dp(10), dp(14), dp(10))
        maxLines = 3
        isClickable = false
        isFocusable = false
        accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
    }

    /** [stays] while the change is under way; the last word goes after [SAID_MS]. */
    fun say(notice: String?, stays: Boolean = false) {
        removeCallbacks(clear)
        keepScreenOn = false
        if (text.toString() != notice.orEmpty()) {
            text = notice.orEmpty()
            background = if (notice == null) null else pill(token(R.color.finder_canvas).seenThrough(.85f), dp(12))
        }
        if (notice != null && !stays) postDelayed(clear, saidMs(notice))
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(clear)
        super.onDetachedFromWindow()
    }

    companion object {
        /** As long as the web's. */
        const val SAID_MS = 4_000L
        /** For one of two sentences, which says where to go (#5462). */
        private const val LONG_MS = 8_000L
        private const val LONG = 70

        fun saidMs(notice: String) = if (notice.length > LONG) LONG_MS else SAID_MS
    }
}

/** The loading mark in the corner of a button whose pick is still on its way; still when the device wants no animation. */
internal class ChangingMark(private val context: Context) : Drawable() {
    private val density = context.resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2 * density
        color = context.getColor(R.color.finder_brand_ink)
    }
    private val turn = Runnable(::invalidateSelf)

    override fun draw(canvas: Canvas) {
        val side = 12 * density
        val left = bounds.right - side - 3 * density
        val top = bounds.top + 3 * density
        val now = SystemClock.uptimeMillis()
        val moves = animates()
        canvas.drawArc(left, top, left + side, top + side, if (moves) now % TURN_MS * 360f / TURN_MS else 0f, 270f, false, paint)
        // One turn waits at a time, whatever else draws the button.
        unscheduleSelf(turn)
        if (moves) scheduleSelf(turn, now + FRAME_MS)
    }

    /** Whether the device wants animation. Android 7 only has the setting to ask. */
    private fun animates() = if (Build.VERSION.SDK_INT >= 26) ValueAnimator.areAnimatorsEnabled() else
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(filter: ColorFilter?) {
        paint.colorFilter = filter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT

    private companion object {
        const val TURN_MS = 1_000L
        const val FRAME_MS = 16L
    }
}
