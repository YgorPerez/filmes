package cloud.temestudo.finder

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.facebook.react.bridge.Promise
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

class PhoneDownloads(
    context: Context,
    private val device: FinderStore,
    private val emit: (JSONObject) -> Unit,
    private val connect: (Boolean) -> OkHttpClient? = { cellular ->
        val manager = context.getSystemService(ConnectivityManager::class.java)
        manager.activeNetwork?.let { it.downloadClient(manager.getNetworkCapabilities(it), cellular) }
    },
    executor: Executor? = null
) {
    private val store = DownloadStore(context)
    private val ownedWorker = if (executor == null) Executors.newSingleThreadExecutor() else null
    private val worker = executor ?: requireNotNull(ownedWorker)
    private val lock = DownloadStore.lock
    private var active: OkHttpClient? = null
    private var generation = 0
    private var progress: JSONObject? = null

    fun list(body: String?): String = synchronized(lock) {
        val pending = store.jobs()
        if (body == null) {
            val profiles = store.profiles() + pending.associate { it.getString("person") to it.getString("name") }
            JSONArray(profiles.map { (person, name) -> JSONObject().put("person", person).put("name", name) }).toString()
        } else {
            val person = JSONObject(body).getString("person")
            val ready = store.library(person).map { it.json() }
            val rows = pending.filter { it.getString("person") == person }.map { job ->
                progress?.takeIf { same(it, job) } ?: job
            }
            JSONArray((ready + rows).distinctBy { it.getString("id") }
                .sortedWith(compareBy({ it.optString("show") }, { it.optInt("season") }, { it.optInt("number") }))).toString()
        }
    }

    private fun same(a: JSONObject, b: JSONObject) =
        a.getString("id") == b.getString("id") && a.getString("person") == b.getString("person")

    fun enqueue(data: JSONObject, token: String) = synchronized(lock) {
        check(device.deviceToken() == token)
        val jobs = store.jobs()
        val person = data.getString("person")
        val ids = store.library(person).mapTo(mutableSetOf()) { it.id }
        val existing = jobs.filter { it.getString("person") == person }.associateBy { it.getString("id") }
        val episodes = data.getJSONArray("episodes")
        for (i in 0 until episodes.length()) {
            val item = episodes.getJSONObject(i)
            val id = item.getString("id")
            if (!ids.add(id)) continue
            val previous = existing[id]
            if (previous != null) {
                if (previous.optString("progress") == "queued") continue
                jobs.remove(previous)
            }
            val film = Download(person, data.getString("name"), id, item.getString("title"),
                data.getInt("quality"), data.getString("show"), item.getInt("season"), item.getInt("number"))
            jobs.add(film.json().put("household", data.getString("household"))
                .put("cellular", data.optBoolean("cellular")).put("progress", "queued"))
        }
        store.saveJobs(jobs)
        schedule(token)
    }

    fun retry(person: String, id: String, token: String) = synchronized(lock) {
        check(device.deviceToken() == token)
        val jobs = store.jobs()
        val job = jobs.firstOrNull { it.getString("person") == person && it.getString("id") == id }
            ?: return@synchronized
        job.put("progress", "queued")
        store.saveJobs(jobs)
        schedule(token)
    }

    fun resume() = synchronized(lock) {
        if (store.jobs().isNotEmpty()) device.deviceToken()?.let { schedule(it) }
    }

    private fun schedule(token: String) {
        val version = generation
        worker.execute {
            while (true) {
                val job = synchronized(lock) {
                    if (generation != version) return@execute
                    store.jobs().firstOrNull { it.optString("progress") == "queued" } ?: return@execute
                }
                val film = Download(job)
                val failure = try {
                    // Publication may have succeeded just before the process stopped.
                    if (store.file(film.person, film.id) != null) null
                    else {
                        val client = connect(job.getBoolean("cellular"))
                        if (client == null) "wifi" else {
                            synchronized(lock) {
                                if (generation != version) return@execute
                                active = client
                            }
                            save(client, token, job, film)
                            null
                        }
                    }
                } catch (_: Exception) { "failed" }
                synchronized(lock) {
                    if (generation != version) return@execute
                    active = null
                    progress = null
                    val jobs = store.jobs()
                    val entry = jobs.firstOrNull { same(it, job) } ?: return@execute
                    if (failure == null) jobs.remove(entry) else entry.put("progress", failure)
                    store.saveJobs(jobs)
                    emit(film.json().put("progress", failure))
                }
            }
        }
    }

    fun cancel() = synchronized(lock) {
        generation++
        active?.dispatcher?.cancelAll()
        active = null
        progress = null
    }

    fun close() {
        cancel()
        ownedWorker?.shutdownNow()
    }

    fun start(data: JSONObject, token: String, promise: Promise): Unit = synchronized(lock) {
        if (active != null || store.jobs().any { it.optString("progress") == "queued" })
            return promise.reject("busy", "Download in progress")
        val client = connect(data.optBoolean("cellular")) ?: return promise.reject("wifi", "Wi-Fi required")
        active = client
        worker.execute {
            try {
                save(client, token, data, Download(data))
                promise.resolve("{}")
            } catch (_: Exception) {
                promise.reject("failed", "Download failed")
            } finally {
                synchronized(lock) { if (active === client) active = null }
            }
        }
    }

    private fun save(client: OkHttpClient, token: String, data: JSONObject, film: Download) {
        device.beginDownload(token, film).use { pending ->
            transfer(client, token, data, film, pending)
            synchronized(lock) {
                check(active === client)
                pending.publish()
            }
        }
    }

    private fun transfer(client: OkHttpClient, token: String, data: JSONObject,
                         film: Download, pending: DownloadStore.Pending) {
        val body = JSONObject().put("film", film.show ?: film.id).put("household", data.getString("household"))
            .put("attendees", JSONArray().put(film.person))
        if (film.show != null) body.put("season", film.season).put("episode", film.number)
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
            pending.copy(media.byteStream(), length) { size ->
                val value = size * 100 / length
                if (value != last) {
                    last = value
                    val event = film.json().put("progress", "$value%")
                    synchronized(lock) {
                        check(active === client)
                        if (film.show != null) progress = event
                        emit(event)
                    }
                }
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
