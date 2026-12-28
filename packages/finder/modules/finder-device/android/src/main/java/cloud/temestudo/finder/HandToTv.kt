package cloud.temestudo.finder

import android.app.AlertDialog
import android.content.DialogInterface
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import org.json.JSONObject

/**
 * Ver na TV (#3768), over the phone's player. The app's pages hold the connection to the TVs and the rules of what plays
 * there (`hand-to-tv.ts`), and go on under the player, with their timers stopped: what waits is timed here.
 */
internal class HandToTv(private val screen: ViewingActivity, private val film: Film) {
    /** What plays on this phone. */
    internal interface Film {
        /** Stops here and keeps the place; [done] gets the title as a TV takes it, and its name. [failed]: the server does
         * not have the place. */
        fun hold(done: (title: JSONObject, name: String) -> Unit, failed: () -> Unit)
        /** Goes on as it was before [hold]. [reason]: why it stays here, only its kind; none when she gave up. */
        fun goOn(reason: String?)
        /** The TV has it. */
        fun accepted()
        /** Whether there is a TV changed. */
        fun offered()
    }

    private val main = Handler(Looper.getMainLooper())
    private val late = Runnable { say("late") }
    private var dialog: AlertDialog? = null
    /** From her tap on it until the TV has the film or it stays here. */
    var going = false
        private set

    /** A TV that remembers this phone has Finder open. */
    var open = false
        private set

    /** The site said that no such TV is open: the player offers the guide of them (#4027). */
    var none = false
        private set

    /** The site offers Chromecast through Chrome alongside Finder TVs (#4359). */
    var casts = false
        private set

    init {
        player = ::receive
        say("look")
    }

    private fun say(what: String, more: JSONObject = JSONObject()) { tell?.invoke(more.put("do", what).toString()) }

    private var choices = emptyList<JSONObject>()

    /** Capture the choices shown. A list update must never redirect a tap to another TV. */
    fun choose() {
        val shown = choices
        if (!casts && shown.size <= 1) return start(shown.singleOrNull()?.getString("id"))
        close()
        dialog = AlertDialog.Builder(screen, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(PlayerOptions.label("tv"))
            .setItems(shown.map { it.getString("label") }.toTypedArray()) { _, index ->
                dialog = null
                val picked = shown[index]
                when (picked.getString("route")) {
                    "finder" -> start(picked.getString("id"))
                    "cast" -> cast()
                    "guide" -> guide()
                }
            }
            .setNegativeButton("Cancelar", null)
            .show().cinemaDialog()
    }

    private fun start(id: String?) {
        if (going) return
        going = true
        film.hold({ title, name ->
            if (going) say("start", JSONObject().put("title", title).put("name", name).put("id", id))
        }) { unsaved() }
    }

    /** The guide of the TVs, in the browser, which closes this player: first the site has the place, for her to go on from
     * it. */
    fun guide() = film.hold({ _, _ -> say("guide") }) { unsaved() }

    /** Chrome opens at the title, to cast it from there: once it is open this player closes, as when a TV has the film, and
     * without Chrome the film goes on here. */
    private fun cast() {
        if (going) return
        going = true
        film.hold({ title, _ -> if (going) say("cast", JSONObject().put("title", title)) }) { unsaved() }
    }

    private fun unsaved() = stay("Não foi possível guardar o ponto agora. Tente de novo.", "not_saved")

    /** The film stays on this phone. */
    private fun stay(words: String?, reason: String?) {
        settle()
        film.goOn(reason)
        words?.let { Toast.makeText(screen, it, Toast.LENGTH_LONG).show() }
    }

    private fun settle() {
        going = false
        close()
    }

    private fun close() {
        main.removeCallbacks(late)
        dialog?.apply {
            setOnCancelListener(null)
            dismiss()
        }
        dialog = null
    }

    /** What waits for the TV to let go of a title that is here now (#3767). */
    private var letGo: ((Boolean) -> Unit)? = null
    private val silent = Runnable { letGo?.invoke(false) }

    /** The picture of [title], which came from the TV, is on: the TV hears it, and [then] this player keeps the place,
     * whether the TV answered or not. */
    fun here(title: JSONObject, then: (answered: Boolean) -> Unit) {
        letGo = { answered ->
            forget()
            then(answered)
        }
        main.postDelayed(silent, LET_GO_MS)
        say("here", JSONObject().put("title", title))
    }

    private fun forget() {
        main.removeCallbacks(silent)
        letGo = null
    }

    private fun receive(frame: JSONObject) {
        when (frame.getString("step")) {
            "letGo" -> letGo?.invoke(true)
            "tvs" -> {
                open = frame.getBoolean("open")
                none = frame.optBoolean("none")
                casts = frame.optBoolean("cast")
                choices = frame.optJSONArray("choices")?.let { List(it.length(), it::getJSONObject) }.orEmpty()
                film.offered()
            }
            "wait" -> if (going) {
                show { setMessage(frame.getString("words")) }
                main.postDelayed(late, frame.getLong("seconds") * 1000)
            }
            "ask" -> if (going) ask(frame)
            "refused" -> if (going) stay(frame.getString("words"), frame.getString("reason"))
            "accepted" -> if (going) {
                settle()
                film.accepted()
            }
        }
    }

    private fun ask(frame: JSONObject) {
        val answers = frame.getJSONArray("answers").let { list -> List(list.length(), list::getString) }
        val pick = { index: Int ->
            dialog = null
            say("answer", JSONObject().put("index", index))
        }
        show {
            setTitle(frame.getString("title"))
            // A list and a text do not fit the same dialog: only the question with one answer has a text.
            if (answers.size == 1) {
                setMessage(frame.optString("text"))
                setPositiveButton(answers.single()) { _, _ -> pick(0) }
            } else setItems(answers.toTypedArray()) { _, index -> pick(index) }
        }
    }

    private fun show(fill: AlertDialog.Builder.() -> Unit) {
        close()
        val cancel = { _: DialogInterface ->
            dialog = null
            say("cancel")
            stay(null, null)
        }
        dialog = AlertDialog.Builder(screen).apply(fill)
            .setNegativeButton("Cancelar") { shown, _ -> cancel(shown) }
            .setOnCancelListener(cancel)
            .show().cinemaDialog()
    }

    /** The player closed. What was still on its way to the TV stays here. */
    fun closed() {
        settle()
        forget()
        if (player == ::receive) player = null
        say("closed")
    }

    /** Between the player and the app's pages, as [PlaybackSettingsLink]. */
    companion object {
        /** `LET_GO_MS` of `from-tv.ts`. */
        const val LET_GO_MS = 15_000L
        /** To the pages; none without them. */
        @Volatile var tell: ((String) -> Unit)? = null
        @Volatile var player: ((JSONObject) -> Unit)? = null
    }
}
