package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * A play gets its files ready side by side (#2588, #2699), best first, in two stages. A torrent
 * is first checked ([Check]): whether anyone shares it, up to [CHECKED_AT_ONCE] at once, each for at
 * most [CHECK_MS]. The best [PREPARED_AT_ONCE] that answered are prepared; what needs no check (a
 * Real-Debrid file) has a queue of its own, as long. One nobody answered for, or that may open [later],
 * gets a second check once every other failed. A torrent that sent nothing for [QUIET_MS] goes on without its
 * place, so the next one is prepared beside it, up to [openAtOnce] in all; from there on, one that had
 * [YIELD_MS] closes for each that waits (#3245).
 *
 * A source in the language the play wants ([wanted]) starts as soon as it is ready (#3243). Without one,
 * the best ready source starts: it waits for a better one in another language, and at most [GRACE_MS] for
 * one that is not, less if that one fails. What lost is cancelled, and a late answer
 * changes nothing. With [keepsOthers] the ones already preparing stay beside the winner, the best [BESIDE] of
 * them for as long as it plays ([settle]). When the winner stops moving, [hurry] looks for more beside it, and [lost] goes on with the one that is ready (#2780, #2819). SourceRaceTest replays
 * the web's timelines (packages/finder/source-race.ts), where every ready source waits.
 *
 * Single-threaded: [start], [cancel], each `prepare` answer and each timer run on one thread (the
 * main looper in the player).
 */
internal class SourceRace<C, T>(
    /** Best first, as the resolver ranked them. */
    first: List<C>,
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
    private val check: Check<C>? = null,
    /** Told how many files were tried without opening, each time one more was. */
    private val tried: (Int) -> Unit = {},
    private val checkedAtOnce: Int = CHECKED_AT_ONCE,
    private val preparedAtOnce: Int = PREPARED_AT_ONCE,
    private val keepsOthers: Boolean = false,
    /** A failure to prepare that a second try may mend. */
    private val later: (Throwable) -> Boolean = { false },
    /** Speaks the language the play wants: it starts as soon as it is ready (#3243). */
    private val wanted: (C) -> Boolean = { false },
    /** Torrents that prepare at once while nothing plays, the quiet ones too; no more than [preparedAtOnce], and those keep their places. */
    private val openAtOnce: Int = preparedAtOnce,
    /** Another way to a file that takes part by itself too: it may win, and its failure says nothing of the file or the play (#3245). */
    private val spare: (C) -> Boolean = { false },
    /** Comes from a server, whoever shares the file: ready, it goes before the others once a torrent stopped (#3628). */
    private val served: (C) -> Boolean = { false },
    /** Told of each candidate that began and that the player did not get, why, and when it began by [clock] (#5013). */
    private val left: (candidate: C, why: Throwable, since: Long) -> Unit = { _, _, _ -> },
    private val clock: () -> Long = { 0L },
    /** It was getting ready before this race began: it goes on at once, whatever its place. */
    private val underWay: (C) -> Boolean = { false },
    /** The tap of a play whose first picture one file opens alone, with one more beside it from [challengesAfter] on. */
    private val openingTap: Long? = null,
    /** The tap of a play with no picture yet: until [SlowStartWatch.SLOW_START_MS] after it, a ready file lower than
     * [needed] waits for one that high ([startsNow]). */
    private val tap: Long? = openingTap,
    private val height: (C) -> Int = { 0 },
    private val needed: Int = 0,
    /** Read at each look: the network may change while the play opens. */
    private val challengesAfter: () -> Long = { StallWatch.TROUBLE_MS },
    /** How many open at once in an opening from the first failure on. */
    private val afterFailure: Int = 1,
    /** The network counts what it brings, read at each request. */
    private val metered: () -> Boolean = { false },
    /** Sample the current decoder before handing a stalled opening to a ready alternative. */
    private val checkOpening: (() -> Unit)? = null,
    /** More than the network carries: ready, it gives [GRACE_MS] to a better one that is not and is getting ready (#5593). */
    private val heavy: (C) -> Boolean = { false },
) {
    /** The first stage: which candidates [needs] it, and [run], which answers once somebody shares the file. */
    class Check<C>(
        val needs: (C) -> Boolean,
        val run: (candidate: C, cancel: RaceCancel, done: (Result<Unit>) -> Unit) -> Unit,
    )

    private sealed interface State<out T> {
        data object Idle : State<Nothing>
        data object Failed : State<Nothing>
        /** Nobody answered, or sent anything, in time: checked again once every other failed. */
        data object Silent : State<Nothing>
        data class Checking(val stop: RaceCancel) : State<Nothing>
        data class Checked(val stop: RaceCancel) : State<Nothing>
        data class Preparing(val stop: RaceCancel) : State<Nothing>
        data class Ready<T>(val stop: RaceCancel, val value: T) : State<T>
        /** Handed to the player, the others kept beside it. */
        data class Playing<T>(val stop: RaceCancel, val value: T) : State<T>
    }

    /** Every file that takes part, the late ones ([join]) last. */
    private val candidates = first.toMutableList()
    private val states = MutableList<State<T>>(first.size) { State.Idle }
    private var done = false
    private val attempted = mutableSetOf<Int>()
    private var secondRound = false
    private var lastError: Throwable? = null
    private var graceOver = false
    /** How many more prepare at once than [preparedAtOnce], of those that need no check. */
    private var room = 0
    /** The last winner came from people sharing it, and stopped. */
    private var torrentStopped = false
    private var timer: Any? = null
    /** The wait of a [heavy] one, and whether it had it: each winner that stops gives it another. */
    private var heavyTimer: Any? = null
    private var heavyWaited = false
    /** Torrents preparing for [QUIET_MS] or longer, the oldest first, and those of them that had [YIELD_MS]. */
    private val quiet = linkedSetOf<Int>()
    private val yielding = mutableSetOf<Int>()
    private val watches = mutableMapOf<Int, List<Any>>()
    /** The winner is in trouble: others are looked for beside it. */
    private var hurried = false
    /** When each one on its way began. */
    private val began = mutableMapOf<Int, Long>()

    private fun leave(i: Int, why: Throwable) {
        val since = began.remove(i) ?: return
        if (!spare(candidates[i])) left(candidates[i], why, since)
    }

    private var challenger: Any? = null
    private var slots = 1
    private var comparisons: Int? = null

    /** Optional work has one shared allowance across torrent checks and direct links. */
    fun compare(limit: Int) {
        if (done || comparisons == limit) return
        comparisons = limit
        states.indices.filter { stopOf(states[it]) != null }.drop(limit).forEach(::release)
        launch()
    }
    private var openingPaused = false
    private var leader = -1
    /** When the one that plays got the decoder. */
    private var playingSince = 0L
    /** Since when it shows its frame and does not move. */
    private var frozenSince: Long? = null
    /** The wait of a ready file lower than [needed]. */
    private var lowTimer: Any? = null
    /** Gave their place while data still came: with nothing else ready they come back. */
    private val parked = mutableSetOf<Int>()

    /** Whether the one that plays may come back once it gives its place: the first time, and whenever a file that had no turn takes it. */
    val mayReturn get() = states.indexOfFirst { it is State.Playing } !in parked || states.indices.any(::isFresh)

    private fun isFresh(i: Int) = states[i] is State.Ready && i !in parked
    /** Ready to take the decoder: a parked one only behind every other. */
    private fun isReady(i: Int) = isFresh(i) || states[i] is State.Ready && states.indices.none(::isFresh)
    /** Holds a place among those that open at once: a parked one reads nothing. */
    private fun holdsPlace(i: Int) = stopOf(states[i]) != null && !(states[i] is State.Ready && i in parked)

    /** How long until the deadline of the tap; none left once a play has no tap to count from. */
    private val beforeDeadline get() = tap?.let { it + SlowStartWatch.SLOW_START_MS - clock() } ?: 0L

    private fun gotDecoder() {
        playingSince = clock()
        frozenSince = null
    }

    /** A confirmed replay already owns the decoder and must not call finished a second time. */
    fun adopt(candidate: C, value: T) {
        states[candidates.indexOf(candidate)] = State.Playing(RaceCancel(), value)
        gotDecoder()
        start()
    }

    /** [resolved]: the resolver already opened it. It plays as soon as it is ready when [leads], for the server did the waiting. */
    fun start(resolved: C? = null, leads: Boolean = false) {
        if (leads) leader = candidates.indexOf(resolved)
        if (openingTap != null && candidates.isNotEmpty()) {
            awaitChallenger(openingTap)
        }
        if (resolved != null) startPreparing(candidates.indexOf(resolved))
        if (candidates.isEmpty()) finish(null, RaceExhausted(null)) else launch()
    }

    private fun awaitChallenger(tap: Long) {
        challenger?.let(timers::cancel)
        challenger = null
        val remaining = tap + challengesAfter() - clock()
        if (remaining <= 0) slots = maxOf(slots, 2)
        else challenger = timers.schedule(remaining) {
            challenger = null
            // A network that counts since then asks for it later.
            awaitChallenger(tap)
            if (!paused) launch()
        }
    }

    /** The device may be on another network: the one beside the first is due by its rules. */
    fun networkChanged() {
        if (done || openingTap == null) return
        if (slots < 2) awaitChallenger(openingTap)
        if (!paused) launch() else closeHigher()
    }

    /** How high a file may be beside one of [height] on a network that counts. */
    private fun besideMetered(height: Int) = 1..(height.takeIf { it > 0 } ?: needed)

    /** On a network that counts, what opened beside the first and is higher closes. */
    private fun closeHigher() {
        if (openingTap == null || !metered()) return
        val open = states.indices.filter(::holdsPlace)
        val first = open.find { states[it] is State.Playing } ?: open.minByOrNull { began[it] ?: 0 } ?: return
        open.filter { it != first && height(candidates[it]) !in besideMetered(height(candidates[first])) }.forEach(::release)
    }

    /** How many files take part. */
    val size get() = candidates.count { !spare(it) }

    fun has(which: (C) -> Boolean) = candidates.any(which)

    /**
     * Files that turned up while it runs (#3359) go after the others, and what is open goes on. Beside a
     * winner they wait until one is needed; once it is over they change nothing.
     */
    fun join(late: List<C>) {
        if (done) return
        candidates += late
        late.forEach { states += State.Idle }
        if (!paused) launch()
    }

    /** The play no longer wants a source: what is on its way is cancelled, later answers ignored. */
    fun cancel(reason: Throwable = RaceCancelled()) {
        if (!playing) {
            if (!done) finish(null, reason)
            return
        }
        done = true
        timer?.let(timers::cancel)
        lowTimer?.let(timers::cancel)
        challenger?.let(timers::cancel)
        states.forEachIndexed { i, state ->
            if (state !is State.Playing) {
                stopOf(state)?.cancel()
                leave(i, reason)
            }
        }
    }

    /** A winner plays with the others kept beside it. */
    val playing get() = !done && states.any { it is State.Playing }

    /** Another one can start at once. */
    val ready get() = !done && states.any { it is State.Ready }

    /** Those open beside the winner, best first, each with what it prepared once it is ready (#3251). */
    fun beside(): List<Pair<C, T?>> = if (!playing) emptyList() else states.indices.mapNotNull { i ->
        when (val state = states[i]) {
            is State.Ready -> candidates[i] to state.value
            is State.Preparing -> candidates[i] to null
            else -> null
        }
    }

    /** The ready one that [to] names plays now in the winner's place; the winner stays ready beside it. */
    fun swap(to: (C) -> Boolean): Boolean {
        val from = states.indexOfFirst { it is State.Playing }
        val i = states.indices.firstOrNull { states[it] is State.Ready && to(candidates[it]) } ?: return false
        if (done || from < 0) return false
        val left = states[from] as State.Playing<T>
        val next = states[i] as State.Ready<T>
        states[from] = State.Ready(left.stop, left.value)
        states[i] = State.Playing(next.stop, next.value)
        gotDecoder()
        return true
    }

    /** The one beside the winner that [which] names did not play: it closes, and is not tried again. */
    fun drop(which: (C) -> Boolean) {
        for (i in states.indices) if (states[i] !is State.Playing && which(candidates[i])) {
            release(i)
            states[i] = State.Failed
        }
        if (opening && !openingPaused) launch()
    }

    /** Late lists share the tap that started this race until playback advances or the race ends. */
    val activeTap get() = openingTap?.takeUnless { done }
    val opening get() = activeTap != null && playing

    /** The decoder has actually advanced, so startup no longer owns a backup. */
    fun confirmed() {
        if (opening) cancel(AnotherFileWon())
    }

    /** A first frame can be ready before the playback position advances. */
    fun observeOpening(active: Boolean, readyFrame: Boolean, moving: Boolean, position: Int?, initial: Int): Boolean {
        if (!opening) return false
        if (moving && position != null && position > initial) {
            confirmed()
            return false
        }
        val resumed = openingPaused && active
        openingPaused = !active
        frozenSince = if (active && readyFrame) frozenSince ?: clock() else null
        if (resumed) launch()
        return active && readyFrame
    }

    /**
     * Whether the one that opens gives its place to a ready one. One whose data comes keeps the decoder for
     * [SlowStartWatch.SLOW_START_MS], and gives it then to a file that had no turn yet, and after
     * [StallWatch.STUCK_MS] to any. One that stood [still] for
     * [StallWatch.TROUBLE_MS], or as long with its frame ready and no motion, gives way: before the deadline of the tap to a file
     * that may start now, and one higher than [ENOUGH_HEIGHT] only to a file high enough; after it, to any.
     */
    fun mayReplaceOpening(still: Long): Boolean {
        val turn = clock() - playingSince
        if (openingTap == null || !playing || turn < StallWatch.TROUBLE_MS) return false
        closeHigher()
        if (!ready) return false
        val open = states.indexOfFirst { it is State.Playing }
        val frozen = frozenSince?.let { clock() - it } ?: 0
        if (maxOf(still, frozen) < StallWatch.TROUBLE_MS &&
            turn < (if (states.indices.any(::isFresh)) SlowStartWatch.SLOW_START_MS else StallWatch.STUCK_MS)) return false
        val ready = states.indices.filter(::isReady)
        // Only the end of this one brings back a parked one that the network would not ask for.
        if (metered() && ready.all { it in parked && height(candidates[it]) !in besideMetered(height(candidates[open])) }) return false
        if (beforeDeadline <= 0) return true
        val highest = ready.filter { wanted(candidates[it]) }.maxOfOrNull { height(candidates[it]) } ?: return false
        if (highest < needed && height(candidates[open]) > ENOUGH_HEIGHT) return false
        val others = states.indices.map { if (it == open) startFile(it).copy(state = StartFile.State.FAILED) else startFile(it) }
        return startsNow(others, needed, beforeDeadline) != null
    }

    /** The winner plays well: the best [BESIDE] others stay, and the rest close until they are needed. */
    fun settle() {
        if (!playing || openingTap != null) return
        hurried = false
        // It plays on: one that stopped before may be tried twice again.
        secondRound = false
        val beside = states.indices.filter { states[it] is State.Ready || states[it] is State.Preparing }
            .sortedBy { states[it] !is State.Ready }.take(BESIDE)
        states.forEachIndexed { i, state -> if (state !is State.Playing && i !in beside) release(i) }
    }

    /** Those on their way are silent (#5304): one more of [which] that needs no [check] prepares beside them, and the first
     * that is ready wins. False with none left to begin. */
    fun widen(which: (C) -> Boolean = { true }): Boolean {
        if (done || playing) return false
        val next = states.indices.firstOrNull { states[it] == State.Idle && !checked(it) && which(candidates[it]) } ?: return false
        room++
        graceOver = true
        decide()
        if (!paused) startPreparing(next)
        return true
    }

    /** The winner stopped moving: others are looked for while it may still come back. */
    fun hurry() {
        if (!playing || hurried) return
        hurried = true
        if (openingTap != null) slots = 2
        launch()
    }

    /** Another search looks for them beside the winner: those ready stay, and the rest close until this one is needed. */
    fun rest() {
        if (!playing) return
        hurried = false
        states.forEachIndexed { i, state -> if (state !is State.Playing && state !is State.Ready) release(i) }
    }

    /**
     * The winner stopped: the next one ready starts, or the race goes on. One that [played] goes to
     * the end of the line, once. In an opening one that [mayReturn] did not fail: it waits behind the others, while [SourceRace.mayReturn]. False
     * with no winner playing.
     */
    fun lost(error: Throwable, played: Boolean = false, mayReturn: Boolean = false): Boolean {
        if (!playing) return false
        hurried = false
        val i = states.indexOfFirst { it is State.Playing }
        val winner = states[i] as State.Playing<T>
        if (i == leader) leader = -1
        timer?.let(timers::cancel)
        timer = null
        // It waited for a better one once already.
        graceOver = true
        heavyWaited = false
        torrentStopped = !served(candidates[i])
        if (mayReturn && opening && this.mayReturn) {
            parked += i
            if (served(candidates[i])) states[i] = State.Ready(winner.stop, winner.value)
            else {
                // Its engine closes with it: it gets ready again, after the others.
                winner.stop.cancel()
                states[i] = State.Idle
            }
            decide()
            if (!paused) launch()
            return true
        }
        winner.stop.cancel()
        lose(i, error, silent = played && !secondRound)
        if (!paused) launch()
        return true
    }

    /** Until motion, an opening still fills its slots unless the player is paused. */
    private val paused get() = done || (playing && (if (openingTap != null) openingPaused else !hurried))

    /** Closes what [i] has open; it may start again. */
    private fun release(i: Int) {
        val stop = stopOf(states[i]) ?: return
        states[i] = State.Idle
        unwatch(i)
        stop.cancel()
        leave(i, AnotherFileWon())
    }

    /** [i] prepares: with nothing sent it gives up its place, then, once too many are open, the rest. */
    private fun watch(i: Int) {
        if (openAtOnce <= preparedAtOnce || playing) return
        fun after(ms: Long, into: MutableSet<Int>) = timers.schedule(ms) {
            into += i
            if (!paused) launch()
        }
        watches[i] = listOf(after(QUIET_MS, quiet), after(YIELD_MS, yielding))
    }

    private fun unwatch(i: Int) {
        watches.remove(i)?.forEach(timers::cancel)
        quiet -= i
        yielding -= i
    }

    private fun stopOf(state: State<T>) = when (state) {
        is State.Checking -> state.stop
        is State.Checked -> state.stop
        is State.Preparing -> state.stop
        is State.Ready -> state.stop
        is State.Playing -> state.stop
        else -> null
    }

    /** An opening keeps its challenger, including a torrent still checking for peers. */
    private fun play(i: Int, won: State.Ready<T>) {
        openingPaused = false
        timer?.let(timers::cancel)
        timer = null
        heavyTimer?.let(timers::cancel)
        heavyTimer = null
        lowTimer?.let(timers::cancel)
        lowTimer = null
        states[i] = State.Playing(won.stop, won.value)
        gotDecoder()
        began -= i
        states.forEachIndexed { other, state ->
            if (openingTap == null && (state is State.Checking || state is State.Checked)) release(other)
        }
        val beside = states.count { it is State.Ready || it is State.Preparing }
        quiet.filter { it != i }.take((beside - BESIDE).coerceAtLeast(0)).forEach(::release)
        watches.keys.toList().forEach(::unwatch)
        // A challenger may already be ready when UHD takes the decoder and ends the initial wait.
        scheduleOpeningCheck()
        finished(Result.success(candidates[i] to won.value))
    }

    private fun finish(winner: Int?, error: Throwable?) {
        val ready = winner?.let { states[it] } as? State.Ready<T>
        if (keepsOthers && winner != null && ready != null) return play(winner, ready)
        done = true
        challenger?.let(timers::cancel)
        timer?.let(timers::cancel)
        heavyTimer?.let(timers::cancel)
        lowTimer?.let(timers::cancel)
        watches.keys.toList().forEach(::unwatch)
        winner?.let(began::remove)
        states.forEachIndexed { i, state ->
            if (i != winner) {
                stopOf(state)?.cancel()
                leave(i, if (ready != null) AnotherFileWon() else error as? RaceCancelled ?: RaceCancelled())
            }
        }
        finished(if (ready != null) Result.success(candidates[winner] to ready.value) else Result.failure(error!!))
    }

    private fun checked(i: Int) = check?.needs?.invoke(candidates[i]) == true

    private fun startCheck(i: Int) {
        val stop = RaceCancel()
        states[i] = State.Checking(stop)
        began[i] = clock()
        var answered = false
        var limit: Any? = null
        fun answer(result: Result<Unit>) {
            if (done || answered || stop.cancelled) return
            answered = true
            limit?.let(timers::cancel)
            if (result.isSuccess) {
                states[i] = State.Checked(stop)
            } else {
                stop.cancel()
                lose(i, result.exceptionOrNull()!!, silent = !secondRound)
            }
            if (!paused) launch()
        }
        limit = timers.schedule(CHECK_MS) { answer(Result.failure(NobodyAnswered())) }
        stop.onCancel { timers.cancel(limit) }
        check!!.run(candidates[i], stop, ::answer)
    }

    private fun startPreparing(i: Int) {
        val stop = (states[i] as? State.Checked)?.stop ?: RaceCancel()
        states[i] = State.Preparing(stop)
        began.getOrPut(i, clock)
        var answered = false
        if (checked(i) && openingTap == null) watch(i)
        prepare(candidates[i], stop) { result ->
            if (done || answered || stop.cancelled) return@prepare
            answered = true
            unwatch(i)
            result.fold({ value ->
                states[i] = State.Ready(stop, value)
                decide()
            }, { error ->
                // What its check left open closes.
                if (checked(i)) stop.cancel()
                lose(i, error, silent = checked(i) && !secondRound && later(error))
            })
            if (!paused) launch()
        }
    }

    private fun lose(i: Int, error: Throwable, silent: Boolean) {
        leave(i, error)
        if (spare(candidates[i])) {
            states[i] = State.Failed
            return decide()
        }
        states[i] = if (silent && openingTap == null) State.Silent else State.Failed
        if (!done && !playing && fatal(error)) return finish(null, error)
        lastError = error
        if (openingTap != null) slots = maxOf(slots, afterFailure)
        if (!silent || openingTap != null) failed(candidates[i], error)
        attempted += i
        tried(attempted.size)
        decide()
    }

    /** The next file to prepare in one of the two queues, when it has room. */
    private fun nextToPrepare(afterCheck: Boolean): Int? {
        val queue = states.indices.filter { checked(it) == afterCheck }
        val open = queue.filter { states[it] is State.Preparing || states[it] is State.Ready }
        if (open.count { it !in quiet } >= preparedAtOnce + (if (afterCheck) 0 else room)) return null
        val waits = queue.filter { if (afterCheck) states[it] is State.Checked else states[it] == State.Idle }
        val next = waits.firstOrNull { underWay(candidates[it]) } ?: waits.firstOrNull()
        if (next == null || !afterCheck || open.size < maxOf(openAtOnce, preparedAtOnce)) return next
        val oldest = quiet.firstOrNull { it in yielding } ?: return null
        stopOf(states[oldest])?.cancel()
        unwatch(oldest)
        lose(oldest, TorrentQuiet(), silent = !secondRound)
        return next.takeUnless { done }
    }

    private fun nextToCheck(): Int? {
        if (states.count { it is State.Checking } >= checkedAtOnce) return null
        // Enough answered already: more would only hold connections.
        if (states.count { it is State.Checked } >= preparedAtOnce) return null
        val waits = states.indices.filter { states[it] == State.Idle && checked(it) }
        return waits.firstOrNull { underWay(candidates[it]) } ?: waits.firstOrNull()
    }

    /**
     * The next of an opening: those in her language first, then those high enough, each in the ranking. Beside one still on
     * its way goes a lighter one that is high enough too: another as heavy would be held by the same network. A [metered]
     * network opens beside it nothing higher, or of unknown height; beside one of unknown height, nothing higher than [needed].
     */
    private fun nextToOpen(): Int? {
        if (openingTap == null) return states.indices.firstOrNull { states[it] == State.Idle }
        val open = states.indices.filter(::holdsPlace).maxOfOrNull { height(candidates[it]) }
        val allowed = if (metered() && open != null) besideMetered(open) else 0..Int.MAX_VALUE
        val idle = states.indices.filter { states[it] == State.Idle && height(candidates[it]) in allowed }
            .let { all -> all.filter { it !in parked }.ifEmpty { all } }
            .let { all -> all.filter { wanted(candidates[it]) }.ifEmpty { all } }
        val enough = idle.filter { height(candidates[it]) >= needed && !heavy(candidates[it]) }
        return enough.firstOrNull { open != null && height(candidates[it]) < open } ?: enough.firstOrNull() ?: idle.firstOrNull()
    }

    // Counted again before each start: one that answers at once may have started others.
    private fun launch() {
        closeHigher()
        while (!paused) {
            if (openingTap != null || comparisons != null) {
                val passed = states.indexOfFirst { it is State.Checked }
                if (passed >= 0) {
                    startPreparing(passed)
                    continue
                }
                if (states.indices.count(::holdsPlace) >= (comparisons ?: slots)) break
                val next = nextToOpen() ?: break
                if (checked(next)) startCheck(next) else startPreparing(next)
                continue
            }
            val preparing = nextToPrepare(true) ?: nextToPrepare(false)
            if (preparing != null) startPreparing(preparing) else startCheck(nextToCheck() ?: break)
        }
    }

    /** Observe the decoder at the deadline of [mayReplaceOpening] or on a later answer, outside the prepare callback. */
    private fun scheduleOpeningCheck() {
        if (openingTap == null || !ready || timer != null || checkOpening == null) return
        val turn = playingSince + StallWatch.TROUBLE_MS - clock()
        timer = timers.schedule(maxOf(beforeDeadline, turn, 0)) {
            timer = null
            if (opening && ready) checkOpening()
        }
    }

    private fun decide() {
        if (done) return
        closeHigher()
        if (playing) return scheduleOpeningCheck()
        val spoken = states.indices.filter { isReady(it) && wanted(candidates[it]) }
        states.getOrNull(leader)?.let { if (it is State.Ready) return finish(leader, null) }
        spoken.firstOrNull { torrentStopped && served(candidates[it]) }?.let { return finish(it, null) }
        startsNow(states.indices.map(::startFile), needed, beforeDeadline)?.let { return finish(it, null) }
        spoken.firstOrNull { !heavy(candidates[it]) }?.let { return waitHigher(it) }
        val next = spoken.firstOrNull { height(candidates[it]) >= needed } ?: spoken.firstOrNull()
        if (next != null) return if (openingTap != null && beforeDeadline <= 0 || !givesWay(next)) finish(next, null)
            else waitLighter(next, if (openingTap != null) minOf(GRACE_MS, beforeDeadline) else GRACE_MS)
        val ready = states.indices.firstOrNull(::isReady) ?: -1
        if (ready < 0) {
            if (states.any { it == State.Idle || stopOf(it) != null }) return
            if (secondRound || states.none { it == State.Silent }) return finish(null, RaceExhausted(lastError))
            secondRound = true
            for (i in states.indices) if (states[i] == State.Silent) states[i] = State.Idle
            return
        }
        val better = states.indices.filter {
            // In an opening one in her language counts wherever it is in the ranking.
            (it < ready || openingTap != null && wanted(candidates[it]) && !wanted(candidates[ready])) &&
                (stopOf(states[it]) != null && states[it] !is State.Ready || openingTap != null && states[it] == State.Idle)
        }
        val held = better.any { !graceOver || !sameLanguage(candidates[it], candidates[ready]) }
        if (!held || openingTap != null && beforeDeadline <= 0) return finish(ready, null)
        if (timer != null) return
        // An opening waits for her language until the deadline of its tap, and no longer.
        timer = timers.schedule(if (openingTap == null) GRACE_MS else if (graceOver) beforeDeadline else minOf(GRACE_MS, beforeDeadline)) {
            if (openingTap != null) timer = null
            graceOver = true
            decide()
        }
        waiting(candidates[ready])
    }

    private fun startFile(i: Int) = StartFile(
        when (states[i]) {
            is State.Ready -> if (isReady(i)) StartFile.State.READY else StartFile.State.FAILED
            State.Failed, State.Silent -> StartFile.State.FAILED
            else -> StartFile.State.WAITING
        }, height(candidates[i]), wanted(candidates[i]), heavy(candidates[i]))

    /** [i] is ready and lower than the play needs, and one that high may still open. */
    private fun waitHigher(i: Int) {
        if (lowTimer != null) return
        lowTimer = timers.schedule(beforeDeadline) {
            lowTimer = null
            decide()
        }
        waiting(candidates[i])
    }

    private fun givesWay(i: Int) = !heavyWaited && heavy(candidates[i]) &&
        (0 until i).any { states[it] is State.Preparing && wanted(candidates[it]) && !heavy(candidates[it]) }

    private fun waitLighter(i: Int, ms: Long = GRACE_MS) {
        if (heavyTimer != null) return
        heavyTimer = timers.schedule(ms) {
            heavyTimer = null
            heavyWaited = true
            decide()
        }
        waiting(candidates[i])
    }

    companion object {
        /** How long a ready source not in the wanted language waits for a better one like it. */
        const val GRACE_MS = 5_000L
        /** Files prepared at once, in each queue: Real-Debrid allows 250 requests a minute. */
        const val PREPARED_AT_ONCE = 3
        /** Torrents open at once, those that sent nothing too, and on a device with little memory. */
        const val OPEN_AT_ONCE = 12
        const val OPEN_AT_ONCE_SMALL = 8
        /** One that sent nothing for this long no longer keeps the next from starting. */
        const val QUIET_MS = 1_500L
        /** A peer lets a new one in within some 10 seconds: before that, none closes for another. */
        const val YIELD_MS = 12_000L
        /** Torrents checked at once. */
        const val CHECKED_AT_ONCE = 12
        /** How long a check waits for someone to answer. */
        const val CHECK_MS = 20_000L
        /** Files that stay ready beside the one that plays. */
        const val BESIDE = 2
    }
}

/** Cancels one candidate's preparation, or the reading of a film's thumbnails; what registered runs once, at once if already cancelled. */
internal class RaceCancel {
    @Volatile var cancelled = false
        private set
    private val listeners = mutableListOf<() -> Unit>()

    fun checkActive() {
        if (cancelled) throw java.io.InterruptedIOException("Playback cancelled")
    }

    /** Long plays open many ranges. Release each listener when its call closes. */
    fun forget(run: () -> Unit) {
        synchronized(this) { listeners.remove(run) }
    }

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

/** Nobody shared the torrent within [SourceRace.CHECK_MS]. */
internal class NobodyAnswered : Exception("nobody answered")

/** Another file was ready first, and this one was let go. */
internal class AnotherFileWon : Exception("another won")

/** The play stopped the race. */
internal class RaceCancelled : Exception("cancelled")

/** What the loading screen says while a ready source waits for a better one (the web's `READY_WAIT`). */
internal const val READY_WAIT = "Uma fonte já está pronta. Esperando alguns segundos por uma melhor"

/** Why the resolver gave no file for a candidate: its code (`no_source`, `preparing`, `invalid_key`...). */
internal class AlternativeFailure(val code: String) : Exception(code)

/** Failures of one file: the race moves on. Any other stops it, and the resolver's own step goes on. */
internal val FILE_FAILURES = setOf("no_source", "preparing", "file_restricted", "file_stalled")

/**
 * The files a play gets ready side by side (#2588), from the resolver's answer [data]: each file of
 * `sourceDetails` once, best first, among its `sources`, but the one that failed ([failed], its
 * number; none before the first was tried, #2699), those already [excluded] and those above the [cap]. In a language the play [wanted]
 * (hers or the profile's, before it ran out) only files in it take part. Her last file, [first], leads; one she had not
 * [chosen] leaves its place to the server's order when the network does not carry it and carries another (#5448).
 * With [unread] those that name no language are listed too (#3778), for [beforeUnread]: the ones that people share
 * only as her last file, since nobody can read them first. One this device has no decoder for ([isUnshown]) takes part
 * only once no other is left (#5014). A recording never does (#4331), but the one she [picked] by hand before.
 */
internal fun raceCandidates(
    data: JSONObject, failed: Int?, excluded: Set<String>, cap: Int, wanted: String?, first: String? = null,
    unread: Boolean = false, picked: String? = null, chosen: Boolean = false,
): List<JSONObject> {
    val sources = data.optJSONArray("sources") ?: return emptyList()
    val choices = List(sources.length()) { sources.optInt(it) }.toSet()
    val details = data.optJSONArray("sourceDetails") ?: return emptyList()
    val failedFile = failed?.let { data.optString("fileId") }
    val seen = mutableSetOf<String>()
    return List(details.length()) { details.optJSONObject(it) }.filterNotNull().filter { d ->
        val file = d.optString("fileId")
        val next = d.optInt("next")
        !d.optBoolean("unplayable") && (!d.optBoolean("camera") || file == picked) &&
        file.isNotBlank() && file != failedFile && file !in excluded && next != failed && next in choices &&
            (cap <= 0 || d.optInt("resolution") <= cap) &&
            (wanted == null || speaksLanguage(d.optJSONArray("audio"), wanted) ||
                unread && namesNone(d) && (file == first || !d.has("torrent"))) && seen.add(file)
    }.let { left ->
        fun heavy(file: JSONObject) = !file.optBoolean("fits", true)
        val leads = first.takeUnless { !chosen && left.any { it.optString("fileId") == first && heavy(it) } && !left.all(::heavy) }
        left.sortedWith(compareBy({ it.optString("fileId") != leads }, { it.optInt("next") }))
    }
        .let { left -> left.filterNot(::isUnshown).ifEmpty { left } }
}

/** Whether the server knows that this device has no decoder for the picture of [file], by what [mediaCapabilities] said. */
internal fun isUnshown(file: JSONObject) = file.optBoolean("unshown")

/** Whether nothing says which language [file] has. */
internal fun namesNone(file: JSONObject) =
    file.optJSONArray("audio").let { audio -> (0 until (audio?.length() ?: 0)).none { namesLanguage(audio!!.optString(it)) } }

/** The same of a file of the list or of an answer that brings its list (#6061): what the server only assumed or guessed says
 * nothing. The web's `statesNone`. */
internal fun statesNone(file: JSONObject): Boolean {
    val said = playingDetail(file.optJSONArray("sourceDetails"), file.optInt("next"))
    val audio = file.optJSONArray("audio").strings() + said.audio
    return audio.none(::namesLanguage) || file.optBoolean("assumedAudio") || said.assumedAudio ||
        (file.optBoolean("ambiguousAudio") || said.ambiguousAudio) && audio.all { language(it) == language("en") }
}

/** Whether the server can read the languages of [file], which names none, before it plays (#3778). */
internal fun isUnread(file: JSONObject) = !file.has("torrent") && namesNone(file)

/**
 * The ones of [files], best first, to get ready here in a play that looks for [wanted]. One the server is to read
 * first ([isUnread]) is left to the resolver's own step, and so is what comes after it, but a file in the language
 * and no lower than it (#3778).
 */
internal fun beforeUnread(files: List<JSONObject>, wanted: String): List<JSONObject> {
    var above: Int? = null
    return files.filter { file ->
        val height = file.optInt("resolution")
        val limit = above
        if (isUnread(file)) {
            above = maxOf(limit ?: 0, height)
            false
        } else limit == null || height >= limit && speaksLanguage(file.optJSONArray("audio"), wanted)
    }
}

/**
 * The height above which the server already gave the files that name no language their turn: it answered [data] with a
 * lower one in the [wanted] language. None when it answered none.
 */
internal fun readAbove(data: JSONObject, wanted: String): Int? {
    val details = data.optJSONArray("sourceDetails") ?: return null
    val file = data.optString("fileId").ifBlank { return null }
    return List(details.length()) { details.optJSONObject(it) }.filterNotNull()
        .find { it.optString("fileId") == file && speaksLanguage(it.optJSONArray("audio"), wanted) }
        ?.optInt("resolution")?.takeIf { it > 0 }
}

/**
 * [files] with the first [most] torrents also asked of the Casa's debrid, each just before its torrent: it
 * opens one it has ready at once, whoever shares the torrent (#3245).
 */
internal fun withDebrid(files: List<JSONObject>, most: Int): List<JSONObject> {
    val asked = files.filter { it.has("torrent") }.take(most).toSet()
    return files.flatMap { file -> if (file in asked) listOf(throughDebrid(file), file) else listOf(file) }
}

private fun throughDebrid(file: JSONObject) =
    JSONObject(file.toString()).apply { remove("torrent") }.put(READY_DEBRID, true)

/** What the resolver says when the Casa's debrid may be asked for a torrent too, and the app when it asks. */
internal const val READY_DEBRID = "readyDebrid"

/** Marks a file of the list that the debrid has to download before it plays (#4669). */
internal const val TO_FETCH = "toFetch"
/** Torrents of one race asked of the debrid: it allows 250 requests a minute, and each takes up to nine. */
internal const val DEBRID_ASKED = 6

/** Whether one of [audio]'s tags is in the language of [tag] (`pt-BR` speaks `pt`, `ger` speaks `de`). */
internal fun speaksLanguage(audio: JSONArray?, tag: String): Boolean {
    val wanted = language(tag)
    return audio != null && wanted.isNotEmpty() && (0 until audio.length()).any { language(audio.optString(it)) == wanted }
}

/** A manual pick exhausts its tier before moving on. */
internal fun raceTier(files: List<JSONObject>, asked: AskedQuality?, openingTap: Long?): List<JSONObject> {
    if (asked == null) return files
    if (openingTap != null && asked.picked == 2160 && !asked.anyAudio) {
        // Keep lower tiers in the same language. SourceRace holds HD until the tap deadline.
        val details = SourceDetail.list(JSONArray(files))
        val eligible = details.filter { asked.speaks(it) }.map { it.next }.toSet()
        if (eligible.isNotEmpty()) return files.filter { it.optInt("next") in eligible }
    }
    val tier = fallbackTiers(SourceDetail.list(JSONArray(files)), asked).firstOrNull().orEmpty().map { it.next }.toSet()
    return files.filter { it.optInt("next") in tier }
}
