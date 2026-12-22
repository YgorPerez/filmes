package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Activity
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * The Marcadores do episódio (#1946, map #1932) the resolver sends from IntroDB: where the recap, the intro and the
 * credits are, in seconds. The same rules as the web's `skip-markers.ts`: a skip while the recap or the intro passes,
 * until half a second before its end, and the next episode's countdown from where the credits start.
 */
internal class EpisodeMarkers private constructor(private val segments: Map<String, LongRange>) {
    data class Skip(val label: String, val toMs: Long)

    fun skipAt(ms: Long): Skip? = SKIPS.firstNotNullOfOrNull { (kind, label) ->
        segments[kind]?.takeIf { ms >= it.first && ms < it.last - TAIL_MS }?.let { Skip(label, it.last) }
    }

    fun inCredits(ms: Long) = segments["credits"]?.let { ms >= it.first } == true

    companion object {
        private const val TAIL_MS = 500L
        private val SKIPS = listOf("recap" to "Pular resumo", "intro" to "Pular abertura")

        /** None without a segment: no marker, no button. */
        fun of(json: JSONObject?): EpisodeMarkers? {
            if (json == null) return null
            val segments = listOf("recap", "intro", "credits").mapNotNull { kind ->
                val segment = json.optJSONObject(kind) ?: return@mapNotNull null
                val start = (segment.optDouble("start", -1.0) * 1000).toLong()
                val end = (segment.optDouble("end", -1.0) * 1000).toLong()
                if (start >= 0 && end > start) kind to start..end else null
            }.toMap()
            return if (segments.isEmpty()) null else EpisodeMarkers(segments)
        }
    }
}

/** "Pular resumo" and "Pular abertura" over the title, bottom right and above the controls, up while they fade. */
internal class SkipButton(private val activity: Activity, private val television: Boolean, seek: (Long) -> Unit) {
    private var target = 0L
    val button = Button(activity).apply {
        cinemaStyle()
        visibility = View.GONE
        textToken(R.dimen.finder_text_control_m)
        minHeight = dp(48)
        setPadding(dp(20), 0, dp(20), 0)
        setOnClickListener {
            visibility = View.GONE
            seek(target)
        }
    }
    val shown get() = button.visibility == View.VISIBLE

    fun attach(root: FrameLayout) {
        root.addView(button, FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.END).apply {
            marginEnd = button.dp(24)
            bottomMargin = button.dp(if (television) 140 else 112)
        })
    }

    /** Follows the title's position: shows the skip on offer there, hides it elsewhere. */
    fun update(markers: EpisodeMarkers?, positionMs: Long) {
        val skip = markers?.skipAt(positionMs)
        if (skip == null) {
            button.visibility = View.GONE
            return
        }
        target = skip.toMs
        button.text = skip.label
        if (shown) return
        button.visibility = View.VISIBLE
        button.bringToFront()
    }

    fun hide() {
        button.visibility = View.GONE
    }
}
