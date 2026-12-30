package cloud.temestudo.finder

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** The player when the engine is asked: how long the film is and how much of it is held, in ms, and [bytes], all it read from the engine. */
internal data class PlayerPace(val filmMs: Long, val heldMs: Long, val bytes: Long, val state: String, /** Whether it asks for more now. */ val asks: Boolean)

/**
 * What a film by torrent needs, what the torrent receives and what the player reads of it, for the device's log (#5531).
 * A film that waits while its player asks, with the torrent under what the file needs, has a slow source. With the
 * torrent over it, or a player that does not ask, the app is to blame. The engine fetches little for a player that
 * does not ask, counts the whole torrent, and does not say which peers send. Told each [WINDOW_MS].
 */
internal class TorrentPace {
    private class Look(val url: String, val at: Long, val received: Long, val read: Long)
    private var last: Look? = null

    /** [url] is the engine's own, with the file's number at its end. Null until a whole window of the same file was seen. */
    @Synchronized fun look(url: String, now: Long, seen: TorrentObservation, player: PlayerPace): String? {
        val since = last?.takeIf { it.url == url && it.received <= seen.downloaded && it.read <= player.bytes }
        if (since != null && now - since.at < WINDOW_MS) return null
        last = Look(url, now, seen.downloaded, player.bytes)
        if (since == null) return null
        fun aSecond(bytes: Long) = bytes * 1000 / (now - since.at)
        val size = url.toHttpUrlOrNull()?.pathSegments?.lastOrNull()?.toIntOrNull()?.let(seen.lengths::getOrNull)
        val needs = size?.takeIf { player.filmMs > 0 }?.let { it * 1000 / player.filmMs }
        return "torrent of ${size?.let { it / 1_000_000 } ?: "?"} MB, needs ${needs ?: "?"}, " +
            "torrent receives ${aSecond(seen.downloaded - since.received)}, player reads ${aSecond(player.bytes - since.read)} bytes a second, " +
            "${seen.peers} peers of ${seen.known} known, ${seen.bad} bad pieces, ${player.heldMs} ms held, " +
            "${player.state}, ${if (player.asks) "asks for more" else "does not ask"}"
    }

    private companion object {
        const val WINDOW_MS = 4_000L
    }
}
