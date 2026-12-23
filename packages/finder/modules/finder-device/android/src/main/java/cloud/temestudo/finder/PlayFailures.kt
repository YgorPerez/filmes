package cloud.temestudo.finder

import android.content.Context
import java.util.concurrent.Executor
import org.json.JSONObject

/**
 * What went wrong in one viewing, once per file, on its way to [FailureReports] (#2930, the web player's `tell`). The
 * play never waits for it: the server and the file's link are asked on [executor], which outlives the player. Called
 * on the main thread.
 */
internal class PlayFailures(private val context: Context, private val executor: Executor, private val reports: () -> FailureReports) {
    /** Who was watching, and the token that says so. */
    data class Viewers(val bearer: String?, val people: List<String>)

    private val told = mutableSetOf<String>()
    /** What came of reading each failed file's link, once. */
    private val links = mutableMapOf<String, Lazy<JSONObject?>>()

    /** She plays again: each file may fail again. */
    fun again() {
        told.clear()
        links.clear()
    }

    /** Reads the link of [file] once (none for a torrent), if a report of [viewers] may leave: why it failed is there for a moment only. */
    fun test(viewers: Viewers, file: String, url: String?, video: VideoCache.Phone?, trace: PlaybackTrace) {
        if (file in links) return
        val cache = video?.did
        val link = lazy {
            runCatching {
                if (url == null) cache?.let { JSONObject().put("cache", it) }
                else if (!reports().leave(viewers.bearer, viewers.people)) null
                else reports().readLink(url).put("cache", cache).also {
                    trace.note("link_test", if (it.getBoolean("readable")) "readable" else "unreadable",
                        "status" to it.opt("status"), "format" to it.opt("type"))
                }
            }.getOrNull()
        }
        links[file] = link
        executor.execute { link.value }
    }

    fun tell(viewers: Viewers, failure: JSONObject, file: JSONObject?) {
        val id = file?.getString("id")
        if (!told.add("${failure.getString("code")} $id")) return
        val link = links[id]
        val app = context.applicationContext
        executor.execute {
            runCatching {
                if (!reports().leave(viewers.bearer, viewers.people)) return@execute
                file?.put("link", link?.value)
                reports().send(app, viewers.bearer, viewers.people, failure.put("file", file))
            }
        }
    }
}
