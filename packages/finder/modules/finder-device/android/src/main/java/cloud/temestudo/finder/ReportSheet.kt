package cloud.temestudo.finder

import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.allViews
import cloud.temestudo.finder.device.R
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executor
import org.json.JSONObject

/** What goes: the whole [report] ([FailureReports.reportOf]) as it was when she asked, and the [title] it is about. */
internal class Problem(
    val report: JSONObject,
    val title: String?,
    val people: List<String>,
    /** A child, whom only the screen knows, on a Link da Sessão. */
    val child: Boolean = false,
    /** Whether the screen under the sheet is the one she means. */
    val picture: Boolean = true,
    /** Whose login says who she is, read off the main thread; throws when it cannot say now. */
    val bearer: () -> String?
)

/**
 * The sheet of "Relatar problema" (#2931) over the player and over the app's pages, on the phone and the TV: the site's
 * frontend/src/ui/report-problem.tsx, with its words and its rules. A window of its own, so a turned phone keeps her
 * text, and her taps and the remote's keys never reach the player. Enviar holds the focus: the TV sends with one OK.
 */
internal class ReportSheet(
    private val host: Activity,
    private val problem: Problem,
    private val worker: Executor,
    private val reports: FailureReports
) : Dialog(host, android.R.style.Theme_Translucent_NoTitleBar) {
    private val main = Handler(Looper.getMainLooper())
    private val tv = host.isTelevision()
    private var image: ByteArray? = null
    private var busy = false

    private val hers = column().apply { visibility = View.GONE }
    private val words = EditText(host).apply {
        id = View.generateViewId()
        hint = "Se quiser. Não escreva senha nem chave."
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        filters = arrayOf(InputFilter.LengthFilter(1000))
        minLines = if (tv) 1 else 2
        maxLines = 6
        gravity = Gravity.TOP
        typeface = cinemaFont("archivo-regular")
        textToken(R.dimen.finder_text_body_l)
        setTextColor(token(R.color.finder_fg))
        setHintTextColor(token(R.color.finder_fg2))
        setPadding(dp(14), dp(12), dp(14), dp(12))
        fun box(edge: Int) = GradientDrawable().apply {
            cornerRadius = dp(8).toFloat()
            setColor(token(R.color.finder_sunken))
            setStroke(dp(2), token(edge))
        }
        background = StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_focused), box(R.color.finder_brand_ink))
            addState(intArrayOf(), box(R.color.finder_line_strong))
        }
    }
    private val picture = ImageView(host).apply {
        contentDescription = "A imagem que vai junto"
        adjustViewBounds = true
        maxHeight = dp(180)
        visibility = View.GONE
    }
    private val attach = button("Juntar a tela") { if (image == null) take() else show(null, null) }
    private val kept = line("", R.color.finder_fg2, R.dimen.finder_text_caption)
    private val problems = line("", R.color.finder_error).apply {
        visibility = View.GONE
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE
    }
    private val send = button(ReportWords.SEND, true, ::go).apply { isEnabled = false }
    private val scroll = ScrollView(host).apply { isVerticalScrollBarEnabled = tv }

    init {
        val content = column().apply { setPadding(dp(20), dp(4), dp(20), dp(12)) }
        content.addView(line(ReportWords.LEAD))
        hers.addView(line("O que aconteceu?", R.color.finder_fg).apply { labelFor = words.id })
        hers.addView(words, spaced(6))
        hers.addView(picture, LinearLayout.LayoutParams(-2, -2).apply { topMargin = scroll.dp(12) })
        if (problem.picture && Build.VERSION.SDK_INT >= 26)
            hers.addView(attach, LinearLayout.LayoutParams(-2, content.dp(48)).apply { topMargin = content.dp(12) })
        content.addView(hers, spaced(16))
        content.addView(line(ReportWords.GOES, R.color.finder_fg, R.dimen.finder_text_title_s, "archivo-strong"), spaced(20))
        content.addView(facts(whatGoes(problem.report, problem.title)), spaced(8))
        more()?.let { more ->
            more.visibility = View.GONE
            content.addView(button(ReportWords.MORE) {
                more.visibility = if (more.visibility == View.GONE) View.VISIBLE else View.GONE
            }, LinearLayout.LayoutParams(-2, content.dp(48)).apply { topMargin = content.dp(12) })
            content.addView(more, spaced(12))
        }
        scroll.addView(content)
        frame(scroll, send, column().apply {
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(kept)
            addView(problems)
        })
    }

    override fun onStart() {
        super.onStart()
        send.requestFocus()
        answer({ runCatching { reports.words(problem.bearer(), problem.people) }.getOrDefault(false) }) { takes ->
            val writes = takes && !problem.child
            hers.visibility = if (writes) View.VISIBLE else View.GONE
            kept.text = if (writes) ReportWords.HERS else ReportWords.NAMELESS
            send.isEnabled = true
            if (tv) send.requestFocus()
        }
    }

    /** [work] off the main thread; [then] on it, unless she closed the sheet. */
    private fun <T> answer(work: () -> T, then: (T) -> Unit) = worker.execute {
        val result = work()
        main.post { if (isShowing) then(result) }
    }

    private fun go() {
        if (busy) return
        busy = true
        problems.visibility = View.GONE
        send.text = ReportWords.SENDING
        val writes = hers.visibility == View.VISIBLE
        val text = if (writes) words.text.trim().toString().ifEmpty { null } else null
        val image = image?.takeIf { writes }
        answer({ runCatching { reports.ask(problem.bearer(), problem.people, problem.report, text, image) }.getOrDefault(0) }) { status ->
            busy = false
            if (status == 204) return@answer sent()
            send.text = ReportWords.SEND
            problems.text = ReportWords.refused(status)
            problems.visibility = View.VISIBLE
        }
    }

    private fun sent() {
        val close = button("Fechar", true, ::dismiss)
        frame(line(ReportWords.SENT, R.color.finder_ok).apply {
            setPadding(dp(20), dp(8), dp(20), dp(16))
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }, close)
        close.requestFocus()
    }

    private fun take() {
        if (Build.VERSION.SDK_INT < 26) return
        host.picture { taken ->
            if (taken == null) return@picture show(null, null)
            answer({ jpegOf(taken) }) { show(taken, it) }
        }
    }

    private fun show(taken: Bitmap?, jpeg: ByteArray?) {
        image = jpeg
        picture.setImageBitmap(taken.takeIf { jpeg != null })
        picture.visibility = if (jpeg == null) View.GONE else View.VISIBLE
        attach.text = if (jpeg == null) "Juntar a tela" else "Tirar a imagem"
        // The picture pushes the button down: the remote's focus goes with it.
        attach.post { attach.requestRectangleOnScreen(android.graphics.Rect(0, -picture.height, attach.width, attach.height)) }
    }

    /** The sheet at the foot of the phone, in the middle of the TV, with [body] between its title and [action], and [foot] always seen above it. */
    private fun frame(body: View, action: Button, foot: View? = null) {
        val sheet = column().apply {
            isClickable = true
            background = GradientDrawable().apply {
                val round = dp(20).toFloat()
                val low = if (tv) round else 0f
                cornerRadii = floatArrayOf(round, round, round, round, low, low, low, low)
                setColor(token(R.color.finder_raised))
            }
            addView(LinearLayout(host).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(20), dp(12), dp(12), dp(4))
                addView(line(PlayerOptions.label("report"), R.color.finder_fg, R.dimen.finder_text_title_m, "archivo-strong").apply {
                    if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
                }, LinearLayout.LayoutParams(0, -2, 1f))
                // The remote has Back; a button there would take the focus from Enviar.
                if (!tv && action === send) addView(button("Fechar", press = ::cancel))
            })
            (body.parent as? ViewGroup)?.removeView(body)
            addView(body, LinearLayout.LayoutParams(-1, 0, 1f))
            foot?.let(::addView)
            addView(action, LinearLayout.LayoutParams(if (tv) -2 else -1, dp(52)).apply { setMargins(dp(20), dp(8), dp(20), dp(16)) })
        }
        setContentView(FrameLayout(host).apply {
            setBackgroundColor(token(R.color.finder_scrim))
            // A tap in the room behind closes it, unless it would lose what she wrote.
            setOnClickListener { if (words.text.isBlank() && image == null) cancel() }
            val width = minOf(dp(620), resources.displayMetrics.widthPixels)
            addView(sheet, FrameLayout.LayoutParams(width, -2, if (tv) Gravity.CENTER else Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
                .apply { topMargin = dp(16); if (tv) bottomMargin = dp(16) })
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val edge = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime())
                view.setPadding(edge.left, edge.top, edge.right, edge.bottom)
                WindowInsetsCompat.CONSUMED
            }
        }, ViewGroup.LayoutParams(-1, -1))
        window?.apply {
            setLayout(-1, -1)
            WindowCompat.setDecorFitsSystemWindows(this, false)
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
    }

    private fun more(): View? {
        val file = problem.report.optJSONObject("file")
        val steps = problem.report.optJSONArray("steps")?.takeIf { it.length() > 0 }
        if (file == null && steps == null) return null
        return column().apply {
            file?.let { addView(facts(fileFacts(it))) }
            for (at in 0 until (steps?.length() ?: 0))
                addView(line(stepLine(steps!!.getJSONObject(at)), R.color.finder_fg, R.dimen.finder_text_body_m), spaced(6))
        }
    }

    private fun facts(all: List<Pair<String, String>>) = column().apply {
        for ((name, value) in all) addView(LinearLayout(host).apply {
            addView(line(name, R.color.finder_fg2, R.dimen.finder_text_body_m), LinearLayout.LayoutParams(dp(112), -2))
            addView(line(value, R.color.finder_fg, R.dimen.finder_text_body_m), LinearLayout.LayoutParams(0, -2, 1f))
        }, spaced(4))
    }

    private fun column() = LinearLayout(host).apply { orientation = LinearLayout.VERTICAL }
    private fun spaced(top: Int) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = scroll.dp(top) }

    private fun line(text: String, color: Int = R.color.finder_fg2, size: Int = R.dimen.finder_text_body_m, font: String = "archivo-regular") =
        TextView(host).apply {
            this.text = text
            typeface = cinemaFont(font)
            textToken(size)
            setTextColor(token(color))
        }

    private fun button(text: String, primary: Boolean = false, press: () -> Unit) = Button(host).apply {
        cinemaStyle(primary)
        this.text = text
        setOnClickListener { press() }
    }
}

