package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.Executors

/**
 * What the player shows until the first frame (#1941): the title's backdrop, dimmed, the title, the
 * current step, measured buffer and estimated time. A failure keeps only its message and actions.
 */
internal class PlayerLoading(context: Context, client: OkHttpClient) : FrameLayout(context) {
    // Image hosts redirect; the app's client does not follow on its own.
    private val http by lazy { client.newBuilder().followRedirects(true).build() }
    private val backdrop = ImageView(context).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        alpha = 0f
    }
    private val tv = context.isTelevision()
    private val game = CutGame(context, tv)
    private val title = TextView(context).apply {
        typeface = cinemaFont("archivo-title")
        textToken(if (tv) R.dimen.finder_text_display else R.dimen.finder_text_title_l)
        setTextColor(token(R.color.finder_fg))
        gravity = Gravity.CENTER
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }
    private val bar = ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
        isIndeterminate = false
        max = 100
        progressTintList = ColorStateList.valueOf(token(R.color.finder_brand_ink))
        indeterminateTintList = progressTintList
        progressBackgroundTintList = ColorStateList.valueOf(token(R.color.finder_lifted))
    }
    private val remaining = SteadyText(context).apply {
        typeface = cinemaFont("archivo-regular")
        textToken(if (tv) R.dimen.finder_text_title_m else R.dimen.finder_text_body_l)
        setTextColor(token(R.color.finder_fg))
        fontFeatureSettings = "tnum"
    }
    /** The step, or the failure. */
    private val step = SteadyText(context).apply {
        typeface = cinemaFont("archivo-strong")
        textToken(if (tv) R.dimen.finder_text_title_m else R.dimen.finder_text_body_l)
        setTextColor(token(R.color.finder_fg))
        fontFeatureSettings = "tnum"
    }
    /** Source switch notice, or the failure code and HTTP status (#2147). */
    private val details = SteadyText(context).apply {
        typeface = cinemaFont("archivo-regular")
        textToken(if (tv) R.dimen.finder_text_body_l else R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg))
        visibility = GONE
    }
    /** "Trocar fonte" or "Tentar novamente" after a failure. */
    val action = Button(context).apply {
        cinemaStyle(true)
        visibility = GONE
    }
    /** The second choice, when a failure offers two ("Começar do início", #2092). */
    val alternative = Button(context).apply {
        cinemaStyle(false)
        visibility = GONE
    }
    /** The two choices: one above the other, or side by side on a phone lying down, which is short. */
    private val buttons = LinearLayout(context).apply {
        gravity = Gravity.CENTER_HORIZONTAL
        addView(action)
        addView(alternative)
    }
    private var image: String? = null

    init {
        setBackgroundColor(token(R.color.finder_canvas))
        isClickable = false
        addView(backdrop, LayoutParams(-1, -1))
        addView(View(context).apply {
            background = android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(token(R.color.finder_canvas).seenThrough(.72f), token(R.color.finder_canvas).seenThrough(.9f)))
        }, LayoutParams(-1, -1))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(20), 0, dp(20), 0)
            addView(title, LinearLayout.LayoutParams(-2, -2))
            addView(step, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(16) })
            addView(bar, LinearLayout.LayoutParams(-1, dp(12)).apply { topMargin = dp(10) })
            addView(remaining, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(8) })
            addView(details, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(6) })
            addView(game, LinearLayout.LayoutParams(-1, -2))
            addView(buttons, LinearLayout.LayoutParams(-2, -2))
        }, LayoutParams(minOf(dp(640), resources.displayMetrics.widthPixels), -2, Gravity.CENTER))
        arrange(LinearLayout.VERTICAL)
    }

    private fun arrange(direction: Int) {
        buttons.orientation = direction
        val row = direction == LinearLayout.HORIZONTAL
        // Set again, so Android reads the new margins.
        action.layoutParams = (action.layoutParams as LinearLayout.LayoutParams).apply {
            marginStart = 0
            topMargin = dp(if (row) 8 else 18)
        }
        alternative.layoutParams = (alternative.layoutParams as LinearLayout.LayoutParams).apply {
            marginStart = if (row) dp(10) else 0
            topMargin = dp(if (row) 8 else 10)
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val short = !tv && MeasureSpec.getSize(heightMeasureSpec) < dp(480)
        val direction = if (short) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
        if (buttons.orientation != direction) arrange(direction)
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    /**
     * The words of the button an arrow chose, while the game goes on (#3238). Every step hides the buttons
     * and shows them again, maybe in another place, so the words find it, and OK never acts on another one.
     */
    private var chosen: CharSequence? = null

    private fun choose(button: Button): Boolean {
        if (button.visibility != VISIBLE || !button.requestFocus()) return false
        chosen = button.text
        return true
    }

    /** The remote stands on what takes its OK: the button an arrow chose, else the game, else the main button. */
    fun holdFocus() {
        val button = listOf(action, alternative).firstOrNull { it.visibility == VISIBLE && it.text == chosen }
        if (button != null && button.requestFocus()) return
        chosen = null
        if (game.visibility == VISIBLE && game.requestFocus()) return
        if (!alternative.hasFocus()) action.requestFocus()
    }

    private var heldKey: Int? = null

    /** Keep the whole press, even if the first frame arrives before the remote releases OK. */
    fun startupKey(event: KeyEvent, controlsActive: Boolean = false): Boolean {
        val code = event.keyCode
        if (event.action == KeyEvent.ACTION_UP && heldKey == code) {
            heldKey = null
            return true
        }
        if (event.action != KeyEvent.ACTION_DOWN) return false
        if (event.repeatCount > 0) return heldKey == code
        if (game.visibility != VISIBLE || controlsActive) return false
        if (game.hasFocus()) chosen = null
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> return move(code)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                // The button an arrow chose takes OK, and so do the player's controls below it.
                if (chosen != null) return false
                heldKey = code
                game.attempt()
                return true
            }
        }
        return false
    }

    /** Any arrow leaves the game for the first button. From the buttons, down goes on and the others come back. */
    private fun move(code: Int): Boolean {
        val down = code == KeyEvent.KEYCODE_DPAD_DOWN
        return when {
            chosen == null -> choose(action) || choose(alternative)
            action.hasFocus() -> if (down) choose(alternative) else play()
            alternative.hasFocus() -> when {
                down -> false
                code == KeyEvent.KEYCODE_DPAD_UP && choose(action) -> true
                else -> play()
            }
            else -> false
        }
    }

    /** OK is the game's again. */
    private fun play(): Boolean {
        chosen = null
        game.requestFocus()
        return true
    }

    private var touching = false

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touching = game.visibility == VISIBLE && event.y in dp(60).toFloat()..(height - dp(24)).toFloat()
                if (touching) game.attempt()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> return touching.also { touching = false }
        }
        return touching
    }

    /** The title and its backdrop, read once per address. */
    fun describe(name: String?, backdropUrl: String?) {
        title.text = name.orEmpty()
        title.visibility = if (name.isNullOrBlank()) GONE else VISIBLE
        if (backdropUrl == image) return
        image = backdropUrl
        backdrop.setImageDrawable(null)
        backdrop.alpha = 0f
        val url = backdropUrl ?: return
        val main = Handler(Looper.getMainLooper())
        loader.execute {
            val bitmap = runCatching {
                http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                    if (!response.isSuccessful) null else response.body?.byteStream()?.use(BitmapFactory::decodeStream)
                }
            }.getOrNull() ?: return@execute
            main.post {
                if (image != url) return@post
                backdrop.setImageBitmap(bitmap)
                backdrop.animate().alpha(1f).setDuration(400).start()
            }
        }
    }

    private val timings = context.getSharedPreferences("playback-timings", Context.MODE_PRIVATE)
    private var firstPhase = 0
    private var phase = -1
    private var since = 0L
    private var buffered: Int? = null

    var sourceType = "direct"
    private fun key(index: Int) = if (index == 0) "step0" else "$sourceType.step$index"
    private fun duration(index: Int) = timings.getLong(key(index), 0L)

    private fun advance(next: Int) {
        if (phase == next) return
        val now = android.os.SystemClock.elapsedRealtime()
        val elapsed = now - since
        if (phase >= 0 && elapsed in 50L..120000L && next == phase + 1) {
            val previous = duration(phase)
            val average = if (previous == 0L) elapsed else (previous * 7 + elapsed * 3) / 10
            timings.edit().putLong(key(phase), average).apply()
        }
        since = now
        phase = next
    }

    fun estimate() {
        if (phase < 0 || !loading) return
        val elapsed = android.os.SystemClock.elapsedRealtime() - since
        val left = if (duration(phase) > elapsed && (phase..2).all { duration(it) > 0 })
            (phase..2).sumOf(::duration) - elapsed else null
        val time = if (left == null) "Calculando tempo restante" else "Tempo restante ≈ ${(left + 999) / 1000} s"
        val next = buffered?.let { "$it% · $time" } ?: time
        if (remaining.text.toString() != next) remaining.text = next
    }

    fun search(note: String? = null) = progress(0, "Procurando fonte", note)
    fun connect(note: String? = null) = progress(1, "Conectando", note)
    fun buffer(percent: Int, note: String? = null) = progress(2, "Preparando vídeo", note, percent)

    private fun settle() = listOf(step, remaining, details, game).forEach(SteadyText::settle)

    private fun progress(index: Int, text: String, note: String? = null, percent: Int? = null) {
        visibility = VISIBLE
        bar.visibility = VISIBLE
        remaining.visibility = VISIBLE
        if (phase < 0) {
            settle()
            game.begin()
        }
        buffered = percent
        bar.isIndeterminate = percent == null
        if (percent != null) bar.progress = percent
        if (phase < 0 || index < firstPhase) firstPhase = index
        advance(index)
        val next = "Etapa ${phase - firstPhase + 1} de ${3 - firstPhase} · $text"
        if (step.text.toString() != next) step.text = next
        estimate()
        if (details.text.toString() != note.orEmpty()) details.text = note.orEmpty()
        // Its row stays reserved, so a note coming or going does not push the game.
        details.visibility = if (note == null) INVISIBLE else VISIBLE
        action.visibility = GONE
        alternative.visibility = GONE
    }

    /** Rewrites the line under the step; the choices, and the remote's focus on them, stay. */
    fun note(text: String) {
        if (!loading) return
        if (details.text.toString() != text) details.text = text
        details.visibility = VISIBLE
    }

    /** Two choices, [first] on the main button. The game goes on with them (#3238): only [message], a failure, ends it. */
    fun offer(first: String, second: String) {
        action.text = first
        action.visibility = VISIBLE
        alternative.text = second
        alternative.visibility = VISIBLE
    }

    /** A message without a bar: a failure, with its [detail] line, or the TV waiting for a title. */
    fun message(text: String, detail: String? = null) {
        visibility = VISIBLE
        game.visibility = GONE
        chosen = null
        phase = -1
        settle()
        remaining.visibility = GONE
        bar.visibility = GONE
        step.text = text
        details.text = detail.orEmpty()
        details.visibility = if (detail == null) GONE else VISIBLE
    }

    val loading get() = visibility == VISIBLE && bar.visibility == VISIBLE
    /** A message is on the screen, and not a step. */
    val failed get() = visibility == VISIBLE && bar.visibility != VISIBLE

    fun done() {
        advance(3)
        cancel()
    }

    /** Runs once the screen goes, when Android has already moved the focus of its buttons. */
    var onHidden: () -> Unit = {}

    fun cancel() {
        val was = visibility == VISIBLE
        game.visibility = GONE
        chosen = null
        phase = -1
        visibility = GONE
        if (was) onHidden()
    }

    private companion object {
        val loader = Executors.newSingleThreadExecutor()
    }
}
