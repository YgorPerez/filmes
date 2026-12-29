package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Activity
import android.os.Handler
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/** One main-thread action shared by the timer, TV keys, controller and touch. */
internal class NextEpisode(private val activity: Activity, private val main: Handler, private val report: () -> Unit) {
    private val root get() = activity.findViewById<FrameLayout>(android.R.id.content)
    private var panel: LinearLayout? = null
    private var advance: (() -> Unit)? = null
    private var cancel: (() -> Unit)? = null
    private var tick: Runnable? = null
    val offered get() = advance != null
    /** The offer is on screen and has the remote's keys: Cancelar on a missing episode's hides it and keeps it. */
    val shown get() = panel?.visibility == View.VISIBLE
    val counting get() = tick != null
    /** The countdown is what started the last one, and not a press of hers. */
    var counted = false
        private set
    /** How the next one starts, while [start] opens it (#4327). */
    var trigger = StartTrigger.PLAY
        private set
    private var due = 0L

    private var gap = false
    val gapVisible get() = gap && shown

    fun show(code: String, autoplay: Boolean, missing: String? = null, online: Boolean = false, find: (() -> Unit)? = null, play: () -> Unit) {
        clear()
        advance = play
        gap = missing != null
        val title = TextView(activity).apply {
            setTextColor(token(R.color.finder_fg))
            textToken(R.dimen.finder_text_title_l)
            gravity = Gravity.CENTER
            typeface = cinemaFont("archivo-title")
            setPadding(0, 0, 0, dp(14))
        }
        val now = Button(activity).apply {
            text = if (gap) "Pular para $code" else "Reproduzir agora $code"
            cinemaStyle(true)
            setOnClickListener { start(confirmed = true) }
        }
        val stop = Button(activity).apply {
            text = "Cancelar"
            cinemaStyle()
            setOnClickListener { cancelCountdown() }
        }
        panel = LinearLayout(activity).apply {
            gravity = Gravity.CENTER
            orientation = LinearLayout.VERTICAL
            holdTouches()
            setBackgroundColor(token(R.color.finder_canvas).seenThrough(.93f))
            setPadding(dp(16), dp(20), dp(16), dp(16))
            addView(title)
            if (find != null && missing != null) addView(Button(activity).apply {
                text = when {
                    online && missing.isEmpty() -> "Ver série online"
                    online -> "Procurar $missing online"
                    missing.isEmpty() -> "Ver episódios"
                    else -> "Procurar $missing"
                }
                cinemaStyle()
                setOnClickListener { clear(); find() }
            })
            addView(LinearLayout(activity).apply {
                gravity = Gravity.CENTER
                val config = resources.configuration
                if (config.screenWidthDp < 480 || config.fontScale > 1.2f) {
                    orientation = LinearLayout.VERTICAL
                    now.setSingleLine(false)
                    now.minHeight = dp(48)
                    now.layoutParams = LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(8) }
                    stop.layoutParams = LinearLayout.LayoutParams(-2, dp(48))
                }
                addView(stop)
                addView(now)
            })
            root.addView(this, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
        }
        if (missing != null) {
            title.text = if (missing.isEmpty()) "Ordem dos episódios não confirmada · Próximo disponível: $code"
                else "$missing indisponível · Próximo disponível: $code"
            cancel = { panel?.visibility = View.GONE }
            stop.requestFocus()
            report()
            return
        }
        cancel = {
            title.text = "Próximo episódio · $code"
            stop.visibility = View.GONE
            now.requestFocus()
        }
        if (!autoplay) return cancelCountdown()
        stop.requestFocus()
        val deadline = android.os.SystemClock.uptimeMillis() + 10000
        due = deadline
        var seconds = 10
        tick = object : Runnable {
            override fun run() {
                if (tick !== this) return
                if (seconds == 0) return start(byItself = true)
                title.text = "Próximo episódio em ${seconds--} s · $code"
                main.postAtTime(this, deadline - seconds * 1000L)
            }
        }
        tick?.run()
        report()
    }

    /** At the end, below the next episode's controls, or alone on a finale. */
    fun comments(open: (() -> Unit)?) {
        if (open == null) return
        val host = panel ?: LinearLayout(activity).apply {
            gravity = Gravity.CENTER
            panel = this
            root.addView(this, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
        }
        if (host.findViewWithTag<View>("conversation") != null) return
        host.addView(Button(activity).apply {
            tag = "conversation"
            text = "Comentários"
            cinemaStyle()
            setOnClickListener { clear(); open() }
        })
    }

    fun cancelCountdown() {
        stopTimer()
        cancel?.invoke()
        report()
    }

    fun start(confirmed: Boolean = false, byItself: Boolean = false) {
        counted = byItself
        if (gap && !confirmed) {
            panel?.visibility = View.VISIBLE
            return
        }
        val play = advance ?: return
        trigger = if (!counting) StartTrigger.PLAY
            else if (android.os.SystemClock.uptimeMillis() >= due) StartTrigger.COUNTDOWN_ENDED else StartTrigger.WAIT_SKIPPED
        clear()
        play()
        trigger = StartTrigger.PLAY
    }

    private fun stopTimer() {
        tick?.let { main.removeCallbacks(it) }
        tick = null
    }

    fun clear() {
        stopTimer()
        panel?.let { root.removeView(it) }
        panel = null
        gap = false
        advance = null
        cancel = null
    }
}
