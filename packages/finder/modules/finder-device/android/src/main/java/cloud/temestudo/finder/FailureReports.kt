package cloud.temestudo.finder

import android.content.Context
import cloud.temestudo.finder.device.BuildConfig
import android.os.Build
import android.provider.Settings
import android.util.Base64
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/** The device's own setting that says a test drives it (#5290): the keeper of a kept device sets it to 1 for the
 * session. A mark of the device outlives what a test does to the app, and any app may read one that Android does not know. */
private const val UNDER_TEST = "finder_device_test"

/**
 * The app's Relatórios de falha on their way out (#2930), the web's packages/finder/web-failure-report.ts: the player's
 * and, through [DeviceModule], the screens'. The server keeps only the fields it knows
 * (packages/engine/src/failures/fields.ts). No answer of it signs this device out, whatever its status: it never goes
 * through [FinderStore.revokeIfRejected]. Every call blocks.
 */
internal class FailureReports(client: OkHttpClient, private val waiting: WaitingFailures) {
    private val http = client.newBuilder().callTimeout(10, TimeUnit.SECONDS).build()
    /** A picture takes longer to leave. */
    private val pictures = client.newBuilder().callTimeout(60, TimeUnit.SECONDS).build()
    private val links = client.newBuilder().callTimeout(4, TimeUnit.SECONDS).build()

    /** `LATER`: it did not reach the server, or the server was not up to it. */
    enum class Answer { SENT, REFUSED, LATER }

    /** The Casa's token or a Conta's; with none, a visitor's, who has only the app's own Origin. */
    private fun request(url: okhttp3.HttpUrl, bearer: String?) = Request.Builder().url(url).header("Origin", ORIGIN)
        .apply { if (bearer != null) header("Authorization", "Bearer $bearer") }

    /** Whether a report about [watchers] may leave on its own: their strip was seen and their switch is on. Throws
     * when nobody said: offline, a server in maintenance, or a network that answers in its place. */
    @Throws(IOException::class)
    fun leave(bearer: String?, watchers: List<String>) = says("automatic", bearer, watchers).also { waiting.leave(watchers, it) }

    /** Whether "Relatar problema" (#2931) takes a text and an image from [watchers]; throws as [leave] does. */
    @Throws(IOException::class)
    fun words(bearer: String?, watchers: List<String>) = says("words", bearer, watchers)

    private fun says(what: String, bearer: String?, watchers: List<String>): Boolean {
        val url = "$ORIGIN/api/falhas".toHttpUrl().newBuilder()
            .apply { watchers.forEach { addQueryParameter("quem", it) } }.build()
        return http.newCall(request(url, bearer).build()).execute().use {
            if (it.code == 429 || it.code >= 500) throw IOException("Failure reports unavailable")
            it.isSuccessful && (runCatching { JSONObject(it.body!!.string()).getBoolean(what) }.getOrNull()
                ?: throw IOException("Not the server's answer"))
        }
    }

    /** Sends [failure] on its own, if one about [viewers] may leave; it waits when it does not get there (#2935). */
    fun tell(context: Context, viewers: Viewers, failure: JSONObject): Answer {
        if (AppCrashes.own) return Answer.REFUSED
        val report = reportOf(context, failure)
        val answer = try {
            // Her login could not be renewed now. Without it this would pass for a visitor's, past her switch.
            if (viewers.bearer == null && viewers.login != WaitingFailures.Login.GUEST) throw IOException("No login now")
            if (leave(viewers.bearer, viewers.people)) post(viewers.bearer, viewers.people, report) else Answer.REFUSED
        } catch (_: IOException) {
            Answer.LATER
        }
        if (answer == Answer.LATER) waiting.keep(viewers.login, viewers.people, report)
        return answer
    }

    /** Sends a whole [report], as [reportOf] made it. Ask [leave] first. */
    fun post(bearer: String?, watchers: List<String>, report: JSONObject): Answer = try {
        val status = status(http, "", bearer, watchers, JSONObject().put("report", report))
        if (status in 200..299) Answer.SENT else if (status == 429 || status >= 500) Answer.LATER else Answer.REFUSED
    } catch (_: IOException) {
        Answer.LATER
    }

