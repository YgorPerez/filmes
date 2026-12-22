package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.media3.common.C
import androidx.media3.common.Player
import org.json.JSONObject

/** A text track plays: the nudge shows only then. */
internal fun Player.showsSubtitle() = currentTracks.groups.any { it.type == C.TRACK_TYPE_TEXT && it.isSelected }

/** One nudge from the player controls (#2642), as the web's `NUDGE_STEP`: for a scene that is off. */
internal const val NUDGE_MS = 500L

/**
 * The quick nudge of the subtitle delay in the controls (#2642), at the right of the top bar while
 * a subtitle shows: on the phone − and + by touch, on TV one row that left and right move. Each
 * nudge goes through [onNudge] to [TitlePlayback.shiftSubtitles], saved for the file as the
 * panel's Atraso da legenda. [delay] is the delay in play, or null with no subtitle on.
 */
internal class SubtitleNudge(context: Context, private val television: Boolean) : LinearLayout(context) {
    var delay: () -> Long? = { null }
    var onNudge: (Long) -> Unit = {}
    private val value = TextView(context).apply {
        typeface = cinemaFont("archivo-strong")
        textToken(R.dimen.finder_text_control_s)
        fontFeatureSettings = "tnum"
        gravity = Gravity.CENTER
    }

    init {
        gravity = Gravity.CENTER_VERTICAL
        contentDescription = "Atraso da legenda"
        val fg = token(R.color.finder_fg)
        if (television) {
            // One stop of the D-pad: left and right nudge, as Atraso da legenda's − and +.
            isFocusable = true
            setPadding(dp(16), 0, dp(16), 0)
            minimumHeight = dp(48)
            background = StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), round(fg))
                addState(intArrayOf(), round(token(R.color.finder_canvas).seenThrough(.6f)))
            }
            value.isDuplicateParentStateEnabled = true
            value.setTextColor(ColorStateList(arrayOf(intArrayOf(android.R.attr.state_focused), intArrayOf()),
                intArrayOf(token(R.color.finder_canvas), fg)))
            addView(value)
            setOnKeyListener { _, code, event ->
                val by = when (code) {
                    KeyEvent.KEYCODE_DPAD_LEFT -> -1
                    KeyEvent.KEYCODE_DPAD_RIGHT -> 1
                    else -> return@setOnKeyListener false
                }
                if (event.action == KeyEvent.ACTION_DOWN) nudge(by)
                true
            }
        } else {
            setPadding(dp(14), 0, dp(4), 0)
            background = round(token(R.color.finder_canvas).seenThrough(.6f))
            addView(TextView(context).apply {
                text = "Legenda"
                typeface = cinemaFont("archivo-regular")
                textToken(R.dimen.finder_text_caption)
                setTextColor(token(R.color.finder_fg2))
            })
            addView(step("−", "0,5 s antes") { nudge(-1) })
            value.setTextColor(fg)
            addView(value, LayoutParams(dp(56), -2))
            addView(step("+", "0,5 s depois") { nudge(1) })
        }
        refresh()
    }

    private fun round(color: Int) = GradientDrawable().apply {
        cornerRadius = dp(24).toFloat()
        setColor(color)
    }

    private fun step(sign: String, label: String, click: () -> Unit) = Button(context).apply {
        cinemaStyle()
        text = sign
        contentDescription = label
        background = StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_pressed), round(token(R.color.finder_brand)))
            addState(intArrayOf(), round(android.graphics.Color.TRANSPARENT))
        }
        layoutParams = LayoutParams(dp(48), dp(48))
        setPadding(0, 0, 0, 0)
        setOnClickListener { click() }
    }

    private fun nudge(by: Int) {
        onNudge(by * NUDGE_MS)
        refresh()
    }

    /** Shows the delay in play, or hides the nudge with no subtitle on. */
    fun refresh() {
        val ms = delay()
        visibility = if (ms == null) GONE else VISIBLE
        if (ms == null) return
        val label = delayLabel(ms)
        value.text = if (television) "Legenda  ‹ $label ›" else label
        if (television) contentDescription = "Atraso da legenda: $label"
    }
}

/**
 * The file a source plays, as the server keys its subtitles (#1943): the `legendas` [query] that
 * found them, with the file's hash, and the subtitle delay saved for it. A delay moved here is
 * saved under the same query, so the TV and the browser that play the file show the same.
 */
internal data class SubtitleFile(val query: JSONObject, val delayMs: Long) {
    fun json(): JSONObject = JSONObject().put("query", query).put("delay", delayMs)

    /** The request that saves [delayMs] for this file. */
    fun saving(delayMs: Long): JSONObject = JSONObject(query.toString()).put("delay", delayMs)

    companion object {
        fun of(value: JSONObject?): SubtitleFile? {
            val query = value?.optJSONObject("query") ?: return null
            return if (query.has("hash") && value.has("delay")) SubtitleFile(query, value.getLong("delay")) else null
        }

        /** The file of a `legendas` answer: only when the device read the hash and the server keeps a delay for it. */
        fun answered(query: JSONObject, answer: JSONObject?): SubtitleFile? =
            if (answer != null && query.has("hash") && answer.has("delay")) SubtitleFile(query, answer.getLong("delay")) else null
    }
}

/**
 * What the server found for the file a source plays: its subtitles and, with its hash, its delay,
 * and what it asks this device to read of the file (#1945: `speech`, `embedded`).
 */
internal data class FoundSubtitles(
    val subtitles: List<ExternalSubtitle>, val file: SubtitleFile? = null, val needs: List<String> = emptyList()
)
