package cloud.temestudo.finder

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.io.IOException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

private const val LINK_PATH = "/entrar-na-casa"
private const val KEY = "[A-Za-z0-9_-]{43}"
/** The two addresses that open it: this Finder's own site, and the button of its page (`householdIntent`). */
private val LINK = Regex("(?:${Regex.escape("$ORIGIN$LINK_PATH#")}|finder://entrar-na-casa/?\\?chave=)($KEY)")

/**
 * The Link da Casa that opened the app (#3206, spec #3166, D31): whose it is, then this device in that Casa, as with
 * its identifier and password. Whoever has its key enters, so the key stays here, in memory, until she decides: the
 * screens only learn the Casa's name, and no route, saved state or report can have it.
 */
internal class HouseholdLink(private val client: OkHttpClient, private val store: FinderStore, private val television: Boolean) {
    // Forgotten from the app's own thread, also while [enter] waits for the site.
    @Volatile private var key: String? = null

    /** The Casa of [link], or of the one already here when there is no [link], and what entering it does to the Casa
     * this device is in. */
    fun open(link: String?): JSONObject {
        if (link != null) key = LINK.matchEntire(link)?.groupValues?.get(1)
        val (status, body) = post("casa-convite", key ?: return refused(404))
        if (status != 200) return refused(status)
        val casa = JSONObject(body)
        val here = store.deviceToken() != null && store.casa() == casa.getString("household")
        return JSONObject().put("name", casa.getString("name")).put("here", here).put("leaves", !here && !store.canPair())
    }

    /** Enters it. [leave] takes the device out of the Casa it is in, only once the new access is here; [connect] keeps
     * that access. A link forgotten before the answer comes changes nothing: this device stays where it is. */
    fun enter(leave: () -> Unit, connect: (JSONObject) -> Unit): JSONObject {
        val (status, body) = post("casa-entrar", key ?: return refused(404))
        if (status != 200) return refused(status)
        val access = JSONObject(body)
        if (key == null) {
            giveBack(access)
            return refused(404)
        }
        try {
            if (!store.canPair()) leave()
            connect(access)
        } catch (error: Exception) {
            // This device did not keep the access, so it leaves the Casa's list.
            giveBack(access)
            throw error
        }
        forget()
        return JSONObject()
    }

    fun forget() { key = null }

    private fun giveBack(access: JSONObject) { runCatching { post("sair", null, access.getString("deviceToken")) } }

    private fun refused(status: Int): JSONObject {
        if (status >= 500) throw IOException("Casa link unavailable")
        return JSONObject().put("refused", status)
    }

    private fun post(action: String, key: String?, token: String? = null): Pair<Int, String> {
        val body = JSONObject().apply { if (key != null) put("chave", key) }.toString()
        val request = Request.Builder().url("$ORIGIN/api/tv/$action")
            .header("X-Finder-Device", if (television) "android-tv" else "android-phone")
            .apply { if (token != null) header("Authorization", "Bearer $token") }
            .post(body.toRequestBody("application/json".toMediaType())).build()
        return client.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
    }
}

/** The link the site answered, for a Dono to give: its address on this Finder's own site and the QR of it. */
internal fun householdLinkScreen(answer: JSONObject, context: Context): JSONObject {
    val path = answer.getString("path")
    require(path.matches(Regex("$LINK_PATH#$KEY"))) { "Unsupported link" }
    val url = "$ORIGIN$path"
    return JSONObject().put("url", url).put("until", answer.getString("until")).put("qr", qrImage(url, context))
}

/** Copies the password, the identifier or the link, which Android then does not show in its preview. */
internal fun copySecret(text: String, context: Context) {
    val clip = ClipData.newPlainText("Finder", text)
    clip.description.extras = PersistableBundle().apply {
        putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
    }
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

private fun Intent.opensHousehold() = data?.let { it.path == LINK_PATH || it.host == LINK_PATH.drop(1) } == true

/** As [keepSignInReturn]: a link that comes while the app loads opens it. MainActivity calls it. */
fun Activity.keepHouseholdLink(intent: Intent) {
    if (intent.opensHousehold()) this.intent = intent
}

/** The link opened the app once: neither Android recreating the activity nor Recents brings it back. */
internal fun Activity.forgetHouseholdLink() {
    if (intent?.opensHousehold() == true) intent = Intent(intent).setData(null)
}

internal class HouseholdLinkActivity : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        val again = activity.intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState != null || again) activity.forgetHouseholdLink()
    }
}
