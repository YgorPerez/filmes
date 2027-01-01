package cloud.temestudo.finder

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import com.facebook.react.bridge.Promise as ReactPromise
import expo.modules.kotlin.Promise as ExpoPromise

/**
 * `FinderDevice` on the Expo Modules API (#2754): the same operations, names and constants the screens read from
 * `NativeModules.FinderDevice` before, each handed to [DeviceModule], which keeps its code.
 */
class FinderDeviceModule : Module() {
    private var device: DeviceModule? = null
    private val bridge: DeviceModule
        get() = device ?: DeviceModule(appContext.reactContext as ReactApplicationContext).also {
            device = it
            FinderHost.device = WeakReference(it)
        }

    override fun definition() = ModuleDefinition {
        Name("FinderDevice")
        Constants { bridge.getConstants() }
        // The one that waits: React Native closes the app right after it.
        Function("crashed") { failure: String -> bridge.crashed(failure) }
        if (cloud.temestudo.finder.device.BuildConfig.RING_TIMING) {
            Function("labWatch") {
                val at = android.os.SystemClock.elapsedRealtime()
                android.util.Log.i("FinderLab", "watch $at")
                at.toDouble()
            }
        }
        Function("online") { bridge.online() }
        Function("tick") { bridge.tick() }
        Function("keepAwake") { on: Boolean -> bridge.keepAwake(on) }
        AsyncFunction("clearImport") { bridge.clearImport() }
        AsyncFunction("pickImport") { promise: ExpoPromise -> bridge.pickImport(promise.react()) }
        AsyncFunction("playSupplied") { link: String?, promise: ExpoPromise -> bridge.playSupplied(link, promise.react()) }
        AsyncFunction("editingForm") { active: Boolean -> bridge.editingForm(active) }
        AsyncFunction("updateScreen") { safe: Boolean -> bridge.updateScreen(safe) }
        AsyncFunction("prepare") { body: String? -> bridge.prepare(body) }
        AsyncFunction("view") { body: String -> bridge.view(body) }
        AsyncFunction("control") { action: String, body: String -> bridge.control(action, body) }
        AsyncFunction("wholeTv") { action: String, body: String -> bridge.wholeTv(action, body) }
        AsyncFunction("scanQr") { promise: ExpoPromise -> bridge.scanQr(promise.react()) }
        AsyncFunction("finishPractice") { bridge.finishPractice() }
        AsyncFunction("accountZip") { json: String, paired: Boolean, promise: ExpoPromise ->
            bridge.accountZip(json, paired, promise.react())
        }
        AsyncFunction("saveTransfer") { person: String, format: String, operation: String, promise: ExpoPromise ->
            bridge.saveTransfer(person, format, operation, promise.react())
        }
        AsyncFunction("exportCsv") { person: String, format: String, paired: Boolean, promise: ExpoPromise ->
            bridge.exportCsv(person, format, paired, promise.react())
        }
        AsyncFunction("call") { action: String, body: String?, promise: ExpoPromise ->
            bridge.call(action, body, promise.react())
        }
        AsyncFunction("logo") { url: String, promise: ExpoPromise -> bridge.logo(url, promise.react()) }
        View(TrailerView::class) {
            Events("onSaid")
            Prop("page") { view: TrailerView, page: String -> view.player.show(page) }
            Prop("sound") { view: TrailerView, on: Boolean -> view.player.sound(on) }
            // The TV's screen saver waits for the end of a video, not of a trailer, which has none.
            Prop("awake") { view: TrailerView, on: Boolean -> view.keepScreenOn = on }
            AsyncFunction("tell") { view: TrailerView, order: String -> view.player.tell(order) }
            OnViewDestroys { view: TrailerView -> view.player.close() }
        }
        OnDestroy {
            device?.invalidate()
            if (FinderHost.device?.get() === device) FinderHost.device = null
            device = null
        }
    }
}

/** [DeviceModule] answers through React Native's promise; Expo hands over its own. */
private fun ExpoPromise.react(): ReactPromise {
    val expo = this
    return object : ReactPromise {
        override fun resolve(value: Any?) = expo.resolve(value)
        override fun reject(code: String?, message: String?) = reject(code, message, null, null)
        override fun reject(code: String?, throwable: Throwable?) = reject(code, null, throwable, null)
        override fun reject(code: String?, message: String?, throwable: Throwable?) = reject(code, message, throwable, null)
        override fun reject(throwable: Throwable) = reject(null, null, throwable, null)
        override fun reject(throwable: Throwable, userInfo: WritableMap) = reject(null, null, throwable, userInfo)
        override fun reject(code: String?, userInfo: WritableMap) = reject(code, null, null, userInfo)
        override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) = reject(code, null, throwable, userInfo)
        override fun reject(code: String?, message: String?, userInfo: WritableMap) = reject(code, message, null, userInfo)
        override fun reject(code: String?, message: String?, throwable: Throwable?, userInfo: WritableMap?) =
            expo.reject(code ?: "E_FINDER", message ?: throwable?.message, throwable)
        @Deprecated("Deprecated in React Native") override fun reject(message: String) = reject(null, message, null, null)
    }
}
