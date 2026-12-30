package cloud.temestudo.finder

import android.os.Handler
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Tracks
import java.util.concurrent.Executor
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/** Lines that start at [from] or later, in the subtitle's own time, move by [offset]; both in ms. */
data class FitPiece(val from: Long, val offset: Long)

/** Original subtitle time = (media time - offset) / ratio. With [pieces], of another cut (#5457), each stretch of the
 * subtitle has its own offset, and [offset] is the first one's. */
data class SpeechFit(val ratio: Double, val offset: Long, val pieces: List<FitPiece> = emptyList()) {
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

    /** Nothing moves. */
    val still get() = ratio == 1.0 && offset == 0L && pieces.isEmpty()

    fun json(): JSONObject = JSONObject().put("ratio", ratio).put("offset", offset)
        .put("pieces", JSONArray(pieces.map { JSONObject().put("from", it.from).put("offset", it.offset) }))

    companion object {
        /** Before the first line. */
        const val NOTHING = -1L
        private const val FURTHEST = 25 * 60_000L

        /** The answer to the times of the file itself, which may be of another cut. */
        fun placed(answer: JSONObject): SpeechFit? = of(answer.optJSONObject("alignment"))

        /** One from [json], or from the server. */
        fun of(fit: JSONObject?): SpeechFit? {
            if (fit == null) return null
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

/**
 * One online source: puts the subtitle that plays in its time. The best reference is the file's own lines ([FileReference]);
 * the speech is heard until they answer, and is the last one (#5438). It is heard as the film plays, and where there is
 * nothing else to compare with, in parts read [ahead] of it. The server compares, and gets only times.
 *
 * The listening ends when the server says that the time is right for the whole film, when a stronger reference answers
 * ([stop]), or after [LISTEN_MS]. A jump keeps what was heard. On the main thread, but for the asking and the reading.
 */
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
    /** What reads parts of this file for the sound track of an id, for as long as it is not cancelled. */
    private val ahead: ((String, cancelled: () -> Boolean) -> SpeechAhead)? = null,
    /** It reads, and waits for the film, for minutes: not in [worker]. */
    private val reader: Executor = Executor { thread(isDaemon = true, name = "speech-ahead") { it.run() } },
    /** The subtitle was put in its time, which is told once, or another took its place (#5462). */
    private val told: (Switch) -> Unit = {},
) {
    /** One subtitle that is listened for: [id] on the server, or null for one whose lines are only seen as they show. */
    private class Search(val id: String?, val releaseFps: Double?, /** How much had played before it. */ val fromMs: Long) {
        val since = SystemClock.elapsedRealtime()
        var pending = false
        /** How much was heard when it was last asked, and in how many parts read ahead. */
        var askedMs = 0L
        var askedParts = 0
        /** A fit that is not sure for the whole film waits for what is being read ahead. */
        var held: SpeechFit? = null
    }
    private var pair: Pair<Track, Track>? = null
    private var videoFps: Float? = null
    private var observed: CueIntervals? = null
    private var undone = false
    private var search: Search? = null
    private var speech = FilmSpeech(::heardMore)
    /** The speech said the time of the subtitle, for the whole film. */
    private var confirmed = false
    /** The fit the subtitle has, or gets as the line on the screen goes. */
    private var fit: SpeechFit? = null
    private var moved = false
    /** Another play of this file confirmed the time it has (#5463): it is checked, as a guess is. */
    private var known = false
    /** The speech gives one shift for all of the film: it cannot check a time that has several. */
    private val inParts get() = known && fit?.pieces.orEmpty().isNotEmpty()
    private val reference = FileReference(playback, query, main, worker, request, lines, answered = { lasts ->
        stop("the file's own lines answered")
        if (lasts) keep()
    }, ::move)
    private val another = AnotherSubtitle(playback, query, main, worker, request, { KnownTimes(lines()?.references().orEmpty(), speech.evidence()) },
        timed = { left || undone || sure || known || fit != null }, ::position, told)

    /** This play confirmed the time of the subtitle that is on. */
    val sure get() = reference.sure || confirmed

    @Volatile private var reading: SpeechAhead? = null
    /** Parts of the file are being read: another reading of it waits. Asked from that reading's thread. */
    val reads get() = reading != null
    /** A part is being read, off the main thread: only that thread closes it meanwhile. */
    private var busy = false
    /** There is no more to read ahead of this file, or it was not worth it. */
    private var readAll = ahead == null
    private var parts = 0
    /** Nothing waits for what is being read. */
    @Volatile private var unwanted = false
    private var left = false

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
        // Another voice of the same file changes nothing of when its lines are said.
        val same = next != null && next.second.format.id == pair?.second?.format?.id
        pair = next
        if (same) {
            // The lines seen of an embedded subtitle go with the speech heard meanwhile.
            if (observed != null && search != null) listen(keepFit = true)
            return
        }
        undone = false
        listen()
    }

    /** A jump: what was heard keeps its place in the film, but the lines seen of an embedded subtitle begin again. */
    fun seek() {
        if (observed != null && search != null) listen(keepFit = true)
    }

    /** More is known of when the file's own lines start, told from the thread that reads it. */
    fun grew() {
        main.post(reference::ask)
    }

    private fun listen(keepFit: Boolean = false) {
        stop("it began again")
        if (!keepFit) {
            playback.fit = null
            fit = null
            moved = false
            known = false
            reference.end()
        }
        confirmed = false
        // The lines seen of an embedded subtitle say when they show only from here on.
        if (observed != null) speech = FilmSpeech(::heardMore)
        observed = null
        val text = pair?.second?.format ?: return another.end()
        if (undone || playback.referenceState(text.id) == SyncState.RAW) return another.end()
        val subtitle = playback.subtitleOf(text.id) ?: subtitles.firstOrNull { text.id == it.id || text.id?.endsWith(":" + it.id) == true }
        val again = subtitle != null && playback.askedAgainAt(subtitle) != null
        if (!keepFit) subtitle?.fit?.let {
            known = true
            moved = true
            fit = it.takeUnless(SpeechFit::still)
            playback.fit = fit
        }
        if (subtitle?.settled == true && !again) return another.end()
        // Only an unaligned title match has its original timeline in the provider cache.
        val id = if (subtitle?.origin == SubtitleOrigin.IMDB && (!subtitle.synced || subtitle.settled))
            subtitle.url.substringAfterLast('/').removeSuffix(".vtt") else null
        if (id == null) {
            observed = CueIntervals()
            speech = FilmSpeech(::heardMore)
        } else if (!id.matches(Regex("[a-f0-9]{32}"))) return
        search = Search(id, subtitle?.takeUnless { it.synced }?.fps, speech.playedMs)
        playback.speech = speech
        unwanted = false
        if (id == null) return another.end()
        reference.begin(id, text.id)
        // She asked for the time of a settled one to be tried again, not for another subtitle.
        if (subtitle == null || subtitle.settled) another.end() else another.begin(subtitle)
        // What the file itself says comes in the first seconds, and costs next to nothing.
        search?.let { mine -> main.postDelayed({ readAhead(mine) }, READ_AFTER_MS) }
        consider()
    }

    /**
     * Nothing listens any more, and no part is read. Whatever knows the time better than the speech calls this
     * (#5460), and does not have to know how the speech is heard.
     */
    private fun stop(why: String) {
        val mine = search ?: return
        search = null
        playback.speech = null
        // Another subtitle may be listened for by then, and goes on with the reading.
        main.post {
            unwanted = search == null
            if (unwanted && !busy) letGo("nothing listens")
        }
        val heard = speech.evidence()
        val result = when {
            confirmed || fit != null || reference.sure -> "listening ended"
            speech.playedMs == 0L && heard.isEmpty() -> "kept its own time, no sound to hear"
            heard.sumOf { it.spans.size } < FEWEST_SPANS || heard.heardMs() < LEAST_MS -> "kept its own time, too little speech"
            else -> "kept its own time, no fit"
        }
        Log.i(SUBTITLE_LOG, "$result, $why, ${said(heard)}, ${took(mine)}")
    }

    private fun said(heard: List<SpokenStretch>) =
        "${heard.sumOf { it.spans.size }} spans in ${heard.heardMs() / 1000} s of ${heard.size} parts"
    private fun took(mine: Search) = "${SystemClock.elapsedRealtime() - mine.since} ms"

    private fun heardMore() {
        main.post(::consider)
    }

    /** Asks the server when there is enough that is new. */
    private fun consider() {
        val mine = search ?: return
        if (inParts) return
        val playedMs = speech.playedMs
        val heard = speech.evidence()
        val heardMs = heard.heardMs()
        // It goes on with no answer: the film was listened to for long enough.
        if (!mine.pending && playedMs - mine.fromMs >= LISTEN_MS) return release(mine).also { stop("its limit of time") }
        if (mine.pending || heardMs < LEAST_MS || heard.sumOf { it.spans.size } < FEWEST_SPANS) return
        if (mine.askedMs > 0 && parts == mine.askedParts && maxOf(playedMs, heardMs) < mine.askedMs + AGAIN_MS) return
        val cues = observed?.closed?.toList()
        if (cues != null && cues.size < FEWEST_SPANS) return
        mine.pending = true
        mine.askedMs = maxOf(playedMs, heardMs)
        mine.askedParts = parts
        val previous = fit
        val video = videoFps
        worker.execute {
            MeasureProbe.sent(heard, previous, video, mine.releaseFps)
            val alignment = JSONObject().put("speech", heard.speech())
            if (video != null && mine.releaseFps != null)
                alignment.put("videoFps", video.toDouble()).put("subtitleFps", mine.releaseFps)
            if (previous != null) alignment.put("previous", JSONObject()
                .put("ratio", previous.ratio).put("offset", previous.offset))
            if (cues != null) alignment.put("cues", JSONArray(cues))
            else alignment.put("subtitle", mine.id).put("heard", heard.heard())
            val answer = runCatching { request(JSONObject(query.toString()).put("alignment", alignment)) }
            main.post { if (search === mine) answered(mine, heard, previous, answer) }
        }
    }

    private fun answered(mine: Search, heard: List<SpokenStretch>, previous: SpeechFit?, answer: Result<JSONObject>) {
        mine.pending = false
        val by = "by speech, ${said(heard)}"
        val said = answer.getOrElse { error ->
            Log.i(SUBTITLE_LOG, "not aligned $by, ${error.kind()}, ${error.status() ?: "-"}, ${took(mine)}")
            return goOn(mine)
        }
        val next = SpeechFit.read(said)
        confirmed = said.optBoolean("confirmed")
        val sure = if (confirmed) "for the whole film" else "not yet sure"
        Log.i(SUBTITLE_LOG, if (next == null) "${if (confirmed) "right" else "no fit"} $by, ${took(mine)}"
            else "fitted $by, ratio ${next.ratio}, shift ${next.offset} ms, $sure, ${took(mine)}")
        // One that waits is dropped when more of the film does not give it (#5457).
        mine.held = next.takeIf { it != previous }
        if (mine.held != null) {
            if (confirmed) release(mine) else hold(mine, SystemClock.elapsedRealtime())
        }
        if (confirmed) {
            stop("the time is right")
            keep()
            changed()
        } else goOn(mine)
    }

    /** One more part may show that it is another one: it waits, unless none is coming. */
    private fun hold(mine: Search, since: Long) {
        if (search !== mine || mine.held == null) return
        if (reading?.stands != false || SystemClock.elapsedRealtime() - since >= HELD_MS) release(mine)
        else main.postDelayed({ hold(mine, since) }, HELD_STEP_MS)
    }

    /** Applies the fit that waited. */
    private fun release(mine: Search) {
        val next = mine.held ?: return
        mine.held = null
        val text = pair?.second?.format?.id
        move(next.takeUnless { it.ratio == 1.0 && it.offset == 0L }) { !left && !undone && !reference.sure && pair?.second?.format?.id == text }
    }

    /** The next play of the file has this time from its first line (#5463). One she asked for again is for this play alone. */
    private fun keep() {
        val subtitle = playback.subtitleOf(pair?.second?.format?.id) ?: return
        if (!left && !undone && playback.askedAgainAt(subtitle) == null) playback.keepTime(subtitle, fit ?: SpeechFit(1.0, 0))
    }

    /** As no line shows. The first time is told, and later only a change she would see. */
    private fun move(next: SpeechFit?, wanted: () -> Boolean) {
        fit = next
        playback.betweenLines {
            if (!wanted() || fit != next) return@betweenLines
            val before = playback.fit
            playback.fit = next
            val at = position()
            val by = Math.abs((next?.shows(at) ?: at.toDouble()) - (before?.shows(at) ?: at.toDouble()))
            if (next != before && (!moved && next != null || by > SMALL_MS)) told(Switch.Synced)
            moved = true
            changed()
        }
    }

    private fun position() = playback.late?.player?.currentPosition ?: playback.positionMs

    /** The first part, once the file's own lines had their time to answer. */
    private fun readAhead(mine: Search) {
        if (search !== mine || readAll || inParts) return
        if (reference.asking) return Unit.also { main.postDelayed({ readAhead(mine) }, READ_AFTER_MS) }
        val audio = pair?.first?.format?.id?.substringAfterLast(':') ?: return
        if (reading == null) reading = ahead?.invoke(audio) { unwanted }
        goOn(mine)
    }

    /** What is new is asked about first: it may be all there is to know. */
    private fun goOn(mine: Search) {
        consider()
        val from = reading ?: return
        if (search !== mine || busy || mine.pending) return
        busy = true
        val at = position()
        reader.execute {
            val got = from.next(at)
            main.post { read(from, got) }
        }
    }

    private fun read(from: SpeechAhead, more: List<SpokenStretch>) {
        busy = false
        // It was let go meanwhile.
        if (reading !== from) return reader.execute(from::close)
        if (more.isNotEmpty()) {
            more.forEach(speech::add)
            parts++
            MeasureProbe.part(parts, position(), more.sumOf { it.spans.size })
        }
        val mine = search
        if (from.over != null || mine == null) letGo(if (mine == null) "nothing listens" else from.over)
        if (mine == null) return
        if (readAll) release(mine)
        goOn(mine)
    }

    private fun letGo(why: String?) {
        readAll = true
        val from = reading ?: return
        reading = null
        Log.i(SUBTITLE_LOG, "no more is read ahead, $why, ${from.cost}")
        // It may close a connection. One that is being read closes as it ends.
        if (!busy) reader.execute(from::close)
    }

    fun cue(timeUs: Long, visible: Boolean) {
        if (search != null && timeUs >= 0) observed?.update(timeUs / 1000, visible)
    }

    fun state(formatId: String?): SyncState? {
        val text = pair?.second ?: return null
        if (formatId != text.format.id) return null
        return when {
            undone -> SyncState.RAW
            sure || known || playback.fit != null -> SyncState.SYNCED
            // Also once it is not listened for any more, so that she can ask for it again.
            speech.playedMs > 0 || search != null -> SyncState.PENDING
            else -> null
        }
    }

    /** The source goes. */
    fun leave() {
        stop("the source or the subtitle changed")
        left = true
        another.end()
        reference.end()
        unwanted = true
        letGo("the source changed")
    }

    fun reset(undo: Boolean) {
        // Asked for again while it holds, it is out of time here: only what plays from here on says why.
        if (!undo && !undone) {
            letGo("it was asked for again")
            stop("it was asked for again")
            speech = FilmSpeech(::heardMore)
        }
        undone = undo
        known = false
        reference.end()
        listen(keepFit = !undo)
    }

    private companion object {
        /** As the server takes them (`live-fit.ts`): less than this says nothing. */
        const val FEWEST_SPANS = 20
        const val LEAST_MS = 75_000L
        /** How much more is heard before it is asked again. */
        const val AGAIN_MS = 30_000L
        /** The film is listened to for so long at most. */
        const val LISTEN_MS = 30 * 60_000L
        const val READ_AFTER_MS = 15_000L
        /** A fit that is not sure waits for the reading ahead for so long at most, as the film may keep the network. */
        const val HELD_MS = 60_000L
        const val HELD_STEP_MS = 5_000L
        /** A change of less than this is not told. */
        const val SMALL_MS = 500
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
