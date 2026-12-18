package cloud.temestudo.finder

import android.app.Application
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PersonalAccountTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private val records get() = DeviceRecords(app) { key }

    /** The site's OAuth server and `/api/pessoal`, answering from `routes` by path; every request is kept. */
    private class Site(val routes: MutableMap<String, MutableList<Pair<Int, String>>>) {
        val seen = mutableListOf<Triple<String, String?, String>>()
        val urls = mutableListOf<okhttp3.HttpUrl>()
        val client: OkHttpClient = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val body = request.body?.let { Buffer().also(it::writeTo).readUtf8() } ?: ""
            urls.add(request.url)
            seen.add(Triple(request.url.encodedPath, request.header("Authorization"), body))
            val (code, text) = routes[request.url.encodedPath]?.removeFirstOrNull() ?: (404 to "")
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("")
                .body(text.toResponseBody()).build()
        }.build()
    }

    private fun tokens(n: Int) = JSONObject().put("access_token", "access-$n").put("refresh_token", "refresh-$n")
        .put("expires_in", 3600).put("token_type", "Bearer").put("scope", "finder").toString()

    private fun site() = Site(mutableMapOf(
        "/oauth/register" to mutableListOf(201 to """{"client_id":"phone"}"""),
        "/oauth/device_authorization" to mutableListOf(200 to JSONObject()
            .put("device_code", "device-secret").put("user_code", "BCDF-GHJK")
            .put("verification_uri_complete", "$ORIGIN/oauth/device?user_code=BCDF-GHJK").toString()),
        "/oauth/token" to mutableListOf(400 to """{"error":"authorization_pending"}""", 200 to tokens(1)),
    ))

    @Test fun signsInWithTheFinderScopeAndKeepsTokensOutOfTheBridge() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        assertFalse(account.signedIn())
        val screen = account.start()
        assertEquals(setOf("code", "url"), screen.keys().asSequence().toSet())
        assertEquals("BCDF-GHJK", screen.getString("code"))
        assertTrue(site.seen[1].third.contains("scope=finder"))
        assertEquals("pending", account.poll())
        assertEquals("done", account.poll())
        assertEquals("expired", account.poll())
        assertTrue(account.signedIn())
        assertFalse(records.read(PERSONAL_SLOT)!!.isEmpty())

        site.routes["/api/pessoal/perfil"] = mutableListOf(200 to """{"person":"bruno"}""")
        assertEquals(200 to """{"person":"bruno"}""", account.read("perfil"))
        assertEquals("Bearer access-1", site.seen.last().second)

        site.routes["/api/pessoal/feed"] = mutableListOf(200 to """{"items":[],"next":null}""")
        site.routes["/api/pessoal/resenhas"] = mutableListOf(200 to """{"items":[],"next":null}""")
        assertEquals(200, account.read("feed").first)
        assertEquals(200, account.read("resenhas").first)
        assertThrows(IllegalArgumentException::class.java) { account.read("seguir") }
    }

    @Test fun refreshesOnARefusalAndSignsOutWhenTheGrantIsGone() {
        val site = site()
        var clock = 0L
        val account = PersonalAccount(site.client, records) { clock }
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/historico"] = mutableListOf(401 to "", 200 to """{"items":[]}""")
        site.routes["/oauth/token"] = mutableListOf(200 to tokens(2))
        assertEquals(200, account.read("historico", mapOf("antes" to "2026-11-20 x")).first)
        assertTrue(site.seen.last().first.endsWith("/historico"))
        assertEquals("Bearer access-2", site.seen.last().second)
        assertEquals("2026-11-20 x", site.urls.last().queryParameter("antes"))

        site.routes["/api/pessoal/estatisticas"] = mutableListOf(200 to """{"year":2025}""")
        assertEquals(200, account.read("estatisticas", mapOf("ano" to "2025")).first)
        assertTrue(site.seen.last().first.endsWith("/estatisticas"))
        assertEquals("2025", site.urls.last().queryParameter("ano"))

        clock += 3600_000
        site.routes["/oauth/token"] = mutableListOf(400 to """{"error":"invalid_grant"}""")
        assertEquals(401, account.read("perfil").first)
        assertFalse(account.signedIn())
    }

    @Test fun readsAPerfilAndOneListaWithTheirQuery() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/perfil"] = mutableListOf(200 to """{"profile":{}}""")
        assertEquals(200, account.read("perfil", mapOf("de" to "ana", "como" to "seguidor")).first)
        assertEquals("ana", site.urls.last().queryParameter("de"))
        site.routes["/api/pessoal/lista"] = mutableListOf(404 to "")
        assertEquals(404, account.read("lista", mapOf("de" to "ana", "id" to "a1b2c3d4e5")).first)
        assertEquals("a1b2c3d4e5", site.urls.last().queryParameter("id"))
        assertThrows(IllegalArgumentException::class.java) { account.read("lista", mapOf("token" to "x")) }
    }

    @Test fun signingOutRevokesTheGrantAndLeavingTheCasaKeepsIt() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        val store = FinderStore(app) { key }
        store.pair("casa.grant")
        store.signOut()
        assertTrue(account.signedIn())
        assertEquals(null, store.deviceToken())

        site.routes["/oauth/revoke"] = mutableListOf(200 to "")
        account.signOut()
        assertFalse(account.signedIn())
        val revoke = site.seen.last()
        assertEquals("/oauth/revoke", revoke.first)
        assertTrue(revoke.third.contains("token=refresh-1"))
    }

    @Test fun followsAndHeartsWithAJsonPostAndTheBearer() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/seguir"] = mutableListOf(200 to """{"following":true}""")
        val (status, data) = account.act("seguir", """{"handle":"ana","on":true}""")
        assertEquals(200, status)
        assertEquals("""{"following":true}""", data)
        val (path, bearer, body) = site.seen.last()
        assertEquals("/api/pessoal/seguir", path)
        assertEquals("Bearer access-1", bearer)
        assertEquals("ana", JSONObject(body).getString("handle"))
        site.routes["/api/pessoal/curtir"] = mutableListOf(404 to "")
        assertEquals(404, account.act("curtir", """{"target":"x","on":true}""").first)
        assertThrows(IllegalArgumentException::class.java) { account.act("listas", "{}") }
    }

    @Test fun readsOnlyHerScreens() {
        val account = PersonalAccount(site().client, records)
        assertEquals(
            IllegalArgumentException::class.java,
            runCatching { account.read("../tv/perfis") }.exceptionOrNull()?.javaClass,
        )
    }
}
