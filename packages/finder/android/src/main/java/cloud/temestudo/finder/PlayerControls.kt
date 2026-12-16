package cloud.temestudo.finder

import android.content.Context
import android.content.res.ColorStateList
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import java.util.Locale

/**
 * Our own player controls (#1941), the same on phone and TV, over the title's Media3 view
 * (which shows no controls of its own). A pause screen with the title, the episode and the
 * synopsis over a dimmed frame; a bottom bar with the transport, the seek bar and the buttons
 * that open the one [panel]. Touch toggles them; on TV any D-pad key shows them.
 */
internal class PlayerControls(context: Context, private val television: Boolean) : FrameLayout(context) {
    var onSeek: (Int) -> Unit = {}
    var onBack: () -> Unit = {}
    /** Called when the controls hide or show, so the phone can hide the system bars again. */
    var onShown: (Boolean) -> Unit = {}

    private val dim = View(context).apply {
        setBackgroundColor(token(R.color.finder_canvas).seenThrough(.62f))
        visibility = GONE
    }
    private val chrome = FrameLayout(context)
    private val top = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        background = shade(false)
    }
    private val heading = TextView(context).apply {
        typeface = cinemaFont("archivo-condensed-latin-800")
        textToken(R.dimen.finder_text_title_m)
        setTextColor(token(R.color.finder_fg))
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
    }

    /** The pause screen: what is on, over the dimmed frame. */
    private val pauseInfo = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        visibility = GONE
    }
    private val pauseOverline = text(R.dimen.finder_text_overline, R.color.finder_fg2, "archivo-latin-650").apply {
        text = "Você está assistindo"
        isAllCaps = true
        letterSpacing = .08f
    }
    private val pauseTitle = text(R.dimen.finder_text_display_wide, R.color.finder_fg, "archivo-condensed-latin-800").apply {
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }
    private val pauseEpisode = text(R.dimen.finder_text_title_m, R.color.finder_brand_ink, "archivo-latin-650")
    private val pauseFacts = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-latin-500")
    private val pauseSynopsis = text(R.dimen.finder_text_body_l, R.color.finder_fg, "archivo-latin-500").apply {
        maxLines = 4
        ellipsize = TextUtils.TruncateAt.END
    }

    private val bottom = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = shade(true)
    }
    private val clock = text(R.dimen.finder_text_body_l, R.color.finder_fg, "archivo-latin-500").apply {
        fontFeatureSettings = "tnum"
        setPadding(dp(12), 0, 0, 0)
    }
    private val bar = SeekBar(context)
    private val transport = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
    /** The buttons on the right of the bar: panel, source, next episode, floating window. */
    val actions = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL or Gravity.END }
    lateinit var toggle: Button
        private set
    val panel = PlayerPanel(context) {
        show()
        opener?.takeIf { it.isShown }?.requestFocus() ?: focusToggle()
        opener = null
    }
    /** The control that opened the panel, which takes the focus back when it closes. */
    private var opener: View? = null
    private var playing = false
    private var prepared = false
    var floating = false
        private set

    init {
        isClickable = true
        isFocusable = false
        setOnClickListener { if (chrome.visibility == VISIBLE && !paused) hide() else show() }
        addView(dim, LayoutParams(-1, -1))
        addView(chrome, LayoutParams(-1, -1))
        val inset = if (television) dp(48) else dp(20)
        top.setPadding(inset, dp(14), inset, dp(40))
        if (!television) top.addView(Button(context).apply {
            cinemaStyle()
            text = "Voltar"
            contentDescription = "Voltar"
            setOnClickListener { onBack() }
            (layoutParams as LinearLayout.LayoutParams).apply { marginStart = 0; marginEnd = dp(14) }
        })
        top.addView(heading, LinearLayout.LayoutParams(0, -2, 1f))
        chrome.addView(top, LayoutParams(-1, -2, Gravity.TOP))

        pauseInfo.setPadding(inset, 0, inset, 0)
        pauseInfo.addView(pauseOverline)
        pauseInfo.addView(pauseTitle, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
        pauseInfo.addView(pauseEpisode, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4) })
        pauseInfo.addView(pauseFacts, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
        pauseInfo.addView(pauseSynopsis, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) })
        chrome.addView(pauseInfo, LayoutParams(minOf(dp(640), (resources.displayMetrics.widthPixels * .62f).toInt()), -2,
            Gravity.START or Gravity.CENTER_VERTICAL))

        bottom.setPadding(inset, dp(56), inset, if (television) dp(28) else dp(16))
        bar.apply {
            contentDescription = "Posição de reprodução"
            setPadding(dp(6), 0, dp(6), 0)
            val accent = token(R.color.finder_brand_ink)
            val fg = token(R.color.finder_fg)
            progressTintList = ColorStateList.valueOf(accent)
            progressBackgroundTintList = ColorStateList.valueOf(fg.seenThrough(.44f))
            thumb = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(fg)
                setSize(dp(14), dp(14))
            }
            setOnFocusChangeListener { _, focused ->
                progressTintList = ColorStateList.valueOf(if (focused) fg else accent)
                thumbTintList = ColorStateList.valueOf(if (focused) accent else fg)
                if (focused) show()
            }
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onStartTrackingTouch(bar: SeekBar) = show()
                override fun onStopTrackingTouch(bar: SeekBar) = Unit
                override fun onProgressChanged(bar: SeekBar, value: Int, user: Boolean) {
                    if (user) {
                        onSeek(value)
                        show()
                    }
                }
            })
        }
        bottom.addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(bar, LinearLayout.LayoutParams(0, dp(48), 1f))
            addView(clock)
        })
        val row = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        row.addView(transport)
        row.addView(HorizontalScrollView(context).apply {
            isHorizontalScrollBarEnabled = false
            isFillViewport = true
            addView(actions, LayoutParams(-1, -2))
        }, LinearLayout.LayoutParams(0, -2, 1f))
        bottom.addView(row)
        chrome.addView(bottom, LayoutParams(-1, -2, Gravity.BOTTOM))
        addView(panel, LayoutParams(minOf(dp(420), (resources.displayMetrics.widthPixels * .92f).toInt()), -1, Gravity.END))
        reset()
    }

    private fun text(size: Int, color: Int, font: String) = TextView(context).apply {
        typeface = cinemaFont(font)
        textToken(size)
        setTextColor(token(color))
    }

    /** −10 s, the play toggle, +10 s. */
    fun attachTransport(back: Button, toggle: Button, forward: Button) {
        this.toggle = toggle
        back.skipButton(false)
        forward.skipButton(true)
        toggle.cinemaStyle(true)
        toggle.tag = "toggle"
        toggle.text = ""
        toggle.layoutParams = LinearLayout.LayoutParams(dp(56), dp(56)).apply { marginStart = dp(10); marginEnd = dp(10) }
        toggle.setPadding(0, 0, 0, 0)
        (back.layoutParams as LinearLayout.LayoutParams).marginStart = 0
        transport.addView(back)
        transport.addView(toggle)
        transport.addView(forward)
        displayAction(false)
    }

    /** A button on the bar's right side. */
    fun action(label: String, click: () -> Unit) = Button(context).apply {
        cinemaStyle()
        text = label
        setOnClickListener { click() }
        actions.addView(this)
    }

    /** The title, the episode line and the synopsis of what is on. */
    fun describe(title: String, episode: String?, facts: String?, synopsis: String?) {
        heading.text = listOfNotNull(title.takeIf { it.isNotBlank() }, episode).joinToString(" · ")
        pauseTitle.text = title
        fun TextView.put(value: String?) {
            text = value.orEmpty()
            visibility = if (value.isNullOrBlank()) GONE else VISIBLE
        }
        pauseEpisode.put(episode)
        pauseFacts.put(facts)
        pauseSynopsis.put(synopsis)
    }

    private fun displayAction(playing: Boolean) {
        val label = if (playing) "Pausar" else "Reproduzir"
        if (toggle.contentDescription == label) return
        toggle.contentDescription = label
        val icon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        toggle.setCompoundDrawablesWithIntrinsicBounds(icon, 0, 0, 0)
        toggle.compoundDrawableTintList = toggle.textColors
        val inset = (dp(56) - toggle.compoundDrawables[0].intrinsicWidth) / 2
        toggle.setPadding(inset, 0, 0, 0)
    }

    fun reset() {
        clock.text = ""
        bar.isEnabled = false
        bar.progress = 0
        prepared = false
        if (::toggle.isInitialized) update(0, 0, false, false)
        else pauseScreen()
    }

    /** The state of the title on screen; [active] is false while idle or replacing. */
    fun update(position: Int, duration: Int, playing: Boolean, active: Boolean) {
        val at = position.coerceAtLeast(0)
        val was = this.playing
        this.playing = playing && active
        prepared = active
        displayAction(this.playing)
        bar.isEnabled = duration > 0 && active
        if (bar.max != duration) {
            bar.max = duration
            bar.keyProgressIncrement = 10000
        }
        if (!bar.isPressed) bar.progress = at
        clock.text = if (duration > 0) time(at) + "   /   " + time(duration) else time(at)
        pauseScreen()
        if (this.playing && !was) scheduleHide() else if (!this.playing) removeCallbacks(hideLater)
    }

    private val paused get() = prepared && !playing

    private fun pauseScreen() {
        val on = paused && !floating && chrome.visibility == VISIBLE
        dim.visibility = if (on) VISIBLE else GONE
        pauseInfo.visibility = if (on && pauseTitle.text.isNotBlank()) VISIBLE else GONE
    }

    val shown get() = chrome.visibility == VISIBLE

    private val hideLater = Runnable { if (playing && !panel.isOpen) hide() }

    private fun scheduleHide() {
        removeCallbacks(hideLater)
        postDelayed(hideLater, 4000)
    }

    /** A touch on the bar or a button keeps the controls up for another while. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (shown && playing) scheduleHide()
        return super.dispatchTouchEvent(event)
    }

    fun show() {
        if (floating) return
        val was = chrome.visibility == VISIBLE
        chrome.visibility = VISIBLE
        pauseScreen()
        if (playing) scheduleHide()
        if (!was) onShown(true)
    }

    fun hide() {
        if (panel.isOpen) return
        chrome.visibility = INVISIBLE
        pauseScreen()
        removeCallbacks(hideLater)
        onShown(false)
    }

    fun focusToggle() {
        if (::toggle.isInitialized) toggle.requestFocus()
    }

    /** Opens the panel on [section]. */
    fun openPanel(content: () -> List<PanelSection>, section: String? = null) {
        show()
        removeCallbacks(hideLater)
        if (!panel.isOpen) opener = findFocus()
        panel.open(content, section)
    }

    /** Back: closes the panel, then hides the controls on TV. False lets Back leave the player. */
    fun back(): Boolean {
        if (panel.isOpen) {
            panel.close()
            return true
        }
        if (television && shown && playing) {
            hide()
            return true
        }
        return false
    }

    /** Picture-in-picture shows only the frame. */
    fun pictureMode(active: Boolean) {
        floating = active
        if (active) {
            panel.close()
            chrome.visibility = INVISIBLE
            pauseScreen()
        } else show()
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(hideLater)
        super.onDetachedFromWindow()
    }

    private fun time(ms: Int): String {
        val s = ms / 1000
        return if (s < 3600) String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
        else String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
    }
}
