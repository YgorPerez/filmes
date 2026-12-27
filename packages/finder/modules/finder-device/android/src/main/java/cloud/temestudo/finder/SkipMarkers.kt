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
internal class EpisodeMarkers private constructor(private val segments: Map<String, LongRange>, private val sources: Map<String, String>) {
    data class Skip(val label: String, val toMs: Long, val source: String? = null)

    fun skipAt(ms: Long): Skip? = SKIPS.firstNotNullOfOrNull { (kind, label) ->
        segments[kind]?.takeIf { ms >= it.first && ms < it.last - TAIL_MS }?.let { Skip(label, it.last, sources[kind]) }
    }

    fun inCredits(ms: Long) = segments["credits"]?.let { ms >= it.first } == true

    companion object {
        private const val TAIL_MS = 500L
        private val SKIPS = listOf("recap" to "Pular resumo", "intro" to "Pular abertura", "ending" to "Pular encerramento")

        /** None without a segment: no marker, no button. */
        fun of(json: JSONObject?, durationMs: Long = 0): EpisodeMarkers? {
            if (json == null) return null
            val segments = mutableMapOf<String, LongRange>()
            val sources = mutableMapOf<String, String>()
            fun add(kind: String, segment: JSONObject?) {
                if (segment == null || kind in segments) return
                val start = (segment.optDouble("start", -1.0) * 1000).toLong()
                val end = (segment.optDouble("end", -1.0) * 1000).toLong()
                if (start < 0 || end <= start || (durationMs > 0 && end > durationMs + 1000)) return
                if (segment.optString("source") in listOf("introdb", "aniskip")) {
                    val duration = segment.optDouble("duration") * 1000
                    if (!duration.isFinite() || durationMs <= 0 || kotlin.math.abs(duration - durationMs) > 1000) return
                }
                if (segments.values.any { it.first < end && it.last > start }) return
                segments[kind] = start..end
                if (segment.has("source")) sources[kind] = segment.optString("source")
            }
            val kinds = listOf("intro", "recap", "credits")
            for (kind in kinds) add(kind, json.optJSONObject("chapter")?.optJSONObject(kind))
            json.optJSONArray("aniSkip")?.let { list ->
                for (i in 0 until list.length()) {
                    val item = list.optJSONObject(i) ?: continue
                    val kind = item.optString("kind")
                    if (kind in kinds) add(kind, item)
                }
            }
            for (kind in kinds) add(kind, json.optJSONObject(kind))
            for (kind in kinds) add(kind, json.optJSONObject("fingerprint")?.optJSONObject(kind))
            val closing = segments["credits"]
            if (closing != null && closing.last + 1000 < durationMs && sources["credits"] in listOf("chapter", "aniskip")) {
                segments.remove("credits")
                segments["ending"] = closing
                sources.remove("credits")?.let { sources["ending"] = it }
            }
            return if (segments.isEmpty()) null else EpisodeMarkers(segments, sources)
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
        button.contentDescription = skip.source?.let { "${skip.label}, fonte $it" }
        if (shown) return
        button.visibility = View.VISIBLE
        button.bringToFront()
    }

    fun hide() {
        button.visibility = View.GONE
    }
}
