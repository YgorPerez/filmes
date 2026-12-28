package cloud.temestudo.finder

import android.app.Application
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaScriptModule
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What waits for what, by the calls the screens make (#3479). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DeviceCallsTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private val token = "home.grant"
    private val proof = "9999999999999" + "a".repeat(43)
    private val site = Site()
    private var module: DeviceModule? = null

    /** React Native's context with no JavaScript to hear the events. */
    @Suppress("DEPRECATION")
    private class Screens(context: Context) : BridgeReactContext(context) {
        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T? = null
        override fun runOnUiQueueThread(runnable: Runnable) {
            Handler(Looper.getMainLooper()).post(runnable)
        }
    }

    /** The site: the last part of the address names the request. One that is held only answers when let go. */
    private class Site {
        val answers = ConcurrentHashMap<String, Pair<Int, String>>()
        /** `>` as a request arrives and `<` as its answer leaves, in the order it happened. */
        val seen = CopyOnWriteArrayList<String>()
        val bearers = ConcurrentHashMap<String, String>()
        private val held = ConcurrentHashMap<String, CountDownLatch>()
        private val arrived = LinkedBlockingQueue<String>()

        fun hold(name: String) { held[name] = CountDownLatch(1) }
        fun letGo(name: String) = held.getValue(name).countDown()
        fun next(): String? = arrived.poll(30, TimeUnit.SECONDS)

        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val name = request.url.pathSegments.last()
            seen += ">$name"
            bearers[name] = request.header("Authorization").orEmpty()
            arrived += name
            held[name]?.let { check(it.await(30, TimeUnit.SECONDS)) { "Nobody let $name go" } }
            val (code, body) = answers[name] ?: (200 to "{}")
            seen += "<$name"
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("")
                .body(body.toResponseBody()).build()
        }.build()
    }

    private fun roster(locked: Boolean) = """{"household":"home","deviceName":"Celular","profiles":[
        {"person":"ana","membership":"one"},{"person":"bia","membership":"two","locked":$locked}]}"""

    /** The app on a phone of the Casa. */
    private fun phone(): DeviceModule {
        val store = FinderStore(app, key = { key })
        store.pair(token)
        store.rememberLocks(token, token, JSONObject(roster(locked = true)))
        return DeviceModule(Screens(app), { key }, site.client).also { module = it }
    }

    private fun DeviceModule.ask(action: String, body: String? = """{"person":"ana"}""") =
        Answer().also { call(action, body, it) }

    @After fun close() { module?.invalidate() }

    @Test fun whatTheDeviceKeepsAnswersWhileARequestIsUnderWay() {
        val phone = phone()
        for (slow in listOf("episodios", "acao")) {
            site.hold(slow)
            val waiting = phone.ask(slow)
            assertEquals(slow, site.next())
            // The filters she left in Explorar, written and read back.
            phone.ask("catalogo-local", """{"key":"$slow","memory":{"kind":"serie"}}""")
            assertEquals("""{"kind":"serie"}""", phone.ask("catalogo-local", """{"key":"$slow"}""").await().value)
            for (kept in listOf("download-options", "download-space", "qualidade", "cache"))
                assertNull(phone.ask(kept, null).await().refused)
            assertTrue(waiting.waiting)
            site.letGo(slow)
            assertEquals("{}", waiting.await().value)
        }
    }

    @Test fun twoPagesAreReadAtTheSameTime() {
        val phone = phone()
        for ((slow, other) in listOf("lista" to "episodios", "para-ver" to "titulo", "prateleiras" to "sessao")) {
            site.hold(slow)
            val waiting = phone.ask(slow)
            assertEquals(slow, site.next())
            assertEquals("{}", phone.ask(other).await().value)
            assertEquals(other, site.next())
            assertTrue(waiting.waiting)
            site.letGo(slow)
            assertEquals("{}", waiting.await().value)
        }
    }

    /** The title behind a locked face (#3971) goes out without her PIN, and the PIN does not wait for it. */
    @Test fun thePinDoesNotWaitForTheTitleBehindTheFace() {
        val phone = phone()
        site.answers["desbloquear"] = 200 to JSONObject().put("unlock", proof).toString()
        site.hold("perfil-fundo")
        val waiting = phone.ask("perfil-fundo", """{"person":"bia"}""")
        assertEquals("perfil-fundo", site.next())
        assertEquals("Bearer $token", site.bearers["perfil-fundo"])
        assertEquals("{}", phone.ask("desbloquear", """{"person":"bia","pin":"1234"}""").await().value)
        assertEquals("desbloquear", site.next())
        assertEquals("{}", phone.ask("prateleiras", """{"person":"bia"}""").await().value)
        assertTrue(waiting.waiting)
        site.letGo("perfil-fundo")
        assertEquals("{}", waiting.await().value)
    }

    /** What is hers in an open profile, by the Casa (#3680): read beside other pages, and never with the PIN from
     * before the profiles locked again. */
    @Test fun herPagesInAnOpenProfileAreReadAsPagesAndLockWithIt() {
        val phone = phone()
        site.hold("historico")
        val waiting = phone.ask("pessoal", """{"person":"ana","op":"ler","path":"historico"}""")
        assertEquals("historico", site.next())
        assertEquals("{}", phone.ask("episodios").await().value)
        assertEquals("episodios", site.next())
        assertTrue(waiting.waiting)
        site.letGo("historico")
        assertEquals("{}", waiting.await().value)
        site.answers["desbloquear"] = 200 to JSONObject().put("unlock", proof).toString()
        site.answers["perfis"] = 200 to roster(locked = true)
        assertEquals("{}", phone.ask("desbloquear", """{"person":"bia","pin":"1234"}""").await().value)
        val listas = """{"person":"bia","op":"ler","path":"listas"}"""
        assertEquals("{}", phone.ask("pessoal", listas).await().value)
        assertEquals("Bearer $token.$proof", site.bearers["listas"])
        site.seen.clear()
        val profiles = phone.ask("perfis", null)
        val after = phone.ask("pessoal", listas)
        assertNull(profiles.await().refused)
        assertEquals("missing", after.await().refused)
        assertFalse(">listas" in site.seen)
    }

    /** So the PIN's page says which it was (#3671). */
    @Test fun aRefusedPinSaysWhetherItWasWrongOrHasToWait() {
        val phone = phone()
        val pin = """{"person":"bia","pin":"1234"}"""
        for ((answer, code) in listOf(
            (403 to """{"error":"profile_locked"}""") to "pin",
            (429 to """{"error":"busy","wait":300}""") to "wait",
            (503 to """{"error":"unavailable"}""") to "offline",
        )) {
            site.answers["desbloquear"] = answer
            assertEquals(code, phone.ask("desbloquear", pin).await().refused)
        }
    }

    /** So a page asked for after a change shows it, and one asked for before it does not come later. */
    @Test fun aChangeRunsAloneAndInItsOrder() {
        val phone = phone()
        site.hold("episodios")
        val asked = listOf("episodios", "acao", "lista-salvar", "lista").map { phone.ask(it) }
        assertEquals("episodios", site.next())
        site.letGo("episodios")
        asked.forEach { assertEquals("{}", it.await().value) }
        assertEquals(
            listOf(">episodios", "<episodios", ">acao", "<acao", ">lista-salvar", "<lista-salvar", ">lista", "<lista"),
            site.seen.toList(),
        )
        // Opening a Sessão is a change too, though it waits for no other.
        site.seen.clear()
        listOf("one", "two").map { phone.ask("sessao", """{"attendees":["ana"],"q":"$it"}""") }
            .forEach { assertEquals("{}", it.await().value) }
        assertEquals(listOf(">sessao", "<sessao", ">sessao", "<sessao"), site.seen.toList())
    }

    @Test fun aPageAskedForAfterTheProfilesLockDoesNotUseThePinFromBefore() {
        val phone = phone()
        site.answers["desbloquear"] = 200 to JSONObject().put("unlock", proof).toString()
        site.answers["perfis"] = 200 to roster(locked = true)
        assertEquals("{}", phone.ask("desbloquear", """{"person":"bia","pin":"1234"}""").await().value)
        site.hold("lista")
        val before = phone.ask("lista", """{"person":"bia"}""")
        val profiles = phone.ask("perfis", null)
        val after = phone.ask("episodios", """{"person":"bia"}""")
        assertEquals("desbloquear", site.next())
        assertEquals("lista", site.next())
        site.letGo("lista")
        for (answer in listOf(before, profiles, after)) assertNull(answer.await().refused)
        assertEquals("Bearer $token.$proof", site.bearers["lista"])
        assertEquals("Bearer $token", site.bearers["episodios"])
        val seen = site.seen.toList()
        assertTrue(seen.indexOf("<lista") < seen.indexOf(">perfis"))
        assertTrue(seen.indexOf("<perfis") < seen.indexOf(">episodios"))
    }

    @Test fun nothingOfHerContaIsReadOnceSheLeavesIt() {
        val phone = phone()
        val conta = JSONObject().put("client", "phone").put("access", "access").put("refresh", "refresh")
            .put("expires", Long.MAX_VALUE).put("person", "ana").put("opens", true)
        DeviceRecords(app) { key }.write(DeviceRecord.PERSONAL, conta.toString())
        fun signedIn(answer: Answer) = JSONObject(answer.await().value!!).getBoolean("signedIn")
        assertTrue(signedIn(phone.ask("conta", """{"op":"estado"}""")))
        site.hold("historico")
        val before = phone.ask("conta", """{"op":"ler","path":"historico"}""")
        assertEquals("historico", site.next())
        val leaving = phone.ask("conta", """{"op":"sair"}""")
        val state = phone.ask("conta", """{"op":"estado"}""")
        val after = phone.ask("conta", """{"op":"ler","path":"listas"}""")
        site.letGo("historico")
        assertEquals("{}", before.await().value)
        assertEquals("{}", leaving.await().value)
        assertFalse(signedIn(state))
        assertEquals("pair", after.await().refused)
        assertEquals(listOf(">historico", "<historico", ">revoke", "<revoke"), site.seen.toList())
    }

    /** The TV asks her to approve again only when that is what is wrong (#4231). */
    @Test fun theTvTellsAnApprovalThatIsOverFromASiteThatDoesNotAnswer() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val tv = phone()
        val step = { action: String -> tv.ask("administrar", """{"action":"$action","person":"ana"}""").await().refused }
        site.answers["administrar"] = 403 to "{}"
        for (action in listOf("servico-lista", "servico-codigo", "servico-espera")) assertEquals("refused", step(action))
        assertEquals("offline", step("servicos"))
        // The proof of her PIN ran out: the approval still stands.
        site.answers["administrar"] = 423 to "{}"
        for (action in listOf("servico-lista", "servico-codigo", "servico-espera")) assertEquals("locked", step(action))
        assertEquals("offline", step("servicos"))
        site.answers["administrar"] = 502 to ""
        assertEquals("offline", step("servico-lista"))
    }

    @Test fun aPageOnItsWayWhenTheCasaRefusesThisPhoneShowsNothing() {
        val phone = phone()
        site.answers["lista"] = 401 to ""
        listOf("lista", "episodios").forEach(site::hold)
        val refused = phone.ask("lista")
        assertEquals("lista", site.next())
        val late = phone.ask("episodios")
        assertEquals("episodios", site.next())
        site.letGo("lista")
        assertEquals("pair", refused.await().refused)
        site.letGo("episodios")
        assertEquals("refused", late.await().refused)
        assertNull(late.value)
        assertEquals("offline", phone.ask("titulo").await().refused)
        assertFalse(">titulo" in site.seen)
    }
}
