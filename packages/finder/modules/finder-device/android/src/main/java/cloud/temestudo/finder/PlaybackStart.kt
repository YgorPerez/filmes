package cloud.temestudo.finder

/**
 * One playback start, from her intent to ten steady seconds of film, and whether it passed (#4324, spec #4323): the
 * native half of packages/finder/playback-start.ts, which says how a player tells each event. PlaybackStartTest.kt
 * holds both to packages/finder/playback-start-golden.json. The two halves of a Cast are joined there, not here.
 *
 * Every `at` is `SystemClock.elapsedRealtime()`: the screen that starts the film, the player and one recreated after it
 * share that clock.
 */
internal sealed interface StartEvent {
    val at: Long

    data class Started(override val at: Long, val trigger: StartTrigger) : StartEvent

    /** A stage that ended at [at], told whole. */
    data class Stage(override val at: Long, val from: Long, val stage: StartStage) : StartEvent

    data class FirstByte(override val at: Long) : StartEvent
    data class DecoderReady(override val at: Long) : StartEvent

    /** The same file again, or another one. */
    data class Retry(override val at: Long) : StartEvent

    /** Moving is two frames of different moments of the film on the screen, not `onRenderedFirstFrame`. */
    data class Picture(override val at: Long, val moving: Boolean) : StartEvent
    data class Sound(override val at: Long, val state: StartSound) : StartEvent

    /** What she did to the film, or its end, told before what that does to the picture. */
    data class Interrupted(override val at: Long, val how: StartInterruption) : StartEvent

    /** She cancelled the wait or left the film. */
    data class Left(override val at: Long) : StartEvent

    /** An error nothing else is tried after. */
    data class Failed(override val at: Long, val why: StartFailure) : StartEvent

    /** Nobody will tell the rest. */
    data class Lost(override val at: Long) : StartEvent

    /** Everything up to [at] was told: nothing passes without it. */
    data class Seen(override val at: Long) : StartEvent
}

/** `key`, here and below: the word playback-start.ts and the server use. */
internal enum class StartTrigger(val key: String) {
    TV_SELECTED("tv-selected"),
    PLAY("play"),
    RESUME("resume"),
    FILE_CONFIRMED("file-confirmed"),
    COUNTDOWN_ENDED("countdown-ended"),
    WAIT_SKIPPED("wait-skipped"),
    REOPEN("reopen"),
}

/** What a start can be waiting for. They overlap. */
internal enum class StartStage(val key: String) {
    CONNECTION("connection"),
    RECEIVER("receiver"),
    PLAYER("player"),
    PROGRESS("progress"),
    LIST("list"),
    PREPARATION("preparation"),
    CONVERSION("conversion"),
    BUFFERING("buffering"),
}

/** Muted by her is [PLAYING]. [NONE]: the file has no sound track. [UNKNOWN]: the player cannot tell. */
internal enum class StartSound(val key: String) {
    PLAYING("playing"),
    STOPPED("stopped"),
    NONE("none"),
    UNKNOWN("unknown"),
}

/** [CHANGE] is another file, voice or quality she picked. */
internal enum class StartInterruption(val key: String, val reason: StartReason) {
    PAUSE("pause", StartReason.PAUSED),
    SEEK("seek", StartReason.SOUGHT),
    CHANGE("change", StartReason.CHANGED),
    ENDED("ended", StartReason.ENDED),
}

/** Why nothing else is tried, as START_FAILURES says. */
internal enum class StartFailure(val key: String, val reason: StartReason) {
    NO_SOURCE("no-source", StartReason.NO_SOURCE),
    REFUSED("refused", StartReason.REFUSED),
    NETWORK("network", StartReason.NETWORK),
    CONNECTION("connection", StartReason.CONNECTION),
    MEDIA("media", StartReason.MEDIA),
}

internal enum class StartVerdict { UNDECIDED, PASSED, MISSED, INCONCLUSIVE }

internal enum class StartReason {
    NO_SOURCE, REFUSED, NETWORK, CONNECTION, MEDIA, SLOW, CANCELLED, STALLED, PAUSED, SOUGHT, CHANGED, LEFT, ENDED,
    UNMEASURED,
}

internal data class StartOutcome(
    val verdict: StartVerdict,
    val reason: StartReason? = null,
    /** What she waited, once the film began, even when it was too long. */
    val startMs: Long? = null,
    /** No film yet and still trying, whatever the verdict. */
    val waiting: Boolean = false,
    val observingLateStart: Boolean = false,
    /** She gave up the wait, whatever the reason of the miss. */
    val cancelled: Boolean = false,
    val retries: Int = 0,
    /** How long each stage was under way during the wait. Never add them up: they overlap. */
    val stages: Map<StartStage, Long> = emptyMap(),
)

/** How long the film must go on without a stop once it began. */
internal const val STEADY_MS = 10_000L

/** The same boundary as answerIndex in playback-start.ts. Earlier waits stay in the report. */
internal fun List<StartEvent>.afterQuestion(): List<StartEvent> {
    for (i in lastIndex downTo 1)
        if (this[i] is StartEvent.Started && this[i - 1] is StartEvent.Lost) return subList(i, size)
    return this
}

