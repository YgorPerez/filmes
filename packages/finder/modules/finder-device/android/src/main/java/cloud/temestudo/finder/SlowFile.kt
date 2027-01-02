package cloud.temestudo.finder

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.Player
import kotlin.math.abs
import org.json.JSONObject

// A file that arrives slower than it plays gives way to another before the film stops (#4999, spec #4998). The numbers
// and the cases are the site's too: packages/finder/slow-arrival-golden.json, read by SlowFileTest.

/** How long the film is looked at before its file is called slow. */
internal const val SLOW_WINDOW_MS = 8_000L
/** What another file usually takes to be ready beside the film. */
internal const val OTHER_READY_MS = 20_000L
/** What it takes of that once its link is there: a link may take a window. */
internal const val OTHER_OPENS_MS = OTHER_READY_MS - SLOW_WINDOW_MS
/** What the other file holds before it takes over. */
internal const val CANDIDATE_HELD_MS = 4_000L
/** How much the paused trial loads before resting. */
internal const val TRIAL_BUFFER_MS = 8_000
/** How many files of a quality are tried in the place of one, and for how long: then the next quality down has the same,
 * once (#5000), and after it the network is slow, not the file. */
internal const val SLOW_FILES_TRIED = 3
/** How many files of the quality below get their links and first bytes beside the search of its own (#5304), so one bad file
 * costs no time: one that brought nothing in a window has another beside it, and this many are asked for in all. */
internal const val SLOW_BELOW_READY = 2
internal const val SLOW_BELOW_ASKED = 5
/** With no byte for this long, a file on trial gives way to another of its quality whose host already answered. */
internal const val SLOW_SILENT_MS = 4_000L
internal const val SLOW_LIMIT_MS = 60_000L
/** A copy that did not take over is opened again beside the film after this long, then twice as long, up to
 * [RETURN_STEADY_MS]: each opening takes the network from the film (#6240). */
internal const val COMPARE_AGAIN_MS = 30_000L
/** How much a copy reads on mobile data to show that it keeps up: nothing is compared there. */
internal const val BRIEF_BUFFER_MS = 5_000
/** The link of a copy kept for the stop is asked for anew after this long: one that nobody reads is good for half an hour. */
internal const val KEPT_LINK_MS = 600_000L
/** A return that lasts this long ended the trouble. One that falls before it failed, and no other begins for as long. */
internal const val RETURN_STEADY_MS = 600_000L
/** The wait doubles up to here, or a long film would have no other return. */
internal const val RETURN_MOST_MS = 1_200_000L
/** The first wait after a return to what she picked that fell, as `HERS_MS` on the site. */
internal const val HERS_MS = 60_000L
/** What a player holds when nothing keeps it from reading, as on the site. */
internal const val PLENTY_MS = OTHER_READY_MS + SLOW_WINDOW_MS
/** Read for this long and still behind, a file on trial has the next one asked for (#5304): most that keep up are never
 * behind for so long. */
internal const val SLOW_BEHIND_MS = 2_000L
/** With less than this held, the film's own reading comes before the other file's: another is looked for in time to
 * leave it this much. */
internal const val FILM_LITTLE_MS = 5_000L
internal const val FILM_FIRST_WINDOW_MS = 3_000L
/** Of the pace it had alone: with less, the other file takes the network from it. */
internal const val FILM_FIRST_SHARE = .75
/** How far a file's length may be from the one of the film in play: the film at the pace of European TV is 4% shorter, and
 * one with no credits a little more. */
internal const val FILM_LENGTH_SHARE = .1

/** Whether a file of [lasts] ms is not the [film] in play, now [at] a place this file may not have: it would end early, or
 * begin over. A length nobody knows says nothing. */
internal fun lastsOther(lasts: Long, film: Long?, at: Long): Boolean {
    if (lasts <= 0) return false
    return lasts <= at || film != null && abs(lasts - film) > film * FILM_LENGTH_SHARE
}

private fun speaks(file: JSONObject, voice: String?) = voice != null && speaksLanguage(file.optJSONArray("audio"), voice)

/** Those of [files] with the [height] of the slow one, in the language she hears: none when nobody knows one of the two. */
internal fun ofQuality(files: List<JSONObject>, height: Int?, voice: String?) =
    files.filter { height != null && it.optInt("resolution") == height && speaks(it, voice) }

