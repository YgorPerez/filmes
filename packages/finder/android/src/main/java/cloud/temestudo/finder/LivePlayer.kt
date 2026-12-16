package cloud.temestudo.finder

import android.media.MediaPlayer
import android.os.SystemClock
import androidx.media3.common.Player
import org.json.JSONArray
import org.json.JSONObject

/** Bound to one prepared title. A command spends the sample it was based on. */
class LivePlayer private constructor(
    private val film: String,
    private val generation: Int,
    private val source: Int,
    private val now: () -> Long,
    private val playing: () -> Boolean,
    private val position: () -> Int,
    private val length: () -> Int,
    val start: () -> Unit,
    val pause: () -> Unit,
    private val seek: (Int) -> Unit
) {
    constructor(media: MediaPlayer, film: String, generation: Int, source: Int = 1, now: () -> Long = SystemClock::elapsedRealtime) :
        this(film, generation, source, now, media::isPlaying, media::getCurrentPosition, media::getDuration,
            media::start, media::pause, media::seekTo)

    constructor(media: Player, film: String, generation: Int, source: Int = 1) :
        this(film, generation, source, SystemClock::elapsedRealtime, media::getPlayWhenReady,
            { media.currentPosition.toInt() }, { media.duration.coerceAtLeast(0).toInt() },
            media::play, media::pause, { media.seekTo(it.toLong()) })

    val isPlaying get() = playing()
    val currentPosition get() = position().coerceAtLeast(0)
    val duration get() = length().coerceAtLeast(0)
    fun seekTo(target: Int) = seek(target.coerceIn(0, duration))

    private var sample = 0L
    private var reported = 0L
    private var spent = true

    fun state(): JSONObject {
        reported = now()
        spent = false
        return JSONObject().put("type", "state").put("film", film).put("source", source)
            .put("generation", generation).put("sample", ++sample)
            .put("playing", isPlaying).put("position", currentPosition)
            .put("duration", duration)
    }

    fun positionFor(attendees: JSONArray): JSONObject = JSONObject()
        .put("attendees", attendees).put("film", film)
        .put("position", currentPosition)

    fun invalidateSample() { spent = true }

    fun consume(message: JSONObject): Boolean {
        if (spent || message.optInt("generation") != generation ||
            message.optLong("sample") != sample || now() - reported >= 10000) return false
        spent = true
        return true
    }

    fun applyCommand(message: JSONObject) {
        if (!consume(message)) return
        when (message.optString("type")) {
            "pause" -> if (isPlaying) pause()
            "play" -> if (!isPlaying) start()
            "seek" -> seekTo(message.getInt("position"))
        }
    }
}

/** No title is prepared yet. Only a fresh invitation may start the first film. */
class ReadyPlayer(private val now: () -> Long = SystemClock::elapsedRealtime) {
    private var sample = 0L
    private var reported: Long? = null

    fun state(): JSONObject {
        reported = now()
        return JSONObject().put("type", "ready").put("generation", 0).put("sample", ++sample)
    }

    fun accept(message: JSONObject): String? {
        val sent = reported ?: return null
        if (message.optString("type") != "start" || message.optInt("generation", -1) != 0 ||
            message.optLong("sample") != sample || now() - sent >= 10000) return null
        reported = null
        return message.getString("film")
    }
}

/** Keep the last acknowledgement on failure. A retry cannot claim a newer revision. */
class PlaybackCheckpoint(private var saved: JSONObject) {
    private var finished = false
    private var pendingCompletion: JSONObject? = null

    // Once another episode owns the position, only its predecessor's history is due.
    fun pendingHistory(): JSONObject? = pendingCompletion?.let {
        JSONObject().put("show", it.getString("film")).put("episode", it.getString("episodeId"))
            .put("attendees", it.getJSONArray("attendees"))
    }

    fun retryCompletion(post: (JSONObject) -> JSONObject) {
        pendingCompletion?.let { save(it, true, post) }
    }

    fun save(body: JSONObject, completed: Boolean, post: (JSONObject) -> JSONObject): Boolean {
        if (body.has("episodeId")) {
            if (completed && finished) return true
            pendingCompletion = body.takeIf { completed }
            body.put("completed", completed)
        }
        if (completed) body.put("position", 0)
        else if ((!body.has("episodeId") || !finished) && saved.getInt("position") == body.getInt("position")) return true
        return runCatching {
            saved = post(body.put("revisions", saved.getJSONArray("revisions")))
            pendingCompletion = null
            finished = completed
        }.isSuccess
    }
}