/** What the [events] of one start say of it so far, whatever the order they were told in. */
internal fun startOutcome(events: List<StartEvent>): StartOutcome {
    // `sortedBy` keeps the order of equals.
    val ordered = events.afterQuestion().sortedBy { it.at }
    val intent = ordered.firstOrNull { it is StartEvent.Started }?.at
        ?: return StartOutcome(StartVerdict.INCONCLUSIVE, StartReason.UNMEASURED)
    val start = FollowedStart()
    for (event in ordered) if (event !is StartEvent.Stage && event.at >= intent) start.tell(event, event.at - intent)
    val outcome = start.outcome
    val stages = ordered.filterIsInstance<StartEvent.Stage>().map { it.copy(at = it.at - intent, from = it.from - intent) }
    return outcome.copy(stages = stageTimes(stages, outcome.startMs ?: Long.MAX_VALUE))
}

/** Two files prepared side by side are one preparation. */
private fun stageTimes(stages: List<StartEvent.Stage>, until: Long): Map<StartStage, Long> {
    val times = mutableMapOf<StartStage, Long>()
    val told = mutableMapOf<StartStage, Long>()
    for ((at, from, stage) in stages.sortedBy { it.from }) {
        val began = maxOf(from, told[stage] ?: 0)
        val ended = minOf(at, until)
        if (at == from && from in 0..until) times.putIfAbsent(stage, 0L)
        if (ended <= began) continue
        times[stage] = (times[stage] ?: 0) + ended - began
        told[stage] = ended
    }
    return times
}

/** Follows one start, its events in order, each `at` counted from the intent. */
private class FollowedStart {
    var outcome = StartOutcome(StartVerdict.UNDECIDED, waiting = true)
        private set
    private var moving = false
    private var sound = StartSound.STOPPED
    private var unsure = false

    fun tell(event: StartEvent, at: Long) {
        val over = !outcome.waiting && outcome.startMs == null
        if (over || event is StartEvent.FirstByte || event is StartEvent.DecoderReady) return
        if (outcome.waiting && at > SlowStartWatch.SLOW_START_MS) decide(StartVerdict.MISSED, StartReason.SLOW)
        if (steady(event, at)) return
        when (event) {
            is StartEvent.Picture -> {
                moving = event.moving
                shown(at)
            }
            is StartEvent.Sound -> {
                sound = event.state
                shown(at)
            }
            is StartEvent.Retry -> retry()
            is StartEvent.Interrupted -> if (!outcome.waiting) decide(StartVerdict.INCONCLUSIVE, event.how.reason)
            is StartEvent.Left -> left()
            is StartEvent.Failed -> end(StartVerdict.MISSED, event.why.reason)
            is StartEvent.Lost -> end(StartVerdict.INCONCLUSIVE, StartReason.UNMEASURED)
            is StartEvent.FirstByte, is StartEvent.DecoderReady, is StartEvent.Started, is StartEvent.Stage, is StartEvent.Seen -> Unit
        }
    }

    /** The first verdict stays. */
    private fun decide(verdict: StartVerdict, reason: StartReason? = null) {
        if (outcome.observingLateStart) outcome = outcome.copy(observingLateStart = false)
        if (outcome.verdict == StartVerdict.UNDECIDED) outcome = outcome.copy(verdict = verdict, reason = reason)
    }

    private fun end(verdict: StartVerdict, reason: StartReason) {
        decide(verdict, reason)
        outcome = outcome.copy(waiting = false)
    }

    /** Whether the ten seconds are behind; only [StartEvent.Seen] says how they went. */
    private fun steady(event: StartEvent, at: Long): Boolean {
        val began = outcome.startMs ?: return false
        if (at - began < STEADY_MS) return false
        if (event is StartEvent.Seen) {
            if (unsure) decide(StartVerdict.INCONCLUSIVE, StartReason.UNMEASURED) else decide(StartVerdict.PASSED)
        }
        return event !is StartEvent.Lost
    }

    private fun shown(at: Long) {
        val playing = moving && sound != StartSound.STOPPED
        if (playing && outcome.waiting) {
            outcome = outcome.copy(startMs = at, waiting = false, observingLateStart = outcome.reason == StartReason.SLOW)
            unsure = sound == StartSound.UNKNOWN
        } else if (!playing && !outcome.waiting) decide(StartVerdict.MISSED, StartReason.STALLED)
    }

    private fun retry() {
        if (outcome.waiting || outcome.verdict == StartVerdict.UNDECIDED || outcome.observingLateStart)
            outcome = outcome.copy(retries = outcome.retries + 1)
        if (!outcome.waiting) return
        // What the dropped file had is not of the next one.
        moving = false
        sound = StartSound.STOPPED
    }

    private fun left() {
        if (!outcome.waiting) return decide(StartVerdict.INCONCLUSIVE, StartReason.LEFT)
        outcome = outcome.copy(cancelled = true)
        end(StartVerdict.MISSED, StartReason.CANCELLED)
    }
}
