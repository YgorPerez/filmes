package cloud.temestudo.finder

import android.app.Application
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Looper
import java.io.File
import javax.crypto.KeyGenerator
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The link a phone opens Finder with on a TV (#4924). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TvCallActivityTest {
    private val app = RuntimeEnvironment.getApplication()
    private val code = "Ab3_-".repeat(4) + "xy"
    private val sent = mutableListOf<JSONObject>()
    private var listener: WebSocketListener? = null
    private val host = KeyGenerator.getInstance("AES").generateKey().let { key ->
        val store = FinderStore(app) { key }.apply { pair("home.secret") }
        LiveHost(app, { store }, object : WebSocket.Factory {
            override fun newWebSocket(request: Request, listener: WebSocketListener) = object : WebSocket {
                override fun request() = request
                override fun queueSize() = 0L
                override fun send(text: String) = sent.add(JSONObject(text))
                override fun send(bytes: okio.ByteString) = false
                override fun close(code: Int, reason: String?) = false
                override fun cancel() = Unit
            }.also { this@TvCallActivityTest.listener = listener; socket = it }
        }, {}, {}, { 0L }, addresses = { emptyList() })
    }
    private lateinit var socket: WebSocket
    private fun listens() {
        listener!!.onMessage(socket, """{"type":"opened","id":"tv","remotes":[]}""")
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun calls() = sent.filter { it.getString("type") == "called" }.map { it.getString("code") }
    private fun take(link: String) = TvCallActivity.take(app, Intent(Intent.ACTION_VIEW, Uri.parse(link)), host)
    /** Finder's own entry in the TV's home. */
    private fun entry() {
        val home = ComponentName(app, "Home")
        shadowOf(app.packageManager).run {
            addActivityIfNotPresent(home)
            addIntentFilterForActivity(home, IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER) })
        }
    }

    @Test fun theOfficialAppIsOpenedByTheVerifiedAddressAndAnyOtherByItsOwn() {
        assertEquals("https://finder.temestudo.cloud/abrir-na-tv#$code", callLink(code, "cloud.temestudo.finder"))
        assertEquals("cloud.temestudo.finder.debug://abrir-na-tv#$code", callLink(code, "cloud.temestudo.finder.debug"))
    }

    /** open-tv-golden.json, which the site and the Motor do filmes follow too. */
    @Test fun theLinkItsCodeAndTheMarkAreTheOnesTheSiteAndTheMotorKnow() {
        val golden = JSONObject(listOf("../../../open-tv-golden.json", "packages/finder/open-tv-golden.json").map(::File)
            .first { it.exists() }.readText())
        fun objects(name: String) = golden.getJSONArray(name).let { all -> List(all.length(), all::getJSONObject) }
        fun codes(name: String) = golden.getJSONObject("code").getJSONArray(name).let { all -> List(all.length(), all::getString) }
        for (each in objects("links")) assertEquals(each.getString("link"), callLink(each.getString("code"), each.getString("app")))
        for (each in objects("marks")) assertEquals(each.getString("mark"), placeMark(each.getString("household"), each.getString("address")))
        host.onScreen(true)
        listens()
        for (code in codes("taken") + codes("refused")) take(callLink(code, "cloud.temestudo.finder"))
        assertEquals(codes("taken"), calls())
    }

    @Test fun theLinkOpensFinderWhichGivesTheCodeBack() {
        entry()
        take(callLink(code, "cloud.temestudo.finder"))
        assertEquals("Home", shadowOf(app).nextStartedActivity.component!!.className)
        host.onScreen(true)
        listens()
        assertEquals(listOf(code), calls())
    }

    @Test fun finderOnTheScreenStaysAsItWas() {
        entry()
        host.onScreen(true)
        listens()
        take(callLink(code, "cloud.temestudo.finder.debug"))
        assertNull(shadowOf(app).nextStartedActivity)
        assertEquals(listOf(code), calls())
    }

    @Test fun aLinkWithoutACodeOnlyOpensFinder() {
        entry()
        for (link in listOf("https://finder.temestudo.cloud/abrir-na-tv", "https://finder.temestudo.cloud/abrir-na-tv#$code$code",
            "https://finder.temestudo.cloud/abrir-na-tv?$code")) {
            take(link)
            assertNotNull(shadowOf(app).nextStartedActivity)
        }
        host.onScreen(true)
        listens()
        assertEquals(emptyList<String>(), calls())
    }
}
