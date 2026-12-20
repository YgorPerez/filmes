package cloud.temestudo.finder

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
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
 * What the player shows until the first frame (#1941): the title's backdrop, dimmed, the title, a
 * bar in the brand and one line with the real step ("Procurando fonte", "Conectando",
 * "Carregando 42%"). A failure keeps the screen with its message, no bar, and [action].
 */
internal class PlayerLoading(context: Context, client: OkHttpClient) : FrameLayout(context) {
    // Image hosts redirect; the app's client does not follow on its own.
    private val http by lazy { client.newBuilder().followRedirects(true).build() }
    private val backdrop = ImageView(context).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        alpha = 0f
    }
    private val title = TextView(context).apply {
        typeface = cinemaFont("archivo-title")
        textToken(R.dimen.finder_text_title_l)
        setTextColor(token(R.color.finder_fg))
        gravity = Gravity.CENTER
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }
    private val bar = ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
        isIndeterminate = false
        max = 100
        progressTintList = ColorStateList.valueOf(token(R.color.finder_brand))
    }
    /** The step, or the failure. */
    val step = TextView(context).apply {
        typeface = cinemaFont("archivo-regular")
        textToken(R.dimen.finder_text_body_l)
        setTextColor(token(R.color.finder_fg2))
        gravity = Gravity.CENTER
        fontFeatureSettings = "tnum"
    }
    /** Under a failure, its code and HTTP status (#2147). */
    private val details = TextView(context).apply {
        typeface = cinemaFont("archivo-regular")
        textToken(R.dimen.finder_text_caption)
        setTextColor(token(R.color.finder_fg2))
        gravity = Gravity.CENTER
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
        addView(View(context).apply {
            background = android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(token(R.color.finder_canvas).seenThrough(.55f), token(R.color.finder_canvas).seenThrough(.9f)))
        }, LayoutParams(-1, -1))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(32), 0, dp(32), 0)
            addView(title, LinearLayout.LayoutParams(-2, -2))
            addView(bar, LinearLayout.LayoutParams(-1, dp(12)).apply { topMargin = dp(20) })
            addView(step, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(14) })
            addView(details, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(6) })
            addView(action, (action.layoutParams as LinearLayout.LayoutParams).apply { marginStart = 0; topMargin = dp(18) })
            addView(alternative, (alternative.layoutParams as LinearLayout.LayoutParams).apply { marginStart = 0; topMargin = dp(10) })
        }, LayoutParams(minOf(dp(640), resources.displayMetrics.widthPixels), -2, Gravity.CENTER))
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
    private val defaults = longArrayOf(1260, 1000, 2500)
    private var phase = -1
    private var since = 0L
    private var label = ""

    var sourceType = "direct"
    private fun key(index: Int) = if (index == 0) "step0" else "$sourceType.step$index"
    private fun duration(index: Int) = timings.getLong(key(index), defaults[index])

    private fun advance(next: Int) {
        if (phase == next) return
        val now = android.os.SystemClock.elapsedRealtime()
        val elapsed = now - since
        if (phase >= 0 && elapsed in 50L..120000L && next > phase)
            timings.edit().putLong(key(phase), (duration(phase) * 7 + elapsed * 3) / 10).apply()
        since = now
        phase = next
    }

    fun estimate() {
        if (phase !in defaults.indices || !loading) return
        val elapsed = android.os.SystemClock.elapsedRealtime() - since
        val expected = duration(phase)
        val done = (0 until phase).sumOf(::duration) + elapsed
        val left = maxOf(expected - elapsed, expected / 4, elapsed / 5) +
            (phase + 1 until defaults.size).sumOf(::duration)
        val percent = (100 * done / (done + left)).coerceAtMost(99)
        bar.progress = percent.toInt()
        val seconds = (left + 999) / 1000
        val next = "$label\nEtapa ${phase + 1} de 3 · ≈$percent% · faltam ≈$seconds s"
        if (step.text.toString() != next) step.text = next
    }

    /** A step on the way to the first frame. */
    fun progress(text: String) {
        visibility = VISIBLE
        bar.visibility = VISIBLE
        label = text.replace(Regex("Carregando [0-9]+%"), "Preparando vídeo")
        advance(when {
            text.contains("Procurando fonte") -> 0
            text.contains("Carregando") -> 2
            else -> 1
        })
        estimate()
        step.setTextColor(token(R.color.finder_fg2))
        details.visibility = GONE
        action.visibility = GONE
        alternative.visibility = GONE
    }

    /** Two choices under the message: [first] on the main button, [second] beside it. */
    fun offer(first: String, second: String) {
        action.text = first
        action.visibility = VISIBLE
        alternative.text = second
        alternative.visibility = VISIBLE
    }

    /** A message without a bar: a failure, with its [detail] line, or the TV waiting for a title. */
    fun message(text: String, detail: String? = null) {
        visibility = VISIBLE
        phase = -1
        bar.visibility = GONE
        step.text = text
        step.setTextColor(token(R.color.finder_fg))
        details.text = detail.orEmpty()
        details.visibility = if (detail == null) GONE else VISIBLE
    }

    val loading get() = visibility == VISIBLE && bar.visibility == VISIBLE

    fun done() {
        advance(defaults.size)
        phase = -1
        visibility = GONE
    }

    private companion object {
        val loader = Executors.newSingleThreadExecutor()
    }
}
