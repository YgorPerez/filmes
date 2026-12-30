package cloud.temestudo.finder

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** The player when the engine is asked: how long the film is and how much of it is held, in ms, and [bytes], all it read from the engine. */
internal data class PlayerPace(val filmMs: Long, val heldMs: Long, val bytes: Long, val state: String, /** Whether it asks for more now. */ val asks: Boolean)

/**
 * What a film by torrent needs, what comes of its file and what the player reads of it, for the device's log (#5531).
 * A film that waits while its player asks, with its file under what it needs, has a slow source, unless the rest of
 * the torrent takes the difference. With the file over it, or a player that does not ask, the app is to blame. The
 * engine fetches little for a player that does not ask. Told each [WINDOW_MS].
 */
internal class TorrentPace {
    private class Look(val url: String, val at: Long, val file: Long, val torrent: Long, val read: Long)
    private var last: Look? = null

    /** Whether the last whole window of the file in play brought a quarter more than the film needs on average (#5863). */
    @Volatile var carries = false
        private set

    /** [url] is the engine's own, with the file's number at its end. Null until a whole window of the same file was seen. */
    @Synchronized fun look(url: String, now: Long, seen: TorrentObservation, player: PlayerPace): String? {
        val file = url.toHttpUrlOrNull()?.pathSegments?.lastOrNull()?.toIntOrNull()?.let(seen.files::getOrNull)
        val came = file?.received ?: 0
        val since = last?.takeIf { it.url == url && it.file <= came && it.torrent <= seen.downloaded && it.read <= player.bytes }
        if (since != null && now - since.at < WINDOW_MS) return null
        last = Look(url, now, came, seen.downloaded, player.bytes)
        if (since == null) {
            carries = false
            return null
        }
        fun aSecond(bytes: Long) = bytes * 1000 / (now - since.at)
        val needs = file?.takeIf { player.filmMs > 0 }?.let { it.length * 1000 / player.filmMs }
        carries = needs != null && aSecond(came - since.file) * 4 >= needs * 5
        return "torrent file of ${file?.let { it.length / 1_000_000 } ?: "?"} MB, needs ${needs ?: "?"}, " +
            "file receives ${file?.let { aSecond(came - since.file) } ?: "?"}, torrent receives ${aSecond(seen.downloaded - since.torrent)}, " +
            "player reads ${aSecond(player.bytes - since.read)} bytes a second, " +
            "${seen.sending} of ${seen.peers} peers send, ${seen.known} known, ${seen.bad} bad pieces, ${player.heldMs} ms held, " +
            "${player.state}, ${if (player.asks) "asks for more" else "does not ask"}"
    }

    private companion object {
        const val WINDOW_MS = 4_000L
    }
}
