package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.roundToLong

/** The streak game's numbers, as packages/finder/cut-game.ts keeps them
 * (cut-game-golden.json): every hit speeds the marker up and narrows the
 * target, down to the floors, and a miss starts over. */
internal object CutRules {
    /** How long the loading screen waits before it says the game is there. */
    const val HINT_MS = 5000L
    const val START_PERIOD_MS = 3000L
    const val SPEED_UP = 0.85
    const val MIN_PERIOD_MS = 1000L
    const val START_BAND = 0.2
    const val NARROW = 0.85
    const val MIN_BAND = 0.06

    fun period(streak: Int) = maxOf(MIN_PERIOD_MS, (START_PERIOD_MS * SPEED_UP.pow(streak)).roundToLong())
    fun band(streak: Int) = maxOf(MIN_BAND, (START_BAND * NARROW.pow(streak) * 10_000).roundToLong() / 10_000.0)
}

/** The game on the loading screen (#3182): idle, with nothing drawn, until the first press starts it;
 * each one after it is an attempt. The cut and the drawn marker share one clock, independent of buffer
 * updates; the record stays on the device. */
internal class CutGame(context: Context, private val tv: Boolean) : SteadyText(context) {
    private val hint = if (tv) "OK para jogar" else "Toque para jogar"
    private val prompt = if (tv) "Acertar o corte · OK na hora certa" else "Acertar o corte · Toque na hora certa"
    private val main = Handler(Looper.getMainLooper())
    private val sayHint = Runnable { say(hint, R.dimen.finder_text_caption, R.dimen.finder_text_body_m) }
    private var playing = false
    /** A panel is open over it: the marker waits where it is, and the Sequência stays. */
    private var held = false
    private var hintAt = 0L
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) defaultFocusHighlightEnabled = false
        typeface = cinemaFont("archivo-strong")
        setTextColor(token(R.color.finder_fg))
        setPadding(0, (20 * unit).toInt(), 0, (36 * unit).toInt())
        accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
    }

    private fun say(words: String, phone: Int, television: Int) {
        textToken(if (tv) television else phone)
        text = words
        // A screen reader starts and plays it too: the taps on the empty screen are not its.
        isClickable = words.isNotEmpty()
    }

    private fun say(words: String) = say(words, R.dimen.finder_text_body_m, R.dimen.finder_text_title_m)

    /** The wait starts: the game is idle, and says it is there after five seconds. */
    fun begin() {
        end()
        if (Settings.Global.getFloat(context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f) return
        // A score that wraps on a narrow phone must not move the lines above it.
        minLines = if (resources.configuration.screenWidthDp < 600) 2 else 1
        visibility = VISIBLE
        hintAt = SystemClock.uptimeMillis() + CutRules.HINT_MS
        holdOk(true)
    }

    /** Whether the remote's OK is the game's: while a button has it, no hint asks for it. A game that started stays. */
    fun holdOk(mine: Boolean) {
        if (playing || visibility != VISIBLE) return
        main.removeCallbacks(sayHint)
        say("")
        if (mine) main.postAtTime(sayHint, hintAt)
    }

    /** Stops the marker, or lets it go on from where it stopped (#3466). */
    fun hold(on: Boolean) {
        if (held == on) return
        val now = SystemClock.uptimeMillis()
        if (on) cycleAtStart = cycle(now) else start = now
        held = on
        invalidate()
    }

    /** The game and its hint go. */
    fun end() {
        main.removeCallbacks(sayHint)
        playing = false
        visibility = GONE
    }

    /** A tap or OK: the first one starts the game and is not scored. */
    fun press() {
        if (held) return
        if (playing) return attempt()
        main.removeCallbacks(sayHint)
        playing = true
        start = SystemClock.uptimeMillis()
        cycleAtStart = 0.0
        streak = 0
        say(prompt)
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        if (action != AccessibilityNodeInfo.ACTION_CLICK || !isClickable) return super.performAccessibilityAction(action, arguments)
        press()
        return true
    }

    /** A finger's tap is the screen's, at the moment it lands. */
    override fun onTouchEvent(event: MotionEvent) = false

    private fun cycle(now: Long): Double {
        if (held) return cycleAtStart
        val at = cycleAtStart + (now - start).toDouble() / CutRules.period(streak)
        return at - floor(at)
    }

    private fun position(now: Long = SystemClock.uptimeMillis()) = 1 - abs(cycle(now) * 2 - 1)

    /** The marker goes on from where it is, at the new streak's speed. */
    private fun attempt() {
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
        say("$result · Sequência $streak · Recorde $record")
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!playing) return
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
        if (!held) postInvalidateOnAnimation()
    }
}
