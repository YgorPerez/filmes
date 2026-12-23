package cloud.temestudo.finder

import android.view.KeyEvent

/** The phone's side buttons while the remote is open (#3036): they change the TV's volume, and not the phone's. */
internal class VolumeKeys(private val tell: (change: String) -> Unit) {
    private var last = 0L

    /** Takes the key whole, or the phone would show its own volume. */
    fun take(event: KeyEvent): Boolean {
        val change = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> "up"
            KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
            KeyEvent.KEYCODE_VOLUME_MUTE -> "mute"
            else -> return false
        }
        if (event.action != KeyEvent.ACTION_DOWN) return true
        // Held, it repeats some twenty times a second, and each step asks the server.
        val repeated = event.repeatCount > 0
        if (repeated && (change == "mute" || event.eventTime - last < EVERY_MS)) return true
        last = event.eventTime
        tell(change)
        return true
    }

    companion object {
        private const val EVERY_MS = 200L
        /** The remote on the screen; none when it is not. Main thread only. */
        var open: VolumeKeys? = null
    }
}
