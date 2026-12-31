package cloud.temestudo.finder

import android.os.SystemClock
import androidx.media3.common.Player
import org.json.JSONArray
import org.json.JSONObject

internal fun Player.wantsPlay(playback: TitlePlayback?) =
    if (playback != null && playback.checkingOriginal === this) playback.playWhenReady else playWhenReady

internal fun Player.requestPlay(playback: TitlePlayback?, play: Boolean) {
    if (playback != null && playback.checkingOriginal === this) playback.requestWhileChecking(play)
    else playWhenReady = play
}

internal fun SourceRace<*, *>.observePlayer(
    player: Player, playback: TitlePlayback?, replacing: Boolean, current: LivePlayer?, initial: Int,
) = observeOpening(!replacing && player.wantsPlay(playback), player.playbackState == Player.STATE_READY,
    player.isPlaying, current?.currentPosition, initial)

/** Before the player knows the length, clamp only to the start. */
internal fun seekPosition(target: Int, duration: Int) =
    if (duration > 0) target.coerceIn(0, duration) else target.coerceAtLeast(0)

/** Bound to one prepared title. A command answers one of the last samples, and spends them all. */
class LivePlayer internal constructor(
    private val film: String,
    private val generation: Int,
    private val source: Int,
    private val tracks: LiveTracks,
    private val now: () -> Long,
    private val playing: () -> Boolean,
    private val position: () -> Int,
    private val length: () -> Int,
    val start: () -> Unit,
    val pause: () -> Unit,
    private val seek: (Int) -> Unit,
    internal val media3: Player? = null
) {
    constructor(media: Player, film: String, generation: Int, source: Int = 1, playback: TitlePlayback? = null, now: () -> Long = SystemClock::elapsedRealtime) :
        this(film, generation, source, LiveTracks(media, playback), now, { media.wantsPlay(playback) },
            { media.currentPosition.toInt() }, { media.duration.coerceAtLeast(0).toInt() },
            { media.requestPlay(playback, true) }, { media.requestPlay(playback, false) }, { media.seekTo(it.toLong()) }, media)

    val isPlaying get() = playing()
    val currentPosition get() = position().coerceAtLeast(0)
    val duration get() = length().coerceAtLeast(0)
    fun seekTo(target: Int) {
        touched(StartInterruption.SEEK)
        seek(seekPosition(target, duration))
    }
    /** Told what she does to the film, here or on a phone, before it is done (#4327). The player's own moves go around it. */
    internal var touched: (StartInterruption) -> Unit = {}

    private var sample = 0L
    /** When it said each sample. One that crosses a command leaves the command good (#4138). */
    private val reports = mutableMapOf<Long, Long>()

    private fun isFresh(reported: Long) = now() - reported < 10000

    fun state(): JSONObject {
        reports.values.removeAll { !isFresh(it) }
        reports[++sample] = now()
        return JSONObject().put("type", "state").put("film", film).put("source", source)
            .put("generation", generation).put("sample", sample)
            .put("playing", isPlaying).put("position", currentPosition)
            .put("duration", duration).also(tracks::report)
    }

    fun positionFor(attendees: JSONArray): JSONObject = JSONObject()
        .put("attendees", attendees).put("film", film)
        .put("position", currentPosition)

    fun trackOptions(options: MutableList<Pair<String, () -> Unit>>, report: () -> Unit) {
        tracks.options(options, report)
    }

    fun invalidate() { reports.clear() }

    fun consume(message: JSONObject): Boolean {
        val reported = reports[message.optLong("sample")] ?: return false
        if (message.optInt("generation") != generation || !isFresh(reported)) return false
        reports.clear()
        return true
    }

    fun applyCommand(message: JSONObject): Boolean {
        if (!consume(message)) return false
        when (message.optString("type")) {
            "pause" -> if (isPlaying) pause()
            "play" -> if (!isPlaying) start()
            "audio", "subtitles" -> {
                if (message.getString("type") == "audio") touched(StartInterruption.CHANGE)
                tracks.choose(message.getString("type") == "audio", message.optInt("value"))
            }
            "seek" -> seekTo(message.getInt("position"))
        }
        return true
    }
}

