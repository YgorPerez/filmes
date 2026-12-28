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
import java.nio.ByteBuffer
import android.media.MediaFormat
import androidx.media3.common.C
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodec
import org.robolectric.shadows.ShadowMediaCodecList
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
            if (action.isNotEmpty()) {
                val body = runCatching { JSONObject(sent) }.getOrNull()
                val keep = listOf("film", "list", "refresh", "manual", "from", "audio", "requestedAudio", "acceptedAudio", "preferredFile", "resolution", "pickedQuality",
                    "maxResolution", "check", "waits", "step", "pressed", "failedFiles", "blocked", "links", "preparingOnly", "exactQuality", "observed", "language", "languages", "report", "outcome", "result", "events")
                val got = answer.peekBody(1 shl 20).string()
                val reply = runCatching { JSONObject(got) }.getOrNull()
                say("  > $action " + keep.filter { body?.has(it) == true }.joinToString(" ") { "$it=${body!!.get(it).toString().take(if (it in setOf("report", "events", "observed")) 700 else 90)}" })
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
        const val CHANNELS = 1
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
                " | awake=${root?.allViews?.any { it.isShown && it.keepScreenOn }} | " + root?.allViews?.filterIsInstance<TextView>()?.filter { it.isShown && it.text.length > 12 }?.map { "${it.text}" }?.distinct()?.take(5)?.toList()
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

    private fun ViewGroup.tap(what: String, find: (android.widget.Button) -> Boolean) {
        val button = allViews.filterIsInstance<android.widget.Button>().firstOrNull { it.isShown && find(it) }
        say("  TAP $what: ${button != null}")
        button?.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun ViewGroup.quality(label: String) {
        allViews.filterIsInstance<PlayerControls>().singleOrNull()?.show()
        tap("Qualidade") { it.contentDescription?.startsWith("Qualidade: ") == true }
        say("  ROWS ${allViews.filterIsInstance<android.widget.Button>().filter { (it.tag as? String)?.startsWith("quality:") == true }.map { it.text.toString().replace('\n', ' ') }.toList()}")
        tap(label) { (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }

    /** One viewing of [film]: `inicio` is "Começar do início". */
    private fun session(what: String, film: String, inicio: Boolean = false, height: Int? = null, does: (ViewingActivity, ViewGroup) -> Unit) {
        val profile = profile()
        clips("before")
        say("STEP $what | ${if (inicio) "Começar do início" else "Play/Continuar"} | $film ${profile.opt("audioLanguages")}")
        val body = viewing(film, profile)
        // playBody: the height of the last play, whichever button.
        height?.let { body.put("resolution", it) }
        if (inicio) body.put("resume", JSONObject().put("position", 0).put("paused", false))
        val real = screens.open(Real::class.java, Intent().putExtra("viewing", body.toString())).get()
        val root = real.findViewById<ViewGroup>(android.R.id.content)
        does(real, root)
        clips("it")
        val last = real.store.lastFile("bruno", film)
        say("  LAST FILE ${last?.file?.take(6)} picked=${last?.picked}; kept links ${LastPlays.folder(real.cacheDir).listFiles().orEmpty().filter { it.name.endsWith(".json") }.map { f -> JSONObject(f.readText()).let { "${it.optString("url").substringAfterLast('/')} ${it.opt("audio")}" } }}")
        screens.close(real)
        goesBy(300)
    }
    private fun stays(ms: Long): (ViewingActivity, ViewGroup) -> Unit = { _, root -> goesBy(ms, root) }
    private fun caso(what: String) = say("CASO $what ${get("$CASOS/$what").length}")

    private fun changes(order: List<String>) {
        val now = profile()
        now.put("audioLanguages", JSONArray(order)).put("onlyAudioLanguages", false).put("preferredAudioLanguage", order[0]).put("fallbackAudioLanguage", order[1])
        post("meu-perfil", JSONObject().put("person", "bruno").put("action", "playback").put("profile", now), token)
    }
    /** The title's page: its list, as the app asks for it before a play. */
    private fun page(film: String) {
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }.also { if (it.deviceToken() == null) it.pair(token) }
        val page = SourceWarmup(TorrentEngine(FakeEngine(), OkHttpClient()), store, Executors.newCachedThreadPool(), { JSONObject().put("client", "app") }, { true }) {
            FinderRequests(told, store).resolve(token, it)
        }
        page.prepare(viewing(film, profile()))
        goesBy(1500)
        page.handOver()
        clips("the page")
    }


    /** The device decodes the clips: VP8 as it comes, and a packet of Opus as its 20 ms of silence. */
    private fun decodes() {
        decoders.have(true, 1920, 1080, "video/x-vnd.on2.vp8" to 1)
        ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName("decoder.audio/opus").setCapabilities(
            MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder().setMediaFormat(MediaFormat.createAudioFormat("audio/opus", 48_000, 2)).build()).build())
        MediaCodecUtil.clearDecoderInfoCache()
        val picture = ShadowMediaCodec.CodecConfig(1 shl 20, 1 shl 20) { from: ByteBuffer, to: ByteBuffer -> to.put(from) }
        val sound = ShadowMediaCodec.CodecConfig(1 shl 16, 1 shl 16) { from: ByteBuffer, to: ByteBuffer ->
            from.position(from.limit()); to.put(ByteArray(960 * 2 * CHANNELS))
        }
        for (name in listOf("decoder.video/x-vnd.on2.vp8", "video/x-vnd.on2.vp8")) ShadowMediaCodec.addDecoder(name, picture)
        for (name in listOf("decoder.audio/opus", "audio/opus")) ShadowMediaCodec.addDecoder(name, sound)
    }

    private fun ViewGroup.player() = allViews.filterIsInstance<PlayerView>().mapNotNull { it.player as? ExoPlayer }.firstOrNull()
    /** What plays: the height of the picture and the voice. */
    private fun ViewGroup.film() = player()?.takeIf { it.playbackState == Player.STATE_READY }?.let { p ->
        val height = when (p.videoFormat?.height) { 800 -> "1080p"; 534 -> "720p"; 356 -> "480p"; else -> "?" }
        height + " " + p.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }.flatMap { g -> (0 until g.length).filter(g::isTrackSelected).map { g.getTrackFormat(it).language } }.joinToString()
    }
    private fun ViewGroup.reads(what: String) = allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains(what) }
    private fun ViewGroup.awake() = allViews.any { it.isShown && it.keepScreenOn }
    private fun ViewGroup.place() = player()?.currentPosition ?: -1
    private fun ViewGroup.until(most: Long, true_: ViewGroup.() -> Boolean): Long? {
        val from = System.currentTimeMillis()
        while (System.currentTimeMillis() - from < most) { goesBy(200, this); if (true_()) return System.currentTimeMillis() - from }
        return null
    }
    private fun check(what: String, right: Boolean, more: Any? = "") = say("CHECK ${if (right) "OK " else "NO "} $what | $more")
    private fun signal(name: String) { ProcessBuilder("kill", "-$name", java.io.File("/tmp/server.pid").readText().trim()).start().waitFor(); say("SERVER $name") }
    private fun limpo() = listOf("voltar", "depressa", "anda", "baixar").forEach(::caso)
    private fun part(name: String, does: () -> Unit) {
        say("PART $name")
        runCatching(does).onFailure { say("CHECK NO  $name broke | ${it.javaClass.simpleName} ${it.message?.take(200)} ${it.stackTrace.firstOrNull { at -> "RealFixture" in at.className }}") }
    }
    private val waits = "preparando o arquivo"
    private val asks = "Tentar novamente"

    @Test fun theNewAppWithTheServerOfTheRedmi() {
        decodes()
        post("termos-reproducao", JSONObject().put("household", "casa-do-bruno").put("person", "bruno").put("version", 1), token)
        val ponte = "tt9000201"
        part("A4 and then both buttons") {
            limpo(); page(ponte)
            var left = 0L
            session("A4", ponte) { _, root ->
                check("A4: it waits", root.until(8_000) { reads(waits) } != null)
                goesBy(1_500, root); caso("parado")
                val at = root.until(260_000) { film() != null && player()!!.isPlaying }
                check("A4: English plays by itself", root.film() == "480p en", "${root.film()} after $at ms")
                goesBy(10_000, root); left = root.place()
                check("A4: and goes on", root.film() == "480p en", "at $left")
            }
            caso("anda"); caso("baixar")
            for (inicio in listOf(false, true)) {
                val button = if (inicio) "Começar do início" else "Continuar"
                page(ponte)
                session(button, ponte, inicio, 480) { _, root ->
                    val english = root.until(12_000) { film() != null }
                    check("$button: no English", english == null, root.film())
                    check("$button: it waits", root.reads(waits), "awake=${root.awake()}")
                }
            }
            for (inicio in listOf(false, true)) {
                val button = if (inicio) "Começar do início" else "Continuar"
                caso("baixar"); page(ponte)
                session("$button, and then preparado", ponte, inicio, 480) { _, root ->
                    root.until(8_000) { reads(waits) }; goesBy(1_500, root); caso("preparado")
                    val at = root.until(20_000) { film() != null }
                    check("$button: Portuguese plays once ready", root.film() == "1080p pt", "${root.film()} after $at ms at ${root.place()}, English was left at $left")
                    goesBy(16_000, root)
                    check("$button: it goes on, not left by itself", root.film() == "1080p pt", "${root.film()} at ${root.place()}")
                }
            }
        }
        part("B1 and B2, the place") {
            limpo(); page("tt9000202")
            session("B1", "tt9000202", inicio = true) { _, root ->
                root.until(10_000) { film() != null }; goesBy(3_000, root)
                root.quality("1080p"); goesBy(17_000, root)
                check("B1: the film goes on in 720p and says that it prepares", root.film() == "720p pt" && root.reads(waits), "${root.film()} at ${root.place()}")
                caso("preparado"); var last = root.place()
                val at = root.until(20_000) { (film() == "1080p pt").also { if (!it && film() != null) last = place() } }
                check("B2: one change, at the same point", root.film() == "1080p pt" && kotlin.math.abs(root.place() - last) < 1_500, "after $at ms, from $last to ${root.place()}")
                goesBy(12_000, root); check("B2: it stays", root.film() == "1080p pt", "${root.film()} at ${root.place()}")
            }
        }
        part("F3, the place when the film breaks in a wait") {
            limpo(); page("tt9000105")
            session("F3", "tt9000105", inicio = true) { _, root ->
                root.until(10_000) { film() != null }; goesBy(4_000, root)
                root.quality("480p"); goesBy(2_000, root); caso("cortar"); var last = 0L
                val at = root.until(50_000) { film()?.let { last = place() }; film() == null }
                check("F3: the film stops and the wait stays", root.reads(waits), "stopped after $at ms at $last, awake=${root.awake()}")
                goesBy(3_000, root); caso("preparado")
                root.until(20_000) { film()?.startsWith("480p") == true }
                check("F3: 480p begins where it stopped", root.film()?.startsWith("480p") == true && kotlin.math.abs(root.place() - last) < 2_500, "${root.film()} from $last to ${root.place()}")
            }
        }
        part("A5, the debrid says nothing (the server's 2 minutes)") {
            limpo(); page(ponte)
            session("A5", ponte, inicio = true) { _, root ->
                root.until(8_000) { reads(waits) }; goesBy(1_500, root)
                check("screen: held in a confirmed wait", root.awake()); caso("mudo")
                val at = root.until(200_000) { reads(asks) }
                check("A5: the choices come at about 2 minutes", at != null && at in 100_000..160_000, "$at ms")
                check("screen: let go at the choices", !root.awake())
                caso("anda"); caso("baixar"); root.tap(asks) { it.text.contains(asks) }
                root.until(20_000) { reads(waits) }; goesBy(2_000, root)
                check("A5: Tentar novamente waits again", root.reads(waits)); check("screen: held again", root.awake())
                caso("preparado"); val then = root.until(20_000) { film() != null }
                check("A6: Portuguese plays", root.film() == "1080p pt", "after $then ms")
            }
        }
        part("Finder itself does not answer (the player's 2 minutes)") {
            limpo(); page(ponte)
            session("Finder silent", ponte, inicio = true) { _, root ->
                root.until(8_000) { reads(waits) }; goesBy(1_500, root)
                signal("STOP")
                val at = try { root.until(300_000) { reads(asks) } } finally { signal("CONT") }
                check("the choices come at 2 to 3 min 10 s", at != null && at in 110_000..200_000, "$at ms")
                check("screen: let go at the choices", !root.awake())
                caso("preparado"); root.tap(asks) { it.text.contains(asks) }
                val then = root.until(30_000) { film() != null }
                check("Tentar novamente: Portuguese plays", root.film() == "1080p pt", "after $then ms")
            }
        }
        say("PART end")
    }
}
