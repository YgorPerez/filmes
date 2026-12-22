package cloud.temestudo.finder

import android.os.SystemClock

/** One play in the debugger. No request, throwable, body or arbitrary header survives. */
internal class PlaybackTrace {
    data class Entry(val operation: String, val reason: String, val duration: Long = 0,
                     val status: Int = 0, val format: String = "none", val origin: String? = null)
    private val entries = ArrayDeque<Pair<Long, Entry>>()
    private val originPattern = Regex("(add|info|select|link)/(rejected|malformed|timeout|transport|local)")

    @Synchronized fun read(): List<Entry> {
        val cutoff = SystemClock.elapsedRealtime() - 300_000
        while (entries.isNotEmpty() && entries.first().first <= cutoff) entries.removeFirst()
        return entries.map { it.second }
    }

    @Synchronized private fun record(entry: Entry) {
        if (entries.size == 16) entries.removeFirst()
        entries.addLast(SystemClock.elapsedRealtime() to entry)
    }

    fun media(stalled: Boolean = false) = record(Entry("media", if (stalled) "stalled" else "error"))

    inner class Attempt(private val operation: String) {
        private val start = SystemClock.elapsedRealtime()
        private var status = 0
        private var origin: String? = null

        fun received(code: Int, header: String?) {
            status = code
            origin = header?.takeIf { originPattern.matches(it) }
        }

        fun finish(error: String? = null, parsed: Boolean = true) {
            val format = if (status == 0) "none" else if (parsed) "json" else "unreadable"
            val reason = when {
                error == null -> "success"
                error == "network_timeout" -> "network_timeout"
                !parsed && status in 200..299 -> "malformed"
                else -> PlaybackRecovery.kind(error)
            }
            record(Entry(operation, reason, SystemClock.elapsedRealtime() - start, status, format, origin))
        }
    }
}
