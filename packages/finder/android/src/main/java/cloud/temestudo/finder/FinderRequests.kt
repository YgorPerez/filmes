package cloud.temestudo.finder

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal class FinderRequests(private val client: OkHttpClient, private val store: FinderStore) {
    private fun post(action: String, token: String, body: JSONObject): okhttp3.Response {
        val request = Request.Builder().url("$ORIGIN/api/tv/$action")
            .header("Authorization", "Bearer $token")
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        return client.newCall(request).execute()
    }

    fun resolve(token: String, body: JSONObject) = post("resolver", token, body).use {
        store.revokeIfRejected(token, it.code)
        check(it.isSuccessful)
        JSONObject(it.body!!.string()).getString("url")
    }

    fun drain(token: String) {
        store.drain(token) { entry -> post("assistida", token, entry).use { it.code } }
    }

    fun transfer(token: String, household: String, film: Download, pending: DownloadStore.Pending,
                 progress: (Long) -> Unit) {
        val body = JSONObject().put("film", film.id).put("household", household)
            .put("attendees", org.json.JSONArray().put(film.person))
        if (film.quality != 0) body.put("quality", film.quality)
        val url = resolve(token, body)
        val request = Request.Builder().url(url).build()
        client.newCall(request).execute().use {
            check(it.code == 200)
            val media = requireNotNull(it.body)
            val length = media.contentLength()
            pending.copy(media.byteStream(), length) { size -> progress(size * 100 / length) }
        }
    }
}
