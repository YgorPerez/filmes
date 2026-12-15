package cloud.temestudo.finder

import android.app.Application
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
