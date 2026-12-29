package cloud.temestudo.finder

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * What a film by torrent needs, what its swarm sends and what the player reads of it, for the device's log (#5531): a
 * film that stops with the swarm under what the file needs has a slow source, and with the player alone under it, the
 * app is to blame. Told each [WINDOW_MS], whichever thread asked the engine.
 */
internal class TorrentPace {
    private class Look(val url: String, val at: Long, val sent: Long, val read: Long)
    private var last: Look? = null

    /** [url] is the engine's own, with the file's number at its end; [read] is all the player read so far, and [film] and
     * [held] are in ms. Null until a whole window of the same file was seen. */
    @Synchronized fun look(url: String, now: Long, seen: TorrentObservation, read: Long, film: Long, held: Long, stands: Boolean): String? {
        val since = last?.takeIf { it.url == url && it.sent <= seen.downloaded && it.read <= read }
        if (since != null && now - since.at < WINDOW_MS) return null
        last = Look(url, now, seen.downloaded, read)
        if (since == null) return null
        fun aSecond(bytes: Long) = bytes * 1000 / (now - since.at)
        val size = url.toHttpUrlOrNull()?.pathSegments?.lastOrNull()?.toIntOrNull()?.let(seen.lengths::getOrNull)
        val needs = size?.takeIf { film > 0 }?.let { it * 1000 / film }
        return "torrent of ${size?.let { it / 1_000_000 } ?: "?"} MB, needs ${needs ?: "?"}, " +
            "swarm brings ${aSecond(seen.downloaded - since.sent)}, player reads ${aSecond(read - since.read)} bytes a second, " +
            "${seen.sending} of ${seen.peers} peers send, ${seen.bad} bad pieces, $held ms held, ${if (stands) "stands" else "plays"}"
    }

    private companion object {
        const val WINDOW_MS = 4_000L
    }
}
