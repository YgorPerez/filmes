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
    private var poster: View? = null

    override fun onCreate(state: android.os.Bundle?) {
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
        root.viewTreeObserver.addOnGlobalFocusChangeListener { _, current ->
            if (current == null) return@addOnGlobalFocusChangeListener
            val key = current.tag as? String ?: ""
            if (key.startsWith("poster/")) poster = current
            else if (!key.startsWith("menu/")) poster = null
            (current.context as? ReactContext)?.emitDeviceEvent("FinderFocus", key)
        }
    }

    override fun onConfigurationChanged(config: Configuration) {
        super.onConfigurationChanged(config)
        followWindow()
    }

    // A new layout pass makes React Native send the corrected size to the screens.
    private fun followWindow() {
        if (refreshWindowMetrics(this)) findViewById<View>(android.R.id.content).requestLayout()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN &&
            (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT || event.keyCode == KeyEvent.KEYCODE_BACK) &&
            currentFocus?.tag?.toString()?.startsWith("menu/") == true &&
            poster?.isAttachedToWindow == true && poster?.requestFocus() == true) return true
        return super.dispatchKeyEvent(event)
    }
}

class FinderApplication : Application(), ReactApplication {
    override val reactNativeHost = object : DefaultReactNativeHost(this) {
        override fun getUseDeveloperSupport() = false
        override fun getPackages() = listOf(MainReactPackage(), object : ReactPackage {
            override fun createNativeModules(reactContext: ReactApplicationContext) = listOf(DeviceModule(reactContext))
            override fun createViewManagers(reactContext: ReactApplicationContext) = emptyList<Nothing>()
        })
    }

    override fun onCreate() {
        super.onCreate()
        DownloadStore(this).discardInterrupted()
        SoLoader.init(this, OpenSourceMergedSoMapping)
    }
}
