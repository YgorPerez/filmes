package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.Window
import androidx.core.view.WindowCompat
import cloud.temestudo.finder.device.R
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.style.BorderRadiusProp
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.ReactContext
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

/**
 * What the app's own MainActivity and Application did before Expo generated them (#2754): the artwork cache, the
 * TV's focus outline and the rails' D-pad. The JavaScript of an update comes from expo-updates (#2757), and the
 * system bars are the JavaScript's to keep clear of (`ViewportRoot`, #2885): no listener here takes their insets.
 */
object FinderHost {
    @Volatile internal var device: WeakReference<DeviceModule>? = null

    /** The activity in front, which the phone's remote acts on (#3036). */
    @Volatile internal var shown: WeakReference<Activity>? = null

    internal fun reactContext(context: Context): ReactContext? =
        (context.applicationContext as? ReactApplication)?.reactHost?.currentReactContext
}

/** Tells when the first activity of the app comes on screen, and once none is any more. */
internal class OnScreen(private val tell: (Boolean) -> Unit) : Application.ActivityLifecycleCallbacks {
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
    override fun onActivityDestroyed(activity: Activity) {}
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
        // Android TV may move focus before React subscribes to the first row.
        val density = activity.resources.displayMetrics.density
        val outline = GradientDrawable().apply {
            setStroke((3 * density).toInt(), activity.token(R.color.finder_fg))
        }
        // React can give a view focus before its first layout or before it becomes clickable.
        var outlined: View? = null
        root.viewTreeObserver.addOnPreDrawListener {
            val focused = activity.currentFocus?.takeIf { it.isFocused && it.isClickable && it.width > 0 }
            if (focused !== outlined) {
                outlined?.let { if (it.foreground === outline) it.foreground = null }
                outlined = focused
            }
            if (focused != null) {
                val corners = focused.cornerRadii(10f, density)
                if (!corners.contentEquals(outline.cornerRadii)) outline.cornerRadii = corners
                if (focused.foreground !== outline) focused.foreground = outline
            }
            true
        }
        val rail = RailFocus(root)
        // The rails see a key before the activity, as MainActivity.dispatchKeyEvent did.
        val window = activity.window
        val callback = window.callback
        window.callback = object : Window.Callback by callback {
            override fun dispatchKeyEvent(event: KeyEvent) = rail.dispatchKeyEvent(event) || callback.dispatchKeyEvent(event)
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

internal class RailFocus(private val root: View) {
    // Keep the row and film across untagged focus guides. React can remount the card
    // while the rail is open, so look it up in the current screen when she returns.
    private var posterKey: String? = null
    private var keyboardKey = "keyboard/A"

    init {
        root.viewTreeObserver.addOnGlobalFocusChangeListener { previous, current ->
            // The first poster may have received focus before React set its tag.
            val from = previous?.tag as? String
            if (from?.startsWith("poster/") == true) posterKey = from
            if (current == null) return@addOnGlobalFocusChangeListener
            val key = current.tag as? String ?: ""
            (current.context as? ReactContext)?.emitDeviceEvent("FinderFocus", key)
        }
    }

    fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) return false
        val focused = root.findFocus()?.tag as? String ?: return false
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && focused.startsWith("keyboard/edge/")) {
            keyboardKey = focused
            return root.findViewWithTag<View>("search/first")?.requestFocus() == true
        }
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT && focused.startsWith("search/")) {
            return root.findViewWithTag<View>(keyboardKey)?.requestFocus() == true
        }
        if (event.keyCode != KeyEvent.KEYCODE_DPAD_RIGHT && event.keyCode != KeyEvent.KEYCODE_BACK) return false
        val key = posterKey ?: return false
        if (!focused.startsWith("menu/")) return false
        return root.findViewWithTag<View>(key)?.requestFocus() == true
    }
}
