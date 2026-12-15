package cloud.temestudo.finder

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.Executors
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

class PhoneDownloads(private val context: ReactApplicationContext) {
    private val store = DownloadStore(context)
    private val worker = Executors.newSingleThreadExecutor()
    private var active: OkHttpClient? = null

    fun list(body: String?): String {
        val result = JSONArray()
        if (body == null) store.profiles().forEach { (person, name) ->
            result.put(JSONObject().put("person", person).put("name", name))
        } else store.library(JSONObject(body).getString("person")).forEach { result.put(it.json()) }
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
        if (!data.optBoolean("cellular") && caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) != true)
            return promise.reject("wifi", "Wi-Fi required")
        // Bind both requests to this network so a Wi-Fi loss cannot switch to cellular.
        val client = OkHttpClient.Builder().followRedirects(false).socketFactory(network.socketFactory)
            .dns(object : okhttp3.Dns {
                override fun lookup(hostname: String) = network.getAllByName(hostname).toList()
            }).build()
        active = client
        worker.execute {
            try {
                transfer(client, token, data)
                promise.resolve("{}")
            } catch (_: Exception) {
                promise.reject("failed", "Download failed")
            } finally {
                synchronized(this) { if (active === client) active = null }
            }
        }
    }

    private fun transfer(client: OkHttpClient, token: String, data: JSONObject) {
        val film = Download(data)
        val body = JSONObject().put("film", film.id).put("household", data.getString("household"))
            .put("attendees", JSONArray().put(film.person))
        if (film.quality != 0) body.put("quality", film.quality)
        val resolve = Request.Builder().url("$ORIGIN/api/tv/resolver")
            .header("Authorization", "Bearer $token")
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        val url = client.newCall(resolve).execute().use {
            check(it.isSuccessful)
            JSONObject(it.body!!.string()).getString("url")
        }
        val request = Request.Builder().url(url).build()
        client.newCall(request).execute().use {
            check(it.code == 200)
            val media = requireNotNull(it.body)
            val length = media.contentLength()
            var last = -1L
            store.save(film, media.byteStream(), length) { size ->
                synchronized(this) { check(active === client) }
                val value = if (length > 0) size * 100 / length else size / 1048576
                if (value != last) {
                    last = value
                    val progress = "$value" + if (length > 0) "%" else " MB"
                    context.emitDeviceEvent("FinderDownload", film.json().put("progress", progress).toString())
                }
            }
        }
    }
}
