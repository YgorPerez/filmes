package cloud.temestudo.finder

import android.os.Handler
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/**
 * Puts the subtitle that plays in the time of the file's own ones (#5460), whose [lines] the player finds in the file's
 * index. The server compares them, and gets times only. On the main thread, but for the asking.
 */
internal class FileReference(
    private val playback: TitlePlayback,
    private val query: JSONObject,
    private val main: Handler,
    private val worker: Executor,
    private val request: (JSONObject) -> JSONObject,
    private val lines: () -> FileLines?,
    /** The time is known, and in place. */
    private val answered: () -> Unit,
    private val told: () -> Unit,
) {
    /** One subtitle, by its [id] on the server and in the player ([track]). */
    private class Search(val id: String, val track: String?) {
        val since = SystemClock.elapsedRealtime()
        var pending = false
        var over = false
        /** The tracks of the file that fit nothing. */
        var passed = 0
        /** How many lines there have to be to ask again, while the film is being read. */
        var next = 0
        var failures = 0
        var moved = false
    }
    private var search: Search? = null
    /** The file's own lines said the time of the subtitle. */
    var sure = false
        private set

    /** A jump goes on with the search there is. */
    fun begin(id: String, track: String?) {
        if (search?.id != id || search?.track != track) {
            end()
            search = Search(id, track)
        }
        ask()
    }

    fun end() {
        search = null
        sure = false
    }

    fun ask() {
        val mine = search ?: return
        if (mine.pending || mine.over || playback.late?.has(mine.track) == false) return
        val found = lines()?.references().orEmpty()
        val reference = found.getOrNull(mine.passed) ?: return
        if (!reference.whole && reference.starts.size < mine.next) return
        mine.pending = true
        worker.execute {
            val answer = runCatching {
                request(JSONObject(query.toString()).put("alignment", JSONObject().put("subtitle", mine.id).put("reference",
                    JSONObject().put("starts", JSONArray(reference.starts)).put("whole", reference.whole))))
            }
            main.post { if (search === mine) heard(mine, reference, answer) }
        }
    }

    private fun heard(mine: Search, reference: FileLines.Reference, answer: Result<JSONObject>) {
        mine.pending = false
        val by = "by the file's ${if (reference.whole) "index" else "lines read"}, ${reference.kind}, ${reference.starts.size} starts"
        val took = "${SystemClock.elapsedRealtime() - mine.since} ms"
        val said = answer.getOrElse { error ->
            Log.i(SUBTITLE_LOG, "not compared $by, ${error.kind()}, ${error.status() ?: "-"}, $took")
            // A server from before #5460 refuses the question, and the speech goes on.
            mine.over = error.status() in 400..499 || ++mine.failures == TRIES
            if (!mine.over) main.postDelayed({ if (search === mine) ask() }, AGAIN_MS)
            return
        }
        // More lines may say it, or say it better; the more there are, the less each one adds.
        mine.next = reference.starts.size.let { it + maxOf(10, it / 4) }
        val fit = runCatching { SpeechFit.placed(said) }.getOrNull()
        val sureness = "evidence ${said.optInt("evidence")}, share ${said.optDouble("share", 0.0).toFloat()}"
        if (fit == null) {
            Log.i(SUBTITLE_LOG, "no fit $by, ${said.optString("why")}, $sureness, $took")
            // Only what is read later can change what the whole film said.
            if (reference.whole) mine.passed++
            // Another source stood in for the subtitle, and the server does not know its lines.
            if (said.optString("why") == "no lines") mine.over = true
            return ask()
        }
        mine.over = reference.whole
        Log.i(SUBTITLE_LOG, "${said.optString("answer")} $by, ratio ${fit.ratio}, shift ${fit.offset} ms, " +
            "${maxOf(1, fit.pieces.size)} pieces ${fit.pieces.joinToString { "${it.from}:${it.offset}" }}, $sureness, " +
            "covers ${said.optJSONArray("covers")}, drift ${said.optInt("drift")} ms/h, $took")
        val next = fit.takeUnless { it.ratio == 1.0 && it.offset == 0L && it.pieces.isEmpty() }
        sure = true
        playback.betweenLines {
            if (search === mine) {
                val before = playback.fit
                playback.fit = next
                val at = playback.late?.player?.currentPosition ?: playback.positionMs
                val by = Math.abs((next?.shows(at) ?: at.toDouble()) - (before?.shows(at) ?: at.toDouble()))
                if (next != before && (!mine.moved && next != null || by > SMALL_MS)) told()
                mine.moved = true
            }
        }
        answered()
    }

    private companion object {
        const val TRIES = 3
        const val AGAIN_MS = 5_000L
        /** A change of less than this is not told. */
        const val SMALL_MS = 500
    }
}

/** What the correction of a subtitle's time logs under. */
internal const val SUBTITLE_LOG = "FinderSubtitle"
