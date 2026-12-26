package cloud.temestudo.finder

import android.app.Application
import android.content.Context
import com.facebook.drawee.backends.pipeline.Fresco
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

/**
 * What runs with the app and its activity. Expo registers a package by the name of its file, and in `FinderHost.kt`
 * nothing here ever ran (#2709): it stays in a file of its own name.
 */
class FinderPackage : Package {
    override fun createApplicationLifecycleListeners(context: Context) = listOf(object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
            AppCrashes.watch(application)
            DownloadStore(application).discardInterrupted()
            application.registerActivityLifecycleCallbacks(OnScreen(
                closed = { FinderHost.reactContext(application)?.emitDeviceEvent("FinderClosed", null) },
            ) { shown ->
                TorrentEngine.onScreen(shown)
                LiveHost.of(application)?.onScreen(shown)
            })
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
        listOf(FinderActivity(), HouseholdLinkActivity(), SecretScreen)
}
