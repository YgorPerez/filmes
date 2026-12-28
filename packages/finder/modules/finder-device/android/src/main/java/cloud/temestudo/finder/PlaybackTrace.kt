package cloud.temestudo.finder

import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

/** What kind of error it is, the only thing said of one: its message may carry a link. */
internal fun Throwable.kind() = javaClass.simpleName.replace(Regex("(?<=[a-z])(?=[A-Z])"), "_").lowercase()

/** The server refused a request other than a source's. */
internal class Refusal(val code: Int) : IllegalStateException()

/** The status a server refused with, when that is why. */
internal fun Throwable.status(): Int? = generateSequence(this) { it.cause }.firstNotNullOfOrNull {
    (it as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException)?.responseCode ?: (it as? NoRange)?.status ?: (it as? Refusal)?.code
}

/** One play in the debugger, and the last steps of a Relatório de falha. No request, throwable, body or arbitrary header survives. */
internal class PlaybackTrace {
    data class Entry(val operation: String, val reason: String, val duration: Long = 0,
                     val status: Int = 0, val format: String = "none", val origin: String? = null)
    private val entries = ArrayDeque<Pair<Long, Entry>>()
    private val originPattern = Regex("(add|info|select|link)/(rejected|malformed|timeout|transport|local)")
    /** What the player did besides asking the server (#2930), apart: many seeks do not push the requests out. */
    private val notes = ArrayDeque<Pair<Long, JSONObject>>()

    private fun <T> ArrayDeque<Pair<Long, T>>.recent() = apply {
        val cutoff = SystemClock.elapsedRealtime() - 300_000
        while (isNotEmpty() && first().first <= cutoff) removeFirst()
    }

    @Synchronized fun read(): List<Entry> = entries.recent().map { it.second }

    @Synchronized private fun record(entry: Entry) {
        if (entries.size == 16) entries.removeFirst()
        entries.addLast(SystemClock.elapsedRealtime() to entry)
    }

    /** [cause] is Media3's own name for what failed ([mediaCode]), or whether a stall came after a jump. */
    fun media(stalled: Boolean = false, cause: String? = null) =
        record(Entry("media", if (stalled) "stalled" else "error", origin = cause))

    /**
     * A step with the names the web gives it (`note` in packages/finder/playback-trace.ts); [said] has its other
     * fields. A drag along the bar is one seek, and the one that went wrong stays; the many torrents a search asks
     * for are one step while they answer the same.
     */
    @Synchronized fun note(step: String, reason: String, vararg said: Pair<String, Any?>) {
        if (step in setOf("recovery","torrent","source","place","link","pick") && reason.matches(Regex("[a-z_]+"))) Measure.say("NOTE $step $reason")
        val last = notes.lastOrNull()?.second
        fun JSONObject.isLike() = getString("step") == step && when (step) {
            "seek" -> reason != "elsewhere" && getString("reason") != "elsewhere"
            "torrent" -> getString("reason") == reason
            else -> false
        }
        if (last?.isLike() == true) notes.removeLast()
        if (notes.size == 23) notes.removeFirst()
        val note = JSONObject().put("step", step).put("reason", reason)
        said.forEach { (name, value) -> note.put(name, value) }
        notes.addLast(SystemClock.elapsedRealtime() to note)
    }

    /** As a Relatório de falha tells them, counted back from now. */
    @Synchronized fun steps(): JSONArray {
        val now = SystemClock.elapsedRealtime()
        val asked = entries.recent().map { (at, entry) ->
            at to JSONObject().put("step", entry.operation).put("reason", entry.reason).put("duration", entry.duration)
                .put("status", entry.status).put("format", entry.format).put("origin", entry.origin)
        }
        return JSONArray((asked + notes.recent()).sortedBy { it.first }
            .map { (at, said) -> JSONObject(said.toString()).put("ago", now - at) })
    }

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
