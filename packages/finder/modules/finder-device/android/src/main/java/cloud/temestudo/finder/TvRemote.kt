package cloud.temestudo.finder

import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.view.inspector.WindowInspector
import android.widget.EditText
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

/**
 * What a phone's remote does on this TV (#3036): keys, volume and text, on whatever window of Finder has the focus,
 * and what the phones hear of it. Main thread only. A text can be a PIN: it goes to its field and nowhere else.
 */
internal class TvRemote(
    private val context: Context,
    /** To the phones. */
    private val send: (JSONObject) -> Unit,
    /** To the app's pages. */
    private val tell: (event: String, body: String?) -> Unit,
    /** Whether the TV's own keyboard is over the window. */
    private val typing: (View) -> Boolean = {
        ViewCompat.getRootWindowInsets(it)?.isVisible(WindowInsetsCompat.Type.ime()) == true
    },
) {
    private val main = Handler(Looper.getMainLooper())
    private val keyboard get() = context.getSystemService(InputMethodManager::class.java)
    private val audio get() = context.getSystemService(AudioManager::class.java)

    fun receive(frame: JSONObject) {
        when (frame.getString("type")) {
            "key" -> key(frame.getString("key"), frame.getString("action") == "down")
            "volume" -> volume(frame.getString("do"))
            // What fails here must not carry the text along.
            "text" -> runCatching { write(frame.getString("value")) }
            "submit" -> submit()
        }
        report()
    }

    // Which phones are there.

    private var watching = false
    private val look = object : Runnable {
        override fun run() {
            report()
            main.postDelayed(this, LOOK_MS)
        }
    }

    /** The phones changed: with none connected, nothing stays held and nobody is told where the TV is. */
    fun phones(connected: Boolean) {
        release()
        forgetText()
        told = null
        if (connected == watching) return
        watching = connected
        if (connected) look.run() else main.removeCallbacks(look)
    }

    // Keys.

    /** `code`: the key the window holds; none for the ones that only act. */
    private class Held(val name: String, val code: Int?, val since: Long) {
        var renewed = since
        var repeats = 0
    }
    private var held: Held? = null
    private val repeat = object : Runnable {
        override fun run() {
            val key = held ?: return
            // The phone says a held arrow again every second: silent for longer, it is gone.
            if (SystemClock.uptimeMillis() - key.renewed > RENEW_MS) return release()
            if (key.name in ARROWS) {
                key.repeats++
                dispatch(key, KeyEvent.ACTION_DOWN)
            }
            main.postDelayed(this, ViewConfiguration.getKeyRepeatDelay().toLong())
        }
    }

    private fun key(name: String, down: Boolean) {
        if (!down) {
            if (held?.name == name) release()
            return
        }
        held?.takeIf { it.name == name }?.let {
            it.renewed = SystemClock.uptimeMillis()
            return
        }
        release()
        val acts = when (name) {
            "back" -> ::back
            "home" -> ::home
            else -> null
        }
        if (acts == null && name !in HELD_KEYS) return
        // The phone takes over from the TV's keyboard: the first press only closes it, as the TV's own Voltar does,
        // and moves nothing on the page behind.
        if (closeKeyboard() && name != "home") return hold(Held(name, null, SystemClock.uptimeMillis()))
        hold(Held(name, HELD_KEYS[name], SystemClock.uptimeMillis()))
        acts?.invoke()
    }

    /**
     * Down now, and an arrow again for as long as she holds it, as the TV's own remote does. The others act once for
     * each press, also for an older phone, which says any held key again.
     */
    private fun hold(key: Held) {
        held = key
        dispatch(key, KeyEvent.ACTION_DOWN)
        main.postDelayed(repeat, ViewConfiguration.getKeyRepeatTimeout().toLong())
    }

    private fun release() {
        val key = held ?: return
        held = null
        main.removeCallbacks(repeat)
        dispatch(key, KeyEvent.ACTION_UP)
    }

    /**
     * By the way a keyboard's keys come in. Only that way ends in `ViewRootImpl`, which moves the focus when no view
     * took the arrow; a key dispatched to the views themselves never gets there.
     */
    private fun dispatch(key: Held, action: Int) {
        val code = key.code ?: return
        val repeats = if (action == KeyEvent.ACTION_DOWN) key.repeats else 0
        keyboard?.dispatchKeyEventFromInputMethod(focusedWindow(), event(code, action, key.since, repeats))
    }

    private fun event(code: Int, action: Int, since: Long, repeats: Int = 0) =
        KeyEvent(since, SystemClock.uptimeMillis(), action, code, repeats, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0,
            if (repeats == 1) KeyEvent.FLAG_LONG_PRESS else 0, InputDevice.SOURCE_KEYBOARD or InputDevice.SOURCE_DPAD)

    private fun closeKeyboard(): Boolean {
        val window = focusedWindow()?.takeIf(typing) ?: return false
        keyboard?.hideSoftInputFromWindow(window.windowToken, 0)
        return true
    }

    /** Straight to the window: Back moves no focus, and what the window answered says whether it went back. */
    private fun back() {
        val window = focusedWindow() ?: return
        if (press(window, KeyEvent.KEYCODE_BACK)) return
        // Android 16 leaves Back to callbacks that only the system's own key reaches, and the window ignored this one.
        val activity = FinderHost.shown?.get()
        @Suppress("DEPRECATION")
        if (activity != null && window === activity.window?.decorView) activity.onBackPressed()
        else press(window, KeyEvent.KEYCODE_ESCAPE)
    }

    /** False when the window waited for the key to come up and then did nothing with it. */
    private fun press(window: View, code: Int): Boolean {
        val since = SystemClock.uptimeMillis()
        window.dispatchKeyEvent(event(code, KeyEvent.ACTION_DOWN, since))
        val up = event(code, KeyEvent.ACTION_UP, since)
        return window.dispatchKeyEvent(up) || !up.isTracking
    }

    /** Apps cannot press the TV's Home: this is Finder's Início. The player leaves as it always does. */
    private fun home() {
        val activity = FinderHost.shown?.get()
        val window = focusedWindow() ?: return
        if (window !== activity?.window?.decorView) back()
        if (activity is ViewingActivity) activity.finish()
        FinderHost.rail?.get()?.letGo()
        tell("FinderRemoteHome", null)
    }

    // Text.

    /** What she typed while the field was still a button of the page (`text-field.tsx`), until its input opens. */
    private var waiting: String? = null
    private var submits = false
    private var tries = 0
    private val deliver = object : Runnable {
        override fun run() {
            val text = waiting ?: return
            val field = focusedWindow()?.findFocus() as? EditText
            if (field == null) {
                if (tries++ < OPEN_TRIES) main.postDelayed(this, OPEN_MS) else forgetText()
                return
            }
            val submit = submits
            forgetText()
            runCatching { fill(field, text) }
            if (submit) submit()
        }
    }

    private fun forgetText() {
        main.removeCallbacks(deliver)
        waiting = null
        submits = false
        tries = 0
    }

    private fun write(value: String) {
        val focused = focusedWindow()?.findFocus()
        val tag = focused?.tag as? String ?: ""
        when {
            focused is EditText -> {
                forgetText()
                fill(focused, value)
            }
            waiting != null -> waiting = value
            tag.startsWith(FIELD) -> {
                waiting = value
                key("ok", true)
                key("ok", false)
                main.postDelayed(deliver, OPEN_MS)
            }
            tag.startsWith(LETTERS) -> tell("FinderRemoteText", JSONObject().put("value", value).toString())
        }
    }

    private fun fill(field: EditText, value: String) {
        if (field.text.toString() == value) return
        field.text.replace(0, field.length(), value)
        field.setSelection(field.length())
        // The TV's own keyboard, open over the field, starts from the new text.
        keyboard?.restartInput(field)
    }

    private fun submit() {
        val focused = focusedWindow()?.findFocus()
        when {
            focused is EditText -> {
                val action = focused.imeOptions and EditorInfo.IME_MASK_ACTION
                focused.onEditorAction(if (action > EditorInfo.IME_ACTION_NONE) action else EditorInfo.IME_ACTION_DONE)
            }
            waiting != null -> submits = true
            (focused?.tag as? String)?.startsWith(LETTERS) == true -> tell("FinderRemoteText", JSONObject().put("submit", true).toString())
        }
    }

    // Volume.

    private var before: Pair<Int, Boolean>? = null
    private var unconfirmed = false
    private val confirm = Runnable {
        val (level, muted) = before ?: return@Runnable
        before = null
        unconfirmed = audio?.let { !it.isVolumeFixed && it.now() == level to muted } == true
        report()
    }

    private fun AudioManager.now() = getStreamVolume(STREAM) to isStreamMute(STREAM)

    private fun volume(change: String) {
        val audio = audio ?: return
        val step = when (change) {
            "up" -> AudioManager.ADJUST_RAISE
            "down" -> AudioManager.ADJUST_LOWER
            else -> AudioManager.ADJUST_TOGGLE_MUTE
        }
        val (level, muted) = audio.now()
        val atEnd = !muted && (change == "up" && level == audio.getStreamMaxVolume(STREAM) || change == "down" && level == 0)
        runCatching { audio.adjustStreamVolume(STREAM, step, AudioManager.FLAG_SHOW_UI) }
        main.removeCallbacks(confirm)
        if (atEnd) {
            before = null
            return
        }
        if (before == null) before = level to muted
        main.postDelayed(confirm, CONFIRM_MS)
    }

    // Where the TV is.

    private var told: String? = null

    private fun report() {
        if (!watching) return
        val screen = JSONObject().put("type", "screen")
            .put("at", if (FinderHost.shown?.get() is ViewingActivity) "player" else "app")
        focusedWindow()?.findFocus()?.let(::fieldOf)?.let { screen.put("field", it) }
        audio?.let {
            val (level, muted) = it.now()
            screen.put("volume", JSONObject().put("fixed", it.isVolumeFixed).put("level", level)
                .put("max", it.getStreamMaxVolume(STREAM)).put("muted", muted).apply { if (unconfirmed) put("unconfirmed", true) })
        }
        val next = screen.toString()
        if (next == told) return
        told = next
        (FinderHost.shown?.get() as? ViewingActivity)?.showVolume()
        send(screen)
    }

    companion object {
        /** A field of a page while it is a button, `field/<kind>/<label>` (`text-field.tsx`). */
        private const val FIELD = "field/"
        /** The letters of the TV's Buscar (`tv-search.tsx`), which type in its field. */
        private const val LETTERS = "keyboard/"
        private const val STREAM = AudioManager.STREAM_MUSIC
        private const val RENEW_MS = 2_500L
        private const val LOOK_MS = 400L
        private const val OPEN_MS = 100L
        private const val OPEN_TRIES = 30
        private const val CONFIRM_MS = 300L
        private val ARROWS = setOf("up", "down", "left", "right")
        private val HELD_KEYS = mapOf("up" to KeyEvent.KEYCODE_DPAD_UP, "down" to KeyEvent.KEYCODE_DPAD_DOWN,
            "left" to KeyEvent.KEYCODE_DPAD_LEFT, "right" to KeyEvent.KEYCODE_DPAD_RIGHT, "ok" to KeyEvent.KEYCODE_DPAD_CENTER)

        /** The window of Finder with the focus: a page's, the player's or a dialog's; none behind another app. */
        private fun focusedWindow(): View? =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WindowInspector.getGlobalWindowViews().find { it.hasWindowFocus() }
            else FinderHost.shown?.get()?.window?.decorView?.takeIf { it.hasWindowFocus() }

        private fun field(secret: Boolean, numeric: Boolean, label: CharSequence?) =
            JSONObject().put("secret", secret).put("numeric", numeric).put("label", label?.toString() ?: "")

        /** The field that takes a text now, never with its value. */
        internal fun fieldOf(focused: View): JSONObject? {
            if (focused is EditText) {
                val variation = focused.inputType and InputType.TYPE_MASK_VARIATION
                val numeric = focused.inputType and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_NUMBER
                val secret = if (numeric) variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD else variation in PASSWORDS
                return field(secret, numeric, focused.contentDescription ?: focused.hint)
            }
            val tag = focused.tag as? String ?: return null
            if (tag.startsWith(LETTERS)) return field(secret = false, numeric = false, label = "Buscar")
            if (!tag.startsWith(FIELD)) return null
            val (kind, label) = tag.removePrefix(FIELD).split('/', limit = 2).takeIf { it.size == 2 } ?: return null
            return field("secret" in kind, "numeric" in kind, label)
        }
        private val PASSWORDS = setOf(InputType.TYPE_TEXT_VARIATION_PASSWORD, InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD,
            InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD)
    }
}
