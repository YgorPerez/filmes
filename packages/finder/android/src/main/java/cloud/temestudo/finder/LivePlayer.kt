package cloud.temestudo.finder

import android.media.MediaPlayer
import android.os.SystemClock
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