/** The next quality down from [height] that [files] have in her language; one of unknown quality is none. */
internal fun nextDown(files: List<JSONObject>, height: Int?, voice: String?): Int? =
    files.filter { speaks(it, voice) }.map { it.optInt("resolution") }.filter { height != null && it in 1 until height }.maxOrNull()

/** A [file] as slow as the film whose place none of the [listed] ones could take: it stays while the list brings no other. */
internal class KeptFile(private val file: String, listed: Collection<SourceDetail>) {
    private val ready = listed.filterNot { it.toFetch }.mapNotNull { it.fileId }.toSet()

    fun stays(file: String, listed: () -> Collection<SourceDetail>) = file == this.file &&
        listed().all { it.fileId == null || it.fileId == file || it.toFetch || it.fileId in ready }
}

/** How fast a film arrives, by where what is held of it ends: seconds of film a second. */
private class FilmPace(private val windowMs: Long) {
    private val looks = ArrayDeque<Pair<Long, Long>>()

    fun clear() = looks.clear()

    fun look(now: Long, end: Long) {
        // What it held is gone, as when the same file is opened again. Media3 guesses the place between two answers of its
        // own: a little back is only that (#5290).
        if (looks.isNotEmpty() && end < looks.last().second - StutterWatch.BACK_MS) clear()
        looks += now to end
        while (looks.size > 1 && looks[1].first <= now - windowMs) looks.removeFirst()
    }

    fun surplus(now: Long, speed: Float) =
        (rate(now) ?: 0.0) >= speed * UPGRADE_SPARE && (rate(now, windowMs / 2) ?: 0.0) >= speed * UPGRADE_SPARE

    /** Since [ago], or none before the whole window was seen. */
    fun rate(now: Long, ago: Long = windowMs): Double? {
        if (looks.isEmpty() || now - looks.first().first < windowMs) return null
        val from = looks.last { it.first <= now - ago }
        return (looks.last().second - from.second).toDouble() / (now - from.first)
    }
}

/** Whether the film arrived as fast as it plays, with enough held: `parked` in packages/finder/slow-change.ts. Until a whole window
 * says otherwise it stays as it was, through a jump and while the player rests. */
internal class FilmArrival {
    private val pace = FilmPace(SLOW_WINDOW_MS)
    private var last = 0L
    var well = false
        private set

    fun jumped() = pace.clear()

    fun look(now: Long, at: Long, held: Long, speed: Float, reads: Boolean) {
        if (!reads || now - last > SLOW_WINDOW_MS / 2) pace.clear()
        last = now
        if (!reads) return
        pace.look(now, at + held)
        val rate = minOf(pace.rate(now) ?: return, pace.rate(now, SLOW_WINDOW_MS / 2) ?: return)
        well = rate >= speed && (well || held >= OTHER_OPENS_MS * speed)
    }
}

/** Whether a film holds all that its player reads ahead: `FullFilm` in packages/finder/slow-file.ts. The player then reads in
 * bursts, or rests: the most it held in a window is compared with the most it held in the one before. */
internal class FullFilm {
    private val looks = ArrayDeque<Pair<Long, Long>>()

    fun look(now: Long, held: Long, left: Long?, speed: Float): Boolean {
        val last = looks.lastOrNull()?.first
        if (held < PLENTY_MS * speed || left != null && left <= held + SLOW_WINDOW_MS || last != null && now - last !in 0..SLOW_WINDOW_MS / 2)
            looks.clear()
        if (held < PLENTY_MS * speed) return false
        looks += now to held
        while (looks.size > 1 && looks[1].first <= now - 2 * SLOW_WINDOW_MS) looks.removeFirst()
        if (now - looks.first().first < 2 * SLOW_WINDOW_MS) return false
        val (before, lately) = looks.partition { it.first < now - SLOW_WINDOW_MS }
        return lately.maxOf { it.second } >= before.maxOf { it.second } - 1_000 * speed
    }
}

/** A second link must earn its place while the first is in flight. */
internal class ComparisonBudget {
    private val pace = FilmPace(SLOW_WINDOW_MS)
    private var previous: Long? = null
    private var last: Long? = null

    fun reset() {
        pace.clear()
        previous = null
        last = null
    }

