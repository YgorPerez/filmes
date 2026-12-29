package cloud.temestudo.finder

import android.os.Handler
import androidx.media3.common.C
import androidx.media3.common.Tracks
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/** Lines that start at [from] or later, in the subtitle's own time, move by [offset]; both in ms. */
internal data class FitPiece(val from: Long, val offset: Long)

/** Original subtitle time = (media time - offset) / ratio. With [pieces], of another cut (#5457), each stretch of the
 * subtitle has its own offset, and [offset] is the first one's. */
internal data class SpeechFit(val ratio: Double, val offset: Long, val pieces: List<FitPiece> = emptyList()) {
    /** When a line that starts at [at] shows, in ms; null for one of a scene the film lacks, as `placed` (`fit.ts`). */
    fun shows(at: Long): Double? {
        val next = pieces.withIndex().firstOrNull { (i, piece) -> i > 0 && piece.from > at }?.index ?: pieces.size
        val shown = at * ratio + (pieces.getOrNull(next - 1)?.offset ?: offset)
        val until = pieces.getOrNull(next) ?: return shown
        return shown.takeIf { it < until.from * ratio + until.offset }
    }

    /**
     * What to read of the subtitle at [film], in microseconds, or one of [NOTHING]. A line goes whole with the piece it
     * starts in, so [startOf] says when what shows at a time started; null for nothing.
     */
    fun own(film: Long, startOf: (Long) -> Long?): Long {
        fun read(offset: Long) = ((film - offset * 1000) / ratio).toLong()
        if (pieces.isEmpty()) return read(offset)
        for (i in pieces.indices.reversed()) {
            val at = read(pieces[i].offset)
            val start = startOf(at) ?: continue
            val piece = pieces.indexOfLast { it.from * 1000 <= start }.coerceAtLeast(0)
            if (piece == i && shows(Math.floorDiv(start, 1000L)) != null) return at
        }
        return NOTHING
    }

    companion object {
        /** Before the first line. */
        const val NOTHING = -1L
        private const val FURTHEST = 25 * 60_000L

        /** The answer to the times of the file itself, which may be of another cut. */
        fun placed(answer: JSONObject): SpeechFit? {
            val fit = answer.optJSONObject("alignment") ?: return null
            val pieces = fit.optJSONArray("pieces")?.let { all ->
                List(all.length()) { i -> all.getJSONObject(i).let { FitPiece(it.getLong("from"), it.getLong("offset")) } }
            }.orEmpty()
            return SpeechFit(fit.getDouble("ratio"), fit.getLong("offset"), pieces).takeIf {
                it.ratio in 0.95..1.05 && (pieces.map(FitPiece::offset) + it.offset).all { offset -> offset in -FURTHEST..FURTHEST }
            }
        }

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
 * The audio sink supplies decoded PCM locally; the worker receives timings only. */
internal class SpeechSync(
    private val playback: TitlePlayback,
    private val query: JSONObject,
    private val subtitles: List<ExternalSubtitle>,
    private val main: Handler,
    private val worker: Executor,
    private val request: (JSONObject) -> JSONObject,
    private val changed: () -> Unit,
    /** The lines of the file this source plays, once its player has it. */
    private val lines: () -> FileLines? = { null },
    /** The subtitle was put in its time, which is told once. */
    private val told: () -> Unit = {},
) {
    private var pair: Pair<Track, Track>? = null
    private var videoFps: Float? = null
    private var observed: CueIntervals? = null
    private var pending = false
    private var window = 0
    private var nextCheck = 0L
    private var undone = false
    /** The file's own lines say more than the speech: once they answer, nothing listens (#5460). */
    private val reference = FileReference(playback, query, main, worker, request, lines, answered = {
        playback.speech = null
        changed()
    }, told)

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
        // Another voice of the same file changes nothing of what its own lines said.
        val same = next != null && reference.sure && next.second.format.id == pair?.second?.format?.id
        pair = next
        if (same) return
        undone = false
        listen()
    }

    /** A new media window supersedes pending evidence. Keep the last fit until the new scene provides evidence. */
    fun seek() {
        if (playback.speech != null) listen(keepFit = true)
    }

    /** More is known of when the file's own lines start, told from the thread that reads it. */
    fun grew() {
        main.post(reference::ask)
    }

    private fun listen(keepFit: Boolean = false) {
        if (!keepFit) playback.fit = null
        playback.speech = null
        pending = false
        window = 0
        nextCheck = 0L
        observed = null
        if (!keepFit) reference.end()
        val text = pair?.second?.format ?: return
        if (undone || playback.referenceState(text.id) == SyncState.RAW) return
        val subtitle = playback.subtitleOf(text.id) ?: subtitles.firstOrNull { text.id == it.id || text.id?.endsWith(":" + it.id) == true }
        // Only an unaligned title match has its original timeline in the provider cache.
        val id = if (subtitle?.origin == SubtitleOrigin.IMDB && !subtitle.synced)
            subtitle.url.substringAfterLast('/').removeSuffix(".vtt") else null
        val releaseFps = subtitle?.takeUnless { it.synced }?.fps
        if (id == null) observed = CueIntervals()
        else if (!id.matches(Regex("[a-f0-9]{32}"))) return
        if (id != null) reference.begin(id, text.id)
        playback.speech = HeardSpeech(query) { source, generation, spans ->
            main.post {
                if (playback.speech !== source || source.generation != generation) return@post
                if (window != generation) {
                    window = generation
                    pending = false
                    nextCheck = 0L
                }
                if (!pending && spans.last()[1] >= nextCheck) ask(source, generation, id, spans, releaseFps)
            }
        }
    }

    fun cue(timeUs: Long, visible: Boolean) {
        if (playback.speech != null && timeUs >= 0) observed?.update(timeUs / 1000, visible)
    }

    private fun ask(source: HeardSpeech, generation: Int, id: String?, spans: List<LongArray>, releaseFps: Double?) {
        val cues = observed?.closed?.toList()
        if (cues != null && cues.size < 20) return
        pending = true
        val previous = playback.fit
        // One early retry for an inconclusive opening, then at most once per minute of playback.
        val end = spans.last()[1]
        nextCheck = end + if (previous == null && spans.size == 20) 0 else 60_000
        val video = videoFps
        worker.execute {
            val alignment = JSONObject().put("speech", JSONArray(spans))
            if (video != null && releaseFps != null)
                alignment.put("videoFps", video.toDouble()).put("subtitleFps", releaseFps)
            if (previous != null) alignment.put("previous", JSONObject()
                .put("ratio", previous.ratio).put("offset", previous.offset))
            if (cues != null) alignment.put("cues", JSONArray(cues))
            else alignment.put("subtitle", id)
            val body = JSONObject(query.toString()).put("alignment", alignment)
            val result = runCatching { SpeechFit.read(request(body)) }.getOrNull()
            main.post {
                if (playback.speech === source && source.generation == generation) {
                    pending = false
                    if (result != null && result != previous) {
                        nextCheck = end + 60_000
                        playback.fit = result.takeUnless { it.ratio == 1.0 && it.offset == 0L }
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
            reference.sure -> SyncState.SYNCED
            playback.fit != null -> SyncState.SYNCED
            playback.speech != null -> SyncState.PENDING
            else -> null
        }
    }

    /** The source goes. */
    fun leave() = reference.end()

    fun reset(undo: Boolean) {
        undone = undo
        reference.end()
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
