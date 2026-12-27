package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/** The least she watched that says anything of what plays, when she leaves before [UPGRADE_MS]. */
internal const val MISSED_LEFT_MS = 10_000L

/**
 * A film that stops to load and goes on (`media_paused`), and a picture that does not follow a film that plays
 * (`picture_stutter`), at one file (#4057, the web's packages/finder/stutter-watch.ts). The player never acts on either,
 * so nothing else says they happened. [trouble] is asked, once for each, for how to tell it, at the moment it is worth
 * telling. Runs on the main thread.
 */
internal class StutterWatch(private val trouble: (code: String) -> (JSONObject) -> Unit) {
    private class Tally {
        private var run = 0L
        private var longestBefore = 0L
        var times = 0
        var total = 0L
        var longest = 0L

        fun add(ms: Long) {
            if (ms == 0L) return Unit.also { run = 0 }
            if (run == 0L) {
                times++
                longestBefore = longest
            }
            run += ms
            total += ms
            longest = maxOf(longest, run)
        }

        /** The one under way counts elsewhere. */
        fun drop() {
            if (run == 0L) return
            times--
            total -= run
            longest = longestBefore
            run = 0
        }
    }

    private val paused = Tally()
    private val picture = Tally()
    private var last: Long? = null
    private var position = 0L
    private var wasPlaying = false
    /** The wait for the film to begin, or after a jump, is not a stop. */
    private var jumped = true
    private var played = 0L
    private var frames: Pair<Int, Int>? = null
    private var shown = 0
    private var dropped = 0
    private val open = mutableMapOf<String, Pair<Long, (JSONObject) -> Unit>>()
    private val told = mutableSetOf<String>()

    /**
     * One look, twice a second: the film is [at] and [waiting] for more of it, or [playing]. [drawn] and [late] are the
     * frames the decoder put on the screen and the ones too late for it; no [drawn] when they are not to be judged.
     */
    fun look(now: Long, at: Long, waiting: Boolean, playing: Boolean, drawn: Int?, late: Int) {
        val ms = now - (last ?: now)
        val jump = last != null && at - position !in 0..maxOf(JUMP_MS, ms * 2)
        val before = frames
        val went = playing && wasPlaying && !jump
        frames = drawn?.let { it to late }
        last = now
        position = at
        wasPlaying = playing
        jumped = jump || jumped && !playing
        paused.add(if (waiting && !jumped) minOf(ms, LOOK_MS) else 0)
        if (went) played += minOf(ms, LOOK_MS)
        // Another decoder counts from zero.
        val drew = (drawn ?: 0) - (before?.first ?: 0)
        val lost = late - (before?.second ?: 0)
        if (went && drawn != null && before != null && drew >= 0 && lost >= 0) {
            shown += drew
            dropped += lost
            picture.add(if (isBroken(drew, lost, ms)) minOf(ms, LOOK_MS) else 0)
        } else picture.add(0)
        check(PAUSED, paused.total >= PAUSED_MS, now)
        check(PICTURE, picture.total >= STUTTERED_MS, now)
    }

    /** A quarter of its frames lost, or under half of a film's on the screen. */
    private fun isBroken(drew: Int, lost: Int, ms: Long) = drew * 1000 < FEWEST_A_SECOND * ms || lost * 3 >= drew

    private fun check(code: String, enough: Boolean, now: Long) {
        if (enough && code !in told && code !in open) open[code] = now to trouble(code)
        if (now - (open[code]?.first ?: now) >= TOLD_AFTER_MS) tell(code)
    }

    private fun tell(code: String) {
        val (_, tell) = open.remove(code) ?: return
        told += code
        val sum = if (code == PAUSED) paused else picture
        val said = JSONObject().put("times", sum.times).put("total", sum.total).put("longest", sum.longest).put("played", played)
        if (shown + dropped > 0) said.put("shown", shown).put("dropped", dropped)
        tell(said)
    }

    /** The film stood still for so long that the player acts, which is told as `media_stalled`: it opens again. */
    fun stalled() {
        paused.drop()
        jumped = true
        if (paused.total < PAUSED_MS) open -= PAUSED
    }

    /** She left the file. */
    fun end() {
        tell(PAUSED)
        tell(PICTURE)
    }

    private companion object {
        const val PAUSED = "media_paused"
        const val PICTURE = "picture_stutter"
        /** Together, what is told: less is a hiccup she may not notice. */
        const val PAUSED_MS = 1_000L
        const val STUTTERED_MS = 2_000L
        /** Told this long after it began to be worth telling, if she has not left. */
        const val TOLD_AFTER_MS = 300_000L
        /** More than a film moves between two looks: she jumped. */
        const val JUMP_MS = 2_000L
        /** The most a look counts for, after the app was held up. */
        const val LOOK_MS = 1_000L
        /** Half of a film's 24 frames a second. */
        const val FEWEST_A_SECOND = 12
    }
}

/**
 * What plays that is not as she asked (#4057, the web's packages/finder/missed-preference.ts): in less than the [wanted]
 * height, or [heard] in another language than [audio]. With it, the highest file listed and the highest in her language.
 */
internal fun missedOf(data: JSONObject, wanted: Int, playing: Int?, audio: String?, heard: String?): List<Pair<String, JSONObject>> {
    val files = SourceDetail.list(data.optJSONArray("sourceDetails"))
    fun highest(files: List<SourceDetail>) = files.maxOfOrNull { it.resolution ?: 0 } ?: 0
    fun missed() = JSONObject().put("resolution", wanted.takeIf { it > 0 }).put("heard", heard)
        .put("listed", highest(files).takeIf { files.isNotEmpty() })
        .put("inLanguage", audio?.takeIf { files.isNotEmpty() }?.let { code -> highest(files.filter { speaksLanguage(JSONArray(it.audio), code) }) })
    return listOfNotNull(
        ("missed_quality" to missed()).takeIf { playing != null && playing in 1 until wanted },
        ("missed_audio" to missed()).takeIf { audio != null && heard != null && !speaksLanguage(JSONArray().put(heard), audio) },
    )
}