    /** [mayRest]: a player with plenty ahead falls a little while it rests, and one link still fits beside it. */
    fun look(now: Long, at: Long, held: Long, speed: Float, mayRest: Boolean = false): Int {
        val falling = held < (previous ?: held)
        if (falling && mayRest && held >= PLENTY_MS * speed) {
            reset()
            return 1
        }
        if (falling || held < OTHER_READY_MS * speed || last?.let { now - it > SLOW_WINDOW_MS / 2 } == true) {
            reset()
            return 0
        }
        previous = held
        last = now
        pace.look(now, at + held)
        return if (pace.surplus(now, speed)) 2 else 1
    }
}

/** Looked at twice a second while a film plays. */
internal class SlowFileWatch(private val constrained: Boolean = false) {
    private val pace = FilmPace(SLOW_WINDOW_MS)
    private var last: Long? = null
    private var warned = false
    private var ready = OTHER_READY_MS
    /** The pace the file had when it was last found slow. */
    var rate = 0.0
        private set

    private var since: Long? = null

    /** Time from warning to successful handoff, including failed attempts. */
    fun prepared(ms: Long) {
        again()
        ready = ms.coerceIn(SLOW_WINDOW_MS, if (constrained) OTHER_READY_MS else 2 * OTHER_READY_MS)
    }

    fun again() {
        since = null
        last = null
        warned = false
        pace.clear()
    }

    private val full = FullFilm()
    fun full(now: Long, held: Long, left: Long?, speed: Float) = full.look(now, held, left, speed)

    private var windows = 1

    /** A failed return requires another uninterrupted delivery window on the next attempt. */
    fun delayedReturn() {
        since = null
        windows = minOf(4, windows + 1)
    }

    /** A return that lasted leaves nothing to be careful about. */
    fun returned() { windows = 1 }

    /** Same two-window return threshold as SlowFileWatch on the site. */
    fun headroom(now: Long, held: Long, left: Long?, speed: Float): Boolean {
        if (!pace.surplus(now, speed) || left != null && left <= held) {
            since = null
            return false
        }
        val start = since ?: now.also { since = it }
        return now - start >= SLOW_WINDOW_MS * windows && held >= OTHER_READY_MS * speed
    }

    /**
     * Whether little of what is [held] ahead of [at] would be left as another file gets ready. [left] is the film left from [at], or
     * null when nobody knows. A look that does not count, as when she paused or the player rests, starts the window again.
     */
    fun slow(now: Long, at: Long, held: Long, left: Long?, speed: Float, counts: Boolean, defer: Boolean = false): Boolean {
        if (!counts) {
            again()
            return false
        }
        // Never count a gap as zero delivery, or keep a burst of callbacks after resume.
        last?.let {
            val gap = now - it
            if (gap < 0 || gap > SLOW_WINDOW_MS / 2) again()
            else if (gap < (if (constrained) 250L else 125L)) return false
        }
        last = now
        pace.look(now, at + held)
        // The end of the window alone tells one that recovered.
        val whole = pace.rate(now) ?: return false
        val recent = checkNotNull(pace.rate(now, SLOW_WINDOW_MS / 2))
        rate = maxOf(whole, recent)
        if (minOf(whole, recent) >= speed) warned = false
        val loses = speed - rate
        if (loses <= 0 || warned || defer) return false
        warned = (held - FILM_LITTLE_MS) / loses < ready && (left == null || left / speed > held / loses)
        return warned
    }
}

/** For how long the film has played, whatever the clock says: a pause, a stop or a gap between two looks adds nothing. */
internal class PlayTime {
    private var last: Long? = null
    var ms = 0L
        private set

    fun look(now: Long, plays: Boolean): Long {
        last?.let { if (plays && now - it in 0..SLOW_WINDOW_MS / 2) ms += now - it }
        last = now.takeIf { plays }
        return ms
    }
}

/** When the play may go back up (SlowFiles in packages/finder/slow-change.ts): one that fell counts as a failed trial, and
 * as more than one, since she saw both changes. Going down never waits. Every time is of [PlayTime]. */
internal class SlowReturns {
    private var risenAt: Long? = null
    private var height = 0
    private var hers: String? = null
    private var delay = 0L
    private var until = 0L

    /** [hers]: the file, when it is what she picked. The play goes back to that sooner, and the wait grows up to the same (#6253). */
    fun rose(now: Long, height: Int, hers: String? = null) {
        risenAt = now
        this.height = height
        this.hers = hers
    }

