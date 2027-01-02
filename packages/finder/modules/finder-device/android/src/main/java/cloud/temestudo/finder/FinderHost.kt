package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.FocusFinder
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import androidx.core.view.WindowCompat
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.style.BorderRadiusProp
import com.facebook.react.views.scroll.ReactScrollViewHelper
import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.ReactContext
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * What the app's own MainActivity and Application did before Expo generated them (#2754): the artwork cache, the
 * TV's focus outline and the rails' D-pad. The JavaScript of an update comes from expo-updates (#2757), and the
 * system bars are the JavaScript's to keep clear of (`ViewportRoot`, #2885): no listener here takes their insets.
 */
object FinderHost {
    @Volatile internal var device: WeakReference<DeviceModule>? = null

    /** The activity in front, which the phone's remote acts on (#3036). */
    @Volatile internal var shown: WeakReference<Activity>? = null

    /** The TV's menu, which the phone's Início leaves (#4875). */
    @Volatile internal var rail: WeakReference<RailFocus>? = null

    internal fun reactContext(context: Context): ReactContext? =
        (context.applicationContext as? ReactApplication)?.reactHost?.currentReactContext
}

/**
 * Tells when the first activity of the app comes on screen, and once none is any more. `closed`: she closed the app's
 * pages. Destroyed by Android for their memory, they come back as she left them (#3633, visit.ts).
 */
internal class OnScreen(private val closed: () -> Unit = {}, private val tell: (Boolean) -> Unit) :
    Application.ActivityLifecycleCallbacks {
    private var shown = 0
    override fun onActivityStarted(activity: Activity) { if (shown++ == 0) tell(true) }
    override fun onActivityStopped(activity: Activity) {
        // One recreated in place comes right back.
        if (--shown == 0 && !activity.isChangingConfigurations) tell(false)
    }
    override fun onActivityCreated(activity: Activity, state: Bundle?) {}
    override fun onActivityResumed(activity: Activity) { FinderHost.shown = WeakReference(activity) }
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {
        if (activity is ReactActivity && activity.isFinishing) closed()
    }
}

/**
 * The three navigation buttons on the page's own colour, dark on a light page (#2709): React Native
 * sets only the status bar's icons, and the system drew white buttons on a white strip.
 */
internal fun Activity.navigationBarFollowsPage(root: View) {
    val bars = WindowCompat.getInsetsController(window, root)
    root.viewTreeObserver.addOnPreDrawListener {
        val light = bars.isAppearanceLightStatusBars
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && window.isNavigationBarContrastEnforced)
            window.isNavigationBarContrastEnforced = false
        if (bars.isAppearanceLightNavigationBars != light) bars.isAppearanceLightNavigationBars = light
        true
    }
}

/**
 * The browser's return from her sign-in (#3198), kept as the activity's intent. When Android ended the app meanwhile, it
 * recreates the activity with the old intent and gives this one at once, which Expo drops while the app loads: the
 * screens then start from the activity's. MainActivity calls it (`with-finder-android.cjs`).
 */
fun Activity.keepSignInReturn(intent: Intent) {
    if (intent.dataString?.startsWith("$RETURN_URL?") == true) this.intent = intent
}

internal class FinderActivity : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        val intent = activity.intent
        if ((savedInstanceState != null || intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) &&
            intent.data?.host in setOf("participar", "como-foi")) intent.data = null
        val root = activity.findViewById<View>(android.R.id.content)
        // The window's size after the landscape player (#2096): React Native 0.88 reads it from the activity itself.
        if (!activity.isTelevision()) {
            activity.navigationBarFollowsPage(root)
            val window = activity.window
            val callback = window.callback
            window.callback = object : Window.Callback by callback {
                override fun dispatchKeyEvent(event: KeyEvent) =
                    VolumeKeys.open?.take(event) == true || callback.dispatchKeyEvent(event)
            }
            return
        }
        val timing = if (cloud.temestudo.finder.device.BuildConfig.RING_TIMING) RingTiming() else null
        if (timing != null) root.viewTreeObserver.addOnGlobalFocusChangeListener { _, next -> timing.focus(next) }
        FocusOutline(activity, timing).follow(root)
        val rail = RailFocus(root, { FinderHost.reactContext(activity)?.emitDeviceEvent("FinderArrow", null) })
        FinderHost.rail = WeakReference(rail)
        // The rails see a key before the activity, as MainActivity.dispatchKeyEvent did.
        val window = activity.window
        val callback = window.callback
        window.callback = object : Window.Callback by callback {
            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                timing?.keyDown(event, root.findFocus())
                return rail.dispatch(event, callback::dispatchKeyEvent)
            }
        }
    }
}

