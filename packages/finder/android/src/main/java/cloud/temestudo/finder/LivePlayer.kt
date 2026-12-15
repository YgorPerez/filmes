package cloud.temestudo.finder

import android.media.MediaPlayer
import android.os.SystemClock
import org.json.JSONObject

/** Bound to one prepared title. A command spends the sample it was based on. */
class LivePlayer(
    private val media: MediaPlayer,
    private val film: String,
    private val generation: Int,
    private val source: Int = 1,
    private val now: () -> Long = SystemClock::elapsedRealtime
) {
    private var sample = 0L
    private var reported = 0L
    private var spent = true

    fun state(): JSONObject {
        reported = now()
        spent = false
        return JSONObject().put("type", "state").put("film", film).put("source", source)
            .put("generation", generation).put("sample", ++sample)
            .put("playing", media.isPlaying).put("position", media.currentPosition.coerceAtLeast(0))
            .put("duration", media.duration.coerceAtLeast(0))
    }

    fun positionFor(person: String): JSONObject = JSONObject()
        .put("person", person).put("film", film)
        .put("position", media.currentPosition.coerceAtLeast(0))

    fun applyCommand(message: JSONObject, transport: (Int, Boolean) -> Unit = { _, _ -> }) {
        if (spent || message.optInt("generation") != generation ||
            message.optLong("sample") != sample || now() - reported >= 10000) return
        spent = true
        when (message.optString("type")) {
            "pause" -> if (media.isPlaying) media.pause()
            "play" -> if (!media.isPlaying) media.start()
            "seek" -> return media.seekTo(message.getInt("position").coerceIn(0, media.duration.coerceAtLeast(0)))
            else -> return
        }
        transport(media.currentPosition.coerceAtLeast(0), media.isPlaying)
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
