package cloud.temestudo.finder

import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.content.Context
import android.media.AudioManager
import android.os.Looper
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import java.lang.ref.WeakReference
import java.time.Duration
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowAudioManager
import org.robolectric.shadows.ShadowViewRootImpl
import org.robolectric.util.ReflectionHelpers

/** What a phone's remote does on the TV's windows (#3036). The keys go in as on a device, down to `ViewRootImpl`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TvRemoteTest {
    @get:Rule val screens = Screens()

    /** Records the keys the window gets, and leaves them to Android. */
    class Page : Activity() {
        val keys = mutableListOf<KeyEvent>()
        var backs = 0
        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            keys.add(KeyEvent(event))
            return super.dispatchKeyEvent(event)
        }
        @Deprecated("Deprecated in Java")
        override fun onBackPressed() { backs++ }
    }

    private val controller = Robolectric.buildActivity(Page::class.java).setup()
    private val page = controller.get()
    private val root = LinearLayout(page).also {
        it.orientation = LinearLayout.VERTICAL
        page.setContentView(it)
    }
    private val sent = mutableListOf<JSONObject>()
    private val told = mutableListOf<Pair<String, String?>>()
    private val remote = TvRemote(page.applicationContext, { sent.add(JSONObject(it.toString())) }, { event, body -> told.add(event to body) })
    private val audio = page.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    @Before fun shown() {
        FinderHost.shown = WeakReference(page)
        controller.windowFocusChanged(true)
        later()
    }
    @After fun gone() {
        remote.phones(false)
        FinderHost.shown = null
    }

    private fun later(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun <T : View> T.shown(tag: String? = null): T = apply {
        this.tag = tag
        isFocusableInTouchMode = true
        root.addView(this, LinearLayout.LayoutParams(400, 80))
    }
    private fun say(frame: String) {
        remote.receive(JSONObject(frame))
        later()
    }
    private fun key(name: String, action: String) = say("""{"type":"key","key":"$name","action":"$action"}""")
    private fun tap(name: String) {
        key(name, "down")
        key(name, "up")
    }
    private fun text(value: String) = say("""{"type":"text","value":"$value"}""")

    @Test fun anArrowMovesTheFocusAndOkPressesWhatHasIt() {
        var pressed = 0
        val first = Button(page).shown()
        val second = Button(page).shown().apply { setOnClickListener { pressed++ } }
        later()
        assertTrue(first.requestFocus())
        tap("down")
        // The first key may only leave touch mode, as on any device.
        if (second.isFocused.not()) tap("down")
        assertTrue("The arrow never reached the focus navigation", second.isFocused)
        tap("ok")
        assertEquals(1, pressed)
        assertEquals(page.keys.count { it.action == KeyEvent.ACTION_DOWN }, page.keys.count { it.action == KeyEvent.ACTION_UP })
    }

    @Test fun aHeldArrowRepeatsUntilThePhoneLetsGo() {
        Button(page).shown().requestFocus()
        key("right", "down")
        later(1_000)
        val downs = page.keys.filter { it.action == KeyEvent.ACTION_DOWN }
        assertTrue("${downs.size}", downs.size > 3)
        assertEquals(downs.indices.toList(), downs.map { it.repeatCount })
        key("right", "up")
        val all = page.keys.size
        assertEquals(KeyEvent.ACTION_UP, page.keys.last().action)
        later(2_000)
        assertEquals(all, page.keys.size)
    }

    @Test @Config(shadows = [PausedTitle::class], qualifiers = "w960dp-h540dp-land-mdpi")
    fun thePhonesArrowsMoveTheTitleAsTheRemotesDo() {
        val tv = screens.arrowsTv()
        controller.windowFocusChanged(false)
        val viewing = tv.get()
        FinderHost.shown = WeakReference(viewing)
        tv.windowFocusChanged(true)
        later()
        viewing.playFrom(20_000)
        tap("right")
        assertTrue(viewing.bar.isFocused)
        assertTrue("0:30" in viewing.texts())
        tap("right")
        later(1_000)
        assertEquals(40_000L, viewing.media.currentPosition)
        key("left", "down")
        later(1_000)
        key("left", "up")
        later(1_000)
        assertTrue("${viewing.media.currentPosition}", viewing.media.currentPosition < 20_000)
    }

    @Test fun aPhoneThatWentSilentOrLeftHoldsNothing() {
        Button(page).shown().requestFocus()
        key("right", "down")
        later(2_000)
        // Still there: it says the key again.
        key("right", "down")
        later(2_000)
        assertTrue(page.keys.none { it.action == KeyEvent.ACTION_UP })
        later(1_000)
        assertEquals(1, page.keys.count { it.action == KeyEvent.ACTION_UP })
        key("left", "down")
        remote.phones(false)
        later()
        assertEquals(2, page.keys.count { it.action == KeyEvent.ACTION_UP })
    }

    /** An older phone says any held key again every second. */
    private fun hold(name: String) {
        repeat(4) {
            key(name, "down")
            later(1_000)
        }
        key(name, "up")
        later(3_000)
    }

    @Test fun aPressOverTheTvsKeyboardOnlyClosesIt() {
        val keyboard = page.getSystemService(android.view.inputmethod.InputMethodManager::class.java)
        val typed = TvRemote(page.applicationContext, {}, { event, body -> told.add(event to body) }) { shadowOf(keyboard).isSoftInputVisible }
        fun tap(name: String) = listOf("down", "up").forEach {
            typed.receive(JSONObject("""{"type":"key","key":"$name","action":"$it"}"""))
            later()
        }
        val field = EditText(page).shown()
        Button(page).shown()
        later()
        for (name in listOf("down", "ok", "back")) {
            assertTrue(field.requestFocus())
            keyboard.showSoftInput(field, 0)
            assertTrue(shadowOf(keyboard).isSoftInputVisible)
            page.keys.clear()
            tap(name)
            assertFalse(name, shadowOf(keyboard).isSoftInputVisible)
            assertTrue(name, page.keys.isEmpty())
            assertTrue(name, field.isFocused)
        }
        assertEquals(0, page.backs)
        // The next one is the page's again.
        tap("down")
        assertTrue(page.keys.isNotEmpty())
        keyboard.showSoftInput(field, 0)
        tap("home")
        assertFalse(shadowOf(keyboard).isSoftInputVisible)
        assertEquals("FinderRemoteHome", told.last().first)
    }

    @Test fun heldVoltarAndInicioActOnce() {
        hold("back")
        assertEquals(1, page.backs)
        hold("home")
        assertEquals(1, told.count { it.first == "FinderRemoteHome" })
        tap("back")
        assertEquals(2, page.backs)
    }

    @Test fun aHeldOkIsOnePress() {
        var pressed = 0
        val button = Button(page).shown().apply { setOnClickListener { pressed++ } }
        later()
        button.requestFocus()
        hold("ok")
        assertEquals(1, page.keys.count { it.action == KeyEvent.ACTION_DOWN })
        assertEquals(1, page.keys.count { it.action == KeyEvent.ACTION_UP })
        assertTrue("$pressed", pressed <= 1)
        // A phone that goes silent lets go of it too.
        key("ok", "down")
        later(3_000)
        assertEquals(2, page.keys.count { it.action == KeyEvent.ACTION_UP })
    }

    @Test fun theLastKeyWins() {
        Button(page).shown().requestFocus()
        key("right", "down")
        key("left", "down")
        key("right", "up")
        later(1_000)
        assertEquals(KeyEvent.KEYCODE_DPAD_LEFT, page.keys.last().keyCode)
        assertEquals(KeyEvent.ACTION_DOWN, page.keys.last().action)
        key("left", "up")
    }

    @Test fun backGoesBackOnceAndClosesTheDialogBeforeThePage() {
        tap("back")
        assertEquals(1, page.backs)
        val dialog = AlertDialog.Builder(page).setTitle("Aviso").show()
        // On a device the system gives the focus to the window that opened.
        controller.windowFocusChanged(false)
        val window = ReflectionHelpers.callInstanceMethod<Any>(dialog.window!!.decorView, "getViewRootImpl")
        Shadow.extract<ShadowViewRootImpl>(window).callWindowFocusChanged(true)
        later()
        tap("back")
        assertFalse(dialog.isShowing)
        assertEquals(1, page.backs)
    }

    @Test fun homeIsFindersOwn() {
        tap("home")
        assertEquals(listOf<Pair<String, String?>>("FinderRemoteHome" to null), told)
        assertTrue(page.keys.isEmpty())
    }

    @Test fun textReplacesTheFocusedFieldAndEnterSubmitsIt() {
        val actions = mutableListOf<Int>()
        val field = EditText(page).shown().apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            contentDescription = "PIN de Iara"
            setText("98")
            setOnEditorActionListener { _, action, _ -> actions.add(action) }
        }
        field.requestFocus()
        remote.phones(true)
        text("1234")
        assertEquals("1234", field.text.toString())
        text("12")
        assertEquals("12", field.text.toString())
        say("""{"type":"submit"}""")
        assertEquals(listOf(EditorInfo.IME_ACTION_DONE), actions)
        val screen = sent.last()
        assertEquals("""{"secret":true,"numeric":true,"label":"PIN de Iara"}""", screen.getJSONObject("field").toString())
        assertTrue(sent.none { "12" in it.toString() || "98" in it.toString() })
    }

    @Test fun textForAFieldStillClosedOpensIt() {
        val input = EditText(page)
        val button = Button(page).shown("field/secret-numeric/PIN de Iara")
        button.setOnClickListener {
            root.removeView(button)
            input.shown().requestFocus()
        }
        button.requestFocus()
        remote.phones(true)
        assertEquals("PIN de Iara", sent.last().getJSONObject("field").getString("label"))
        text("1")
        text("12")
        // In touch mode the first key only leaves it.
        if (button.parent != null) button.performClick()
        later(200)
        assertEquals("12", input.text.toString())
        // What was waiting is not kept for the next field.
        val next = EditText(page).shown()
        next.requestFocus()
        later(5_000)
        assertEquals("", next.text.toString())
    }

    @Test fun textOnTheLettersOfBuscarGoesToItsField() {
        Button(page).shown("keyboard/A").requestFocus()
        text("fronteira")
        say("""{"type":"submit"}""")
        assertEquals(listOf<Pair<String, String?>>("FinderRemoteText" to """{"value":"fronteira"}""", "FinderRemoteText" to """{"submit":true}"""), told)
    }

    @Test fun volumeIsTheTvsAndThePhoneHearsIt() {
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, 5, 0)
        remote.phones(true)
        assertEquals(5, sent.last().getJSONObject("volume").getInt("level"))
        say("""{"type":"volume","do":"up"}""")
        assertEquals(6, audio.getStreamVolume(AudioManager.STREAM_MUSIC))
        assertEquals(6, sent.last().getJSONObject("volume").getInt("level"))
        later(1_000)
        assertFalse(sent.last().getJSONObject("volume").has("unconfirmed"))
    }

    @Implements(AudioManager::class)
    class FixedVolume : ShadowAudioManager() {
        @Implementation fun isVolumeFixed() = true
    }

    @Test
    @Config(shadows = [FixedVolume::class])
    fun aTvThatFixesTheVolumeSaysSo() {
        remote.phones(true)
        assertTrue(sent.last().getJSONObject("volume").getBoolean("fixed"))
    }

    @Test fun thePhonesHearWhereTheTvIsOnlyWhenItChanges() {
        val first = Button(page).shown().also { it.requestFocus() }
        remote.phones(true)
        assertEquals("app", sent.single().getString("at"))
        later(3_000)
        assertEquals(1, sent.size)
        EditText(page).shown().apply { hint = "Buscar" }.requestFocus()
        later(500)
        assertEquals("Buscar", sent.last().getJSONObject("field").getString("label"))
        first.requestFocus()
        later(500)
        assertFalse(sent.last().has("field"))
        val said = sent.size
        remote.phones(false)
        root.removeAllViews()
        later(3_000)
        assertEquals(said, sent.size)
    }

    @Test fun thePhonesSideButtonsAreTakenOnlyForTheTv() {
        val steps = mutableListOf<String>()
        val keys = VolumeKeys { steps.add(it) }
        fun press(code: Int, at: Long, repeat: Int = 0, action: Int = KeyEvent.ACTION_DOWN) = keys.take(KeyEvent(0, at, action, code, repeat))
        assertTrue(press(KeyEvent.KEYCODE_VOLUME_UP, 1_000))
        assertTrue(press(KeyEvent.KEYCODE_VOLUME_UP, 1_050, 1))
        assertTrue(press(KeyEvent.KEYCODE_VOLUME_UP, 1_250, 2))
        assertTrue(press(KeyEvent.KEYCODE_VOLUME_UP, 1_260, action = KeyEvent.ACTION_UP))
        assertTrue(press(KeyEvent.KEYCODE_VOLUME_DOWN, 1_270))
        assertFalse(press(KeyEvent.KEYCODE_BACK, 1_280))
        assertEquals(listOf("up", "up", "down"), steps)
    }
}