/** The view's own corners, as React Native draws them, so the outline lies over its ring: a round chip's is
 * round (#2918). `fallback` in dp for a view with none. */
internal fun View.cornerRadii(fallback: Float, density: Float): FloatArray {
    fun of(corner: BorderRadiusProp) = BackgroundStyleApplicator.getBorderRadius(this, corner)?.resolve(width / density)
    val all = of(BorderRadiusProp.BORDER_RADIUS)
    return listOf(BorderRadiusProp.BORDER_TOP_LEFT_RADIUS, BorderRadiusProp.BORDER_TOP_RIGHT_RADIUS,
        BorderRadiusProp.BORDER_BOTTOM_RIGHT_RADIUS, BorderRadiusProp.BORDER_BOTTOM_LEFT_RADIUS)
        .map { minOf((of(it) ?: all ?: fallback) * density, minOf(width, height) / 2f) }
        .flatMap { listOf(it, it) }.toFloatArray()
}

private fun tellFocus(on: View, key: String) {
    (on.context as? ReactContext)?.emitDeviceEvent("FinderFocus", key)
}

internal class RailFocus(
    private val root: View,
    /** An arrow went down: what still moves on the page ends (#3958). */
    private val pressed: () -> Unit,
    private val tell: (View, String) -> Unit = ::tellFocus,
) {
    // Keep the row and film across untagged focus guides. React can remount the card
    // while the rail is open, so look it up in the current screen when she returns.
    private var posterKey: String? = null

    // The control she was on last outside the menu, on any page (#3552). A focus guide is not one: it passes the
    // focus on.
    private var left = WeakReference<View>(null)
    private var keyboardKey = "keyboard/A"
    // The poster of Buscar she left for the keys. Its key says its place too: another search has none there (#3969).
    private var resultKey = FIRST_RESULT
    private var last: View? = null
    // The menu's item an arrow took her to, or OK is down on. What she asked for before may open only now, and it does
    // not take the remote from there: OK landed on its first card and played it (#4875).
    private var walked: View? = null
    /** Up or Down went down, and the focus has not moved yet. */
    private var walking = false
    /** What OK went down on, until it comes up. */
    private var pressing: View? = null
    /** Where the card was, from side to side, that she left for the button under its grid (#4878). */
    private var column: IntRange? = null
    /** Where the remote was last on each page of the shell, the one kept for Back too. */
    private val rests = WeakHashMap<View, WeakReference<View>>()
    /** The control Back returned her to, and where she is since she left it. The JavaScript asks for the
     * first again when it gets to it, some frames later: by then it would undo her arrow. */
    private var landed: View? = null
    private var onward: View? = null
    /** An arrow went down, and the focus has not moved yet. */
    private var arrow = false
    private val slide = RowSlide(root)
    private val gridScroll = GridScroll(root.context)

    init {
        root.viewTreeObserver.addOnGlobalFocusChangeListener(::moved)
        // A page that comes with its focus already in it takes it from the menu with no event: the next frame
        // tells, or the menu stayed open over the page (#3327).
        root.viewTreeObserver.addOnPreDrawListener {
            gridScroll.frame()
            keepInMenu()
            backOnHerPage()
            val current = root.findFocus()
            if (current != null && current !== last) moved(last, current)
            true
        }
    }

    /** The last arrow came down again so soon that she is on her way past what is between: `CARD_REST_MS`. */
    private var held = false

    /** The key itself repeats: quick presses are steps, and each card opens in the spot (#3963). */
    private var repeats = false
    private var arrowAt = 0L

    /** The pages around `piece` are where they scroll to, in this frame (#3957). */
    private fun settle(piece: View?) {
        generateSequence(piece?.parent) { it.parent }.filterIsInstance<ReactScrollViewHelper.HasFlingAnimator>()
            .map { it.getFlingAnimator() }.filter { it.isRunning }.forEach { it.end() }
    }

    /** The page that opens may have the remote: she asked for it, or goes into it. */
    fun letGo() {
        walked = null
    }

    /** Whether `current` took the remote from the item she walked to. */
    private fun taken(current: View?) = walked?.let { it.isAttachedToWindow && it.isShown } == true &&
        current != null && generateSequence(current) { it.parent as? View }.none { it.tag == "menu" || it.inMenu() }

    /** Gives the remote back to the item she walked to, before a frame or a key finds it on the page. Right goes
     * to where the page wanted it. */
    private fun keepInMenu() {
        val item = walked ?: return
        val current = root.findFocus()
        if (!taken(current)) return
        if (current?.isClickable == true) left = WeakReference(current)
        if (!item.requestFocus()) return letGo()
        // Losing the focus ended her press, which goes on.
        if (pressing === item) item.isPressed = true
    }

    /** The page of the shell `piece` is on (`Dissolve` in page-dissolve.tsx). */
    private fun pageOf(piece: View) =
        generateSequence(piece) { it.parent as? View }.firstOrNull { it.tag == PAGE || it.tag == LEAVING }

    /** The remote is on the page that shows, before a frame or a key finds it on the one she left. The page Back
     * shows again has it where she left it: the JavaScript says so only after all its work on the page, and an
     * arrow until then was lost on the page that fades (#4877). */
    private fun backOnHerPage() {
        val current = root.findFocus() ?: return
        if (current === landed && onward?.takeIf { it.isAttachedToWindow && it.isShown }?.requestFocus() == true) return
        if (pageOf(current)?.tag != LEAVING) return
        val (_, rest) = rests.entries.firstOrNull { (page, _) -> page.tag == PAGE && page.isShown } ?: return
        val piece = rest.get()?.takeIf { it.isAttachedToWindow && it.isShown } ?: return
        if (!piece.requestFocus()) return
        landed = piece
        onward = null
    }

    private fun moved(previous: View?, current: View?) {
        if (taken(current)) return
        if (current?.isClickable == true) pageOf(current)?.let { rests[it] = WeakReference(current) }
        if (arrow || current !== landed) onward = current.takeIf { landed != null && it !== landed }
        arrow = false
        if (current?.inMenu() != true) walked = null
        else if (walking && previous?.inMenu() == true) walked = current
        walking = false
        if (current?.tag == MORE && previous != null && previous.gridAround() != null)
            column = previous.inRoot().let { it.left until it.right }
        // Android scrolls to a new focus before it tells of it.
        if (held) settle(current)
        slide.stepTo(current, held, repeats)
        // The first poster may have received focus before React set its tag.
        val from = previous?.tag as? String
        if (from?.startsWith("poster/") == true) posterKey = from
        if (current == null) return
        last = current
        if (current.isClickable && !current.inMenu()) left = WeakReference(current)
        tell(current, current.tag as? String ?: "")
    }

    /** Give Android the key once. Only the time to scroll to its chosen row changes (#4878). */
    fun dispatch(event: KeyEvent, pass: (KeyEvent) -> Boolean): Boolean {
        if (dispatchKeyEvent(event)) return true
        if (event.action != KeyEvent.ACTION_DOWN || !walking) return pass(event)
        val card = root.findFocus() ?: return pass(event)
        val grid = card.gridAround() ?: return pass(event)
        val page = generateSequence(grid.parent) { it.parent }.filterIsInstance<ScrollView>().firstOrNull()
        if (page?.tag != "explore" || !page.isSmoothScrollingEnabled) return pass(event)
        return gridScroll.step(page, held) { pass(event) }
    }

    fun dispatchKeyEvent(event: KeyEvent): Boolean {
        keepInMenu()
        backOnHerPage()
        val ok = event.keyCode in OK
        if (event.action != KeyEvent.ACTION_DOWN) {
            if (ok) {
                pressing = null
                letGo()
            }
            return false
        }
        if (ok && event.repeatCount == 0) {
            pressing = root.findFocus()
            // Nor does a page come between the two halves of a press: its item stayed lit.
            if (pressing?.inMenu() == true) walked = pressing
        }
        walking = event.keyCode == KeyEvent.KEYCODE_DPAD_UP || event.keyCode == KeyEvent.KEYCODE_DPAD_DOWN
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT || event.keyCode == KeyEvent.KEYCODE_BACK) letGo()
        arrow = event.keyCode in ARROWS
        // From here on, what asks for that control is her own doing.
        if (!arrow) {
            landed = null
            onward = null
        }
        if (event.keyCode in ARROWS) {
            repeats = event.repeatCount > 0
            held = repeats || event.eventTime - arrowAt < REST_MS
            arrowAt = event.eventTime
            gridScroll.end()
            settle(root.findFocus())
            slide.end()
            if (event.repeatCount == 0) pressed()
        }
        if (pastTheCards(event.keyCode)) return true
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_UP && (backToTheColumn() || repeats && atTheGridsTop())) return true
        val focused = root.findFocus()?.tag as? String ?: return false
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && focused.startsWith("keyboard/edge/")) {
            keyboardKey = focused
            val result: View? = root.findViewWithTag<View>(resultKey) ?: root.findViewWithTag<View>(FIRST_RESULT)
            return result?.requestFocus() == true
        }
        // Only the first column is beside the keys.
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT && (focused == FIRST_RESULT || focused.startsWith("search/edge/"))) {
            resultKey = focused
            return root.findViewWithTag<View>(keyboardKey)?.requestFocus() == true
        }
        if (event.keyCode != KeyEvent.KEYCODE_DPAD_RIGHT && event.keyCode != KeyEvent.KEYCODE_BACK) return false
        if (!focused.startsWith("menu/")) return false
        // React may have tagged an item of the menu after it got the focus.
        val back = left.get()?.takeIf { it.isAttachedToWindow && it.isShown && !it.inMenu() }
            ?: posterKey?.let { root.findViewWithTag<View>(it) }
        if (back?.requestFocus() == true) return true
        return event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && intoThePage()
    }

    /** An arrow from a card towards one that is not there yet, as a held arrow gets to it before React drew it
     * (#4180). Android would go to the menu, which only Left from a row's first card opens: the focus waits. */
    private fun pastTheCards(key: Int): Boolean {
        val direction = when (key) {
            KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
            KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
            KeyEvent.KEYCODE_DPAD_LEFT -> View.FOCUS_LEFT
            else -> return false
        }
        val card = root.findFocus()?.takeIf { (it.tag as? String)?.startsWith("poster/") == true } ?: return false
        if (direction == View.FOCUS_LEFT && !slide.hasBefore()) return false
        // The row or the page takes the arrow to its own card first, even one scrolled out of sight.
        val scroll = generateSequence(card.parent) { it.parent }
            .firstOrNull { if (direction == View.FOCUS_LEFT) it is HorizontalScrollView else it is ScrollView } as? ViewGroup
        if (scroll != null && FocusFinder.getInstance().findNextFocus(scroll, card, direction) != null) return false
        // The menu's focus guide has no tag, and passes the focus on to an item.
        return generateSequence(card.focusSearch(direction)) { it.parent as? View }.any { it.tag == "menu" || it.inMenu() }
    }

    private fun View.inRoot() = Rect().also {
        getDrawingRect(it)
        (root as? ViewGroup)?.offsetDescendantRectToMyCoords(this, it)
    }

    private fun View.gridAround() =
        generateSequence(parent) { it.parent }.filterIsInstance<ViewGroup>().firstOrNull { it.tag == GRID }

    /** Up from the button under a grid, in the column she came down by: Android takes the card nearest to the middle
     * of the button. */
    private fun backToTheColumn(): Boolean {
        val more = root.findFocus()?.takeIf { it.tag == MORE } ?: return false
        val from = column ?: return false
        // The page she left may still dissolve over this one, with a grid of its own.
        val grid = generateSequence(more.parent) { it.parent }.filterIsInstance<ViewGroup>()
            .firstNotNullOfOrNull { it.findViewWithTag<View>(GRID) as? ViewGroup } ?: return false
        val under = more.inRoot().apply { left = from.first; right = from.last + 1 }
        val at = Rect().also { (root as? ViewGroup)?.offsetDescendantRectToMyCoords(grid, it) }
        under.offset(-at.left, -at.top)
        return FocusFinder.getInstance().findNextFocusFromRect(grid, under, View.FOCUS_UP)
            ?.requestFocus(View.FOCUS_UP) == true
    }

    /** Up held stops on a grid's first line. A new press goes on to what is over it (#4878). */
    private fun atTheGridsTop(): Boolean {
        val card = root.findFocus() ?: return false
        val grid = card.gridAround() ?: return false
        return FocusFinder.getInstance().findNextFocus(grid, card, View.FOCUS_UP) == null
    }

    /** To what is nearest to the closed menu: Android looks from the open one's edge, past what it covers (#3552). */
    private fun intoThePage(): Boolean {
        val group = root as? ViewGroup ?: return false
        val item = root.findFocus() ?: return false
        val from = Rect()
        item.getDrawingRect(from)
        group.offsetDescendantRectToMyCoords(item, from)
        from.right = minOf(from.right, from.left + (CLOSED_ITEM * root.resources.displayMetrics.density).toInt())
        return FocusFinder.getInstance().findNextFocusFromRect(group, from, View.FOCUS_RIGHT)
            ?.requestFocus(View.FOCUS_RIGHT, from) == true
    }

    private fun View.inMenu() = (tag as? String)?.startsWith("menu/") == true

    private companion object {
        /** An item of the closed menu, in dp (`Navigation` in cinema.tsx). */
        const val CLOSED_ITEM = 52
        const val REST_MS = 250
        /** The first poster of Buscar (`TvSearch` in tv-search.tsx). */
        const val FIRST_RESULT = "search/first"
        /** A page of the shell, and the one that fades (page-dissolve.tsx). */
        const val PAGE = "shell-page"
        const val LEAVING = "leaving"
        /** The posters of a page, and the button under them (`held-grid.tsx`). */
        const val GRID = "grid"
        const val MORE = "grid/more"
        val OK = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER)
        val ARROWS = setOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT)
    }
}
