package cloud.temestudo.finder

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.Executors
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

// Only these operations cross the bridge. Neither bearer is returned to JS.
class DeviceModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val store = FinderStore(context)
    private val downloads = PhoneDownloads(context, store)
    private val worker = Executors.newSingleThreadExecutor()
    private val client = OkHttpClient.Builder().followRedirects(false).build()
    private var pending: String? = null
    override fun getName() = "FinderDevice"
    private val remote = LiveSocket { frame ->
        reactApplicationContext.emitDeviceEvent("FinderControl", frame.toString())
    }
    private var viewing = false
    private val playback = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != 1857) return
            viewing = false
            if (resultCode == Activity.RESULT_OK)
                data?.getStringExtra("playback")?.let {
                    reactApplicationContext.emitDeviceEvent("FinderPlayback", it)
                }
        }
    }
    init { context.addActivityEventListener(playback) }

    override fun invalidate() {
        reactApplicationContext.removeActivityEventListener(playback)
        reactApplicationContext.runOnUiQueueThread { remote.close() }
        downloads.close()
        worker.shutdownNow()
    }

    @ReactMethod fun updates(manual: Boolean) {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            if (manual) chooseChannel(activity) { checkUpdates(activity, it, true) }
            else checkUpdates(activity, updateChannel(activity), false)
        }
    }

    @ReactMethod fun view(body: String) {
        val activity = reactApplicationContext.currentActivity ?: return
        val intent = Intent(activity, ViewingActivity::class.java).putExtra("viewing", body)
        if (activity.isTelevision()) activity.startActivity(intent)
        else if (!viewing) {
            viewing = true
            activity.startActivityForResult(intent, 1857)
        }
    }

    @ReactMethod fun control(action: String, body: String) {
        if (reactApplicationContext.isTelevision()) return
        reactApplicationContext.runOnUiQueueThread {
            when (action) {
                "open" -> store.deviceToken()?.let { remote.connect(it, body) }
                "send" -> remote.send(body)
                "close" -> remote.close()
            }
        }
    }

    override fun getConstants() = mutableMapOf<String, Any>("television" to reactApplicationContext.isTelevision())

    private fun request(action: String, token: String?, body: String? = null): Pair<Int, String> {
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action")
        if (action == "codigo")
            builder.header("X-Finder-Device", if (reactApplicationContext.isTelevision()) "android-tv" else "android-phone")
        token?.let { builder.header("Authorization", "Bearer $it") }
        if (action != "perfis") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
        return client.newCall(builder.build()).execute().use { it.code to it.body?.string().orEmpty() }
    }

    @ReactMethod fun call(action: String, body: String?, promise: Promise) {
        worker.execute {
            try {
                if (action == "sair") {
                    reactApplicationContext.runOnUiQueueThread { remote.close() }
                    downloads.cancel()
                    store.signOut()
                    promise.resolve("{}")
                    return@execute
                }
                if (action == "downloads" && !reactApplicationContext.isTelevision()) {
                    promise.resolve(downloads.list(body))
                    return@execute
                }
                val token = store.deviceToken()
                if (action == "download" && !reactApplicationContext.isTelevision()) {
                    downloads.start(JSONObject(requireNotNull(body)), requireNotNull(token), promise)
                    return@execute
                }
                if (action == "perfis" && token == null) {
                    promise.reject("pair", "Pair this device")
                    return@execute
                }
                val (status, data) = when (action) {
                    "codigo" -> request(action, null)
                    "token" -> request(action, requireNotNull(pending))
                    "perfis", "prateleiras", "buscar" -> request(action, requireNotNull(token), body)
                    else -> error("Unsupported device request")
                }
                if (status !in 200..299) {
                    val rejected = status == 401 || status == 410
                    if (rejected && action == "perfis" && token != null) {
                        downloads.cancel()
                        store.revoke(token)
                    }
                    promise.reject(if (rejected) "pair" else "offline", "Device request failed")
                    return@execute
                }
                val result = JSONObject(data)
                when (action) {
                    "codigo" -> {
                        val screen = pairingScreen(result, reactApplicationContext.isTelevision())
                        pending = result.getString("pollToken")
                        promise.resolve(screen.toString())
                        return@execute
                    }
                    "token" -> if (status == 200) {
                        downloads.cancel()
                        store.pair(result.getString("deviceToken"))
                        pending = null
                        promise.resolve("{}")
                        return@execute
                    }
                }
                promise.resolve(result.toString())
                if (action == "perfis") {
                    runCatching { store.drain { request("assistida", token, it.toString()).first } }
                }
            } catch (_: Exception) {
                promise.reject("offline", "Unable to read device data")
            }
        }
    }
}
