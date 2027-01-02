package cloud.temestudo.finder

import android.os.SystemClock
import cloud.temestudo.finder.device.BuildConfig
import org.json.JSONArray
import org.json.JSONObject

/** What kind of error it is, the only thing said of one: its message may carry a link. */
internal fun Throwable.kind() = (this as? Refusal)?.reason ?: javaClass.simpleName.replace(Regex("(?<=[a-z])(?=[A-Z])"), "_").lowercase()

/** The server refused a request other than a source's. */
internal class Refusal(val code: Int, val reason: String? = null) : IllegalStateException()

/** The status a server refused with, when that is why. */
internal fun Throwable.status(): Int? = generateSequence(this) { it.cause }.firstNotNullOfOrNull {
    (it as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException)?.responseCode ?: (it as? NoRange)?.status ?: (it as? Refusal)?.code
}

// As on the web, several providers or rounds may describe the same file.
private val reasons by lazy { JSONArray(BuildConfig.SEARCH_REASONS) }

private fun searchReasons(reply: JSONObject): List<String> {
    fun JSONObject.counted(keys: JSONArray?): Boolean {
        if (keys == null) return false
        return (0 until keys.length()).any { (opt(keys.getString(it)) as? Int ?: 0) in 1..1_000_000 }
    }
    val rows = reply.optJSONArray("providers")
    return (0 until reasons.length()).mapNotNull { index ->
        val rule = reasons.getJSONObject(index)
        val matched = reply.counted(rule.optJSONArray("totals")) || (0 until minOf(rows?.length() ?: 0, 32)).any {
            rows?.optJSONObject(it)?.optJSONObject("evaluation")?.counted(rule.optJSONArray("evaluation")) == true
        }
        if (matched) rule.getString("label") else null
    }
}

/** One play in the debugger, and the last steps of a Relatório de falha. No request, throwable, body or arbitrary header survives. */
internal class PlaybackTrace(private val before: JSONObject? = null) {
    // Keep the opening independent of the rolling queues, including during a retry burst.
    private val firstSteps = mutableListOf<Pair<Long, JSONObject>>()

    private inline fun remember(at: Long, step: () -> JSONObject) {
        if (firstSteps.size < 8) firstSteps.add(at to step())
    }

    @Synchronized fun opening(after: JSONObject?): JSONObject {
        val now = SystemClock.elapsedRealtime()
        return JSONObject().put("before", before).put("after", after)
            .put("steps", JSONArray(firstSteps.map { (at, value) -> JSONObject(value.toString()).put("ago", now - at) }))
    }

    data class Entry(val operation: String, val reason: String, val duration: Long = 0,
                     val status: Int = 0, val format: String = "none", val origin: String? = null, val discovery: JSONObject? = null)
    // Never reuse the anonymous timing id in a private report.
    val id by lazy { java.util.UUID.randomUUID().toString().replace("-", "") }
    @Volatile var stall = "unavailable"
        private set
    @Volatile var searchReasons = emptyList<String>()
        private set
    private val entries = ArrayDeque<Pair<Long, Entry>>()
    private val originPattern = Regex("(add|info|select|link)/(rejected|malformed|timeout|transport|local)")
    /** What the player did besides asking the server (#2930), apart: many seeks do not push the requests out. */
    private val notes = ArrayDeque<Pair<Long, JSONObject>>()

    /** The files left before their picture (#5013), apart: a race leaves many at once. The flag is of one the player opened. */
    private val leaves = ArrayDeque<Pair<Long, Pair<Boolean, JSONObject>>>()

    private fun <T> ArrayDeque<Pair<Long, T>>.recent() = apply {
        val cutoff = SystemClock.elapsedRealtime() - 300_000
        while (isNotEmpty() && first().first <= cutoff) removeFirst()
    }

    @Synchronized fun read(): List<Entry> = entries.recent().map { it.second }

    @Synchronized private fun record(entry: Entry) {
        if (entries.size == 16) entries.removeFirst()
        val at = SystemClock.elapsedRealtime()
        entries.addLast(at to entry)
        remember(at) { entry.step() }
    }

    /** [cause] is Media3's own name for what failed ([mediaCode]), or whether a stall came after a jump. */
    fun media(stalled: Boolean = false, cause: String? = null) {
        if (stalled) stall = "stalled"
        record(Entry("media", if (stalled) "stalled" else "error", origin = cause))
    }

    /**
     * A step with the names the web gives it (`note` in packages/finder/playback-trace.ts); [said] has its other
     * fields. A drag along the bar is one seek, and the one that went wrong stays; the many torrents a search asks
     * for are one step while they answer the same.
     */
    @Synchronized fun note(step: String, reason: String, vararg said: Pair<String, Any?>) {
        if (step == "recovery" && reason == "playing" && stall == "stalled") stall = "recovered"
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
        // Codes and numbers alone, as in the report: the device's log tells the same story (#5442).
        android.util.Log.i("FinderOpening", "step $step, $reason" + said.filter { it.second != null }.joinToString("") { ", ${it.first} ${it.second}" })
        notes.addLast(SystemClock.elapsedRealtime() to note)
        remember(notes.last().first) { note }
    }