private const val MOST_SIDE = 1600
/** The server takes no more. */
private const val MOST_BYTES = 1_000_000

/** [taken] as a JPEG that fits, or null. */
private fun jpegOf(taken: Bitmap): ByteArray? = listOf(85, 60, 30).firstNotNullOfOrNull { quality ->
    ByteArrayOutputStream().also { taken.compress(Bitmap.CompressFormat.JPEG, quality, it) }.toByteArray().takeIf { it.size <= MOST_BYTES }
}

/** The screen of this activity as it is now, with the video under the player's controls, or nothing there where Android does not
 * give it; null when there is no picture to take. */
@androidx.annotation.RequiresApi(26)
private fun Activity.picture(done: (Bitmap?) -> Unit) {
    val root = window.decorView
    val scale = minOf(1f, MOST_SIDE / maxOf(root.width, root.height, 1).toFloat())
    fun blank(view: View) = Bitmap.createBitmap(maxOf(1, (view.width * scale).toInt()), maxOf(1, (view.height * scale).toInt()), Bitmap.Config.ARGB_8888)
    val main = Handler(Looper.getMainLooper())
    val video = root.allViews.filterIsInstance<SurfaceView>().firstOrNull { it.isShown && it.holder.surface.isValid }
    fun finish(frame: Bitmap?) {
        val screen = blank(root)
        try {
            PixelCopy.request(window, screen, { result ->
                if (result != PixelCopy.SUCCESS) return@request done(null)
                val at = IntArray(2).also { video?.getLocationInWindow(it) }
                done(blank(root).also { whole ->
                    android.graphics.Canvas(whole).apply {
                        drawColor(root.token(R.color.finder_canvas))
                        frame?.let { drawBitmap(it, at[0] * scale, at[1] * scale, null) }
                        drawBitmap(screen, 0f, 0f, null)
                    }
                })
            }, main)
        } catch (_: IllegalArgumentException) {
            done(null)
        }
    }
    if (video == null) return finish(null)
    val frame = blank(video)
    try {
        PixelCopy.request(video, frame, { finish(frame.takeIf { _ -> it == PixelCopy.SUCCESS }) }, main)
    } catch (_: IllegalArgumentException) {
        finish(null)
    }
}

