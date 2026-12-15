package cloud.temestudo.finder

import android.media.MediaPlayer
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

/** Bound to one prepared title. A command spends the sample it was based on. */
class LivePlayer(
    private val media: MediaPlayer,
    private val film: String,
    private val generation: Int,
    private val now: () -> Long = SystemClock::elapsedRealtime
) {
    private var sample = 0L
    private var reported = 0L
    private var spent = true

    fun state(): JSONObject {
        reported = now()
        spent = false
        return JSONObject().put("type", "state").put("film", film)
            .put("generation", generation).put("sample", ++sample)
            .put("playing", media.isPlaying).put("position", media.currentPosition.coerceAtLeast(0))
            .put("duration", media.duration.coerceAtLeast(0))
    }

    fun positionFor(attendees: JSONArray): JSONObject = JSONObject()
        .put("attendees", attendees).put("film", film)
        .put("position", media.currentPosition.coerceAtLeast(0))

    fun applyCommand(message: JSONObject) {
        if (spent || message.optInt("generation") != generation ||
            message.optLong("sample") != sample || now() - reported >= 10000) return
        spent = true
        when (message.optString("type")) {
            "pause" -> if (media.isPlaying) media.pause()
            "play" -> if (!media.isPlaying) media.start()
            "seek" -> media.seekTo(message.getInt("position").coerceIn(0, media.duration.coerceAtLeast(0)))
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
    fun save(body: JSONObject, completed: Boolean, post: (JSONObject) -> JSONObject): Boolean {
        if (completed) body.put("position", 0)
        else if (saved.getInt("position") == body.getInt("position")) return true
        return runCatching {
            saved = post(body.put("revisions", saved.getJSONArray("revisions")))
        }.isSuccess
    }
}
