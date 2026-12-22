package cloud.temestudo.finder

import android.app.Application
import android.content.res.Configuration
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.view.KeyEvent
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.ReactContext
import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.defaults.DefaultReactNativeHost
import com.facebook.react.shell.MainReactPackage
import com.facebook.react.soloader.OpenSourceMergedSoMapping
import com.facebook.soloader.SoLoader

class MainActivity : ReactActivity() {
    override fun getMainComponentName() = "Finder"
    private var rail: RailFocus? = null
    private var updating = false

    fun applyUpdate() {
        if (updating) return
        updating = true
        recreate()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (updating) (application as FinderApplication).reactNativeHost.clear()
    }

    override fun onCreate(state: android.os.Bundle?) {
        if ((state != null || intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) &&
            intent.data?.host in setOf("participar", "como-foi")) intent.data = null
        super.onCreate(state)
        val root = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, window ->
            val safe = window.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            window
        }
        // Runs after React Native's own layout listener, which may have put back stale metrics.
        root.viewTreeObserver.addOnGlobalLayoutListener { root.post { followWindow() } }
        if (!isTelevision()) return
        // Android TV may move focus before React subscribes to the first row.
        val density = resources.displayMetrics.density
        val outline = GradientDrawable().apply {
            cornerRadius = 10 * density
            setStroke((3 * density).toInt(), token(R.color.finder_fg))
        }
        // React can give a view focus before its first layout or before it becomes clickable.
        var outlined: View? = null
        root.viewTreeObserver.addOnPreDrawListener {
            val focused = currentFocus?.takeIf { it.isFocused && it.isClickable && it.width > 0 }
            if (focused !== outlined) {
                outlined?.let { if (it.foreground === outline) it.foreground = null }
                outlined = focused
            }
            if (focused != null && focused.foreground !== outline) focused.foreground = outline
            true
        }
        rail = RailFocus(root)
    }

    override fun onConfigurationChanged(config: Configuration) {
        super.onConfigurationChanged(config)
        followWindow()
    }

    // A new layout pass makes React Native send the corrected size to the screens.
    private fun followWindow() {
        if (refreshWindowMetrics(this)) findViewById<View>(android.R.id.content).requestLayout()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean =
        rail?.dispatchKeyEvent(event) == true || super.dispatchKeyEvent(event)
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

class FinderApplication : Application(), ReactApplication {
    internal var updates: BundleUpdates? = null
        private set
    override val reactNativeHost = object : DefaultReactNativeHost(this) {
        override fun getJSBundleFile(): String? {
            val app = this@FinderApplication
            updates = app.bundleUpdates()
            return runCatching { updates?.launch(!FinderStore(app).pendingSync())?.path }.getOrNull()
        }

        override fun getUseDeveloperSupport() = false
        override fun getPackages() = listOf(MainReactPackage(VideoCache.images(this@FinderApplication)), object : ReactPackage {
            override fun createNativeModules(reactContext: ReactApplicationContext) = listOf(DeviceModule(reactContext))
            override fun createViewManagers(reactContext: ReactApplicationContext) = emptyList<Nothing>()
        })
    }

    override fun onCreate() {
        super.onCreate()
        DownloadStore(this).discardInterrupted()
        SoLoader.init(this, OpenSourceMergedSoMapping)
        registerActivityLifecycleCallbacks(OnScreen { TorrentEngine.leave() })
    }
}

/** Tells once no activity of the app is on screen any more. */
internal class OnScreen(private val left: () -> Unit) : Application.ActivityLifecycleCallbacks {
    private var shown = 0
    override fun onActivityStarted(activity: android.app.Activity) { shown++ }
    override fun onActivityStopped(activity: android.app.Activity) {
        // One recreated in place comes right back.
        if (--shown == 0 && !activity.isChangingConfigurations) left()
    }
    override fun onActivityCreated(activity: android.app.Activity, state: android.os.Bundle?) {}
    override fun onActivityResumed(activity: android.app.Activity) {}
    override fun onActivityPaused(activity: android.app.Activity) {}
    override fun onActivitySaveInstanceState(activity: android.app.Activity, state: android.os.Bundle) {}
    override fun onActivityDestroyed(activity: android.app.Activity) {}
}
