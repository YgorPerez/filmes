package cloud.temestudo.finder

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal class FinderRequests(private val client: OkHttpClient, private val store: FinderStore) {
    // DeviceModule serializes requests. A pending approval never goes into
    // preferences, the JS bridge, profile unlocks or the live socket.
    private var proof: String? = null

    private fun administer(token: String, body: JSONObject): Pair<Int, String> {
        val action = body.getString("action")
        if (action == "start") proof = null
        body.put("proof", proof)
        if (action == "exit") proof = null
        val (status, data) = send("administrar", token, token, body.toString())
        if (status !in 200..299) return status to ""
        val result = JSONObject(data)
        val next = result.remove("proof")
        if (result.optBoolean("signedOut")) {
            proof = null
            store.revoke(token)
            return status to result.toString()
        }
        if (action != "exit") proof = next as? String
        return status to result.toString()
    }

    fun request(action: String, token: String, body: String? = null): Pair<Int, String> {
        if (action == "administrar") return administer(token, JSONObject(requireNotNull(body)))
        if (action == "perfis") {
            proof = null
            store.lockProfiles()
        }
        val bearer = store.bearer(token)
        val response = send(action, token, bearer, body)
        val (status, data) = response
        if (status !in 200..299) return response
        if (action == "perfis") store.rememberLocks(token, bearer, JSONObject(data))
        if (action != "desbloquear") return response
        store.unlock(token, JSONObject(requireNotNull(body)).getString("person"), JSONObject(data).getString("unlock"))
        runCatching { drain(token) }
        return status to "{}"
    }

    fun refreshDownloads() {
        val token = store.deviceToken() ?: return
        val bearer = store.bearer(token)
        val (status, data) = try {
            send("perfis", token, bearer, null)
        } catch (_: java.io.IOException) {
            return
        }
        if (status in 200..299) store.rememberLocks(token, bearer, JSONObject(data))
        else check(status == 401 || status == 410)
    }

    private fun send(action: String, token: String, bearer: String, body: String?): Pair<Int, String> {
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action").header("Authorization", "Bearer $bearer")
        if (action != "perfis") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
        return client.newCall(builder.build()).execute().use {
            store.revokeIfRejected(token, it.code)
            it.code to if (it.isSuccessful) it.body?.string().orEmpty() else ""
        }
    }

    fun resolve(token: String, body: JSONObject) = post("resolver", token, body)

    fun position(token: String, body: JSONObject) = post("posicao", token, body)

    private fun post(action: String, token: String, body: JSONObject): JSONObject {
        val (status, source) = request(action, token, body.toString())
        check(status in 200..299)
        return JSONObject(source)
    }

    fun save(action: String, token: String, body: JSONObject) =
        request(action, token, body.toString()).first in 200..299

    fun drain(token: String) {
        store.drain(token) { entry -> request("assistida", token, entry.toString()).first }
    }

    fun transfer(token: String, household: String, film: Download, pending: DownloadStore.Pending,
                 progress: (Long) -> Unit) {
        val body = JSONObject().put("film", film.show ?: film.id).put("household", household)
            .put("attendees", org.json.JSONArray().put(film.person))
        if (film.show != null) body.put("season", film.season).put("episode", film.number)
        if (film.quality != 0) body.put("quality", film.quality)
        val url = resolve(token, body).getString("url")
        val request = Request.Builder().url(url).build()
        client.newCall(request).execute().use {
            check(it.code == 200)
            val media = requireNotNull(it.body)
            val length = media.contentLength()
            pending.copy(media.byteStream(), length) { size -> progress(size * 100 / length) }
        }
    }
}
