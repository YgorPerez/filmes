package cloud.temestudo.finder

import java.util.concurrent.ConcurrentHashMap

/**
 * Measuring a playback start never stops a film (#4323): what the player calls of it, and what of it the player calls,
 * goes through [measure], as in packages/finder/playback-start-guard.ts. Any thread.
 */
internal object StartGuard {
    private val said: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** What [what] gives, or null when it throws, which only [broke] hears. An `Error` too: no film stops for a count. */
    inline fun <T> measure(broke: (Throwable) -> Unit = ::say, what: () -> T): T? = try {
        what()
    } catch (error: Throwable) {
        broke(error)
        null
    }

    /** Only the kind of the failure, and once for each. */
    fun say(error: Throwable) {
        if (said.add(error.kind())) android.util.Log.w("Finder", "playback start not measured: ${error.kind()}")
    }
}
