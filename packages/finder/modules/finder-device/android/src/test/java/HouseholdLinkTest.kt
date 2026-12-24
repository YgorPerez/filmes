package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import java.io.IOException
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The Link da Casa that opens the app (#3206). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class HouseholdLinkTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val sealing = KeyGenerator.getInstance("AES").generateKey()
    private val store by lazy { FinderStore(app, key = { sealing }) }
    private val key = "aB-_".repeat(10) + "xyz"
    private val link = "$ORIGIN/entrar-na-casa#$key"

    private data class Seen(val path: String, val bearer: String?, val kind: String?, val body: String)
    private val seen = mutableListOf<Seen>()
    private val answers = mutableMapOf<String, Pair<Int, String>>(
        "/api/tv/casa-convite" to (200 to """{"name":"Casa do Bruno","household":"casa-do-bruno"}"""),
        "/api/tv/casa-entrar" to (200 to """{"deviceToken":"new","id":"3f2a9c0d1e4b5a68"}"""),
        "/api/tv/sair" to (200 to "{}"),
    )
    private var whileEntering: () -> Unit = {}
    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val body = request.body?.let { Buffer().also(it::writeTo).readUtf8() } ?: ""
        seen += Seen(request.url.encodedPath, request.header("Authorization"), request.header("X-Finder-Device"), body)
        assertEquals(ORIGIN, "${request.url.scheme}://${request.url.host}" + if (ORIGIN.count { it == ':' } > 1) ":${request.url.port}" else "")
        if (request.url.encodedPath == "/api/tv/casa-entrar") whileEntering()
        val (code, text) = answers.getValue(request.url.encodedPath)
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("").body(text.toResponseBody()).build()
    }.build()
    private fun opened(television: Boolean = false) = HouseholdLink(client, store, television)

    private fun join(household: String) {
        store.pair("old")
        store.rememberLocks("old", "old", JSONObject("""{"household":"$household","departure":"exit","profiles":[]}"""))
    }

    @Test fun theLinkSaysWhoseCasaItIsAndEntersItWithoutItsKeyLeavingTheNativeSide() {
        val opened = opened()
        val casa = opened.open(link)
        assertEquals("""{"name":"Casa do Bruno","here":false,"leaves":false}""", casa.toString())
        var left = 0
        val entered = opened.enter({ left++ }) { store.acceptGrant(it) }
        assertEquals("{}", entered.toString())
        assertEquals(0, left)
        assertEquals("new", store.deviceToken())
        assertEquals(listOf("/api/tv/casa-convite", "/api/tv/casa-entrar"), seen.map { it.path })
        for (asked in seen) {
            assertEquals(key, JSONObject(asked.body).getString("chave"))
            assertNull(asked.bearer)
            assertEquals("android-phone", asked.kind)
        }
        // Once: what is left of the link is nothing.
        assertEquals(404, opened.enter({}) {}.getInt("refused"))
        assertFalse(app.getSharedPreferences("finder", 0).all.toString().contains(key))
    }

    @Test fun theButtonOfThePageOpensItTooAndNoOtherAddressDoes() {
        assertFalse(opened(television = true).open("finder://entrar-na-casa?chave=$key").has("refused"))
        assertEquals("android-tv", seen.single().kind)
        for (other in listOf(
            "https://evil.example/entrar-na-casa#$key", "$ORIGIN.evil.example/entrar-na-casa#$key",
            "$ORIGIN@evil.example/entrar-na-casa#$key", "http://finder.temestudo.cloud/entrar-na-casa#$key",
            "$ORIGIN/entrar?voltar=/entrar-na-casa#$key", "$ORIGIN/entrar-na-casa?x=1#$key", "$ORIGIN/entrar-na-casa/x#$key",
            "$ORIGIN/entrar-na-casa#${key}a", "$ORIGIN/entrar-na-casa#short", "$ORIGIN/entrar-na-casa", "$link\n",
            "finder://entrar-na-casa?chave=$key&casa=x", "finder://outra?chave=$key",
        )) {
            val opened = opened()
            assertEquals(other, 404, opened.open(other).getInt("refused"))
            assertEquals(404, opened.enter({}) {}.getInt("refused"))
        }
        assertEquals(1, seen.size)
    }

    @Test fun aRefusedLinkSaysOnlyItsStatusAndOneThatDidNotAnswerIsAskedAgain() {
        for (status in listOf(404, 429)) {
            answers["/api/tv/casa-convite"] = status to """{"error":"x"}"""
            assertEquals("""{"refused":$status}""", opened().open(link).toString())
        }
        answers["/api/tv/casa-convite"] = 503 to ""
        val later = opened()
        assertThrows(IOException::class.java) { later.open(link) }
        // Trying again asks with the same key, which the screens do not have.
        answers["/api/tv/casa-convite"] = 200 to """{"name":"Casa do Bruno","household":"casa-do-bruno"}"""
        assertEquals("Casa do Bruno", later.open(null).getString("name"))
        assertEquals(key, JSONObject(seen.last().body).getString("chave"))
        later.forget()
        assertEquals(404, later.open(null).getInt("refused"))
    }

    @Test fun aLinkOfAnotherCasaSaysThatEnteringLeavesThisOneAndLeavesItOnlyOnceInside() {
        join("sitio")
        val opened = opened()
        assertTrue(opened.open(link).getBoolean("leaves"))
        // Cancelled meanwhile: she stays where she is, and may try the same link again.
        answers["/api/tv/casa-entrar"] = 404 to ""
        assertEquals(404, opened.enter({ store.signOut() }) { store.acceptGrant(it) }.getInt("refused"))
        assertEquals("old", store.deviceToken())
        answers["/api/tv/casa-entrar"] = 200 to """{"deviceToken":"new"}"""
        opened.enter({ assertEquals("old", store.deviceToken()); store.signOut() }) { store.acceptGrant(it) }
        assertEquals("new", store.deviceToken())
    }

    @Test fun closingThePageWhileItEntersLeavesThisDeviceWhereItIs() {
        join("sitio")
        val opened = opened()
        opened.open(link)
        whileEntering = opened::forget
        assertEquals(404, opened.enter({ error("left") }) { error("connected") }.getInt("refused"))
        assertEquals("old", store.deviceToken())
        // The access it was given is given back.
        assertEquals("/api/tv/sair", seen.last().path)
        assertEquals("Bearer new", seen.last().bearer)
    }

    @Test fun aLinkOfTheCasaSheIsInSaysSoInALaterLaunchToo() {
        join("casa-do-bruno")
        assertTrue(opened().open(link).getBoolean("here"))
        val later = HouseholdLink(client, FinderStore(app, key = { sealing }), false).open(link)
        assertTrue(later.getBoolean("here"))
        assertFalse(later.getBoolean("leaves"))
    }

    @Test fun anAccessThisDeviceCouldNotKeepLeavesTheCasasList() {
        val opened = opened()
        opened.open(link)
        assertThrows(IllegalStateException::class.java) { opened.enter({}) { error("full") } }
        assertEquals("Bearer new", seen.last().bearer)
        assertEquals("/api/tv/sair", seen.last().path)
        assertFalse(seen.last().body.contains(key))
    }

    private fun view(link: String) = Intent(Intent.ACTION_VIEW, Uri.parse(link))
    private fun activity(intent: Intent) = Robolectric.buildActivity(Activity::class.java, intent).get()

    @Test fun theLinkOpensTheAppOnceAndRecentsOrARestoreDoesNotBringItBack() {
        for (address in listOf(link, "finder://entrar-na-casa?chave=$key")) {
            val opened = activity(view(address))
            HouseholdLinkActivity().onCreate(opened, null)
            assertEquals(address, opened.intent.dataString)
            opened.forgetHouseholdLink()
            assertNull(opened.intent.data)

            val restored = activity(view(address))
            HouseholdLinkActivity().onCreate(restored, Bundle())
            assertNull(restored.intent.data)
            val recents = activity(view(address).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
            HouseholdLinkActivity().onCreate(recents, null)
            assertNull(recents.intent.data)

            val loading = activity(Intent("launch"))
            loading.keepHouseholdLink(view(address))
            assertEquals(address, loading.intent.dataString)
        }
        val film = activity(view("$ORIGIN/filme/tt9000102"))
        HouseholdLinkActivity().onCreate(film, Bundle())
        assertEquals("$ORIGIN/filme/tt9000102", film.intent.dataString)
    }

    @Test fun whatIsCopiedIsMarkedAsASecret() {
        copySecret("uma senha", app)
        val clip = app.getSystemService(ClipboardManager::class.java).primaryClip!!
        assertEquals("uma senha", clip.getItemAt(0).text)
        assertTrue(clip.description.extras.getBoolean("android.content.extra.IS_SENSITIVE"))
    }
}
