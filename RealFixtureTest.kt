package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.SurfaceTexture
import android.os.Looper
import android.view.Surface
import android.view.ViewGroup
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Throwaway: the app itself against the fixture server of the same commit, on the ports of a device. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RealFixtureTest {
    @get:Rule val screens = Screens()
    @get:Rule val decoders = Decoders()

    companion object {
        const val SITE = "http://localhost:5182"
        const val CASOS = "http://localhost:5181/casos"
        val plain = OkHttpClient()
        val began = System.currentTimeMillis()
        fun say(what: String) = println("REAL %7d %s".format(System.currentTimeMillis() - began, what))
        /** What the app sends and gets, as it goes over the wire. */
        val told = OkHttpClient.Builder().addInterceptor { chain ->
            val asked = chain.request()
            val action = asked.url.encodedPath.substringAfterLast('/')
            val sent = asked.body?.let { okio.Buffer().also(it::writeTo).readUtf8() }.orEmpty()
            val answer = chain.proceed(asked)
            if (action !in setOf("falhas", "desfecho")) {
                val body = runCatching { JSONObject(sent) }.getOrNull()
                val keep = listOf("film", "list", "refresh", "manual", "from", "audio", "requestedAudio", "acceptedAudio", "preferredFile",
                    "maxResolution", "check", "waits", "step", "pressed", "failedFiles", "language", "languages")
                val got = answer.peekBody(1 shl 20).string()
                val reply = runCatching { JSONObject(got) }.getOrNull()
                say("  > $action " + keep.filter { body?.has(it) == true }.joinToString(" ") { "$it=${body!!.get(it).toString().take(90)}" })
                say("  < $action ${answer.code} url=${reply?.optString("url")?.substringAfterLast('/')} audio=${reply?.opt("audio")} error=${reply?.opt("error")} " +
                    "advance=${reply?.optJSONObject("advance")?.let { it.optString("reason") + " next " + it.optInt("next") }} original=${reply?.opt("originalAudio")} " +
                    "list=${reply?.optJSONArray("sourceDetails")?.let { l -> (0 until l.length()).map { i -> l.getJSONObject(i).let { "${it.optInt("resolution")} ${it.opt("audio")}${if (it.optBoolean("toFetch")) " to fetch" else ""}" } } }} " +
                    "duration=${reply?.optJSONObject("details")?.opt("duration")}")
            }
            answer
        }.build()
        val casa by lazy {
            val login = JSONObject(get(CASOS)).getJSONObject("login")
            JSONObject(post("entrar", login, null))
        }
        val token: String get() = casa.getString("deviceToken")
        fun get(url: String, token: String? = null) = plain.newCall(Request.Builder().url(url).apply { token?.let { header("authorization", "Bearer $it") } }.build())
            .execute().use { it.body!!.string() }
        fun post(action: String, body: JSONObject, token: String?): String = plain.newCall(Request.Builder().url("$SITE/api/tv/$action").header("origin", SITE)
            .apply { token?.let { header("authorization", "Bearer $it") } }.post(body.toString().toRequestBody("application/json".toMediaType())).build())
            .execute().use { it.body!!.string() }
        fun profile(): JSONObject {
            fun find(at: Any?): JSONObject? = when (at) {
                is JSONObject -> if (at.optString("person") == "bruno" && at.has("playbackProfile")) at.getJSONObject("playbackProfile")
                    else at.keys().asSequence().firstNotNullOfOrNull { find(at.get(it)) }
                is JSONArray -> (0 until at.length()).firstNotNullOfOrNull { find(at.get(it)) }
                else -> null
            }
            return find(JSONObject(get("$SITE/api/tv/perfis", token)))!!
        }
        var seen = 0
        fun clips(after: String) {
            val list = JSONObject(get("$CASOS/pedidos")).getJSONArray("requests")
            for (i in seen until list.length()) list.getJSONObject(i).let {
                say("  CLIP after $after: ${it.getString("time").substring(11)} ${it.getString("title")} ${it.getString("quality")} ${it.getString("voices")} bytes=${it.getString("bytes")} ${it.getString("answer")}")
            }
            seen = list.length()
        }
        val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
    }

    class Real : ViewingActivity() {
        override val requests by lazy { FinderRequests(told, store) }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair(token) } }
        private val engine by lazy { TorrentEngine(FakeEngine(), OkHttpClient()) }
        override val torrentEngine get() = engine
        override fun requestAlternative(body: JSONObject, done: (JSONObject) -> Unit) {
            say("  ALTERNATIVE file=${body.optString("expectedFile").take(6)} requested=${body.opt("requestedAudio")}")
            super.requestAlternative(body, done)
        }
    }

    private val given = mutableSetOf<Player>()
    private val surfaces = mutableListOf<Surface>()
    /** Real time goes by, with a surface for each player as a screen gives. */
    private fun goesBy(ms: Long, root: ViewGroup? = null) {
        val end = System.currentTimeMillis() + ms
        var last = ""
        while (System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idleFor(20, TimeUnit.MILLISECONDS)
            Thread.sleep(20)
            val views = root?.allViews?.filterIsInstance<PlayerView>()?.toList().orEmpty()
            views.mapNotNull { it.player }.filter(given::add).forEach { it.setVideoSurface(Surface(SurfaceTexture(0)).also(surfaces::add)) }
            val now = views.joinToString { v -> v.player.let { "${it?.currentMediaItem?.localConfiguration?.uri?.lastPathSegment} state=${it?.playbackState} playing=${it?.isPlaying} ms=${(it?.duration ?: 0)} error=${it?.playerError?.errorCodeName}" } } +
                " | " + root?.allViews?.filterIsInstance<TextView>()?.filter { it.isShown && it.text.length > 12 }?.map { "${it.text}" }?.distinct()?.take(5)?.toList()
            if (now != last && root != null) say("  SCREEN $now")
            last = now
        }
    }

    private fun viewing(film: String, profile: JSONObject) = JSONObject().put("film", film).put("household", "casa-do-bruno")
        .put("attendees", JSONArray().put("bruno")).put("chooser", "bruno").put("playbackProfile", profile)

    private fun plays(what: String, film: String, profile: JSONObject, seconds: Long = 9) {
        say("CASE $what $film audio=${profile.opt("audioLanguages")} preferred=${profile.opt("preferredAudioLanguage")} locale=${java.util.Locale.getDefault()} " +
            "app locale=${RuntimeEnvironment.getApplication().resources.configuration.locales}")
        get("$CASOS/baixar")
        clips("before")
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }.also { if (it.deviceToken() == null) it.pair(token) }
        say("  the device's limit: ${store.quality()}")
        val page = SourceWarmup(TorrentEngine(FakeEngine(), OkHttpClient()), store, Executors.newCachedThreadPool(), { JSONObject().put("client", "app") }, { true }) {
            FinderRequests(told, store).resolve(token, it)
        }
        page.prepare(viewing(film, profile))
        goesBy(1500)
        clips("the page of the title")
        page.handOver()
        val real = screens.open(Real::class.java, Intent().putExtra("viewing", viewing(film, profile).toString())).get()
        val root = real.findViewById<ViewGroup>(android.R.id.content)
        goesBy(seconds * 1000, root)
        clips("Play")
        say("  END finishing=${real.isFinishing} result=${shadowOf(real).resultIntent?.extras?.keySet()}")
        screens.close(real)
        goesBy(300)
        clips("leaving")
    }

    private fun changes(order: List<String>) {
        val now = profile()
        now.put("audioLanguages", JSONArray(order)).put("onlyAudioLanguages", false).put("preferredAudioLanguage", order[0]).put("fallbackAudioLanguage", order[1])
        say("SETTINGS ${post("meu-perfil", JSONObject().put("person", "bruno").put("action", "playback").put("profile", now), token).take(120)}")
        say("  now ${profile().opt("audioLanguages")}")
    }

    private fun all(tag: String) {
        decoders.have(true, 1920, 1080, "video/x-vnd.on2.vp8" to 1)
        val film = "tt9000201"
        if (tag == "en") {
            say("FRESH profile ${profile().let { p -> listOf("audioLanguages", "onlyAudioLanguages", "preferredAudioLanguage", "fallbackAudioLanguage", "maxResolution").associateWith { p.opt(it) } }}")
            plays("before the consent", film, profile(), 3)
            say("TERMS ${post("termos-reproducao", JSONObject().put("household", "casa-do-bruno").put("person", "bruno").put("version", 1), token)}")
        }
        for (one in listOf(film, "tt9000202", "tt9000203")) plays("default profile", one, profile())
        changes(listOf("pt-BR", "en"))
        for (one in listOf(film, "tt9000202", "tt9000203")) plays("Portuguese first", one, profile())
        changes(listOf("original", "en"))
    }

    @Config(qualifiers = "en-rUS")
    @Test fun aPhoneInEnglish() = all("en")
    @Config(qualifiers = "pt-rBR")
    @Test fun bPhoneInPortuguese() = all("pt")
}
