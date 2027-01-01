package cloud.temestudo.finder

import android.os.Handler
import android.util.Log
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/** What is known of when the lines of a file are said: by its own subtitles, and by the speech heard. */
internal class KnownTimes(private val references: List<FileLines.Reference>, heard: List<SpokenStretch>) {
    /** With no voice in it, it says nothing of the lines, however long it is. */
    private val heard = heard.takeIf { all -> all.any { it.spans.isNotEmpty() } }.orEmpty()
    /** Another one than before says something new. */
    val size get() = references.sumOf { it.starts.size } to heard.heardMs() / 1000

    fun put(question: JSONObject) {
        if (references.isNotEmpty()) question.put("references", JSONArray(references.map {
            JSONObject().put("starts", JSONArray(it.starts)).put("whole", it.whole)
        }))
        if (heard.isNotEmpty()) question.put("speech", heard.speech()).put("heard", heard.heard())
    }
}

/**
 * One source: looks for another subtitle of the same language when the one that plays has no time after two minutes of
 * film (#5462). The server says which, by what is [known] of the file. With none, the present one stays, she is told once
 * that the delay is hers to set, and it is asked again as more is known. One she picked is never changed. On the main
 * thread, but for the asking.
 */
internal class AnotherSubtitle(
    private val playback: TitlePlayback,
    private val query: JSONObject,
    private val main: Handler,
    private val worker: Executor,
    private val request: (JSONObject) -> JSONObject,
    private val known: () -> KnownTimes,
    /** The subtitle has a time, or she wants it as it is. */
    private val timed: () -> Boolean,
    private val position: () -> Long,
    private val told: (Switch) -> Unit,
) {
    private class Watch(val subtitle: ExternalSubtitle, var at: Long) {
        var playedMs = 0L
        /** How much has to have played to ask. */
        var next = AFTER_MS
        var pending = false
        var asked: Any? = null
        var tries = 0
    }
    private var watch: Watch? = null
    /** The ones that were on and had no time: none comes back by itself. */
    private val left = mutableSetOf<String>()

    /** [subtitle] is on, in the time it came with or in one that is a guess. */
    fun begin(subtitle: ExternalSubtitle) {
        if (watch?.subtitle?.url == subtitle.url) return
        val mine = Watch(subtitle, position())
        watch = mine
        main.postDelayed({ step(mine) }, STEP_MS)
    }

    fun end() {
        watch = null
    }

    private fun step(mine: Watch) {
        if (watch !== mine) return
        val at = position()
        // A jump is no film played.
        val passed = at - mine.at
        mine.at = at
        if (passed in 1..STEP_MS * 2) mine.playedMs += passed
        if (mine.playedMs >= LIMIT_MS) return end()
        if (!mine.pending && mine.playedMs >= mine.next && !timed()) ask(mine)
        main.postDelayed({ step(mine) }, STEP_MS)
    }

    private fun ask(mine: Watch) {
        val now = known()
        mine.next = mine.playedMs + AGAIN_MS
        // The same question has the same answer.
        if (mine.asked == now.size) return
        val others = if (playback.captionPicked) emptyList() else others(mine.subtitle)
        val question = JSONObject().put("subtitle", mine.subtitle.served).put("others", JSONArray(others.map { it.served }))
        mine.pending = true
        worker.execute {
            val answer = runCatching {
                now.put(question)
                request(JSONObject(query.toString()).put("alignment", question))
            }
            main.post { if (watch === mine) heard(mine, now, others, answer) }
        }
    }

    private fun others(present: ExternalSubtitle) = playback.subtitles.filter {
        it.origin == SubtitleOrigin.IMDB && it.language.equals(present.language, ignoreCase = true) && it.served != present.served &&
            it.served !in left && !playback.isUndone(it) && !Caption(it.language, label = it.release).partial()
    }.distinctBy { it.served }.take(MOST)

    private fun heard(mine: Watch, now: KnownTimes, others: List<ExternalSubtitle>, answer: Result<JSONObject>) {
        mine.pending = false
        val said = answer.getOrElse { error ->
            Log.i(SUBTITLE_LOG, "no other subtitle asked, ${error.kind()}, ${error.status() ?: "-"}")
            // A server from before #5462 refuses the question.
            return if (error.status() in 400..499) end() else Unit
        }
        val result = said.optString("answer")
        val again = said.optBoolean("again") && ++mine.tries < TRIES
        if (!again) mine.asked = now.size
        Log.i(SUBTITLE_LOG, "another subtitle: $result, of ${others.size}, after ${mine.playedMs / 1000} s of film")
        // A time came meanwhile, or she picked one.
        if (timed()) return
        val other = others.firstOrNull { it.served == said.optString("subtitle") }
        val url = said.optString("url")
        if (result == "another" && other != null && url.startsWith("/api/legendas/")) change(mine, other, ORIGIN + url, said.optBoolean("sure"))
        // What could not be read may come the next time.
        else if (result == "none" && !again) tellOnce(Switch.SubtitleOffTime)
    }

    private fun change(mine: Watch, other: ExternalSubtitle, url: String, sure: Boolean) {
        val next = other.copy(url = url, raw = other.raw ?: other.url, synced = sure, kept = sure, fps = null)
        fun wanted() = watch === mine && !timed() && !playback.captionPicked
        mine.pending = true
        playback.readyInstead(next) { ready ->
            mine.pending = false
            if (!ready) mine.asked = null
            else if (wanted()) playback.betweenLines {
                if (!wanted()) return@betweenLines
                left += mine.subtitle.served
                playback.showInstead(next)
                playback.subtitleHelp = true
                told(Switch.AnotherSubtitle)
            }
        }
    }

    private fun tellOnce(what: Switch) {
        if (playback.subtitleHelp) return
        playback.subtitleHelp = true
        told(what)
    }

    companion object {
        /** As the Owner said (#5457), in film played with the subtitle. */
        const val AFTER_MS = 120_000L
        /** How much film until it is asked again, if more is known by then. */
        const val AGAIN_MS = 60_000L
        /** As the speech is listened for. */
        const val LIMIT_MS = 30 * 60_000L
        const val STEP_MS = 5_000L
        /** As the server takes them, which reads six at most (`another-subtitle.ts`). */
        private const val MOST = 20
        private const val TRIES = 3
    }
}

/** The id the server gave it, in its address. */
private val ExternalSubtitle.served get() = url.substringAfterLast('/').removeSuffix(".vtt")
