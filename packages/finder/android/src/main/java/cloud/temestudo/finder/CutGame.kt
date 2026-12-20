package cloud.temestudo.finder

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.widget.TextView
import kotlin.math.abs

/** The cut and the drawn marker share one clock, independent of buffer updates. */
internal class CutGame(context: Context, tv: Boolean) : TextView(context) {
    private val prompt = if (tv) "Acertar o corte · OK na hora certa" else "Acertar o corte · Toque na hora certa"
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG)
    private val unit = resources.displayMetrics.density * if (tv) 1.4f else 1f
    private var start = 0L
    private var attempts = 0
    private var hits = 0

    init {
        visibility = GONE
        gravity = Gravity.CENTER
        typeface = cinemaFont("archivo-strong")
        textToken(if (tv) R.dimen.finder_text_title_m else R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg))
        setPadding(0, (20 * unit).toInt(), 0, (36 * unit).toInt())
        accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
    }

    fun begin() {
        if (Settings.Global.getFloat(context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f) return
        start = SystemClock.uptimeMillis()
        attempts = 0
        hits = 0
        text = prompt
        visibility = VISIBLE
    }

    private fun position() = 1f - abs((SystemClock.uptimeMillis() - start) % 3000 / 1500f - 1f)

    fun attempt() {
        val hit = position() in 0.4f..0.6f
        attempts++
        if (hit) hits++
        val result = if (hit) "Acertou!" else "Errou!"
        text = "$result · $hits de $attempts"
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val span = minOf(width - 12 * unit, 252 * unit)
        canvas.translate((width - span) / 2, height - 15 * unit)
        ink.color = token(R.color.finder_line_strong)
        for (i in 0..40) {
            val x = i * span / 40
            canvas.drawRect(x - unit, -3 * unit, x + unit, 3 * unit, ink)
        }
        ink.color = token(R.color.finder_mark)
        canvas.drawRoundRect(.4f * span, -7 * unit, .6f * span, 7 * unit, 3 * unit, 3 * unit, ink)
        val x = position() * span
        ink.color = token(R.color.finder_canvas)
        canvas.drawRect(x - 4 * unit, -12 * unit, x + 4 * unit, 12 * unit, ink)
        ink.color = token(R.color.finder_fg)
        canvas.drawRect(x - 2 * unit, -12 * unit, x + 2 * unit, 12 * unit, ink)
        postInvalidateOnAnimation()
    }
}
