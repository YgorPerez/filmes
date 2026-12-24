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
 * What the player shows until the first frame (#1941), as the site's loading screen (#3182): the title's
 * wide image, dimmed, the title, a thin bar, one short line and Acertar o corte, idle until a press. A
 * failure keeps only its message and actions.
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
        max = 100
        progressTintList = ColorStateList.valueOf(token(R.color.finder_brand_ink))
        progressBackgroundTintList = ColorStateList.valueOf(token(R.color.finder_lifted))
    }
    /** The step or the note in its place, or the failure. */
    private val step = SteadyText(context).apply {
        typeface = cinemaFont("archivo-strong")
        textToken(if (tv) R.dimen.finder_text_title_m else R.dimen.finder_text_body_l)
        setTextColor(token(R.color.finder_fg))
        fontFeatureSettings = "tnum"
    }
    /** The failure code and HTTP status (#2147). */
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
    private var image: String? = null

    init {
        setBackgroundColor(token(R.color.finder_canvas))
        isClickable = false
        addView(backdrop, LayoutParams(-1, -1))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(20), 0, dp(20), 0)
            addView(title, LinearLayout.LayoutParams(-2, -2))
            addView(bar, LinearLayout.LayoutParams(minOf(dp(384), resources.displayMetrics.widthPixels - dp(40)), dp(4))
                .apply { topMargin = dp(16) })
            addView(step, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(12) })
            addView(details, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(6) })
            addView(game, LinearLayout.LayoutParams(-1, -2))
            addView(action, (action.layoutParams as LinearLayout.LayoutParams).apply { marginStart = 0; topMargin = dp(18) })
            addView(alternative, (alternative.layoutParams as LinearLayout.LayoutParams).apply { marginStart = 0; topMargin = dp(10) })
        }, LayoutParams(minOf(dp(640), resources.displayMetrics.widthPixels), -2, Gravity.CENTER))
    }

    /** The remote stands on what takes its OK: the game while it plays, so no choice looks focused, else the main button. */
    fun holdFocus() {
        if (game.visibility != VISIBLE || !game.requestFocus()) action.requestFocus()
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
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                val held = game.hasFocus()
                game.end(INVISIBLE)
                // The choice takes OK back, and shows it: this arrow only did that.
                if (held && action.requestFocus()) return true
            }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                // A control that holds the focus, such as Cancelar, keeps its OK.
                if (rootView.findFocus()?.let { it !== game && it.isClickable } == true) return false
                heldKey = code
                game.press()
                return true
            }
        }
        return false
    }

    private var touching = false

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touching = game.visibility == VISIBLE && event.y in dp(60).toFloat()..(height - dp(24)).toFloat()
                if (touching) game.press()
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
                backdrop.animate().alpha(.3f).setDuration(400).start()
            }
        }
    }

    private val timings = context.getSharedPreferences("playback-timings", Context.MODE_PRIVATE)
    private var phase = -1
    private var since = 0L

    var sourceType = "direct"
    private fun key(index: Int) = if (index == 0) "step0" else "$sourceType.step$index"
    /** What each step took here, or what it takes on the site before the first measure. */
    private fun duration(index: Int) = timings.getLong(key(index), USUAL_MS[index])

    private fun advance(next: Int) {
        if (phase == next) return
        val now = android.os.SystemClock.elapsedRealtime()
        val elapsed = now - since
        if (phase >= 0 && elapsed in 50L..120000L && next == phase + 1) {
            timings.edit().putLong(key(phase), (duration(phase) * 7 + elapsed * 3) / 10).apply()
        }
        since = now
        phase = next
    }

    /** Moves the bar as the site's does (`estimateProgress`), but never back. */
    fun estimate() {
        if (phase < 0 || !loading) return
        val elapsed = android.os.SystemClock.elapsedRealtime() - since
        val done = (0 until phase).sumOf(::duration) + elapsed
        val left = maxOf(duration(phase) - elapsed, duration(phase) / 4) + (phase + 1..2).sumOf(::duration)
        bar.progress = maxOf(bar.progress, (100 * done / maxOf(1, done + left)).toInt().coerceAtMost(99))
    }

    fun search(note: String? = null) = progress(0, "Procurando fonte", note)
    fun connect(note: String? = null) = progress(1, "Conectando", note)
    fun buffer(note: String? = null) = progress(2, "Preparando vídeo", note)

    private fun settle() = listOf(step, details, game).forEach(SteadyText::settle)

    /** One short line: the [note], when there is one, takes the place of the step. */
    private fun progress(index: Int, text: String, note: String?) {
        visibility = VISIBLE
        bar.visibility = VISIBLE
        details.visibility = GONE
        if (phase < 0) {
            settle()
            // The languages' line wraps on a narrow phone, and must not push the game.
            step.minLines = if (resources.configuration.screenWidthDp < 600) 2 else 1
            bar.progress = 0
            game.begin()
        }
        advance(index)
        estimate()
        note(note ?: text)
        action.visibility = GONE
        alternative.visibility = GONE
    }

    /** Rewrites the line; the choices, and the remote's focus on them, stay. */
    fun note(text: String) {
        if (loading && step.text.toString() != text) step.text = text
    }

    /** Two choices under the message: [first] on the main button, [second] beside it. */
    fun offer(first: String, second: String) {
        // On the TV these choices take the remote's OK; under a finger the game goes on, as on the site.
        if (tv || !loading) game.end()
        action.text = first
        action.visibility = VISIBLE
        alternative.text = second
        alternative.visibility = VISIBLE
    }

    /** A message without a bar: a failure, with its [detail] line, or the TV waiting for a title. */
    fun message(text: String, detail: String? = null) {
        visibility = VISIBLE
        game.end()
        phase = -1
        settle()
        step.minLines = 1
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
        game.end()
        phase = -1
        visibility = GONE
        if (was) onHidden()
    }

    private companion object {
        val loader = Executors.newSingleThreadExecutor()
        val USUAL_MS = listOf(1260L, 1000L, 2500L)
    }
}
