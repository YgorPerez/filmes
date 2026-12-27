package cloud.temestudo.finder

import android.content.Context

/**
 * The kind of this TV in the guide at `/na-tv` (#4028, `TvKind` in packages/finder/tv-guide.ts), of the two that
 * install the app; none on a phone or a tablet.
 */
internal fun Context.tvKind() = when {
    !isTelevision() -> null
    packageManager.hasSystemFeature("amazon.hardware.fire_tv") -> "fire-os"
    else -> "android-tv"
}

/**
 * Whether the title in play was watched whole, which takes "em teste" off its kind of TV (#4028, the TV page's
 * `#prove` in frontend/src/ui/tv-page/viewing.ts): it began near its start, went past [FINISHED] with at most a
 * tenth jumped over, and the player never failed once a picture had shown. It says so once. Main thread.
 */
internal class WholePlay {
    private var began: Long? = null
    private var spoiled = false

    /** A first frame, at [position]: only the title's own first one counts. */
    fun shown(position: Long) {
        if (began != null) return
        began = position
        if (position > BEGINS_MS) spoiled = true
    }

    /** Before the picture, a file that gave way to another is no failure. */
    fun failed() {
        if (began != null) spoiled = true
    }

    /** At [position] of [duration], with [watched] of it played; all in milliseconds. */
    fun proves(position: Long, duration: Long, watched: Long): Boolean {
        if (began == null || spoiled || duration <= 0 || position <= duration * FINISHED) return false
        if (watched < duration * (FINISHED - JUMPED)) return false
        spoiled = true
        return true
    }

    private companion object {
        /** A title that begins later than this was resumed. */
        const val BEGINS_MS = 60_000L
        const val FINISHED = 0.9
        const val JUMPED = 0.1
    }
}
