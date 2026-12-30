package cloud.temestudo.finder

import android.app.AlertDialog
import android.content.Context
import android.content.DialogInterface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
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
        /** What went wrong while it still waits for her: only its kind. */
        fun failed(reason: String)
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

    /** The list on the screen, and how the search of this network goes, under it. */
    private var list: TvList? = null

    /** The rows never change places under her finger: a TV found goes last, and one that is there twice by now leaves. */
    private class TvList(dialog: Context, private val choices: () -> List<JSONObject>) :
        ArrayAdapter<String>(dialog, android.R.layout.simple_list_item_1) {
        private val rows = mutableListOf<JSONObject>()
        fun row(at: Int) = rows[at]
        fun update() {
            val now = choices().associateBy { it.key() }
            rows.removeAll { it.getString("route") == "closed" && it.key() !in now }
            val shown = rows.mapTo(mutableSetOf()) { it.key() }
            rows += now.filterKeys { it !in shown }.values
            clear()
            addAll(rows.map { it.getString("label") })
        }

        /** Each row starts where the title and the note of the dialog do. */
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
            super.getView(position, convertView, parent).apply { setPadding(dp(24), paddingTop, dp(24), paddingBottom) }

        private fun JSONObject.key() = getString("route") + "/" + optString("id") + optString("service")
    }
    private var note: TextView? = null

    /** The TVs with Finder open, and the network is searched for the ones where it is closed (#4924) while this is on the
     * screen. */
    fun choose() {
        if (going) return
        close()
        val builder = AlertDialog.Builder(screen, android.R.style.Theme_Material_Dialog_Alert)
        val list = TvList(builder.context) { choices }.also { list = it; it.update() }
        val note = TextView(screen).apply {
            setPadding(dp(24), dp(12), dp(24), 0)
            accessibilityLiveRegion = TextView.ACCESSIBILITY_LIVE_REGION_POLITE
        }.also { note = it }
        var picked = false
        dialog = builder
            .setTitle(PlayerOptions.label("tv"))
            .setAdapter(list) { _, index ->
                picked = true
                dialog = null
                val row = list.row(index)
                // The setup of a TV starts from what the search found.
                if (row.getString("route") != "closed") say("searched")
                when (row.getString("route")) {
                    "finder" -> start("id", row.getString("id"))
                    "closed" -> start("service", row.getString("service"))
                    "cast" -> cast()
                    "guide" -> guide()
                }
            }
            .setView(note)
            .setNegativeButton("Cancelar", null)
            .setOnDismissListener {
                this.list = null
                this.note = null
                if (!picked) say("searched")
            }
            .show().cinemaDialog()
        say("search")
    }

    private fun start(by: String, which: String) {
        if (going) return
        going = true
        film.hold({ title, name ->
            if (going) say("start", JSONObject().put("title", title).put("name", name).put(by, which))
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
        // A TV picked in the list, for a place that was not saved: the search ends here.
        say("searched")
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
                list?.update()
                note?.text = frame.optString("note")
                film.offered()
            }
            "wait" -> if (going) {
                show { setMessage(frame.getString("words")) }
                main.postDelayed(late, frame.getLong("seconds") * 1000)
            }
            "code" -> if (going) askCode(frame)
            "ask" -> if (going) ask(frame)
            "refused" -> if (going) stay(frame.getString("words"), frame.getString("reason"))
            "accepted" -> if (going) {
                settle()
                film.accepted()
            }
        }
    }

    /** Google's code, which the TV shows. It goes to the TV and is not kept. */
    private fun askCode(frame: JSONObject) {
        val typed = EditText(screen).apply {
            hint = "Código que está na TV"
            contentDescription = hint
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            if (Build.VERSION.SDK_INT >= 26) importantForAutofill = EditText.IMPORTANT_FOR_AUTOFILL_NO
            filters = arrayOf(InputFilter.LengthFilter(CODE_ROOM))
            isSingleLine = true
        }
        val send = {
            dialog = null
            say("code", JSONObject().put("code", typed.text.toString()))
        }
        show {
            setTitle(frame.getString("title"))
            setMessage(listOfNotNull(frame.getString("text"), WRONG_CODE.takeIf { frame.getBoolean("wrong") }).joinToString("\n\n"))
            setView(FrameLayout(screen).apply {
                setPadding(dp(20), 0, dp(20), 0)
                addView(typed)
            })
            setPositiveButton("Confirmar") { _, _ -> send() }
        }
        val asked = dialog
        typed.setOnEditorActionListener { _, _, _ ->
            asked?.setOnCancelListener(null)
            asked?.dismiss()
            send()
            true
        }
        asked?.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
        typed.requestFocus()
    }

    private fun ask(frame: JSONObject) {
        frame.optString("reason").ifEmpty { null }?.let(film::failed)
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
        /** The six characters, and the spaces she may put between them. */
        private const val CODE_ROOM = 9
        private const val WRONG_CODE = "O código não confere. Olhe na TV e digite de novo."
        /** To the pages; none without them. */
        @Volatile var tell: ((String) -> Unit)? = null
        @Volatile var player: ((JSONObject) -> Unit)? = null
    }
}
