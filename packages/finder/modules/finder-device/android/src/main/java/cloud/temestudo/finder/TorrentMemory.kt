package cloud.temestudo.finder

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * What a torrent that played leaves for its next play (#2802): its list of files, so nobody has to be
 * found to read it, the addresses that were sending, and which of its files played. In the app's cache,
 * for [KEPT_MS], the [KEPT] newest; the app's own cache clearing and leaving the account delete it.
 */
internal class TorrentMemory(private val folder: File, private val now: () -> Long = System::currentTimeMillis) {
    class Known(val metaInfo: String, val peers: List<String>, val played: Set<Int>)

    private fun file(hash: String) = File(folder, "$hash.json")

    @Synchronized fun of(hash: String): Known? {
        val file = file(hash)
        if (now() - file.lastModified() > KEPT_MS) return null
        return runCatching {
            val saved = JSONObject(file.readText())
            val peers = saved.getJSONArray("peers")
            val played = saved.getJSONArray("played")
            Known(saved.getString("metaInfo"), List(peers.length()) { peers.getString(it) },
                List(played.length()) { played.getInt(it) }.toSet())
        }.getOrNull()
    }

    /** [index] of the torrent plays. A moment with nobody connected keeps the addresses it had. */
    @Synchronized fun save(hash: String, metaInfo: String, peers: List<String>, index: Int) {
        if (metaInfo.length > LARGEST) return
        val before = of(hash)
        runCatching {
            folder.mkdirs()
            val written = File(folder, "$hash.new")
            written.writeText(JSONObject().put("metaInfo", metaInfo)
                .put("peers", JSONArray(peers.ifEmpty { before?.peers.orEmpty() }))
                .put("played", JSONArray(before?.played.orEmpty() + index)).toString())
            written.setLastModified(now())
            written.renameTo(file(hash))
            folder.listFiles().orEmpty().sortedByDescending { it.lastModified() }.drop(KEPT).forEach { it.delete() }
        }
    }

    @Synchronized fun forget(hash: String) {
        file(hash).delete()
    }

    companion object {
        private const val KEPT_MS = 7 * 24 * 3_600_000L
        private const val KEPT = 20
        /** Characters of a list of files, in hexadecimal; the engine reads one of at most 8 MB. */
        private const val LARGEST = 4 shl 20
        fun folder(cache: File) = File(cache, "torrents-known")
    }
}