private fun JSONObject.said(name: String) = opt(name)?.takeUnless { it == JSONObject.NULL }?.toString()?.takeIf { it.isNotEmpty() }
private fun together(vararg parts: String?) = parts.filterNotNull().joinToString(" ").ifEmpty { null }
private fun named(vararg facts: Pair<String, String?>) = facts.mapNotNull { (name, value) -> value?.let { name to it } }
private fun JSONObject.list(name: String) = optJSONArray(name)?.takeIf { it.length() > 0 }?.join(", ")?.replace("\"", "")
private fun clock(seconds: Int) = "%02d:%02d:%02d".format(seconds / 3600, seconds / 60 % 60, seconds % 60)

/** What the sheet tells of a report, by the names Operações gives it (frontend/src/ui/report-values.ts). */
internal fun whatGoes(report: JSONObject, title: String?): List<Pair<String, String>> {
    val device = report.optJSONObject("device") ?: JSONObject()
    return named(
        "Título" to (title ?: report.said("film")),
        "O quê" to if (report.optString("operation") == "playback") "Reprodução" else "Página",
        "Código" to report.said("code"),
        "Página" to report.said("route"),
        "HTTP" to report.said("status"),
        "Posição" to report.said("position")?.let { clock(it.toInt()) },
        "Áudio" to report.said("audio"),
        "Legenda" to report.said("subtitle")?.let { if (it == "off") "desligada" else it },
        "Versão" to report.said("version"),
        "Sistema" to together(device.said("system"), device.said("systemVersion")),
        "Aparelho" to together(device.said("kind"), device.said("model")),
        "Rede" to device.said("network")
    )
}