    /** What plays now is [file], of [height]. Whether the last return has just been found to last. */
    fun look(now: Long, height: Int?, file: String? = null): Boolean {
        val at = risenAt ?: return false
        val lasted = now - at >= RETURN_STEADY_MS
        if (!lasted && (hers ?: file) == file && (height == null || height >= this.height)) return false
        risenAt = null
        delay = when {
            lasted -> 0
            hers != null -> (delay * 2).coerceIn(HERS_MS, RETURN_STEADY_MS)
            else -> (delay * 2).coerceIn(RETURN_STEADY_MS, RETURN_MOST_MS)
        }
        until = now + delay
        return lasted
    }

    /** What she picks says nothing of the return. */
    fun picked() { risenAt = null }

    fun waits(now: Long) = now < until
}

/** How long what failed [times] in a row waits for its next turn. */
internal fun nextTurn(times: Int) = (COMPARE_AGAIN_MS shl (times - 1).coerceIn(0, 5)).coerceAtMost(RETURN_STEADY_MS)

/** Until when what did not take over is not opened again, ever more apart. */
internal open class Retries {
    var turns = 0
        private set
    private var until = 0L

    /** [again]: a later moment may still do. */
    fun failed(now: Long, again: Boolean = true) {
        turns++
        until = if (again) now + nextTurn(turns) else Long.MAX_VALUE
    }

    fun waits(now: Long) = now < until
}

/** Of the copies beside the film of [from], since none could prove its scene. */
internal class ComparisonWait(val from: Any) : Retries() {
    private val compared = mutableMapOf<String, Int>()
    fun saw(file: String) { compared[file] = times(file) + 1 }
    fun times(file: String) = compared[file] ?: 0
}

/** Of each copy with a better picture than the film, to improve it or to go back up, by [PlayTime]. What failed is forgotten
 * with the title, with what she picks, and on another network: a good moment of the same one is no news. */
internal class RiseRetries {
    private val files = mutableMapOf<String, Retries>()
    private var failures = 0
    private var until = 0L
    private var network: String? = null

    fun failed(file: String, now: Long) {
        files.getOrPut(file, ::Retries).failed(now)
        failures++
        // A few copies have their first turn at once. However many there are, the next ones come ever more apart.
        if (failures >= SLOW_FILES_TRIED)
            until = maxOf(until, now + nextTurn(failures - SLOW_FILES_TRIED + 1))
    }

    /** On a device with no second decoder no copy ever proves that it is the film. */
    fun neverProves() { until = Long.MAX_VALUE }

    /** It took over: what it failed before counts no more. */
    fun rose(file: String) { files -= file }

    fun turns(file: String) = files[file]?.turns ?: 0

    /** No copy may have a turn. */
    fun rests(now: Long) = now < until

    fun waits(file: String, now: Long) = rests(now) || files[file]?.waits(now) == true

    fun forget() {
        files.clear()
        failures = 0
        until = 0
    }

    /** On [network], the Wi-Fi it plays by: copies are only opened there, so time away from it says nothing. */
    fun on(network: String?) {
        // What was last seen may still be the mobile data it has just left.
        if (network == null || network == "cellular" || network == this.network) return
        if (this.network != null) forget()
        this.network = network
    }
}

/** How long the film goes on by itself while others are tried in its place (#5304). [before] is its pace alone. */
internal class FilmTime(before: Double) {
    private val pace = FilmPace(SLOW_WINDOW_MS)
    private var rate = before
    var held: Long? = null
        private set
    private var speed = 1f
    var stands = false
        private set
    /** It stood as others began to be looked for, and has stood since. */
    private var stood = true
    /** It stopped while others were tried: the quality below has its turn. One that stood from the start still has a first
     * try at its own. */
    val stopped get() = stands && !stood

    fun look(now: Long, at: Long, held: Long, speed: Float, stands: Boolean) {
        this.held = held
        this.speed = speed
        this.stands = stands
        if (!stands) stood = false
        pace.look(now, at + held)
        pace.rate(now)?.let { rate = maxOf(it, checkNotNull(pace.rate(now, SLOW_WINDOW_MS / 2))) }
    }

    /** Whether it lasts for one more whole try at its quality, which would begin [after] ms from now. */
    fun fits(after: Long = 0) = lasts(OTHER_READY_MS + after)

