package cloud.temestudo.finder

import cloud.temestudo.finder.device.R
import android.app.Activity
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * After a play falls back to another language, the wanted one is looked for while the video plays
 * (#2704), in the web's steps (packages/finder/language-search.ts). On Wi-Fi or a cable it runs by
 * itself: three rounds in fifteen minutes. On mobile data, or when the device does not say how it is
 * connected, it asks first and runs one round. A file that opened is offered, never switched to on its
 * own. Single-threaded, as [SourceRace] is.
 */
internal class LanguageSearch<T : Any>(
    /** The device is on Wi-Fi or a cable: it runs by itself. */
    val automatic: Boolean,
    /** One round: answers the file that opened, or null. */
    private val round: (cancel: RaceCancel, done: (T?) -> Unit) -> Unit,
    private val show: (Offer?) -> Unit,
    /** Lets go of a file nobody took. */
    private val close: (T) -> Unit,
    private val timers: RaceTimers,
) {
    enum class Offer { ASK, SEARCHING, NONE, READY }

    private val work = RaceCancel()
    private var timer: Any? = null
    private var found: T? = null
    private var searching = false

    fun start() {
        if (automatic) return rounds(0)
        show(Offer.ASK)
        hideLater()
    }

    private fun later(ms: Long, run: () -> Unit) {
        timer = timers.schedule(ms, run)
    }

    private fun clearTimer() {
        timer?.let(timers::cancel)
        timer = null
    }

    private fun hideLater() = later(ASK_MS) { show(null) }

    private fun rounds(i: Int) {
        if (i == ROUNDS_MS.size) return
        later(ROUNDS_MS[i] - if (i == 0) 0 else ROUNDS_MS[i - 1]) { search { rounds(i + 1) } }
    }

    private fun search(next: () -> Unit) {
        searching = true
        round(work) { opened ->
            searching = false
            when {
                work.cancelled -> opened?.let(close)
                opened == null -> next()
                else -> {
                    found = opened
                    show(Offer.READY)
                }
            }
        }
    }

    /** "Tentar em alemão": one round, now. */
    fun ask() {
        if (searching || found != null || work.cancelled) return
        clearTimer()
        show(Offer.SEARCHING)
        search {
            show(Offer.NONE)
            hideLater()
        }
    }

    /** What is on offer, taken: the search ends and closes nothing. Null, and it goes on, before one is. */
    fun take(): T? {
        val taken = found ?: return null
        found = null
        stop()
        return taken
    }

    /** She declined, left, or the connection changed. */
    fun stop() {
        val left = found
        found = null
        work.cancel()
        clearTimer()
        show(null)
        left?.let(close)
    }

    companion object {
        /** When each round starts, from the moment the other language plays. */
        val ROUNDS_MS = listOf(60_000L, 8 * 60_000L, 15 * 60_000L)
        /** How long "Tentar em alemão", or that nothing was found, stays up. */
        const val ASK_MS = 20_000L
        /** Files checked at once while the video plays. */
        const val CHECKED_BESIDE = 4
    }
}

/** The search's words and buttons over the title, bottom left, above the controls. */
internal class LanguageOffer(activity: Activity, television: Boolean, accept: () -> Unit, private val decline: () -> Unit) {
    private val note = TextView(activity).apply {
        setTextColor(token(R.color.finder_fg))
        textToken(R.dimen.finder_text_body_m)
        setPadding(dp(8), dp(4), dp(8), dp(4))
    }
    val action = Button(activity).apply {
        cinemaStyle(true)
        minHeight = dp(48)
        setOnClickListener { accept() }
    }
    private val refuse = Button(activity).apply {
        cinemaStyle()
        minHeight = dp(48)
        setOnClickListener { decline() }
    }
    private val card = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        visibility = View.GONE
        holdTouches()
        setBackgroundColor(token(R.color.finder_canvas).seenThrough(.93f))
        setPadding(dp(12), dp(8), dp(12), dp(8))
        addView(note)
        addView(LinearLayout(activity).apply {
            addView(action, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(8) })
            addView(refuse)
        })
    }
    /** Above the TV's bar; on a phone, below the lock, clear of the buttons in the middle. */
    private val place = if (television) Gravity.BOTTOM or Gravity.START else Gravity.TOP or Gravity.END
    val shown get() = card.visibility == View.VISIBLE
    /** Whether there is something to take: OK on the remote takes it while the controls are away. */
    val takes get() = shown && action.visibility == View.VISIBLE

    fun attach(root: FrameLayout) {
        root.addView(card, FrameLayout.LayoutParams(-2, -2, place).apply {
            marginStart = card.dp(24)
            marginEnd = card.dp(24)
            topMargin = card.dp(64)
            bottomMargin = card.dp(140)
        })
    }

    fun show(offer: LanguageSearch.Offer?, code: String) {
        if (offer == null) {
            card.visibility = View.GONE
            return
        }
        val (said, button) = PlaybackRecovery.offerLabels(offer, code)
        note.text = said.orEmpty()
        note.visibility = if (said == null) View.GONE else View.VISIBLE
        action.text = button.orEmpty()
        action.visibility = if (button == null) View.GONE else View.VISIBLE
        refuse.text = if (offer == LanguageSearch.Offer.SEARCHING) "Cancelar" else "Agora não"
        card.visibility = View.VISIBLE
        card.bringToFront()
    }

    /** Back on the remote. */
    fun refused(): Boolean = shown.also { if (it) decline() }

    /** No card over the small window; it comes back with the full one. */
    fun floating(active: Boolean) {
        card.alpha = if (active) 0f else 1f
    }
}