    /** Sends one by "Relatar problema" (#2931), whatever her switch says; the answer's status. [image] is a JPEG. It
     * never waits here: she sees that it did not arrive, and tries again. */
    @Throws(IOException::class)
    fun ask(bearer: String?, watchers: List<String>, report: JSONObject, text: String?, image: ByteArray?) =
        status(pictures, "?botao=1", bearer, watchers, JSONObject().put("report", report).put("text", text)
            .put("image", image?.let { Base64.encodeToString(it, Base64.NO_WRAP) }))

    private fun status(client: OkHttpClient, query: String, bearer: String?, watchers: List<String>, body: JSONObject): Int {
        val data = body.put("watchers", JSONArray(watchers)).toString().toRequestBody("application/json".toMediaType())
        return client.newCall(request("$ORIGIN/api/falhas$query".toHttpUrl(), bearer).post(data).build()).execute().use { it.code }
    }

    /** Reads the first byte of a failed file's link (the web's `readLink`). A dead one may answer a web page, which is no
     * file (#4866). Nothing of the address is in the answer. */
    fun readLink(url: String): JSONObject = try {
        links.newCall(Request.Builder().url(url).header("Range", "bytes=0-0").build()).execute().use {
            val type = it.body?.contentType()?.let { type -> "${type.type}/${type.subtype}".lowercase() }
            JSONObject().put("readable", type != "text/html").put("status", it.code).put("ranges", it.code == 206).put("type", type)
        }
    } catch (_: Exception) {
        JSONObject().put("readable", false)
    }

    /** [failure] with what this device is and runs now; one of before (a crash) says its own version. */
    fun reportOf(context: Context, failure: JSONObject): JSONObject =
        JSONObject(failure.toString()).put("client", if (context.isTelevision()) "tv" else "phone")
            .put("version", failure.optString("version").ifEmpty { BuildConfig.VERSION_CODE.toString() }).put("device", device(context))

    private fun device(context: Context): JSONObject {
        val here = context.playbackContext()
        return JSONObject().put("kind", here.getString("device")).put("network", here.getString("network"))
            .put("model", deviceModel(Build.MANUFACTURER.orEmpty(), Build.MODEL.orEmpty()))
            .put("system", "android").put("systemVersion", Build.VERSION.RELEASE)
            .put("test", true.takeIf { Settings.Global.getInt(context.contentResolver, UNDER_TEST, 0) == 1 })
    }
}

/** Who was there, and the token of the [login] that says so. */
internal data class Viewers(val bearer: String?, val people: List<String>, val login: WaitingFailures.Login = WaitingFailures.Login.HOUSEHOLD)

/** `Google Chromecast HD`; the maker once when the model already begins with it. */
internal fun deviceModel(maker: String, model: String) =
    (if (model.startsWith(maker, ignoreCase = true)) model else "$maker $model").trim()

/** The file of [data], a resolver answer, as a report tells it (the web's `failedFile`); null when it names none. */
internal fun failedFile(data: JSONObject?): JSONObject? {
    val id = data?.optString("fileId")?.takeIf { it.isNotBlank() } ?: return null
    val details = data.optJSONArray("sourceDetails")
    val raw = (0 until (details?.length() ?: 0)).mapNotNull { details!!.optJSONObject(it) }.find { it.optString("fileId") == id }
    val detail = SourceDetail.list(JSONArray(listOfNotNull(raw))).firstOrNull()
    val torrent = data.optJSONObject("torrent")
    return JSONObject().put("id", id).put("name", detail?.release).put("size", detail?.size)
        .put("container", detail?.release?.let { Regex("[.](\\w{2,4})$").find(it) }?.groupValues?.get(1)?.lowercase())
        .put("codec", detail?.codec?.lowercase()).put("resolution", detail?.resolution)
        .put("audio", data.optJSONArray("audio") ?: detail?.audio?.takeIf { it.isNotEmpty() }?.let(::JSONArray))
        .put("subtitles", data.optJSONArray("subtitles")?.let { list ->
            JSONArray((0 until list.length()).mapNotNull { list.optJSONObject(it)?.optString("language") })
        })
        .put("provider", detail?.addons?.firstOrNull())
        .put("route", if (torrent != null) "torrent" else if (data.optString("linkId").isNotBlank()) "debrid" else null)
        .put("infoHash", torrent?.optString("infoHash")?.lowercase()).put("fileIndex", torrent?.opt("fileIdx"))
}
