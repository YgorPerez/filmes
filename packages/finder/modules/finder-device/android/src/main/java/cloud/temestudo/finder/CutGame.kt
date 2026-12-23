package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.provider.Settings
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.roundToLong

/** The streak game's numbers, as packages/finder/cut-game.ts keeps them
 * (cut-game-golden.json): every hit speeds the marker up and narrows the
 * target, down to the floors, and a miss starts over. */
internal object CutRules {
    const val START_PERIOD_MS = 3000L
    const val SPEED_UP = 0.85
    const val MIN_PERIOD_MS = 1000L
    const val START_BAND = 0.2
    const val NARROW = 0.85
    const val MIN_BAND = 0.06

    fun period(streak: Int) = maxOf(MIN_PERIOD_MS, (START_PERIOD_MS * SPEED_UP.pow(streak)).roundToLong())
    fun band(streak: Int) = maxOf(MIN_BAND, (START_BAND * NARROW.pow(streak) * 10_000).roundToLong() / 10_000.0)
}

/** The cut and the drawn marker share one clock, independent of buffer
 * updates; the record stays on the device. */
internal class CutGame(context: Context, tv: Boolean) : SteadyText(context) {
    private val prompt = if (tv) "Acertar o corte · OK na hora certa" else "Acertar o corte · Toque na hora certa"
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG)
    private val unit = resources.displayMetrics.density * if (tv) 1.4f else 1f
    private var start = 0L
    private var cycleAtStart = 0.0
    private var streak = 0
    private val saved = context.getSharedPreferences("cut-game", Context.MODE_PRIVATE)
    private var record = saved.getInt("record", 0)

    init {
        visibility = GONE
        // It takes the remote's OK, so it holds the TV's focus; the prompt says so, with no ring (#2918).
        isFocusable = tv
        defaultFocusHighlightEnabled = false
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
        cycleAtStart = 0.0
        streak = 0
        text = prompt
        visibility = VISIBLE
    }

    private fun cycle(now: Long): Double {
        val at = cycleAtStart + (now - start).toDouble() / CutRules.period(streak)
        return at - floor(at)
    }

    private fun position(now: Long = SystemClock.uptimeMillis()) = 1 - abs(cycle(now) * 2 - 1)

    /** The marker goes on from where it is, at the new streak's speed. */
    fun attempt() {
        val now = SystemClock.uptimeMillis()
        val hit = abs(position(now) - 0.5) <= CutRules.band(streak) / 2
        cycleAtStart = cycle(now)
        start = now
        streak = if (hit) streak + 1 else 0
        if (streak > record) {
            record = streak
            saved.edit().putInt("record", record).apply()
        }
        val result = if (hit) "Acertou!" else "Errou!"
        text = "$result · Sequência $streak · Recorde $record"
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
        val half = CutRules.band(streak).toFloat() / 2
        canvas.drawRoundRect((.5f - half) * span, -7 * unit, (.5f + half) * span, 7 * unit, 3 * unit, 3 * unit, ink)
        val x = position().toFloat() * span
        ink.color = token(R.color.finder_canvas)
        canvas.drawRect(x - 4 * unit, -12 * unit, x + 4 * unit, 12 * unit, ink)
        ink.color = token(R.color.finder_fg)
        canvas.drawRect(x - 2 * unit, -12 * unit, x + 2 * unit, 12 * unit, ink)
        postInvalidateOnAnimation()
    }
}
