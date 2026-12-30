package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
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
import android.widget.ScrollView
import android.widget.TextView
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * What the player shows until the first frame (#1941), as the site's loading screen (#3182): the title's
 * wide image, dimmed, the title, typed or as the film draws it (#3959), a thin bar, one short line and Acertar o corte, idle until a press. A
 * failure keeps only its message and actions.
 */
internal class PlayerLoading(context: Context, client: OkHttpClient, private val loader: Executor = pictures) :
    FrameLayout(context) {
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
    /** In the typed title's place, and to a screen reader the same words: never "image". */
    private val logo = object : ImageView(context) {
        override fun getAccessibilityClassName(): CharSequence = TextView::class.java.name
    }.apply { visibility = GONE }
    private val heading = FrameLayout(context).apply {
        addView(title, LayoutParams(-2, -2, Gravity.CENTER))
        addView(logo, LayoutParams(dp(LOGO_WIDTH), dp(LOGO_HEIGHT), Gravity.CENTER))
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
    /** What else a failure says, in words: never its code (#3373). */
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
    val search = Button(context).apply {
        cinemaStyle(false)
        text = SEARCH_DETAILS
        visibility = GONE
    }
    /** The two choices: one above the other, or side by side on a phone lying down, which is short. */
    private val buttons = LinearLayout(context).apply {
        gravity = Gravity.CENTER_HORIZONTAL
        addView(action)
        addView(alternative)
    }
    private val answers = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    /** The languages a question offers (#3940), as many as the title has: they scroll before they push the message away. */
    private val question = object : ScrollView(context) {
        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val most = (this@PlayerLoading.resources.displayMetrics.heightPixels * QUESTION_SHARE).toInt()
            super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(most, MeasureSpec.AT_MOST))
        }
    }.apply {
        addView(answers, LayoutParams(-2, -2))
        // It would lie over the buttons; one cut at the edge says that there are more.
        isVerticalScrollBarEnabled = false
        visibility = GONE
    }
    private var image: String? = null
    private var logoUrl: String? = null

    init {
        setBackgroundColor(token(R.color.finder_canvas))
        isClickable = false
        addView(backdrop, LayoutParams(-1, -1))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(20), 0, dp(20), 0)
            addView(heading, LinearLayout.LayoutParams(-2, -2))
            addView(bar, LinearLayout.LayoutParams(minOf(dp(384), resources.displayMetrics.widthPixels - dp(40)), dp(4))
                .apply { topMargin = dp(16) })
            addView(step, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(12) })
            addView(details, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(6) })
            addView(game, LinearLayout.LayoutParams(-1, -2))
            addView(question, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(8) })
            addView(buttons, LinearLayout.LayoutParams(-2, -2))
            addView(search, LinearLayout.LayoutParams(-2, dp(48)).apply { topMargin = dp(8) })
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
        set(value) {
            if ((field == null) != (value == null)) game.holdOk(value == null)
            field = value
        }

    private fun choose(button: Button): Boolean {
        if (button.visibility != VISIBLE || !button.requestFocus()) return false
        chosen = button.text
        return true
    }

    /** The remote stands on what takes its OK: the button an arrow chose, else the game, else the main button. */
    fun holdFocus() {
        if (outside() != null) return
        val button = listOf(action, alternative).firstOrNull { it.visibility == VISIBLE && it.text == chosen }
        if (button != null && button.requestFocus()) return
        chosen = null
        if (game.visibility == VISIBLE && game.requestFocus()) return
        if (!alternative.hasFocus() && !search.hasFocus()) action.requestFocus()
    }

    /** The player's own buttons (#3466): the ⓘ, above the game, and Voz, Legenda and Opções, below its
     * buttons. Each takes the remote's focus, or says it cannot. */
    var above: () -> Boolean = { false }
    var below: () -> Boolean = { false }

    /** A panel over the screen holds the game still. */
    fun hold(on: Boolean) = game.hold(on)

    private fun holds(view: View?) = generateSequence(view?.parent) { it.parent }.any { it === this }

    /** The button outside this screen an arrow led to; none when the focus is anywhere else. */
    private fun outside() = if (chosen != OUTSIDE) null else rootView.findFocus()?.takeIf { it.isShown && !holds(it) }

    private fun leave(to: () -> Boolean): Boolean {
        if (!to()) return false
        chosen = OUTSIDE
        return true
    }

    /** From the player's own buttons, up and down come back; sideways stays among them. */
    private fun moveOutside(from: View, code: Int): Boolean {
        val at = IntArray(2)
        from.getLocationInWindow(at)
        val top = at[1] < height / 2
        return when (code) {
            KeyEvent.KEYCODE_DPAD_UP -> top || choose(alternative) || choose(action) || play()
            KeyEvent.KEYCODE_DPAD_DOWN -> !top || play()
            else -> holds(from.focusSearch(if (code == KeyEvent.KEYCODE_DPAD_LEFT) View.FOCUS_LEFT else View.FOCUS_RIGHT))
        }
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
                // The button an arrow chose keeps its OK, and so does a control that holds the focus.
                if (chosen != null || rootView.findFocus()?.let { it !== game && it.isClickable } == true) return false
                heldKey = code
                game.press()
                return true
            }
        }
        return false
    }

    /** Up leaves the game for the ⓘ, and any other arrow for the first button. From the buttons, down goes on and
     * the others come back. */
    private fun move(code: Int): Boolean {
        val down = code == KeyEvent.KEYCODE_DPAD_DOWN
        outside()?.let { return moveOutside(it, code) }
        return when {
            chosen == null -> (code == KeyEvent.KEYCODE_DPAD_UP && leave(above)) || choose(action) || choose(alternative) || leave(below)
            action.hasFocus() -> if (down) choose(alternative) || leave(below) else play()
            alternative.hasFocus() -> when {
                down -> leave(below)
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
                if (touching) game.press()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> return touching.also { touching = false }
        }
        return touching
    }

    /** The title, its backdrop and its logo, each read once per address. The typed title stands until the logo is
     * read, in the room the logo takes, so nothing below it moves. */
    fun describe(name: String?, backdropUrl: String?, logoUrl: String? = null) {
        title.text = name.orEmpty()
        heading.visibility = if (name.isNullOrBlank()) GONE else VISIBLE
        if (logo.visibility == VISIBLE) logo.contentDescription = title.text
        if (logoUrl != this.logoUrl) {
            this.logoUrl = logoUrl
            logo.visibility = GONE
            logo.contentDescription = null
            title.visibility = VISIBLE
            heading.minimumHeight = if (logoUrl == null) 0 else dp(LOGO_HEIGHT)
            if (logoUrl != null) load({ FilmLogo.read(http, logoUrl)?.bitmap }) { bitmap ->
                if (this.logoUrl != logoUrl) return@load
                logo.setImageBitmap(bitmap)
                logo.contentDescription = title.text
                logo.visibility = VISIBLE
                title.visibility = INVISIBLE
            }
        }
        if (backdropUrl == image) return
        image = backdropUrl
        backdrop.setImageDrawable(null)
        backdrop.alpha = 0f
        val url = backdropUrl ?: return
        load({
            http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                if (!response.isSuccessful) null else response.body?.byteStream()?.use(BitmapFactory::decodeStream)
            }
        }) { bitmap ->
            if (image != url) return@load
            backdrop.setImageBitmap(bitmap)
            backdrop.animate().alpha(.3f).setDuration(400).start()
        }
    }

    /** A picture that does not come changes nothing: the words are already on the screen. */
    private fun load(read: () -> Bitmap?, show: (Bitmap) -> Unit) {
        val main = Handler(Looper.getMainLooper())
        loader.execute {
            val bitmap = runCatching(read).getOrNull() ?: return@execute
            main.post { show(bitmap) }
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

    /** A search does not keep the screen on: only a preparation does, and who shows it says so (#4669). */
    fun search(note: String? = null) {
        keepScreenOn = false
        progress(0, "Procurando fonte", note)
    }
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
        dropQuestion()
    }

    /** Rewrites the line; the choices, and the remote's focus on them, stay. */
    fun note(text: String) {
        if (loading && step.text.toString() != text) step.text = text
    }

    /** Two choices, [first] on the main button. The game goes on with them (#3238): only [message], a failure, ends it. */
    fun offer(first: String, second: String) {
        action.text = first
        action.visibility = VISIBLE
        alternative.text = second
        alternative.visibility = VISIBLE
    }

    /** A message without a bar: a failure, with its [detail] line, or the TV waiting for a title. */
    fun message(text: String, detail: String? = null) = say(text, detail, asks = false)

    private fun say(text: String, detail: String?, asks: Boolean) {
        visibility = VISIBLE
        keepScreenOn = false
        val was = loading
        game.end()
        chosen = null
        phase = -1
        settle()
        dropQuestion()
        // TalkBack reads the question, and not only the button that takes the focus (#3936).
        if (asks) step.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
        step.minLines = 1
        bar.visibility = GONE
        step.text = text
        details.text = detail.orEmpty()
        details.visibility = if (detail == null) GONE else VISIBLE
        if (was) onStopped()
    }

    /** [text] asks her to choose one of [options], each with what it does, or [other], which the caller answers. */
    fun ask(text: String, options: List<Pair<String, () -> Unit>>, other: String?) {
        say(text, null, asks = true)
        action.visibility = GONE
        alternative.text = other.orEmpty()
        alternative.visibility = if (other == null) GONE else VISIBLE
        options.forEachIndexed { i, (label, choose) ->
            answers.addView(Button(context).apply {
                cinemaStyle(primary = i == 0)
                this.text = label
                setOnClickListener { choose() }
            }, LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(10) })
        }
        question.scrollTo(0, 0)
        question.visibility = VISIBLE
    }

    private fun dropQuestion() {
        search.visibility = GONE
        answers.removeAllViews()
        question.visibility = GONE
        step.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_NONE
    }

    /** It waits for her to choose a language. */
    val asking get() = visibility == VISIBLE && question.visibility == VISIBLE

    /** What it asks, for the phones too. */
    val asked get() = if (asking) step.text.toString() else null

    fun focusQuestion() = asking && answers.getChildAt(0).requestFocus()

    /** The remote's focus is on a button of the question: its OK is not the player's bar's. */
    val answering get() = asking && findFocus() != null

    /** The arrows go from one button of the question to another before they reach the player's bar. */
    fun moveAnswer(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN || !answering) return false
        val to = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
            KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
            else -> return false
        }
        val next = findFocus().focusSearch(to) ?: return false
        return holds(next) && next.requestFocus()
    }

    /** Nothing loads any more, and a message says why. */
    var onStopped: () -> Unit = {}

    /** The buttons on the screen while it loads, or the languages it asks about: the phones' remotes offer the same (#3999). */
    val offers get() = when {
        loading -> listOf(action, alternative).filter { it.visibility == VISIBLE }
        asking -> List(answers.childCount) { answers.getChildAt(it) as Button }
        else -> emptyList()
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
        chosen = null
        phase = -1
        dropQuestion()
        visibility = GONE
        keepScreenOn = false
        if (was) onHidden()
    }

    private companion object {
        /** In [chosen]: no button of this screen says nothing. */
        const val OUTSIDE = ""
        /** The backdrop and the logo, neither behind the other. */
        val pictures: Executor = Executors.newFixedThreadPool(2)
        const val LOGO_WIDTH = 320
        const val LOGO_HEIGHT = 96
        /** What the languages of a question take of the screen's height at most. */
        const val QUESTION_SHARE = .4
        val USUAL_MS = listOf(1260L, 1000L, 2500L)
    }
}
