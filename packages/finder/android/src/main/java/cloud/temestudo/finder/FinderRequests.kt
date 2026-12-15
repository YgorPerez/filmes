package cloud.temestudo.finder

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal class FinderRequests(private val client: OkHttpClient, private val store: FinderStore) {
    fun request(action: String, token: String, body: String? = null): Pair<Int, String> {
        if (action == "perfis") store.lockProfiles()
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action").header("Authorization", "Bearer ${store.bearer(token)}")
        if (action != "perfis") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
        return client.newCall(builder.build()).execute().use {
            store.revokeIfRejected(token, it.code)
            if (!it.isSuccessful) return@use it.code to ""
            val data = it.body?.string().orEmpty()
            if (action != "desbloquear") return@use it.code to data
            store.unlock(token, JSONObject(requireNotNull(body)).getString("person"), JSONObject(data).getString("unlock"))
            it.code to "{}"
        }
    }

    fun resolve(token: String, body: JSONObject): JSONObject {
        val (status, source) = request("resolver", token, body.toString())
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
        val body = JSONObject().put("film", film.id).put("household", household)
            .put("attendees", org.json.JSONArray().put(film.person))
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
