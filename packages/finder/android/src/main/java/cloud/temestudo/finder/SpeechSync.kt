package cloud.temestudo.finder

import android.os.Handler
import androidx.media3.common.C
import androidx.media3.common.Tracks
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/** Original subtitle time = (media time - offset) / ratio. */
internal data class SpeechFit(val ratio: Double, val offset: Long) {
    companion object {
        fun read(answer: JSONObject): SpeechFit? {
            val fit = answer.optJSONObject("alignment") ?: return null
            val ratio = fit.optDouble("ratio")
            val offset = fit.optLong("offset", Long.MAX_VALUE)
            if (ratio !in 0.95..1.05 || offset !in -120000L..120000L || (ratio == 1.0 && offset == 0L)) return null
            return SpeechFit(ratio, offset)
        }
    }
}

/** One online source. Only the current audio/subtitle pair can publish a fit.
 * The audio sink supplies decoded PCM locally; the worker receives timings only. */
internal class SpeechSync(
    private val playback: TitlePlayback,
    private val query: JSONObject,
    private val subtitles: List<ExternalSubtitle>,
    private val main: Handler,
    private val worker: Executor,
    private val request: (JSONObject) -> JSONObject,
    private val changed: () -> Unit,
) {
    private var pair: Pair<Track, Track>? = null
    private var observed: CueIntervals? = null
    private var pending = false
    private var undone = false

    fun select(tracks: Tracks) {
        fun selected(type: Int) = tracks.available(type).firstOrNull { it.group.isTrackSelected(it.index) }
        val audio = selected(C.TRACK_TYPE_AUDIO)
        val text = selected(C.TRACK_TYPE_TEXT)
        val next = if (audio != null && text != null &&
            text.format.selectionFlags and C.SELECTION_FLAG_FORCED == 0) audio to text else null
        if (next == pair) return
        pair = next
        undone = false
        listen()
    }

    /** A new media window supersedes pending evidence. A confirmed fit covers the whole file. */
    fun seek() {
        if (playback.speech != null) listen(keepFit = true)
    }

    private fun listen(keepFit: Boolean = false) {
        if (!keepFit) playback.fit = null
        playback.speech = null
        pending = false
        observed = null
        val text = pair?.second?.format ?: return
        if (undone || playback.referenceState(text.id) == SyncState.RAW) return
        val subtitle = subtitles.firstOrNull { text.id == it.id || text.id?.endsWith(":" + it.id) == true }
        if (subtitle?.origin == SubtitleOrigin.TRANSLATED) return
        // Only an unaligned title match has its original timeline in the provider cache.
        val id = if (subtitle?.origin == SubtitleOrigin.IMDB && !subtitle.synced)
            subtitle.url.substringAfterLast('/').removeSuffix(".vtt") else null
        if (id == null) observed = CueIntervals()
        else if (!id.matches(Regex("[a-f0-9]{32}"))) return
        playback.speech = HeardSpeech(query) { source, spans ->
            main.post {
                if (playback.speech === source && !pending) ask(source, id, spans)
            }
        }
    }

    fun cue(timeUs: Long, visible: Boolean) {
        if (playback.speech != null && timeUs >= 0) observed?.update(timeUs / 1000, visible)
    }

    private fun ask(source: HeardSpeech, id: String?, spans: List<LongArray>) {
        val cues = observed?.closed?.toList()
        if (cues != null && cues.size < 20) return
        pending = true
        worker.execute {
            val alignment = JSONObject().put("speech", JSONArray(spans))
            if (cues != null) alignment.put("cues", JSONArray(cues))
            else alignment.put("subtitle", id)
            val body = JSONObject(query.toString()).put("alignment", alignment)
            val result = runCatching { SpeechFit.read(request(body)) }.getOrNull()
            main.post {
                if (playback.speech === source) {
                    pending = false
                    if (result != null) {
                        playback.fit = result
                        playback.speech = null
                        changed()
                    }
                }
            }
        }
    }

    fun state(formatId: String?): SyncState? {
        val text = pair?.second ?: return null
        if (formatId != text.format.id) return null
        return when {
            undone -> SyncState.RAW
            playback.fit != null -> SyncState.SYNCED
            playback.speech != null -> SyncState.PENDING
            else -> null
        }
    }

    fun reset(undo: Boolean) {
        undone = undo
        listen(keepFit = !undo)
    }
}

/** Media3 emits the active set at each change, including an empty set at
 * the end of a line. Retain only completed intervals on the media clock. */
private class CueIntervals {
    val closed = ArrayDeque<LongArray>()
    private var start: Long? = null

    fun update(at: Long, visible: Boolean) {
        if (at < (closed.lastOrNull()?.last() ?: 0L)) closed.clear()
        val from = start
        if (from != null && at > from) {
            if (closed.size == 300) closed.removeFirst()
            closed.addLast(longArrayOf(from, at))
        }
        start = if (visible) at else null
    }
}