/** The site's `FileFacts`. */
internal fun fileFacts(file: JSONObject) = named(
    "Nome" to file.said("name"),
    "Tamanho" to file.optLong("size").takeIf { it > 0 }?.let { "%.2f GB".format(java.util.Locale.forLanguageTag("pt-BR"), it / 1073741824.0) },
    "Formato" to together(file.said("container"), file.said("codec"), file.said("resolution")?.let { "${it}p" }),
    "Áudio" to file.list("audio"),
    "Legendas" to file.list("subtitles"),
    "Veio de" to together(file.said("provider"), file.said("route")),
    "Torrent" to together(file.said("infoHash"), file.said("fileIndex")),
    "Id" to file.said("id")
)

/** One of the last steps, as the site's `Steps`. */
internal fun stepLine(step: JSONObject): String {
    val left = step.optString("step") == LeftFile.STEP
    val reason = step.said("reason")
    fun audio(name: String, field: String) = step.optJSONArray(field).strings().takeIf { it.isNotEmpty() }?.let { "$name: ${it.joinToString(", ")}" }
    val rest = listOfNotNull(if (left) LeftFile.of(reason)?.words ?: reason else reason, step.optInt("status").takeIf { it > 0 }?.let { "HTTP $it" },
        step.optInt("duration").takeIf { it > 0 }?.let { "$it ms" }, step.said("format")?.takeIf { it != "none" }, step.said("origin"),
        step.said("route"), step.said("language"),
        audio("pedido", "wanted"), audio("anunciado", "advertised"), audio("no arquivo", "actual"), step.said("position")?.let { clock(it.toDouble().toInt()) }).joinToString(" · ")
    val ago = "%.1f s antes".format(java.util.Locale.forLanguageTag("pt-BR"), step.optLong("ago") / 1000.0)
    return listOf(ago, if (left) LeftFile.LABEL else step.optString("step"), rest).filter { it.isNotEmpty() }.joinToString(" · ")
}
