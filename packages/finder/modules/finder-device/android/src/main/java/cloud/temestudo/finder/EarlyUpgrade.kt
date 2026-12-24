package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

// A play starts with the first good source ready (#3243), so it may begin in a lower quality than the
// device could show. Soon after, a higher one takes over by itself, once (#3251, spec #3235, D9).

/** How much of the video plays before the quality it has stays. */
internal const val UPGRADE_MS = 30_000L
/** The video ahead of her that says the network carries more than it plays (#3245). */
internal const val UPGRADE_AHEAD_MS = 20_000L
/** For how long after a move, and after how much of a stop, the source it had comes back. */
internal const val UPGRADE_TRIAL_MS = 60_000L
internal const val UPGRADE_STOPPED_MS = 3_000L

/** The highest picture a play is moved to by itself: 1080p on a phone, else the play's [limit]. */
internal fun upgradeCeiling(device: String, limit: Int) = if (device == "phone") minOf(limit, 1080) else limit

/**
 * The files of the resolver's [data] higher than [height], up to [ceiling], the highest first: those with
 * the [audio] she hears, in a codec of [video], what the device decodes (null when it does not say). Never
 * a torrent: the few bytes read before it plays do not say whether it keeps up with a heavier film (#3245).
 */
internal fun betterSources(
    data: JSONObject, playing: Int, height: Int, ceiling: Int, audio: String, excluded: Set<String>, video: JSONArray?,
): List<JSONObject> {
    val decoded = video?.let { list -> List(list.length()) { list.optString(it) } }
    return raceCandidates(data, playing, excluded, ceiling, audio)
        .filter { !it.has("torrent") && it.optInt("resolution") > height && (decoded == null || it.optString("codec").let { c -> c.isEmpty() || c in decoded }) }
        .sortedByDescending { it.optInt("resolution") }
}

/** The video she watched, by the player's place at each look: a jump in it is not counted. */
internal class WatchedVideo {
    var ms = 0L
        private set
    private var last: Long? = null

    fun at(position: Long) {
        val moved = position - (last ?: position)
        last = position
        // Twice the speed for a few late looks is less than the 10 s of a button.
        if (moved in 0 until 10_000) ms += moved
    }

    /** Another player starts, at its own place. */
    fun opened(position: Long) {
        last = position
    }
}
