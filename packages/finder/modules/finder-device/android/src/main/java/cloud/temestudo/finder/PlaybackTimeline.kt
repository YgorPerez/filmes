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
    private var sampler: PlaybackConditions? = null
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

    fun observeConditions(since: Long): PlaybackConditions {
        sampler?.drain(this)
        return PlaybackConditions(since).also { sampler = it }
    }

    private fun append(event: JSONObject, at: Long) {
        if (finished) return
        // Commit earlier observations before assigning any other event its ordinal.
        if (event.getString("type") != "conditions") sampler?.drain(this)
        if (entries.size >= 180) {
            entries.removeAt(1)
            val last = entries[1]
            entries[1] = JSONObject().put("type", "gap").put("order", last.getInt("order")).put("at", last.getLong("at"))
        }
        entries += event.put("order", ++ordinal).put("at", elapsed(at))
        finished = event.getString("type") in ENDINGS
    }

    fun record(event: StartEvent) {
        if (event is StartEvent.Seen) return
        val item = event.json()
        if (event is StartEvent.Stage) item.put("from", elapsed(minOf(event.from, event.at)))
        append(item, event.at)
    }

    fun conditions(at: Long, rate: Long?, reserve: Long?, audio: Boolean?, video: Boolean?, subtitles: Boolean?) {
        append(JSONObject().put("type", "conditions")
            .put("bytesPerSecond", rate ?: JSONObject.NULL).put("reserveMs", reserve ?: JSONObject.NULL)
            .put("audioAdvancing", audio ?: JSONObject.NULL).put("videoAdvancing", video ?: JSONObject.NULL)
            .put("subtitles", subtitles ?: JSONObject.NULL), at)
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

    companion object {
        /** What ends a play: nothing comes after it. */
        val ENDINGS = listOf("left", "failed", "ended")
    }
}

/** Keep four quiet ticks and defer a summary until no earlier tick can precede it. */
internal class PlaybackConditions(since: Long) {
    private var recordedAt = since
    private var detailedUntil = since + 5_000
    private var audio: Int? = null
    private var video: Int? = null

    private data class Sample(val at: Long, val rate: Long?, val reserve: Long?, val audio: Boolean?,
                              val video: Boolean?, val subtitles: Boolean?) {
        fun record(timeline: PlaybackTimeline) = timeline.conditions(at, rate, reserve, audio, video, subtitles)
    }
    private val recent = ArrayDeque<Sample>()

    private var summary: Sample? = null
    private var riskSince: Long? = null

    fun finish(timeline: PlaybackTimeline) {
        summary?.record(timeline)
        summary = null
        recent.clear()
    }

    fun drain(timeline: PlaybackTimeline) {
        summary = null
        for (sample in recent) sample.record(timeline)
        recent.clear()
    }

    fun detail(timeline: PlaybackTimeline, now: Long) {
        drain(timeline)
        detailedUntil = now + 5_000
    }

    private fun advanced(before: Int?, count: Int?): Boolean? =
        if (before == null || count == null || count < before) null else count > before

    fun observe(timeline: PlaybackTimeline, now: Long, paused: Boolean, buffering: Boolean,
                held: Long, rate: Long?, sound: Int?, frames: Int?, subtitles: Boolean?) {
        val reserve = held.takeIf { it in 0..604_800_000L }
        val audioAdvancing = advanced(audio, sound)
        val videoAdvancing = advanced(video, frames)
        audio = sound
        video = frames
        if (!paused && (buffering || (reserve != null && reserve < 3_000) || videoAdvancing == false)) {
            val since = riskSince ?: now.also { riskSince = it }
            // Same limit as playback-conditions.ts.
            if (now - since < 30_000) detail(timeline, now)
        } else riskSince?.let {
            if (now - it >= 30_000) detail(timeline, now)
            riskSince = null
        }
        val sample = Sample(now, rate?.takeIf { it in 0..10_000_000_000L }, reserve, audioAdvancing, videoAdvancing, subtitles)
        if (now <= detailedUntil) {
            sample.record(timeline)
            recordedAt = now
            return
        }
        // Same cadence as playback-conditions.ts.
        if (now - recordedAt >= if (now - detailedUntil < 60_000) 10_000 else 60_000) {
            if (summary != null) finish(timeline)
            summary = sample
            recordedAt = now
        }
        recent.addLast(sample)
        val limit = if (summary == null) 4 else 5
        if (recent.size > limit) recent.removeFirst()
        if (recent.first() === summary) {
            recent.removeFirst().record(timeline)
            summary = null
        }
    }
}
