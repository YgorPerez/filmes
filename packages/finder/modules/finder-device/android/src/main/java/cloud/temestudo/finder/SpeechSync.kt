package cloud.temestudo.finder

import android.os.Handler
import android.util.Log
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
            if (ratio !in 0.95..1.05 || offset !in -120000L..120000L) return null
            return SpeechFit(ratio, offset)
        }
    }
}

/** One online source. Only the current audio/subtitle pair can publish a fit.
 * The evidence is what the film says: when the file's own subtitles show, which the reading passes by (#5438), and until
 * they give a fit, the speech the audio sink hears. The worker receives timings only. */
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
    private var videoFps: Float? = null
    private var observed: CueIntervals? = null
    private var window = 0
    private var undone = false
    /** The provider's id of a subtitle that is still on its original timeline, and the rate of its release. */
    private var matched: String? = null
    private var releaseFps: Double? = null

    /** One kind of evidence: whether an answer about it is awaited, and from when in the file to ask again. */
    private class Evidence(val name: String) {
        var pending = false
        var next = 0L
    }
    private var spoken = Evidence("speech")
    private var written = Evidence("file")

    fun select(tracks: Tracks) {
        fun selected(type: Int) = tracks.available(type).firstOrNull { it.group.isTrackSelected(it.index) }
        videoFps = tracks.available(C.TRACK_TYPE_VIDEO)
            .filter { it.group.isTrackSelected(it.index) }
            .map { it.format.frameRate }.distinct().singleOrNull()?.takeIf { it.isFinite() && it > 0 }
        val audio = selected(C.TRACK_TYPE_AUDIO)
        val text = selected(C.TRACK_TYPE_TEXT)
        val next = if (audio != null && text != null &&
            text.format.selectionFlags and C.SELECTION_FLAG_FORCED == 0) audio to text else null
        if (next == pair) return
        pair = next
        undone = false
        listen()
    }

    /** A new media window supersedes pending evidence. Keep the last fit until the new scene provides evidence. */
    fun seek() {
        if (playback.speech != null) listen(keepFit = true)
    }

    private fun listen(keepFit: Boolean = false) {
        conclude()
        if (!keepFit) playback.fit = null
        playback.speech = null
        window = 0
        spoken = Evidence("speech")
        written = Evidence("file")
        observed = null
        matched = null
        val text = pair?.second?.format ?: return
        if (undone || playback.referenceState(text.id) == SyncState.RAW) return
        val subtitle = playback.subtitleOf(text.id) ?: subtitles.firstOrNull { text.id == it.id || text.id?.endsWith(":" + it.id) == true }
        // Only an unaligned title match has its original timeline in the provider cache.
        val id = if (subtitle?.origin == SubtitleOrigin.IMDB && !subtitle.synced)
            subtitle.url.substringAfterLast('/').removeSuffix(".vtt") else null
        releaseFps = subtitle?.takeUnless { it.synced }?.fps
        if (id == null) observed = CueIntervals()
        else if (!id.matches(Regex("[a-f0-9]{32}"))) return
        matched = id
        playback.speech = HeardSpeech(query) { source, generation, spans ->
            main.post {
                if (playback.speech !== source || source.generation != generation || source.paused) return@post
                if (window != generation) {
                    window = generation
                    spoken = Evidence("speech")
                }
                ask(source, spoken, spans)
            }
        }
        // After a jump inside what is already read, the lines are there.
        offer()
    }

    /** More of the file's own subtitles were read, in the reading's thread. */
    fun grew() {
        main.post(::offer)
    }

    private fun offer() {
        val source = playback.speech ?: return
        if (matched == null) return
        val lines = playback.file?.styled?.cues?.spans().orEmpty()
        if (lines.isNotEmpty()) ask(source, written, lines)
    }

    /** The source or the subtitle goes. */
    fun leave() = conclude()

    /** Says why the subtitle kept its own time. */
    private fun conclude() {
        val source = playback.speech ?: return
        if (playback.fit != null) return
        val why = when {
            source.count == 0 -> "no sound heard"
            source.count < FileCues.ENOUGH -> "too little speech"
            else -> "no fit"
        }
        Log.i(SUBTITLE_LOG, "kept its own time, $why, ${source.count} spans of speech")
    }

    fun cue(timeUs: Long, visible: Boolean) {
        if (playback.speech != null && timeUs >= 0) observed?.update(timeUs / 1000, visible)
    }

    private fun ask(source: HeardSpeech, evidence: Evidence, spans: List<LongArray>) {
        val end = spans.last()[1]
        if (evidence.pending || end < evidence.next) return
        val id = matched
        val cues = observed?.closed?.toList()
        if (cues != null && cues.size < 20) return
        evidence.pending = true
        val previous = playback.fit
        // One early retry for an inconclusive opening, then at most once per minute of the film.
        evidence.next = end + if (previous == null && spans.size < 30) 0 else 60_000
        val video = videoFps
        val release = releaseFps
        worker.execute {
            val alignment = JSONObject().put("speech", JSONArray(spans))
            if (video != null && release != null)
                alignment.put("videoFps", video.toDouble()).put("subtitleFps", release)
            if (previous != null) alignment.put("previous", JSONObject()
                .put("ratio", previous.ratio).put("offset", previous.offset))
            if (cues != null) alignment.put("cues", JSONArray(cues))
            else alignment.put("subtitle", id)
            val body = JSONObject(query.toString()).put("alignment", alignment)
            val answer = runCatching { SpeechFit.read(request(body)) }
            main.post { answered(source, evidence, spans.size, end, previous, answer) }
        }
    }

    private fun answered(source: HeardSpeech, evidence: Evidence, count: Int, end: Long, previous: SpeechFit?, answer: Result<SpeechFit?>) {
        // A jump, another source or another subtitle starts the evidence over.
        if (playback.speech !== source || evidence !== spoken && evidence !== written) return
        evidence.pending = false
        // What was heard before the file's own lines gave their fit.
        if (evidence === spoken && source.paused) return
        val by = "by ${evidence.name}, $count spans"
        val error = answer.exceptionOrNull()
        val fit = answer.getOrNull()
        when {
            error != null -> Log.i(SUBTITLE_LOG, "not aligned $by, ${error.kind()}, ${error.status() ?: "-"}")
            fit == null -> Log.i(SUBTITLE_LOG, if (previous == null) "no fit $by" else "fit kept $by")
            else -> {
                // The file's own lines say more than its sound, which is no longer decoded for this.
                if (evidence === written) source.paused = true
                if (fit == previous) return
                evidence.next = end + 60_000
                playback.fit = fit.takeUnless { it.ratio == 1.0 && it.offset == 0L }
                Log.i(SUBTITLE_LOG, "fitted $by, ratio ${fit.ratio}, offset ${fit.offset} ms")
                changed()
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
