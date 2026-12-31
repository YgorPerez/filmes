package cloud.temestudo.finder

import android.util.Log
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** A Chromecast grant (#5576), confined to one viewing. No device login, shared cookie jar or redirects. */
internal class CastGrant private constructor(private val client: OkHttpClient) {
    @Volatile private var cookie: String? = null
    val viewing = JSONObject()

    private fun post(action: String, body: JSONObject): Pair<Int, String> {
        val request = Request.Builder().url("$ORIGIN/api/tv/$action")
            .header("X-Finder-Device", "chromecast").header("Origin", ORIGIN)
            .post(body.toString().toRequestBody("application/json".toMediaType()))
        cookie?.let { request.header("Cookie", it) }
        return client.newCall(request.build()).execute().use {
            if (!it.isSuccessful) Log.w("FinderCast", "HTTP ${it.code}")
            if (it.isSuccessful && action == "receber") {
                val name = if (ORIGIN.startsWith("https:")) "__Host-cast=" else "local-cast="
                cookie = it.header("Set-Cookie")?.substringBefore(';')?.takeIf { value -> value.startsWith(name) }
            }
            it.code to it.body?.string().orEmpty()
        }
    }

    private fun scope(body: JSONObject) = body.put("household", viewing.getString("household"))
        .put("attendees", viewing.getJSONArray("attendees")).put("chooser", viewing.getString("chooser"))

    @Volatile var expired: () -> Unit = {}
    @Volatile private var refused = false

    fun ask(action: String, body: JSONObject): Pair<Int, String> {
        if (refused) return 401 to ""
        if (action !in setOf("resolver", "legendas", "posicao", "assistida", "desfecho")) return 403 to ""
        if (action != "desfecho") {
            val film = viewing.getString("film")
            if (body.has("film") && body.optString("film") != film) return 403 to ""
            scope(body).put("film", film)
        } else if (body.has("finished")) body.put("finished", "chromecast")
        return post(action, body).also {
            if (it.first == 401 || it.first == 403) {
                refused = true
                expired()
            }
        }
    }

    fun leave() {
        refused = true
        runCatching { post("sair", JSONObject()) }.onFailure { Log.w("FinderCast", "Leave: ${it.kind()}") }
        cookie = null
    }

    companion object {
        private val imdb = Regex("tt[0-9]{7,10}")

        /** Rebuild from allowed fields. Even a real code may have arrived beside somebody else's film. */
        fun open(client: OkHttpClient, frame: JSONObject): CastGrant? {
            val code = frame.optString("code")
            val film = frame.optString("film")
            if (!code.matches(Regex("[A-Za-z0-9_-]{43}")) || !film.matches(imdb)) return null
            val grant = CastGrant(client.newBuilder().cookieJar(CookieJar.NO_COOKIES)
                .followRedirects(false).readTimeout(60, TimeUnit.SECONDS).build())
            val viewing = grant.viewing.put("film", film)
            val place = JSONObject().put("film", film)
            if (frame.has("episodeId")) {
                val id = frame.optString("episodeId")
                val season = frame.optInt("season", -1)
                val number = frame.optInt("episode", -1)
                if (!id.matches(imdb) || season !in 0..9999 || number !in 1..99999) return null
                viewing.put("episode", JSONObject().put("episode", id).put("season", season).put("number", number)
                    .put("code", "T${season}E$number").put("title", ""))
                place.put("episodeId", id).put("season", season).put("episode", number)
            }
            if (frame.has("position")) viewing.put("position", frame.optInt("position").coerceAtLeast(0))
            val (status, data) = grant.post("receber", JSONObject().put("code", code))
            if (status != 200 || grant.cookie == null) return null
            var accepted = false
            try {
                val casa = JSONObject(data)
                val profiles = casa.getJSONArray("profiles")
                if (!casa.optBoolean("playback") || profiles.length() != 1) return null
                val profile = profiles.getJSONObject(0)
                val person = profile.getString("person")
                val pending = casa.optJSONObject("playbackTerms")?.optJSONArray("pending")
                if (person.isBlank() || casa.getString("household").isBlank() ||
                    (0 until (pending?.length() ?: 0)).any { pending?.optString(it) == person }) return null
                viewing.put("household", casa.getString("household")).put("chooser", person)
                    .put("attendees", JSONArray().put(person)).put("playbackProfile", profile.getJSONObject("playbackProfile")
                        .put("preferredAudioLanguage", ORIGINAL).put("audioLanguages", JSONArray().put(ORIGINAL))
                        .put("onlyAudioLanguages", true).put("subtitleLanguage", "pt-BR"))
                accepted = grant.post("posicao", grant.scope(place)).first == 200
                return grant.takeIf { accepted }
            } finally {
                if (!accepted) grant.leave()
            }
        }
    }
}
