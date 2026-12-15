package cloud.temestudo.finder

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
    private val worker = Executors.newSingleThreadExecutor()
    private val client = OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false).build()
    private var pending: String? = null
    override fun getName() = "FinderDevice"
    override fun invalidate() { worker.shutdownNow() }

    private fun request(action: String, token: String?, body: String? = null): Pair<Int, String> {
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action")
        token?.let { builder.header("Authorization", "Bearer $it") }
        if (action != "perfis") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
        return client.newCall(builder.build()).execute().use { it.code to it.body?.string().orEmpty() }
    }

    @ReactMethod fun call(action: String, body: String?, promise: Promise) {
        worker.execute {
            try {
                val token = store.deviceToken()
                if (action == "perfis" && token == null) {
                    promise.reject("pair", "Pair this device")
                    return@execute
                }
                val (status, data) = when (action) {
                    "codigo" -> request(action, null)
                    "token" -> request(action, requireNotNull(pending))
                    "perfis", "prateleiras" -> request(action, requireNotNull(token), body)
                    else -> error("Unsupported device request")
                }
                if (status !in 200..299) {
                    promise.reject(if (status == 401 || status == 410) "pair" else "offline", "Device request failed")
                    return@execute
                }
                val result = JSONObject(data)
                when (action) {
                    "codigo" -> pending = result.remove("pollToken") as String
                    "token" -> if (status == 200) {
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