/** A fresh invitation belongs to one idle generation, including after source exhaustion. */
class ReadyPlayer(private val now: () -> Long = SystemClock::elapsedRealtime) {
    private var sample = 0L
    private var reported: Long? = null

    fun state(generation: Int = 0): JSONObject {
        reported = now()
        return JSONObject().put("type", "ready").put("generation", generation).put("sample", ++sample)
    }

    fun accept(message: JSONObject, generation: Int = 0): String? {
        val sent = reported ?: return null
        if (message.optString("type") != "start" || message.optInt("generation", -1) != generation ||
            message.optLong("sample") != sample || now() - sent >= 10000) return null
        reported = null
        return message.getString("film")
    }
}

/** One worker and grant per viewing activity, across title replacements. */
class PlaybackRetries {
    private val pending = mutableSetOf<PlaybackCheckpoint>()
    private val pendingHistory = mutableListOf<JSONObject>()

    fun track(player: PlaybackCheckpoint, saved: Boolean) {
        if (saved) pending.remove(player) else pending.add(player)
    }

    fun retire(player: PlaybackCheckpoint) {
        if (pending.remove(player)) player.pendingHistory()?.let { pendingHistory.add(it) }
    }

    fun retry(history: (JSONObject) -> Boolean = { false }, post: (JSONObject) -> JSONObject) {
        pendingHistory.removeAll { runCatching { history(it) }.getOrDefault(false) }
        for (player in pending.toList()) player.flush(post)
    }
}

/** A replay can replace a pause, but must follow the group's unacknowledged completion. */
class PlaybackCheckpoint(@Volatile private var saved: JSONObject, private val retries: PlaybackRetries = PlaybackRetries()) {
    private var finished = false
    private var completion: JSONObject? = null
    private var pause: JSONObject? = null
    // The single viewing worker must settle this exact write before a later PiP sample.
    private var unconfirmed: JSONObject? = null
    private var duration = 0
    private var stale = false

    /** The position the server has. */
    val position: Int get() = saved.getInt("position")

    // Another episode owns progress after replacement. Only history can still be sent.
    fun pendingHistory(): JSONObject? = completion?.takeIf { it.has("episodeId") }?.let {
        JSONObject().put("show", it.getString("film")).put("episode", it.getString("episodeId"))
            .put("attendees", it.getJSONArray("attendees"))
    }

    fun save(body: JSONObject, completed: Boolean, post: (JSONObject) -> JSONObject): Boolean {
        if (stale) return false
        if (body.has("episodeId")) body.put("completed", completed)
        if (completed) {
            if (body.has("episodeId") && finished && unconfirmed == null && completion == null && pause == null) return true
            pause = null
            if (completion == null) completion = body.put("position", 0)
        } else pause = body
        return flush(post)
    }

    fun flush(post: (JSONObject) -> JSONObject): Boolean {
        fun send(body: JSONObject) {
            if (body.has("episodeId") && !body.has("checkpoint"))
                body.put("checkpoint", java.util.UUID.randomUUID().toString())
            val reply = post(body.put("revisions", saved.getJSONArray("revisions")))
            // A truncated success is just as uncertain as a missing reply.
            reply.getInt("position")
            reply.getJSONArray("revisions")
            saved = reply
            duration = body.optInt("duration")
        }
        val result = runCatching {
            unconfirmed?.let {
                send(it)
                unconfirmed = null
                finished = false
            }
            completion?.let {
                send(it)
                finished = true
                completion = null
            }
            pause?.let {
                val episode = it.has("episodeId")
                val changedLength = duration > 0 && it.optInt("duration", duration) != duration
                if (episode && (finished || changedLength) || position != it.getInt("position")) {
                    if (episode) {
                        unconfirmed = it
                        pause = null
                    }
                    send(it)
                    unconfirmed = null
                    finished = false
                }
                pause = null
            }
        }
        val refusal = (result.exceptionOrNull() as? Refusal)?.takeIf { it.code == 400 }
        if (refusal != null) {
            stale = refusal.reason == "stale_revisions"
            unconfirmed = null
            pause = null
            completion = null
        }
        retries.track(this, result.isSuccess || refusal != null)
        return result.isSuccess
    }
}