    /**
     * A file was left before its picture, after [ms], for [why]; [origin] is a finer code of ours or of Media3. Past
     * [MOST_LEFT], the oldest that only got ready in a race goes first. The device's own log has it too: neither says
     * which file it was. [audio] is of one left for its language.
     */
    @Synchronized fun left(why: LeftFile, route: String, ms: Long, origin: String? = null, status: Int? = null, opened: Boolean = true,
                           audio: LeftAudio? = null) {
        if (leaves.size == MOST_LEFT) leaves.removeAt(leaves.indexOfFirst { !it.second.first }.coerceAtLeast(0))
        leaves.addLast(SystemClock.elapsedRealtime() to (opened to JSONObject().put("step", LeftFile.STEP).put("reason", why.code)
            .put("route", route).put("duration", ms).put("origin", origin).put("status", status).apply {
                audio?.let { put("wanted", JSONArray(it.wanted)).put("advertised", JSONArray(it.advertised)).put("actual", JSONArray(it.actual)) }
            }))
        remember(leaves.last().first) { leaves.last().second.second }
        android.util.Log.i("FinderOpening", "left $route, ${why.code}, ${origin ?: "-"}, ${status ?: "-"}, in $ms ms${audio?.let { ", $it" }.orEmpty()}")
    }

    /** The file in play, [ms] after its picture, is left for [why], a code of ours or of Media3. */
    fun changed(why: String, route: String, ms: Long) = note("file_change", why, "route" to route, "duration" to ms)

    private fun Entry.step() = JSONObject().put("step", operation).put("reason", reason).put("duration", duration)
        .put("status", status).put("format", format).put("origin", origin).put("discovery", discovery)

    /** As a Relatório de falha tells them, counted back from now. The server keeps the last [MOST_STEPS]. */
    @Synchronized fun steps(): JSONArray {
        val now = SystemClock.elapsedRealtime()
        val asked = entries.recent().map { (at, entry) -> at to entry.step() }
        val left = leaves.recent().map { (at, file) -> at to file.second }
        val others = (asked + notes.recent()).sortedBy { it.first }.takeLast(MOST_STEPS - left.size)
        return JSONArray((others + left).sortedBy { it.first }
            .map { (at, said) -> JSONObject(said.toString()).put("ago", now - at) })
    }

    companion object {
        /** What the server takes of one report (`steps` in packages/engine/src/failures/fields.ts). */
        const val MOST_STEPS = 40
        const val MOST_LEFT = 12
    }

    inner class Attempt(private val operation: String) {
        private val start = SystemClock.elapsedRealtime()
        private var status = 0
        private var origin: String? = null

        private var discovery: JSONObject? = null
        private var found: List<String>? = null

        fun received(code: Int, header: String?, evidence: String? = null) {
            if (evidence != null && evidence.length <= 12_288) discovery = StartGuard.measure {
                val reply = JSONObject(evidence)
                found = searchReasons(reply)
                val counts = JSONObject()
                for (field in listOf("listed", "listMs", "listWaitMs", "resolveMs", "openMs", "inventoryMs", "converterMs", "directMs", "empty", "failed", "mapped", "conflicts", "rejected",
                    "tried", "uncertain", "inventory", "opened", "exhausted", "inspections", "inspected", "omittedProviders")) {
                    val count = reply.opt(field) as? Int ?: continue
                    if (count in 0..1_000_000) counts.put(field, count)
                }
                reply.optJSONArray("providers")?.let { rows ->
                    val providers = JSONArray()
                    for (index in 0 until minOf(rows.length(), 32)) {
                        val row = rows.optJSONObject(index) ?: continue
                        val kept = JSONObject()
                        for (field in listOf("slot", "raw", "omittedRows", "listed", "matched", "unique", "admitted", "merged", "eligible", "selected")) {
                            val count = row.opt(field) as? Int ?: continue
                            val max = if (field == "raw" || field == "omittedRows") 1_048_576 else 1_000_000
                            if (count in 0..max) kept.put(field, count)
                        }
                        for (field in listOf("cached", "byteLimit")) {
                            (row.opt(field) as? Boolean)?.let { kept.put(field, it) }
                        }
                        fun label(field: String, vararg allowed: String) {
                            val value = row.opt(field) as? String ?: return
                            if (value in allowed) kept.put(field, value)
                        }
                        label("state", "pending", "empty", "answered", "failed", "timeout", "cancelled", "disabled")
                        label("variant", "canonical", "mapped")
                        label("limit", "unknown", "truncated")
                        if (kept.length() > 0) providers.put(kept)
                    }
                    if (providers.length() > 0) counts.put("providers", providers)
                }
                counts.takeIf { it.length() > 0 }
            }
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
            if (error != "cancelled") searchReasons = found.orEmpty()
            record(Entry(operation, reason, SystemClock.elapsedRealtime() - start, status, format, origin, discovery))
        }
    }
}
