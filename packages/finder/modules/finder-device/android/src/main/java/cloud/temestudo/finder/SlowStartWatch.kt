package cloud.temestudo.finder

/**
 * A play that takes longer than [SLOW_START_MS] to show its first frame, or that she leaves after waiting longer than
 * [SLOW_START_MS] without one (#4420, #4423). Terminal failures and refusals end the wait without emitting `slow_start`.
 * Emits at most once per play. Runs on the main thread.
 */
internal class SlowStartWatch(
    private val clock: () -> Long,
    private val emit: (took: Long) -> Unit,
) {
    private var startedAt: Long? = null

    /** A new play started: the wait for its first frame counts from here. */
    fun start() {
        startedAt = clock()
    }

    /** A manual source pick: starts timing unless a play is already waiting for its first frame. */
    fun pick() {
        if (startedAt == null) start()
    }

    /** The first frame rendered on screen. */
    fun rendered() = finish()

    /** She left the player without seeing a first frame. */
    fun left() = finish()

    /** The play failed with a terminal error before showing a first frame. */
    fun failed() {
        startedAt = null
    }

    /** Refused, revoked, local copy, or waiting on her choice: not a slow start. */
    fun drop() {
        startedAt = null
    }

    private fun finish() {
        val since = startedAt ?: return
        startedAt = null
        val took = (clock() - since).coerceAtLeast(0L)
        if (took > SLOW_START_MS) emit(took)
    }

    companion object {
        const val SLOW_START_MS = 8_000L
    }
}
