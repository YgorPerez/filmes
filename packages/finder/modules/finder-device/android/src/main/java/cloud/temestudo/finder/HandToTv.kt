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
        /** Stops here and keeps the place; [done] gets the title as a TV takes it and its name, or null when it was not
         * kept. */
        fun hold(done: (title: JSONObject, name: String) -> Unit, failed: () -> Unit)
        /** Goes on as it was before [hold]. */
        fun goOn()
        /** The TV has it. */
        fun handedOver()
        /** Whether there is a TV changed. */
        fun offered()
    }

    private val main = Handler(Looper.getMainLooper())
    private val late = Runnable { say("late") }
    private var dialog: AlertDialog? = null
    private var going = false

    /** A TV that remembers this phone has Finder open. */
    var open = false
        private set

    init {
        player = ::receive
        say("look")
    }

    private fun say(what: String, more: JSONObject = JSONObject()) { tell?.invoke(more.put("do", what).toString()) }

    fun start() {
        if (going) return
        going = true
        film.hold({ title, name ->
            if (going) say("start", JSONObject().put("title", title).put("name", name))
        }) { stay("Não foi possível guardar o ponto agora. Tente de novo.") }
    }

    /** The film stays on this phone. */
    private fun stay(words: String?) {
        settle()
        film.goOn()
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
    private var letGo: Runnable? = null

    /** The picture of [title], which came from the TV, is on: the TV hears it, and [then] this player keeps the place. */
    fun here(title: JSONObject, then: () -> Unit) {
        letGo = Runnable {
            letGo = null
            then()
        }.also { main.postDelayed(it, LET_GO_MS) }
        say("here", JSONObject().put("title", title))
    }

    private fun receive(frame: JSONObject) {
        when (frame.getString("step")) {
            "letGo" -> letGo?.let {
                main.removeCallbacks(it)
                it.run()
            }
            "tvs" -> {
                open = frame.getBoolean("open")
                film.offered()
            }
            "wait" -> if (going) {
                show { setMessage(frame.getString("words")) }
                main.postDelayed(late, frame.getLong("seconds") * 1000)
            }
            "ask" -> if (going) ask(frame)
            "refused" -> if (going) stay(frame.getString("words"))
            "accepted" -> if (going) {
                settle()
                film.handedOver()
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
            stay(null)
        }
        dialog = AlertDialog.Builder(screen).apply(fill)
            .setNegativeButton("Cancelar") { shown, _ -> cancel(shown) }
            .setOnCancelListener(cancel)
            .show().cinemaDialog()
    }

    /** The player closed. What was still on its way to the TV stays here. */
    fun closed() {
        settle()
        letGo?.let(main::removeCallbacks)
        letGo = null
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