    /** Whether it goes on for that many [ms] as it arrives now. */
    fun lasts(ms: Long): Boolean {
        val held = held
        if (stands || held == null) return !stands
        val loses = speed - rate
        return loses <= 0 || held / loses >= ms
    }
}

private const val READING_MS = 2_000L
// Observe at least one web interval after the opening, even on faster polling players.
private const val FRESH_MS = 500L

/** Same decoded preview as slow-file.ts. Change revision on every seek or track change. */
internal data class PreviewPlace(val atMs: Long, val revision: Long, val original: String, val network: String, val extraBytes: Long)
internal data class PreviewSample(val ms: Long, val audioMs: Long?, val luma: String, val pcm: String)
internal data class PreviewCue(val start: Long, val end: Long, val text: String)
internal data class PreviewCaptions(val language: String, val cues: List<PreviewCue>)
internal data class PreviewEvidence(val edition: String, val language: String, val role: String,
    val captions: PreviewCaptions?, val samples: List<PreviewSample>)

private val lumaHex = Regex("[a-f0-9]{96}")
private val pcmHex = Regex("[a-f0-9]{128}")

private fun compareMedia(place: PreviewPlace, film: PreviewEvidence, candidate: PreviewEvidence): String {
    if (film.edition.isBlank() || film.edition != candidate.edition) return "edition"
    if (!Regex("[a-z]{2,3}").matches(place.original) || place.original in listOf("und", "mul", "zxx") ||
        listOf(film, candidate).any { it.language != place.original || it.role != "original" }) return "audio"
    val frames = film.samples
    // One frame of the 4 fps control on either side. Distant motion cannot prove this cut.
    val at = frames.indexOfFirst { it.ms == place.atMs }
    if (frames.size != candidate.samples.size || at <= 0 || at >= frames.lastIndex) return "scene"
    val before = frames[at - 1]
    val after = frames[at + 1]
    if (place.atMs - before.ms !in 1L..250L || after.ms - place.atMs !in 1L..250L) return "scene"
    frames.forEachIndexed { i, frame ->
        val other = candidate.samples[i]
        if (frame.ms < 0 || (i > 0 && frame.ms <= frames[i - 1].ms) || frame.ms != other.ms ||
            !lumaHex.matches(frame.luma) || frame.luma != other.luma) return "scene"
        if (frame.audioMs != frame.ms || other.audioMs != other.ms) return "audio"
        if (!pcmHex.matches(frame.pcm) || frame.pcm != other.pcm) return "audio"
    }
    val active = film.captions
    if (active != candidate.captions) return "captions"
    if (active != null && (active.language.isBlank() ||
        active.cues.any { it.start < 0 || it.end <= it.start || it.text.isBlank() })) return "captions"
    // A quiet or static interval cannot prove alignment. A later window may have dialogue and motion.
    if (before.luma == frames[at].luma && after.luma == frames[at].luma ||
        frames.any { frame -> frame.pcm.all { it == '0' } } ||
        active != null && active.cues.none { place.atMs in it.start until it.end }) return "unknown"
    return "aligned"
}

/** Whether the file got ready beside the film would keep up in its place. */
internal class CandidatePace(private val restoring: Boolean = false) {
    @Volatile private var generation = 0L

    fun canPreview(place: PreviewPlace) = place.extraBytes >= 0 &&
        (place.extraBytes == 0L || place.network == "wifi" || place.network == "wired")

    fun preview(place: PreviewPlace): (PreviewPlace, PreviewEvidence?, PreviewEvidence?) -> String {
        val started = generation
        return { now, film, candidate ->
            when {
                !canPreview(place) || !canPreview(now) -> "network"
                place.revision < 0 || started != generation || place.revision != now.revision || place.atMs != now.atMs ||
                    place.original != now.original -> "stale"
                film == null || candidate == null -> "unknown"
                else -> compareMedia(now, film, candidate)
            }
        }
    }

