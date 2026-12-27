package cloud.temestudo.finder

import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The rule of a drag on the player's bar, as packages/finder/seek-drag.ts (#3762, #3942), held with it to
 * seek-drag-golden.json. Its distances are on the screen, in dp.
 */
internal data class SeekDrag(
    /** More than a click, for the rest of the press. Letting go of a click always seeks. */
    val dragging: Boolean,
    /** She is at the mark, the place she was at when the press began. */
    private val near: Boolean,
    /** The thumb came back to the mark just now: the device vibrates. */
    val back: Boolean = false,
    /** The bar goes second by second. */
    val slow: Slow? = null,
) {
    /** The thumb is at the mark, and letting go does not seek. */
    val held get() = dragging && near

    /** Whole [seconds] from the mark to where she goes, and where the finger and the thumb were when it began. */
    data class Slow(val seconds: Int, val fromAlong: Float, val fromSeconds: Int)

    /**
     * What going second by second needs to know of the finger: how far [up] it is over the press, its distance [along]
     * the bar from the mark, past the ends too, and how long a [second] of the title is on the bar.
     */
    class Rise(val up: Float, val along: Float, val second: Float)

    /**
     * One more place of the finger: its [distance] from the mark along the bar, and how far it [moved] from the press.
     * Without a [rise] it never goes second by second.
     */
    fun to(distance: Float, moved: Float, rise: Rise? = null): SeekDrag {
        if (!dragging && moved < CLICK) return this
        val holds = abs(distance) <= if (near) LEAVE else HOLD
        val slow = rise?.let { slowed(it, if (holds) 0f else distance) }
        val now = if (slow != null) slow.seconds == 0 else holds
        return SeekDrag(dragging = true, near = now, back = now && !near, slow = slow)
    }

    /** None while the finger is low. A bar where a second is longer than [STEP] keeps its own pace. */
    private fun slowed(rise: Rise, thumb: Float): Slow? {
        if (rise.up < if (slow != null) FALL else RISE) return null
        val along = slow?.fromAlong ?: rise.along
        val seconds = slow?.fromSeconds ?: (thumb / rise.second).roundToInt()
        return Slow(seconds + ((rise.along - along) / maxOf(STEP, rise.second)).roundToInt(), along, seconds)
    }

    companion object {
        /** A finger that moved less than this since the press is a click. */
        private const val CLICK = 4
        /** The thumb holds this near the mark. */
        private const val HOLD = 2
        /** Held, it follows the finger again beyond this. */
        private const val LEAVE = 4
        /** With the finger this far over the press, the bar goes second by second. */
        private const val RISE = 40
        /** It follows the finger again once she comes down below this. */
        private const val FALL = 24
        /** How far the finger goes for one of those seconds, at least. */
        private const val STEP = 4f

        fun press(distance: Float) = SeekDrag(dragging = false, near = abs(distance) <= HOLD)
    }
}

/** "15:23", and "1:02:03" from the first hour on. */
internal fun barClock(ms: Int): String {
    val s = ms / 1000
    return if (s < 3600) String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    else String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
}
