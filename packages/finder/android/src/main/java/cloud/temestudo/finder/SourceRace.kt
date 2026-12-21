package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * After a source fails, the play prepares the next alternatives side by side (#2588, the port of
 * packages/finder/source-race.ts, #2575): up to two at once, best first, a failed one replaced by
 * the next. The best ready source starts; a worse one ready in the same language waits at most
 * [GRACE_MS] for a better one still preparing, and starts sooner if that one fails. What lost is
 * cancelled, and a late answer changes nothing. SourceRaceTest replays the web's timelines.
 *
 * Single-threaded: [start], [cancel], each `prepare` answer and each timer run on one thread (the
 * main looper in the player).
 */
internal class SourceRace<C, T>(
    /** Best first, as the resolver ranked them. */
    private val candidates: List<C>,
    /** Gets a candidate ready to start; answers once, with a failure when it will not open. */
    private val prepare: (candidate: C, cancel: RaceCancel, done: (Result<T>) -> Unit) -> Unit,
    private val sameLanguage: (C, C) -> Boolean,
    private val timers: RaceTimers,
    /** A failure of the provider or the account as a whole, not of a file: the race stops with it. */
    private val fatal: (Throwable) -> Boolean = { false },
    /** Told of each candidate that failed, as it fails. */
    private val failed: (C, Throwable) -> Unit = { _, _ -> },
    /** Told once a ready candidate starts waiting for a better one. */
    private val waiting: (C) -> Unit = {},
    /** The winner and what it prepared, or why none won ([RaceExhausted], a fatal failure, a cancel). */
    private val finished: (Result<Pair<C, T>>) -> Unit,
) {
    private sealed interface State<out T> {
        data object Idle : State<Nothing>
        data object Failed : State<Nothing>
        data class Preparing(val stop: RaceCancel) : State<Nothing>
        data class Ready<T>(val stop: RaceCancel, val value: T) : State<T>
    }

    private val states = MutableList<State<T>>(candidates.size) { State.Idle }
    private var done = false
    private var lastError: Throwable? = null
    private var graceOver = false
    private var timer: Any? = null

    fun start() {
        if (candidates.isEmpty()) finish(null, RaceExhausted(null)) else launch()
    }

    /** The play no longer wants a source: what is preparing is cancelled, later answers ignored. */
    fun cancel(reason: Throwable = RaceCancelled()) {
        if (!done) finish(null, reason)
    }

    private fun stopOf(state: State<T>) = when (state) {
        is State.Preparing -> state.stop
        is State.Ready -> state.stop
        else -> null
    }

    private fun finish(winner: Int?, error: Throwable?) {
        done = true
        timer?.let(timers::cancel)
        states.forEachIndexed { i, state -> if (i != winner) stopOf(state)?.cancel() }
        val won = winner?.let { states[it] } as? State.Ready<T>
        finished(if (won != null) Result.success(candidates[winner] to won.value) else Result.failure(error!!))
    }

    private fun start(i: Int) {
        val stop = RaceCancel()
        states[i] = State.Preparing(stop)
        var answered = false
        prepare(candidates[i], stop) { result ->
            if (done || answered) return@prepare
            answered = true
            result.fold({ value ->
                states[i] = State.Ready(stop, value)
                decide()
            }, { error ->
                states[i] = State.Failed
                if (fatal(error)) return@fold finish(null, error)
                lastError = error
                failed(candidates[i], error)
                decide()
                if (!done) launch()
            })
        }
    }

    // Counted again before each start: a `prepare` that answers at once may have started others.
    private fun launch() {
        for (i in states.indices) {
            if (done || states.count { stopOf(it) != null } >= PREPARED_AT_ONCE) break
            if (states[i] == State.Idle) start(i)
        }
    }

    private fun decide() {
        val ready = states.indexOfFirst { it is State.Ready }
        if (ready < 0) {
            if (states.all { it == State.Failed }) finish(null, RaceExhausted(lastError))
            return
        }
        val better = (0 until ready).filter { states[it] is State.Preparing }
        val held = better.any { !graceOver || !sameLanguage(candidates[it], candidates[ready]) }
        if (!held) return finish(ready, null)
        if (timer != null) return
        timer = timers.schedule(GRACE_MS) {
            graceOver = true
            if (!done) decide()
        }
        waiting(candidates[ready])
    }

    companion object {
        /** How long a ready source waits for a better one in its language. */
        const val GRACE_MS = 5_000L
        /** Alternatives prepared at once. */
        const val PREPARED_AT_ONCE = 2
    }
}

/** Cancels one candidate's preparation; what registered runs once, at once if already cancelled. */
internal class RaceCancel {
    @Volatile var cancelled = false
        private set
    private val listeners = mutableListOf<() -> Unit>()

    fun onCancel(run: () -> Unit) {
        val now = synchronized(this) { cancelled.also { if (!it) listeners += run } }
        if (now) run()
    }

    fun cancel() {
        val running = synchronized(this) {
            if (cancelled) return
            cancelled = true
            listeners.toList().also { listeners.clear() }
        }
        running.forEach { it() }
    }
}

internal interface RaceTimers {
    fun schedule(ms: Long, run: () -> Unit): Any
    fun cancel(handle: Any)
}

/** No candidate opened: [cause] is the last failure. */
internal class RaceExhausted(cause: Throwable?) : Exception("exhausted", cause)

/** The play stopped the race. */
internal class RaceCancelled : Exception("cancelled")

/** What the loading screen says while a ready source waits for a better one (the web's `READY_WAIT`). */
internal const val READY_WAIT = "Uma fonte já está pronta. Esperando alguns segundos por uma melhor"

/** Why the resolver gave no file for a candidate: its code (`no_source`, `preparing`, `invalid_key`...). */
internal class AlternativeFailure(val code: String) : Exception(code)

/** Failures of one file: the race moves on. Any other stops it, and the resolver's own step goes on. */
internal val FILE_FAILURES = setOf("no_source", "preparing", "file_restricted")

/**
 * The files a failed play prepares side by side (#2588), from the resolver's answer [data]: each
 * file of `sourceDetails` once, best first, among its `sources`, but the one that failed ([failed],
 * its number), those already [excluded] and those above the [cap]. In a language the play [wanted]
 * (hers or the profile's, before it ran out) only files in it take part.
 */
internal fun raceCandidates(data: JSONObject, failed: Int, excluded: Set<String>, cap: Int, wanted: String?): List<JSONObject> {
    val sources = data.optJSONArray("sources") ?: return emptyList()
    val choices = List(sources.length()) { sources.optInt(it) }.toSet()
    val details = data.optJSONArray("sourceDetails") ?: return emptyList()
    val failedFile = data.optString("fileId")
    val seen = mutableSetOf<String>()
    return List(details.length()) { details.optJSONObject(it) }.filterNotNull().filter { d ->
        val file = d.optString("fileId")
        val next = d.optInt("next")
        file.isNotBlank() && file != failedFile && file !in excluded && next != failed && next in choices &&
            (cap <= 0 || d.optInt("resolution") <= cap) &&
            (wanted == null || speaksLanguage(d.optJSONArray("audio"), wanted)) && seen.add(file)
    }.sortedBy { it.optInt("next") }
}

/** Whether one of [audio]'s tags is in [language], by its base (`pt-BR` speaks `pt`). */
internal fun speaksLanguage(audio: JSONArray?, language: String): Boolean {
    fun base(tag: String) = tag.trim().lowercase().substringBefore('-').substringBefore('_')
    val wanted = base(language)
    return audio != null && wanted.isNotEmpty() && (0 until audio.length()).any { base(audio.optString(it)) == wanted }
}