    private var last: Pair<Long, Long>? = null
    private var arrived = 0.0
    private var took = 0L
    private var sustained = 0L
    /** Seeking invalidates the sample, never the attempt budget. */
    private var active = 0L
    /** For how long the reader rested with nothing new, and whether it was held back since it last read: it takes a while to
     * begin again, and is no full one meanwhile (#5886). */
    private var rested = 0L
    private var heldBack = false
    private var budget = SLOW_WINDOW_MS
    private var speed = 1f
    /** The opening range defers speculative requests but cannot qualify a file. */
    val fast get() = if (took == 0L) (last?.second ?: 0L) > 0 else arrived > 0 && arrived >= took * speed
    /** It would keep up no better so far, and is likely to be left. */
    val behind get() = took >= SLOW_BEHIND_MS && !fast
    /** Only more reading can tell whether it arrives well: held back now, it would wait until the film stops (#5886). A host
     * may pause between two reads, so one that is behind has the same time as any other to show it. */
    val needsProof get() = (last?.second ?: 0L) > 0 && sustained < FRESH_MS && (fast || took < SLOW_BEHIND_MS)
    val silent get() = (last?.second ?: 0L) == 0L && arrived == 0.0
    /** How long it still has to keep up. */
    val left get() = (budget - active).coerceAtLeast(0)
    /** None while nobody knows. */
    @Volatile var keeps: Boolean? = null
        private set

    /** It reads from another place now. */
    @Synchronized fun sent() {
        generation++
        last = null
        keeps = null
        arrived = 0.0
        took = 0
        sustained = 0
        rested = 0
        heldBack = false
    }

    /** It holds [held], and waits where it is: its place is only known once it opened. The time it [waits] for the film's own reading is not its own. */
    @Synchronized fun look(now: Long, held: Long, speed: Float, waits: Boolean, full: Boolean, foregroundMs: Long = Long.MAX_VALUE) {
        val before = last
        last = now to held
        this.speed = speed
        keeps = null
        // Nothing more arrives until the film stops, so what came before decides (#5886). An opening burst alone proves nothing.
        if (waits) {
            heldBack = true
            rested = 0
            if (fast && took > 0 && held >= CANDIDATE_HELD_MS && (sustained > 0 || full) && !(restoring && active < SLOW_WINDOW_MS)) keeps = true
            return
        }
        val previous = before?.second ?: 0L
        val came = if (previous > 0) held - previous else 0L
        // With little held and more on its way, the reader only paused between two reads (#5886).
        val capped = full && held > 0 && (held >= CANDIDATE_HELD_MS || came <= 0)
        var filling = false
        if (before != null && previous > 0) {
            val elapsed = now - before.first
            active += elapsed
            // Count the last delivery into a full buffer, never time spent at rest: it filled at some point of the interval (#5886).
            if (!capped || came > 0) {
                arrived += came.coerceAtLeast(0)
                filling = capped && arrived < (took + elapsed) * speed
                took += if (filling) minOf(elapsed, (came / speed).toLong()) else elapsed
                if (previous >= CANDIDATE_HELD_MS) sustained += elapsed
                else {
                    // A split opening can leave a deficit but cannot earn a surplus.
                    sustained = 0
                    if (held >= CANDIDATE_HELD_MS) arrived = minOf(arrived, (took * speed).toDouble())
                }
            }
        }
        if (!full || came > 0) {
            rested = 0
            heldBack = false
        } else if (before != null && previous > 0) rested += now - before.first
        if (restoring && active < SLOW_WINDOW_MS) return
        if (capped) {
            // It may only pause between two reads: the next look tells whether it rests (#5886).
            if (filling) return
            val well = arrived >= took * speed
            if (held >= CANDIDATE_HELD_MS) keeps = well
            else if (well && rested >= (if (heldBack) READING_MS else FRESH_MS)) keeps = true
            else if (active >= budget) keeps = false
            return
        }
        // Foreground time is what remains at the end of this interval.
        val opening = previous < CANDIDATE_HELD_MS && held >= CANDIDATE_HELD_MS && active < budget
        if (!restoring && held >= CANDIDATE_HELD_MS && foregroundMs != Long.MAX_VALUE)
            budget = minOf(budget, active + (foregroundMs / speed).toLong())
        // Even a stalled film needs one reading after the opening baseline.
        if (previous == 0L || opening) return
        val due = active >= budget
        if (came > 0 && fast && held >= CANDIDATE_HELD_MS && sustained > 0 && (took >= READING_MS && sustained >= FRESH_MS || due)) keeps = true
        // Little film left cuts the time of one that is behind, not of one that arrives well (#5886).
        else if (due && !(fast && active < SLOW_WINDOW_MS)) keeps = false
    }
}

