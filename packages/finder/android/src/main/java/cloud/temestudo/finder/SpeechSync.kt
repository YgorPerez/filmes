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
    private var pair: Pair<Track, ExternalSubtitle>? = null
    private var pending = false
    private var undone = false

    fun select(tracks: Tracks) {
        fun selected(type: Int) = tracks.available(type).firstOrNull { it.group.isTrackSelected(it.index) }
        val audio = selected(C.TRACK_TYPE_AUDIO)
        val text = selected(C.TRACK_TYPE_TEXT)?.format
        val subtitle = subtitles.firstOrNull { text?.id == it.id || text?.id?.endsWith(":" + it.id) == true }
        val next = if (audio != null && text != null && text.selectionFlags and C.SELECTION_FLAG_FORCED == 0 &&
            subtitle?.origin == SubtitleOrigin.IMDB && !subtitle.synced) audio to subtitle else null
        if (next == pair) return
        pair = next
        undone = false
        listen()
    }

    /** A new media window supersedes pending evidence. A confirmed fit covers the whole file. */
    fun seek() {
        if (playback.speech != null) listen()
    }

    private fun listen() {
        playback.fit = null
        playback.speech = null
        pending = false
        val subtitle = pair?.second ?: return
        val id = subtitle.url.substringAfterLast('/').removeSuffix(".vtt")
        if (undone || !id.matches(Regex("[a-f0-9]{32}"))) return
        playback.speech = HeardSpeech(query) { source, spans ->
            main.post {
                if (playback.speech === source && !pending) ask(source, id, spans)
            }
        }
    }

    private fun ask(source: HeardSpeech, id: String, spans: List<LongArray>) {
        pending = true
        worker.execute {
            val speech = JSONArray()
            for (span in spans) speech.put(JSONArray().put(span[0]).put(span[1]))
            val alignment = JSONObject().put("subtitle", id).put("speech", speech)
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
        val id = pair?.second?.id ?: return null
        if (formatId != id && formatId?.endsWith(":" + id) != true) return null
        return if (undone) SyncState.RAW else if (playback.fit != null) SyncState.SYNCED else null
    }

    fun reset(undo: Boolean) {
        undone = undo
        listen()
    }
}
