package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.Window
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import cloud.temestudo.finder.device.R
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.SurfaceDelegateFactory
import com.facebook.react.devsupport.DevSupportManagerFactory
import com.facebook.react.devsupport.ReactInstanceDevHelper
import com.facebook.react.devsupport.ReleaseDevSupportManager
import com.facebook.react.devsupport.interfaces.DevBundleDownloadListener
import com.facebook.react.devsupport.interfaces.DevLoadingViewManager
import com.facebook.react.devsupport.interfaces.DevSupportManager
import com.facebook.react.devsupport.interfaces.PausedInDebuggerOverlayManager
import com.facebook.react.devsupport.interfaces.RedBoxHandler
import com.facebook.react.packagerconnection.RequestHandler
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import expo.modules.core.interfaces.ReactNativeHostHandler
import java.io.File
import java.lang.ref.WeakReference

/**
 * What the app's own MainActivity and Application did before Expo generated them (#2754): the artwork cache, the
 * safe area, the TV's focus outline and the rails' D-pad. The JavaScript of an update comes from expo-updates (#2757).
 */
object FinderHost {
    @Volatile internal var device: WeakReference<DeviceModule>? = null

    internal fun reactContext(context: Context): ReactContext? =
        (context.applicationContext as? ReactApplication)?.reactHost?.currentReactContext
}

class FinderPackage : Package {
    override fun createApplicationLifecycleListeners(context: Context) = listOf(object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
            DownloadStore(application).discardInterrupted()
            application.registerActivityLifecycleCallbacks(OnScreen { TorrentEngine.leave() })
            // The artwork cache's size (VideoCache), before React Native starts Fresco with its default.
            if (!Fresco.hasBeenInitialized()) Fresco.initialize(application, VideoCache.images(application).frescoConfig)
            // The JavaScript the updater before expo-updates downloaded, 16 MB at most (#2867).
            File(application.noBackupFilesDir, "bundles").deleteRecursively()
        }
    })

    override fun createReactNativeHostHandlers(context: Context) = listOf(object : ReactNativeHostHandler {
        // The APK, debug included, carries its JavaScript and never asks a Metro server for it, nor shows a red box.
        override fun getUseDeveloperSupport() = false
        override fun getDevSupportManagerFactory(): Any = object : DevSupportManagerFactory {
            @Deprecated("Deprecated in React Native")
            override fun create(
                applicationContext: Context, reactInstanceManagerHelper: ReactInstanceDevHelper,
                packagerPathForJSBundleName: String?, enableOnCreate: Boolean, redBoxHandler: RedBoxHandler?,
                devBundleDownloadListener: DevBundleDownloadListener?, minNumShakes: Int,
                customPackagerCommandHandlers: Map<String, RequestHandler>?, surfaceDelegateFactory: SurfaceDelegateFactory?,
                devLoadingViewManager: DevLoadingViewManager?, pausedInDebuggerOverlayManager: PausedInDebuggerOverlayManager?,
            ): DevSupportManager = ReleaseDevSupportManager()

            override fun create(
                applicationContext: Context, reactInstanceManagerHelper: ReactInstanceDevHelper,
                packagerPathForJSBundleName: String?, enableOnCreate: Boolean, redBoxHandler: RedBoxHandler?,
                devBundleDownloadListener: DevBundleDownloadListener?, minNumShakes: Int,
                customPackagerCommandHandlers: Map<String, RequestHandler>?, surfaceDelegateFactory: SurfaceDelegateFactory?,
                devLoadingViewManager: DevLoadingViewManager?, pausedInDebuggerOverlayManager: PausedInDebuggerOverlayManager?,
                useDevSupport: Boolean,
            ): DevSupportManager = ReleaseDevSupportManager()
        }
    })

    override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
        listOf(FinderActivity())
}

/** Tells once no activity of the app is on screen any more. */
internal class OnScreen(private val left: () -> Unit) : Application.ActivityLifecycleCallbacks {
    private var shown = 0
    override fun onActivityStarted(activity: Activity) { shown++ }
    override fun onActivityStopped(activity: Activity) {
        // One recreated in place comes right back.
        if (--shown == 0 && !activity.isChangingConfigurations) left()
    }
    override fun onActivityCreated(activity: Activity, state: Bundle?) {}
    override fun onActivityResumed(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}
}

private class FinderActivity : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        val intent = activity.intent
        if ((savedInstanceState != null || intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) &&
            intent.data?.host in setOf("participar", "como-foi")) intent.data = null
        val root = activity.findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, window ->
            val safe = window.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            window
        }
        // The window's size after the landscape player (#2096): React Native 0.88 reads it from the activity itself.
        if (!activity.isTelevision()) return
        // Android TV may move focus before React subscribes to the first row.
        val density = activity.resources.displayMetrics.density
        val outline = GradientDrawable().apply {
            cornerRadius = 10 * density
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
            if (focused != null && focused.foreground !== outline) focused.foreground = outline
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
