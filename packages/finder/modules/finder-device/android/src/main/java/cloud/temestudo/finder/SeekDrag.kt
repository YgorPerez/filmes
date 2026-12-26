package cloud.temestudo.finder

import java.util.Locale
import kotlin.math.abs

/**
 * The rule of a drag on the player's bar, as packages/finder/seek-drag.ts (#3762), held with it to seek-drag-golden.json.
 * Its distances are on the screen, in dp.
 */
internal data class SeekDrag(
    /** More than a click, for the rest of the press. Letting go of a click always seeks. */
    val dragging: Boolean,
    /** The finger is at the mark, the place she was at when the press began. */
    val near: Boolean,
    /** The thumb is at the mark, and letting go does not seek. */
    val held: Boolean = false,
    /** The thumb came back to the mark just now: the device vibrates. */
    val back: Boolean = false,
) {
    /** One more place of the finger: its [distance] from the mark along the bar, and how far it [moved] from the press. */
    fun to(distance: Float, moved: Float): SeekDrag {
        if (!dragging && moved < CLICK) return this
        val now = abs(distance) <= if (near) LEAVE else HOLD
        return SeekDrag(dragging = true, near = now, held = now, back = now && !near)
    }

    companion object {
        /** A finger that moved less than this since the press is a click. */
        private const val CLICK = 4
        /** The thumb holds this near the mark. */
        private const val HOLD = 8
        /** Held, it follows the finger again beyond this. */
        private const val LEAVE = 16

        fun press(distance: Float) = SeekDrag(dragging = false, near = abs(distance) <= HOLD)
    }
}

/** "15:23", and "1:02:03" from the first hour on. */
internal fun barClock(ms: Int): String {
    val s = ms / 1000
    return if (s < 3600) String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    else String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
}

/** "15:23 (−0:14)": where she goes and how far that is from the mark, as the two clocks read. Only the time when they read the same. */
internal fun seekText(to: Int, from: Int): String {
    val difference = to / 1000 - from / 1000
    if (difference == 0) return barClock(to)
    return "${barClock(to)} (${if (difference < 0) "−" else "+"}${barClock(abs(difference) * 1000)})"
}
