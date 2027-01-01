package cloud.temestudo.finder

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONObject

/** The ordered, bounded snapshot shared with playback-timeline.ts. No player key leaves this object. */
internal class PlaybackTimeline(val origin: Long, now: Long, saved: JSONObject? = null) {
    private val day = saved?.getString("day") ?: SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }.format(Date(System.currentTimeMillis() - (now - origin).coerceAtLeast(0)))
    private val entries = mutableListOf<JSONObject>()
    private val files = mutableMapOf<String, Int>()
    var ordinal = 0
        private set
    private var fileCount = 0
    private var pending: Pair<Int, String>? = null
    private var effective: Int? = null
    var finished = false
        private set

    init {
        saved?.getJSONArray("entries")?.let { all ->
            for (i in 0 until all.length()) {
                val item = all.getJSONObject(i)
                entries += item
                ordinal = item.getInt("order")
                fileCount = maxOf(fileCount, item.optInt("file"))
            }
            signal("gap", now)
        }
    }

    fun snapshot(): JSONObject = JSONObject().put("day", day).put("entries", JSONArray(entries))

    private fun elapsed(at: Long) = (at - origin).coerceAtLeast(0)

    private fun append(event: JSONObject, at: Long) {
        if (finished) return
        if (entries.size >= 180) {
            entries.removeAt(1)
            val last = entries[1]
            entries[1] = JSONObject().put("type", "gap").put("order", last.getInt("order")).put("at", last.getLong("at"))
        }
        entries += event.put("order", ++ordinal).put("at", elapsed(at))
        finished = event.getString("type") in listOf("left", "failed", "ended")
    }

    fun record(event: StartEvent) {
        if (event is StartEvent.Seen) return
        val item = event.json()
        if (event is StartEvent.Stage) item.put("from", elapsed(minOf(event.from, event.at)))
        append(item, event.at)
    }

    fun signal(type: String, at: Long) = append(JSONObject().put("type", type), at)

    fun request(key: String, route: String, via: String?, at: Long) {
        val file = files.getOrPut(key) { ++fileCount }
        if (via != null) pending = file to via
        append(JSONObject().put("type", if (via == null) "candidate" else "requested").put("file", file).put("route", route), at)
    }

    fun playing(at: Long) {
        val (file, route) = pending ?: return
        if (effective != null && effective != file) signal("switch", at)
        effective = file
        pending = null
        append(JSONObject().put("type", "effective").put("file", file).put("route", route), at)
    }
}
