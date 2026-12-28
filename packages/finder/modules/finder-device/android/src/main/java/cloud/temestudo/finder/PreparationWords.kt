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

/** How long the player lets pass between two looks, and how many in a row may bring no answer at all before she is asked. */
internal const val LOOK_MS = 10_000L
internal const val LOST_LOOKS = 12
/** The longest that [LOST_LOOKS] take, each with all of a request's time: past it without a word that the file is being
 * prepared, the screen is held no more. */
internal const val HELD_MS = LOST_LOOKS * (LOOK_MS + PlaybackRecovery.RESOLVER_TIMEOUT_MS)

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
internal fun isUnanswered(answer: JSONObject?) = answer?.optString("error") in UNANSWERED
private val UNANSWERED = setOf("network_error", "network_timeout", "network_offline", "gateway_error")

/** The looks of one search, one after another. */
internal class Looks {
    private var file: Preparing? = null
    private var lost = 0

    val waiting get() = file != null

    /** When a look last said that the file is being prepared; none in a wait that no look confirmed. */
    private var confirmed: Long? = null

    /** The wait keeps the screen on: from its first confirmation, through looks that tell nothing. The server asks her
     * after 2 minutes of those, but looks far apart start its time again, so there is an end here too. */
    val holds get() = confirmed?.let { SystemClock.elapsedRealtime() - it < HELD_MS } == true

    /** What the last look says of the wait: [look] from the server, or a request that nobody answered. Null when it is
     * over, or never was one. */
    fun after(look: Preparing?, unanswered: Boolean): Preparing? {
        val known = file
        if (look == null && (known == null || !unanswered)) {
            end()
            return null
        }
        lost = if (look != null) 0 else lost + 1
        file = look ?: known
        if (look != null) {
            confirmed = when {
                look.unknown -> null
                !look.unsure -> SystemClock.elapsedRealtime()
                // Another file, of which nothing is known yet.
                look.file != known?.file -> null
                else -> confirmed
            }
            return look
        }
        if (lost < LOST_LOOKS) return Preparing(known?.file, unsure = true)
        lost = 0
        confirmed = null
        return Preparing(known?.file, unknown = true)
    }

    fun end() {
        file = null
        lost = 0
        confirmed = null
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
