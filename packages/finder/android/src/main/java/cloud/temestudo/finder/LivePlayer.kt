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

    fun applyCommand(message: JSONObject) {
        if (spent || message.optInt("generation") != generation ||
            message.optLong("sample") != sample || now() - reported >= 10000) return
        spent = true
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

/** One worker and grant per viewing activity, across title replacements. */
class PlaybackRetries {
    private val pending = mutableMapOf<PlaybackCheckpoint, Pair<JSONObject, Boolean>>()

    fun forget(player: PlaybackCheckpoint) { pending.remove(player) }

    fun remember(player: PlaybackCheckpoint, body: JSONObject, completed: Boolean) {
        pending[player] = body to completed
    }

    fun retry(post: (JSONObject) -> JSONObject) {
        for ((player, sample) in pending.toMap()) player.save(sample.first, sample.second, post)
    }
}

/** Keep the last acknowledgement on failure. A retry cannot claim a newer revision. */
class PlaybackCheckpoint(private var saved: JSONObject, private val retries: PlaybackRetries = PlaybackRetries()) {
    private var finished = false

    fun save(body: JSONObject, completed: Boolean, post: (JSONObject) -> JSONObject): Boolean {
        retries.forget(this)
        if (body.has("episodeId")) {
            if (completed && finished) return true
            body.put("completed", completed)
        }
        if (completed) body.put("position", 0)
        else if ((!body.has("episodeId") || !finished) && saved.getInt("position") == body.getInt("position")) return true
        return runCatching {
            saved = post(body.put("revisions", saved.getJSONArray("revisions")))
            finished = completed
        }.onFailure { retries.remember(this, body, completed) }.isSuccess
    }
}
