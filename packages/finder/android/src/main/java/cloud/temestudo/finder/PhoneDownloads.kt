package cloud.temestudo.finder

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.Executors
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

class PhoneDownloads(private val context: ReactApplicationContext, private val device: FinderStore) {
    private val store = DownloadStore(context)
    private val worker = Executors.newSingleThreadExecutor()
    private var active: OkHttpClient? = null

    fun list(body: String?): String {
        val result = JSONArray()
        if (body == null) store.profiles().forEach { (person, name) ->
            result.put(JSONObject().put("person", person).put("name", name).put("locked", device.locked(person)))
        } else {
            val person = JSONObject(body).getString("person")
            check(!device.locked(person))
            store.library(person).forEach { result.put(it.json()) }
        }
        return result.toString()
    }

    @Synchronized fun cancel() {
        active?.dispatcher?.cancelAll()
        active = null
    }

    fun close() {
        cancel()
        worker.shutdownNow()
    }

    @Synchronized fun start(data: JSONObject, token: String, promise: Promise) {
        if (active != null) return promise.reject("busy", "Download in progress")
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val network = requireNotNull(manager.activeNetwork)
        val caps = manager.getNetworkCapabilities(network)
        val client = network.downloadClient(caps, data.optBoolean("cellular"))
            ?: return promise.reject("wifi", "Wi-Fi required")
        active = client
        worker.execute {
            try {
                val film = Download(data)
                device.beginDownload(token, film).use { pending ->
                    var last = -1L
                    FinderRequests(client, device).transfer(token, data.getString("household"), film, pending) { value ->
                        synchronized(this) { check(active === client) }
                        if (value != last) {
                            last = value
                            context.emitDeviceEvent("FinderDownload", film.json().put("progress", "$value%").toString())
                        }
                    }
                    synchronized(this) {
                        check(active === client)
                        pending.publish()
                    }
                }
                promise.resolve("{}")
            } catch (_: Exception) {
                promise.reject("failed", "Download failed")
            } finally {
                synchronized(this) { if (active === client) active = null }
            }
        }
    }
}

// Bind both requests to this network so a Wi-Fi loss cannot switch to cellular.
internal fun Network.downloadClient(caps: NetworkCapabilities?, cellular: Boolean): OkHttpClient? {
    if (!cellular && caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) != true) return null
    return OkHttpClient.Builder().followRedirects(false).socketFactory(socketFactory)
        .dns(object : okhttp3.Dns {
            override fun lookup(hostname: String) = getAllByName(hostname).toList()
        }).build()
}
