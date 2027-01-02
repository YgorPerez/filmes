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
/** Bytes a second a 4K P2P torrent must sustain before taking over from 1080p (16 Mbps, #4051). */
internal const val UPGRADE_TORRENT_THROUGHPUT = 2_000_000L

/** Media3 estimates bandwidth inside the allowed video group. After a drain,
 * reopen that group only once delivery has replaced the entire recovery window.
 * See followEpisode in media-reading.ts for the same rule in hls.js. */
internal class VariantRecovery {
    private var delay = 0L
    private var recovering = false
    private var since: Long? = null
    private var reserve = 0L

    fun interrupt() { since = null }

    fun limit(output: Int, lowest: Int, at: Long, ahead: Long, left: Long): Int {
        if (ahead < UPGRADE_AHEAD_MS && left > UPGRADE_AHEAD_MS) {
            if (!recovering) delay = minOf(UPGRADE_AHEAD_MS, maxOf(CANDIDATE_HELD_MS, delay * 2))
            recovering = true
            interrupt()
        }
        if (!recovering) return output
        if (ahead < UPGRADE_AHEAD_MS) return minOf(lowest, output)
        val start = since
        if (start == null || at < start) {
            since = at
            reserve = ahead
        } else if (at - start >= delay && ahead >= reserve) {
            recovering = false
            return output
        }
        return minOf(lowest, output)
    }
}

/** Of what a file needs on average, what the network has to carry for it (#5442). */
internal const val UPGRADE_SPARE = 1.25

/**
 * Whether the network, which brought [best] bytes a second at its best, carries [file] over a film of [lengthMs] (#5442). One
 * whose need nobody knows gets its chance.
 */
internal fun fitsNetwork(file: JSONObject, lengthMs: Long, best: Long): Boolean {
    val size = file.optLong("size")
    return size <= 0 || lengthMs <= 0 || best <= 0 || size * 1000.0 / lengthMs * UPGRADE_SPARE <= best
}

/**
 * Those of [files] that may take over now, and the debrid's that the network does not carry. The measure comes from what
 * plays, and may be low: a torrent beyond it still has its turn, once none that fits is left (#5593).
 */
internal fun carried(files: List<JSONObject>, lengthMs: Long, best: Long): Pair<List<JSONObject>, List<JSONObject>> {
    val (fit, large) = files.partition { fitsNetwork(it, lengthMs, best) }
    val (torrents, links) = large.partition { it.has("torrent") }
    return fit.ifEmpty { torrents } to links
}

/** Whether [file] is a torrent that the server says this network does not carry: one that fits goes before it (#5593). */
internal fun isHeavyTorrent(file: JSONObject) = file.has("torrent") && !file.optBoolean("fits", true)

/** Whether an open 4K P2P torrent sustains enough throughput to take over (#4051). */
internal fun torrentUpgradeReady(observation: TorrentObservation?) =
    (observation?.throughput ?: 0) >= UPGRADE_TORRENT_THROUGHPUT

/** The same fitted picture as playback-lifecycle.ts. A missing size keeps the previous device fallback. */
internal fun outputResolution(width: Int, height: Int, aspect: Double = 16.0 / 9): Int? {
    if (width <= 0 || height <= 0) return null
    val lines = minOf(width / aspect, height.toDouble()) * maxOf(1.0, aspect * 9 / 16)
    return when {
        lines <= 480 -> 480
        lines <= 720 -> 720
        lines <= 1080 -> 1080
        else -> 2160
    }
}

internal fun upgradeCeiling(device: String, limit: Int, output: Int?) =
    minOf(limit, output ?: if (device == "phone") 1080 else limit)

/**
 * The files of the resolver's [data] higher than [height], up to [ceiling], the highest first: those with
 * the [audio] she hears, in a codec of [video], what the device decodes (null when it does not say).
 * With [torrents], 4K P2P torrents (2160p) are also included when [ceiling] allows 2160p (#4051);
 * lower-resolution torrents stay out (#3245).
 */
internal fun betterSources(
    data: JSONObject, playing: Int, height: Int, ceiling: Int, audio: String, excluded: Set<String>, video: JSONArray?,
    torrents: Boolean = false,
): List<JSONObject> {
    val decoded = video?.let { list -> List(list.length()) { list.optString(it) } }
    return raceCandidates(data, playing, excluded, ceiling, audio)
        .filter {
            val res = it.optInt("resolution")
            val allowed = !it.has("torrent") || (torrents && ceiling >= 2160 && res >= 2160)
            allowed && !isUnshown(it) && res > height && (decoded == null || it.optString("codec").let { c -> c.isEmpty() || c in decoded })
        }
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
