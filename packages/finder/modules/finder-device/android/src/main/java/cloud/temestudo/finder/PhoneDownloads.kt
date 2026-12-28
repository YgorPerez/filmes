package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.io.IOException
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

private class UnsupportedVideo : IOException()

internal fun locallyPlayable(file: java.io.File): Boolean = runCatching {
    val extractor = android.media.MediaExtractor()
    try {
        extractor.setDataSource(file.absolutePath)
        val codecs = android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS)
        val tracks = (0 until extractor.trackCount).map { extractor.getTrackFormat(it) }
        fun supported(kind: String, optional: Boolean = false): Boolean {
            val matching = tracks.filter { it.getString(android.media.MediaFormat.KEY_MIME)?.startsWith(kind) == true }
            return (optional && matching.isEmpty()) || matching.any { codecs.findDecoderForFormat(it) != null }
        }
        extractor.drmInitData == null && supported("video/") && supported("audio/", optional = true)
    } finally {
        extractor.release()
    }
}.getOrDefault(false)

class PhoneDownloads(
    context: Context,
    private val device: FinderStore,
    private val playable: (java.io.File) -> Boolean,
    private val emit: (JSONObject) -> Unit,
    private val connect: (Boolean) -> OkHttpClient? = { cellular ->
        val manager = context.getSystemService(ConnectivityManager::class.java)
        manager.activeNetwork?.let { it.downloadClient(manager.getNetworkCapabilities(it), cellular) }
    },
    executor: Executor? = null,
    /** A Download that failed, for its Relatório de falha (#2935): the Casa's token, whose it is, and what failed. */
    private val failed: (String, String, JSONObject) -> Unit = { _, _, _ -> }
) {
    /** What the report says; nothing for a refusal the server means. */
    private fun tell(token: String, film: Download, code: String, error: Exception?, file: JSONObject?) {
        val status = (error as? PlaybackFailure)?.status?.takeIf { it > 0 }
        if (code != FILE_REFUSED && status in setOf(401, 403, 410)) return
        val failure = (error?.let(AppCrashes::failureOf) ?: JSONObject()).put("operation", "download").put("code", code).put("status", status)
            .put("film", film.show ?: film.id).put("file", file)
        if (film.show != null) failure.put("episodeId", film.id).put("season", film.season).put("episode", film.number)
        failed(token, film.person, failure)
    }

    private val listeners = java.util.concurrent.CopyOnWriteArraySet<(JSONObject) -> Unit>()

    private fun notifyDownload(event: JSONObject) {
        emit(event)
        listeners.forEach { it(event) }
    }

    internal fun observe(listener: (JSONObject) -> Unit): AutoCloseable {
        listeners.add(listener)
        return AutoCloseable { listeners.remove(listener) }
    }

    private val store = DownloadStore(context)
    private val rates = context.getSharedPreferences("download-rates", Context.MODE_PRIVATE)
    private val ownedWorker = if (executor == null) Executors.newSingleThreadExecutor() else null
    private val worker = executor ?: requireNotNull(ownedWorker)
    private val lock = DownloadStore.lock
    private var selected: JSONObject? = null
    private var active: OkHttpClient? = null
    private var generation = 0
    private var pausedToken: String? = null
    private var progress: JSONObject? = null

    fun list(body: String?): String = synchronized(lock) {
        val pending = store.jobs()
        if (body == null) {
            val profiles = store.profiles() + pending.associate { it.getString("person") to it.getString("name") }
            JSONArray(profiles.map { (person, name) -> JSONObject().put("person", person).put("name", name).put("locked", device.locked(person)) }).toString()
        } else {
            val person = JSONObject(body).getString("person")
            checkNotNull(library(person, pending)).toString()
        }
    }

    private fun library(person: String, pending: List<JSONObject>): JSONArray? {
        val paused = pausedToken != null && pausedToken == device.deviceToken()
        val ready = device.libraryIfUnlocked(person)?.map {
            // JSONObject drops a null: a file that never played has no place.
            it.json().put("position", store.place(person, it.id))
        } ?: return null
        val rows = pending.filter { it.getString("person") == person }.map { job ->
            val row = if (paused && job.optString("progress") == "queued") Download(job).json().put("progress", "failed")
                else progress?.takeIf { same(it, job) } ?: job
            JSONObject(row.toString()).put("title", device.visibleDownload(Download(job)).title)
        }
        return JSONArray((ready + rows).distinctBy { it.getString("id") }
            .sortedWith(compareBy({ it.optString("show") }, { it.optInt("season") }, { it.optInt("number") })))
    }

    /** Deliver the initial state under the same lock as subsequent transfer events. */
    internal fun current(person: String, update: (JSONArray) -> Unit) = synchronized(lock) {
        library(person, store.jobs())?.let(update)
    }

    private fun refresh(jobs: List<JSONObject>) {
        for (person in jobs.map { it.getString("person") }.distinct()) {
            val films = library(person, jobs) ?: continue
            notifyDownload(JSONObject().put("person", person).put("films", films))
        }
    }

    private fun same(a: JSONObject, b: JSONObject) = Download(a).isSame(Download(b))

    private fun List<JSONObject>.of(person: String, id: String) =
        firstOrNull { it.getString("person") == person && Download(it).goesBy(id) }

    /**
     * Reads in a show's list of Episódios the ids they went by before, and what this phone has under one of those goes
     * by the new one (#4137): else the title's page would not know the file is here, and would download another.
     */
    fun follow(episodes: String) {
        try {
            val rows = JSONObject(episodes).optJSONArray("episodes") ?: return
            val moves = (0 until rows.length()).map(rows::getJSONObject).flatMap { row ->
                row.optJSONArray("former")?.everyString().orEmpty().map { it to row.getString("episode") }
            }.toMap()
            if (moves.isEmpty()) return
            synchronized(lock) {
                val people = store.move(moves)
                progress = progress?.let { store.current(Download(it)).json().put("progress", it.opt("progress")) }
                for (person in people) current(person) { notifyDownload(JSONObject().put("person", person).put("films", it)) }
            }
        } catch (error: Exception) {
            // The list still opens, and the next one tries again.
            android.util.Log.w("FinderDownloads", "The downloads kept their old ids: ${error.javaClass.simpleName}")
        }
    }

    private val settings = context.getSharedPreferences("download-preferences", Context.MODE_PRIVATE)

    fun preferences(): JSONObject? = settings.getString("options", null)?.let { JSONObject(it) }

    fun configure(options: JSONObject) = synchronized(lock) {
        val quality = options.getInt("quality")
        require(quality in BuildConfig.DOWNLOAD_QUALITIES)
        val cellular = options.optBoolean("cellular")
        val restrict = !cellular && preferences()?.getBoolean("cellular") != false
        val saved = JSONObject().put("quality", quality).put("cellular", cellular)
        check(settings.edit().putString("options", saved.toString()).commit())
        // Invalidate even a worker that is still choosing its network.
        if (restrict) cancel()
        resume()
    }

    fun enqueue(data: JSONObject, token: String) = synchronized(lock) {
        check(device.deviceToken() == token)
        val jobs = store.jobs()
        val person = data.getString("person")
        check(device.member(person))
        val ids = device.library(person).flatMapTo(mutableSetOf()) { it.former + it.id }
        val options = preferences() ?: data
        val show = if (data.has("show")) data.getString("show") else null
        val episodes = if (show == null) JSONArray().put(data) else data.getJSONArray("episodes")
        for (i in 0 until episodes.length()) {
            val item = episodes.getJSONObject(i)
            val id = item.getString("id")
            if (!ids.add(id)) continue
            val previous = jobs.of(person, id)
            if (previous != null) {
                if (previous.optString("progress") == "queued") continue
                jobs.remove(previous)
            }
            val film = Download(person, data.getString("name"), id, item.getString("title"),
                options.getInt("quality"), show, item.optInt("season"), item.optInt("number"), item.optString("successorCode"),
                airDate = item.optString("airDate"))
            jobs.add(film.json().put("household", data.getString("household"))
                .put("cellular", options.optBoolean("cellular")).put("progress", "queued"))
        }
        store.saveJobs(jobs)
        schedule(token)
    }

    fun discard(person: String, id: String, saved: Boolean) = synchronized(lock) {
        check(!device.locked(person))
        val jobs = store.jobs()
        // A late cancel must never delete a copy that already finished.
        check((store.file(person, id) != null) == saved)
        val job = jobs.of(person, id)
        if (job != null) {
            jobs.remove(job)
            store.saveJobs(jobs)
            if (selected?.let { same(it, job) } == true) {
                cancel()
                device.deviceToken()?.let { schedule(it) }
            }
        }
        if (saved) store.remove(person, id)
        current(person) { notifyDownload(JSONObject().put("person", person).put("films", it)) }
    }

    fun retry(person: String, id: String, token: String) = synchronized(lock) {
        check(device.deviceToken() == token)
        check(device.member(person) && !device.locked(person))
        val jobs = store.jobs()
        val job = jobs.of(person, id)
            ?: return@synchronized
        job.put("progress", "queued")
        store.saveJobs(jobs)
        schedule(token)
    }

    fun resume() = synchronized(lock) {
        val token = device.deviceToken() ?: return@synchronized
        val jobs = store.jobs()
        val waiting = jobs.filter { it.optString("progress") in listOf("wifi", "offline") }
        if (waiting.isNotEmpty()) {
            waiting.forEach { it.put("progress", "queued") }
            store.saveJobs(jobs)
            refresh(jobs)
        }
        if (jobs.any { it.optString("progress") == "queued" }) schedule(token)
    }

    private fun schedule(token: String) {
        if (pausedToken == token) {
            pausedToken = null
            refresh(store.jobs())
        }
        val version = generation
        worker.execute {
            while (true) {
                val job = synchronized(lock) {
                    if (generation != version || device.deviceToken() != token) return@execute
                    store.jobs().firstOrNull { it.optString("progress") == "queued" }
                        ?.also { selected = it } ?: return@execute
                }
                val film = Download(job)
                var broke: Pair<String, Exception>? = null
                var file: JSONObject? = null
                val failure = try {
                    // Publication may have succeeded just before the process stopped.
                    if (store.file(film.person, film.id) != null) null
                    else {
                        val cellular = preferences()?.getBoolean("cellular") ?: job.getBoolean("cellular")
                        val client = connect(cellular)
                        if (client == null) {
                            if (cellular) "offline" else "wifi"
                        } else {
                            synchronized(lock) {
                                if (generation != version || device.deviceToken() != token) return@execute
                                active = client
                            }
                            save(client, token, job.put("cellular", cellular), film) { file = it }
                            null
                        }
                    }
                } catch (error: UnsupportedVideo) {
                    broke = "unsupported_video" to error
                    "unsupported"
                } catch (error: DownloadCapacity) {
                    "space:" + error.message
                } catch (error: Exception) {
                    broke = when (error) {
                        is PlaybackFailure -> error.reason
                        is IOException -> "network_error"
                        else -> "download_failed"
                    } to error
                    "failed"
                }
                synchronized(lock) {
                    if (generation != version) return@execute
                    selected = null
                    active = null
                    progress = null
                    val current = device.deviceToken()
                    if (current != token) {
                        if (current == null) notifyDownload(JSONObject().put("revoked", true))
                        return@execute
                    }
                    val jobs = store.jobs()
                    val entry = jobs.firstOrNull { same(it, job) } ?: return@synchronized
                    broke?.let { (code, error) -> tell(token, film, code, error, file) }
                    if (failure == null) jobs.remove(entry) else entry.put("progress", failure)
                    val event = device.visibleDownload(Download(entry)).json().put("progress", failure)
                    try {
                        store.saveJobs(jobs)
                    } catch (error: IOException) {
                        tell(token, film, "download_queue", error, null)
                        // Stop duplicate scheduled workers until an explicit retry can persist the queue.
                        generation++
                        pausedToken = token
                        refresh(store.jobs())
                        return@execute
                    }
                    if (!device.locked(film.person)) notifyDownload(event)
                }
            }
        }
    }

    fun cancel() = synchronized(lock) {
        generation++
        pausedToken = null
        selected = null
        active?.dispatcher?.cancelAll()
        active = null
        progress = null
    }

    fun close() {
        cancel()
        ownedWorker?.shutdownNow()
    }

    private fun save(client: OkHttpClient, token: String, data: JSONObject, film: Download, chose: (JSONObject?) -> Unit) {
        device.beginDownload(token, film).use { pending ->
            transfer(client, token, data, film, pending, chose)
            if (!pending.playable(playable)) throw UnsupportedVideo()
            report(client, film, "Etapa 3 de 3 · Salvando · ≈99% · falta ≈1 s")
            synchronized(lock) {
                check(active === client)
                pending.publish()
                report(client, film, "100%")
            }
        }
    }

    private fun report(client: OkHttpClient, film: Download, label: String) = synchronized(lock) {
        check(active === client)
        val event = device.visibleDownload(store.current(film)).json().put("progress", label)
        progress = event
        if (!device.locked(film.person)) notifyDownload(event)
    }

    private fun transfer(client: OkHttpClient, token: String, data: JSONObject,
                         film: Download, pending: DownloadStore.Pending, chose: (JSONObject?) -> Unit) {
        var started = 0L
        var estimated = 0L
        var last = -1L
        var key = ""
        var bytes = 0L
        fun connected(length: Long, source: String) {
            key = source + if (data.optBoolean("cellular")) ".mobile" else ".wifi"
            // Seed with fixture throughput, then retain only aggregate bytes per second.
            bytes = length
            estimated = (length * 1000 / rates.getLong(key, 7_813_449L)).coerceAtLeast(1000)
            started = android.os.SystemClock.elapsedRealtime()
            report(client, film, "Etapa 2 de 3 · Baixando · ≈1% · ${storageSize(length)} · faltam\u00a0≈${estimated / 1000 + 1}\u00a0s")
        }
        FinderRequests(client, device).transfer(token, data.getString("household"), film, pending, ::connected, { chose(failedFile(it)) }) { value ->
            if (value != last && value in 1..99) {
                last = value
                val elapsed = android.os.SystemClock.elapsedRealtime() - started
                val projected = elapsed * 100 / value
                val weight = value.coerceAtMost(10)
                val duration = (estimated * (10 - weight) + projected * weight) / 10
                val seconds = duration * (100 - value) / 100_000 + 1
                val percent = 1 + value * 98 / 100
                report(client, film, "Etapa 2 de 3 · Baixando · ≈$percent% · ${storageSize(bytes)} · faltam\u00a0≈$seconds\u00a0s")
            }
        }
        val elapsed = android.os.SystemClock.elapsedRealtime() - started
        if (elapsed >= 100 && bytes > 0) {
            val measured = (bytes * 1000 / elapsed).coerceAtLeast(1)
            val previous = rates.getLong(key, measured)
            rates.edit().putLong(key, (previous * 7 + measured * 3) / 10).apply()
        }
    }
}

// Bind both requests to this network so a Wi-Fi loss cannot switch to cellular.
internal fun Network.downloadClient(caps: NetworkCapabilities?, cellular: Boolean): OkHttpClient? {
    if (!cellular && caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) != true &&
        caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) != true) return null
    return OkHttpClient.Builder().followRedirects(false).socketFactory(socketFactory)
        .dns(object : okhttp3.Dns {
            override fun lookup(hostname: String) = getAllByName(hostname).toList()
        }).build()
}