/** The film reads before the file that gets ready beside it, which must not be what stops it. [before] is the film's pace alone. */
internal class FilmFirst(private val before: Double) {
    private val pace = FilmPace(FILM_FIRST_WINDOW_MS)
    var foregroundMs = Long.MAX_VALUE
        private set
    /** The other file reads no more for now. */
    @Volatile var waits = false
        private set

    fun look(now: Long, at: Long, held: Long, stands: Boolean, needsProof: Boolean = false) {
        foregroundMs = held
        pace.look(now, at + held)
        val lost = pace.rate(now)?.let { it < before * FILM_FIRST_SHARE } == true
        // Held back before its verdict, the other file could not take over until the film stops, whatever is held (#5886).
        waits = !stands && !needsProof && held < FILM_LITTLE_MS && (waits || lost)
    }

    /** The file that read beside the film is gone: what the film lost to it says nothing of the next one. */
    fun again() {
        pace.clear()
        waits = false
    }
}

/** A file that gets ready in the place of a slow one: it lets the film read [first], and is timed on its own reading. One
 * that lasts as [isOther] says is not the film. One [proven] kept up beside the film before it stopped. */
internal class SlowTrial(private val first: FilmFirst, val isOther: (Long) -> Boolean = { false }, private val restoring: Boolean = false, val proven: Boolean = false,
                         /** It reads no more than it takes to show that it keeps up. */ brief: Boolean = false,
                         private val speed: () -> Float) {
    /** It would not keep up either. */
    class TooSlow : FileTrial.Stuck()

    /** It is not as long as the film: no other way to open it would help. */
    class WrongLength : Exception()

    private val pace = CandidatePace(restoring)
    val mostMs = if (brief) BRIEF_BUFFER_MS else TRIAL_BUFFER_MS
    var compare: ((FileBeside.Shown, RaceCancel) -> Unit)? = null
    /** A new position needs a baseline sample and another reading within the original budget. */
    val readingMs get() = (if (restoring) left else minOf(left, READING_MS)) + LOOK_MS
    val waits get() = first.waits
    val keeps get() = pace.keeps
    val fast get() = pace.fast
    val behind get() = pace.behind
    /** It holds too little from where the film is: held back, one that arrives well would never have enough (#5886). */
    @Volatile var lacks = false
    val needsProof get() = pace.needsProof || lacks && pace.fast
    val silent get() = pace.silent
    val left get() = pace.left

    // The opening range can give the decoder time for a picture, never a verdict.
    private var pictureUntil: Long? = null
    val waitsForPicture get() = fast || SystemClock.elapsedRealtime() < (pictureUntil ?: 0L)

    fun sent() {
        pictureUntil = null
        pace.sent()
    }

    fun look(player: Player) {
        val held = player.totalBufferedDuration
        // Load control can reach its limit before Media3 publishes the idle state.
        // One that waits for the film does not load either, and is full only at that limit. After a seek its decoder may still
        // be on its way to the picture, and nothing more arrives (#5886).
        look(held, full = held >= mostMs || !player.isLoading && !waits && player.playbackState == Player.STATE_READY)
    }

    fun look(held: Long, full: Boolean) {
        val now = SystemClock.elapsedRealtime()
        val rate = speed()
        if (held > 0 && pictureUntil == null) pictureUntil = now + (held / rate).toLong()
        pace.look(now, held, rate, waits, full, first.foregroundMs)
    }

    private val main = Handler(Looper.getMainLooper())
    private var looks: Runnable? = null

    /** Looks at [player] until [stop], and tells once that it would not keep up. With no [film] left, any that opens will do. */
    fun start(player: Player, film: () -> FilmPlace?, tooSlow: () -> Unit) {
        looks?.let(main::removeCallbacks)
        looks = object : Runnable {
            override fun run() {
                look(player)
                if (keeps == false && film() != null) tooSlow() else main.postDelayed(this, LOOK_MS)
            }
        }.also { main.postDelayed(it, LOOK_MS) }
    }

    fun stop() {
        compare = null
        looks?.let(main::removeCallbacks)
        looks = null
    }

    /** Whether it may take the place of the film, or of one that is gone. */
    fun mayEnter(film: FilmPlace?) = proven || keeps == true || film == null

    companion object {
        const val LOOK_MS = 250L
        /** Held whatever the film needs: with nothing held and nothing read, Media3 takes the player for broken. */
        const val LEAST_US = 1_000_000L
    }
}
