package cloud.temestudo.finder

import android.os.Handler
import android.os.SystemClock
import org.json.JSONObject

// What the player says while the debrid downloads the file it waits for (#4669), and what it asks once nobody can tell
// how that goes. The port of packages/finder/preparation-words.ts and preparation-wait.ts; PreparationWordsTest reads the
// web's examples, preparation-words-golden.json.

/** What the wait is over: nothing yet, where the title starts by itself or only [OPENS], or a film on the screen. */
internal enum class WaitsOver { STARTS, OPENS, PLAYING, PAUSED }

internal fun preparingNote(over: WaitsOver, episode: Boolean = false): String {
    val what = if (episode) "episódio" else "filme"
    val then = when (over) {
        WaitsOver.STARTS -> "O $what começa sozinho quando ele estiver pronto."
        WaitsOver.OPENS -> "O $what abre aqui quando ele estiver pronto."
        WaitsOver.PLAYING -> "O $what continua, e a troca acontece quando ele estiver pronto."
        WaitsOver.PAUSED -> "O $what fica em pausa, e a troca acontece quando ele estiver pronto."
    }
    return "O serviço de debrid está preparando o arquivo. $then"
}

/** The question once nobody can tell, and its answers, in the order shown. */
internal const val UNKNOWN_PREPARATION = "O serviço de debrid não diz como está o arquivo."
internal const val PREPARATION_AGAIN = "Tentar novamente"
internal const val PREPARATION_NEXT = "Próxima fonte"

/** How long the player lets pass between two looks, and how long after Finder's last answer she is asked, once the look
 * under way is over. While Finder answers and the debrid has no news, the server counts, by a rule of its own. */
internal const val LOOK_MS = 10_000L
internal const val UNANSWERED_MS = 2 * 60_000L

/** What a look says of the file the play waits for: whether this one told nothing, and whether none did for so long
 * that she is asked. */
internal data class Preparing(val file: String?, val unsure: Boolean = false, val unknown: Boolean = false)

/** What [answer] says of a file that is waited for: none is left besides it that goes first. */
internal fun lookOf(answer: JSONObject?): Preparing? {
    val step = answer?.optJSONObject("advance")
    val waits = if (step != null) step.optString("reason") == "preparing" && step.optInt("remaining", -1) == 0
        else answer?.optString("error") == "preparing"
    if (!waits) return null
    val said = step ?: requireNotNull(answer)
    return Preparing(said.optString("fileId").ifEmpty { null }, said.optBoolean("unsure"), said.optBoolean("unknown"))
}

/** Whether the request got no answer to go by, which says nothing of the file. */
internal fun isUnanswered(answer: JSONObject?) = isUnanswered(answer?.optString("error"))
internal fun isUnanswered(code: String?) = code in UNANSWERED
private val UNANSWERED = setOf("network_error", "network_timeout", "network_offline", "gateway_error")

/** The looks of one search, one after another. */
internal class Looks(private val now: () -> Long = SystemClock::elapsedRealtime) {
    private var file: Preparing? = null
    /** When the last answer came, or she said that it goes on. */
    private var heard: Long? = null

    val waiting get() = file != null

    /** The wait keeps the screen on: from the first look that says that the file is being prepared, through those that
     * tell nothing, until she is asked. */
    var holds = false
        private set

    /** The next look begins. */
    fun asks() {
        heard = heard ?: now()
    }

    /** What the last look says of the wait: [look] from the server, or a request that nobody answered. Null when it is
     * over, or never was one. */
    fun after(look: Preparing?, unanswered: Boolean): Preparing? {
        val known = file
        if (look == null && (known == null || !unanswered)) {
            end()
            return null
        }
        val at = now()
        if (look != null) {
            // Of another file nothing is known yet.
            holds = !look.unknown && (!look.unsure || holds && look.file == known?.file)
            file = look
            // Once she is asked, her answer starts it again.
            heard = at.takeUnless { look.unknown }
            return look
        }
        val since = heard ?: at
        val unknown = at - since >= UNANSWERED_MS
        holds = holds && !unknown
        heard = if (unknown) null else since
        return Preparing(known?.file, unsure = !unknown, unknown = unknown)
    }

    fun end() {
        file = null
        heard = null
        holds = false
    }
}

/** The time a pick has over a film (#3916), which stands still while the debrid says that it downloads the file. A look
 * that tells nothing counts. The port of `pickClock` in packages/finder/player-pick.ts. */
internal class PickClock(private val main: Handler, private var left: Long, private val over: () -> Unit) {
    private var began = SystemClock.elapsedRealtime()
    private var going = true
    private var ended = false
    private val end = Runnable {
        going = false
        ended = true
        over()
    }

    init {
        main.postDelayed(end, left)
    }

    fun hold() {
        if (!going) return
        main.removeCallbacks(end)
        going = false
        left -= SystemClock.elapsedRealtime() - began
    }

    fun go() {
        if (going || ended) return
        began = SystemClock.elapsedRealtime()
        going = true
        // The time may be over already: a device that slept runs what was due in any order.
        main.postDelayed(end, left.coerceAtLeast(0))
    }
}
