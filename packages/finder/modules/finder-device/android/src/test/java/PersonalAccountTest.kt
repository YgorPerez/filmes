package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.net.Uri
import javax.crypto.KeyGenerator
import okhttp3.HttpUrl.Companion.toHttpUrl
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
import org.robolectric.Robolectric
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

    @Test fun brokenAniListDownloadsDiscardAnyPriorSelectionBeforeUpload() {
        val file = ImportFile()
        val partial = """{"user":{"name":"private"},"messages":["private"],"activity":[]}"""
        for (data in listOf(
            partial, "\uFEFF$partial",
            """{"lists":[{"series_type":0,"series_id":123,"progress":1e400}]}""",
            """{"lists":[{"series_type":0,"series_id":123,"score":1e400}]}""",
            """{"user":{"score_type":1e400},"lists":[]}""",
        )) {
            val prior = JSONObject(file.select("ok.csv", "Title,Year".toByteArray()))
            assertThrows(Exception::class.java) { file.select("partial.csv", data.toByteArray()) }
            assertThrows(IllegalArgumentException::class.java) { file.upload(prior) }
        }
    }

    @Test fun onlySingleBoundedAnimeXmlLeavesThePickerForGzip() {
        fun gzip(text: String): ByteArray {
            val out = java.io.ByteArrayOutputStream()
            java.util.zip.GZIPOutputStream(out).use { it.write(text.toByteArray()) }
            return out.toByteArray()
        }
        val file = ImportFile()
        val xml = "<myanimelist><anime><series_animedb_id>123</series_animedb_id><my_status>2</my_status></anime></myanimelist>"
        val valid = gzip(xml)
        val json = """{"lists":[],"messages":["private"]}"""
        for (bad in listOf(
            gzip(json), valid + gzip(json), valid + json.toByteArray(), gzip(xml + json),
            gzip("<myanimelist>$json<anime/></myanimelist>"), gzip("<other/>"), gzip("<myanimelist>"), valid.copyOf(valid.size - 1),
            gzip("<myanimelist>" + " ".repeat(20 * 1024 * 1024) + "</myanimelist>"),
        )) {
            val prior = JSONObject(file.select("list.xml.gz", valid))
            assertThrows(Exception::class.java) { file.select("renamed.csv", bad) }
            assertThrows(IllegalArgumentException::class.java) { file.upload(prior) }
        }
        val selected = JSONObject(file.select("renamed.txt", valid))
        assertEquals("lista.xml", selected.getString("original"))
        val body = Buffer().also(requireNotNull(file.upload(selected))::writeTo).readUtf8()
        assertTrue(body.contains("<my_status>Completed</my_status>"))
    }

    @Test fun onlyListFieldsReachPreviewOrTransferFromPlainAndCompressedXml() {
        val file = ImportFile()
        val json = """{"messages":["private"]}"""
        val xml = """<?xml version="1.0" encoding="UTF-8"?>
            <myanimelist>
              <myinfo><user_export_type>1</user_export_type></myinfo>
              <anime>
                <series_animedb_id>123</series_animedb_id>
                <series_title><![CDATA[private & title]]></series_title>
                <my_status><![CDATA[Plan to Watch]]></my_status>
                <my_score>8</my_score><my_start_date>2024-02-29</my_start_date>
                <messages>$json</messages><my_comments>private</my_comments>
              </anime>
              <manga><manga_title>private</manga_title></manga>
            </myanimelist><!--private-->"""
        for (compressed in listOf(false, true)) {
            fun encode(text: String): ByteArray {
                if (!compressed) return text.toByteArray()
                val out = java.io.ByteArrayOutputStream()
                java.util.zip.GZIPOutputStream(out).use { it.write(text.toByteArray()) }
                return out.toByteArray()
            }
            val selected = JSONObject(file.select("private.csv", encode(xml)))
            val body = Buffer().also(requireNotNull(file.upload(selected))::writeTo).readUtf8()
            assertFalse(body.contains("private"))
            assertFalse(body.contains("messages"))
            assertTrue(body.contains("<user_export_type>1</user_export_type>"))
            assertTrue(body.contains("<series_animedb_id>123</series_animedb_id>"))
            assertTrue(body.contains("<my_status>Plan to Watch</my_status>"))
            assertTrue(body.contains("<my_score>8</my_score>"))
            assertTrue(body.contains("<my_start_date>2024-02-29</my_start_date>"))
            assertTrue(body.contains("<manga/>"))
            for (bad in listOf(xml + json, xml.replace(">8<", ">$json<"),
                xml.replace("Plan to Watch", "private"), xml.replace("2024-02-29", "private"))) {
                assertThrows(Exception::class.java) { file.select("renamed.txt", encode(bad)) }
                assertThrows(IllegalArgumentException::class.java) { file.upload(selected) }
            }
        }
    }

    @Test fun rejectEncodedAndNestedAccountsBeforePreviewOrTransfer() {
        val file = ImportFile()
        val account = """{"messages":["private"],"lists":[]}"""
        for (bytes in listOf(
            byteArrayOf(-1, -2) + account.toByteArray(Charsets.UTF_16LE),
            account.toByteArray(Charsets.UTF_16BE),
            "[$account]".toByteArray(),
            JSONObject.quote(account).toByteArray(),
            "T\u00edtulo\r\nMar\u00e9 Baixa\r\n$account".toByteArray(),
            "T\u00edtulo\r\n[REC]\r\n$account".toByteArray(charset("windows-1252")),
            "Title,Year\nCais,2025\n${JSONObject.quote(account)}".toByteArray(),
            ("\uFFFD" + account).toByteArray(),
            """[{"id":{"tvdb":1},"extra":$account}]""".toByteArray(),
            """{"movies":[],"more":{"messages":["private"]}}""".toByteArray(),
            """{"movies":[]} $account""".toByteArray(),
            """{"shows":[$account]}""".toByteArray(),
            byteArrayOf(0, 65, 44, 65),
        )) {
            val prior = JSONObject(file.select("ok.csv", "Title,Year".toByteArray()))
            assertThrows(Exception::class.java) { file.select("private.csv", bytes) }
            assertThrows(IllegalArgumentException::class.java) { file.upload(prior) }
        }
    }

    @Test fun tvTimeAndSpreadsheetExportsRemainIntact() {
        val file = ImportFile()
        for (bytes in listOf(
            """[{"id":{"tvdb":123},"seasons":[]}]""".toByteArray(),
            """{"shows":[{"show":{"ids":{"imdb":"tt9050701"}},"user_rating":8}]}""".toByteArray(),
            "T\u00edtulo\r\nMar\u00e9 Baixa".toByteArray(charset("windows-1252")),
            "T\u00edtulo\r\n[REC]".toByteArray(charset("windows-1252")),
            "T\u00edtulo\r\n[REC]".toByteArray(),
            "Title,Year\nCaf\u00e9,2025".toByteArray(charset("windows-1252")),
        )) {
            val metadata = JSONObject(file.select("export", bytes))
            val body = Buffer().also(requireNotNull(file.upload(metadata))::writeTo)
            assertTrue(body.indexOf(okio.ByteString.of(*bytes)) >= 0)
        }
    }

    @Test fun pickerRefusalsExposeOnlyFixedCodes() {
        for ((bytes, code) in listOf(
            byteArrayOf(31, -117, 0) to "anime_gzip",
            "{\"lists\":[\"private\"".toByteArray() to "anime_json",
            "<myanimelist>private".toByteArray() to "anime_xml",
        )) {
            val error = assertThrows(ImportRefusal::class.java) { ImportFile().select("private.csv", bytes) }
            assertEquals(code, error.code)
            assertFalse(error.toString().contains("private"))
        }
    }

    @Test fun simklBackupsRemainIntact() {
        val file = ImportFile()
        val data = """{"movies":[],"anime":[{"title":"Example"}]}"""
        val metadata = JSONObject(file.select("simkl.json", data.toByteArray()))
        val body = Buffer().also(requireNotNull(file.upload(metadata))::writeTo).readUtf8()
        assertTrue(body.contains(data))
    }

    @Test fun onlyAniListMarksLeaveThePhone() {
        val file = ImportFile()
        val data = """{"user":{"score_type":3,"name":"private"},"lists":[{"series_type":0,"series_id":123,"notes":"private","score":4}],"messages":["private"]}"""
        val metadata = JSONObject(file.select("private.json", data.toByteArray()))
        val body = Buffer().also(requireNotNull(file.upload(metadata))::writeTo).readUtf8()
        assertFalse(body.contains("private"))
        assertTrue(body.contains("score_type"))
        assertTrue(body.contains("series_id"))
    }

    @Test fun fullSizeExportStaysBelowGatewayLimitAndUsesPersonalBearer() {
        val site = site()
        val file = ImportFile()
        val phone = PersonalAccount(site.client, records, file)
        phone.start()
        phone.poll()
        phone.poll()
        site.routes["/api/pessoal/importar"] = mutableListOf(200 to "{}")
        val bytes = ByteArray(20 * 1024 * 1024) { 65 }
        "Title,Year\n".toByteArray().copyInto(bytes)
        val metadata = JSONObject(file.select("seen.csv", bytes)).put("person", "bruno").put("action", "preview")
        assertEquals(200, phone.act("importar", metadata.toString()).first)
        val (_, bearer, body) = site.seen.last()
        assertEquals("Bearer access-1", bearer)
        assertTrue(body.length in bytes.size until 25 * 1024 * 1024)
        assertTrue(body.contains("application/octet-stream"))
        assertTrue(body.contains(metadata.toString()))
        file.clear()
        assertThrows(IllegalArgumentException::class.java) { phone.act("importar", metadata.toString()) }
    }

    @Test fun pendingEditsRequireFreshVerificationAndSurviveLeavingTheHousehold() {
        val site = site()
        val phone = PersonalAccount(site.client, records)
        phone.start()
        phone.poll()
        phone.poll()
        site.routes["/api/pessoal/perfil"] = mutableListOf(
            200 to """{"profile":{"handle":"bruno"}}""", 200 to """{"profile":{"handle":"bruno"}}""",
        )
        val ask = JSONObject().put("person", "bruno")
        assertThrows(IllegalArgumentException::class.java) { phone.edits(ask) }
        phone.read("perfil")
        phone.edits(JSONObject("""{"person":"bruno","rows":[{"id":"one"}]}"""))
        val restarted = PersonalAccount(site.client, records)
        assertThrows(IllegalArgumentException::class.java) { restarted.edits(ask) }
        restarted.read("perfil")
        val store = FinderStore(app, key = { key })
        assertTrue(store.pendingSync())
        store.signOut()
        assertEquals(1, restarted.edits(ask).getJSONArray("rows").length())
        restarted.signOut()
        assertTrue(store.pendingSync())
        assertThrows(IllegalArgumentException::class.java) { restarted.edits(ask) }
    }

    @Test fun accountZipNeedsSeparateApprovalAndNeverReplacesThePhoneLogin() {
        val site = site()
        val phone = PersonalAccount(site.client, records)
        phone.start()
        phone.poll()
        phone.poll()
        val backup = JSONObject().put("action", "backup").put("person", "bruno")
        assertEquals(403, phone.zip(backup, null).first)
        site.routes.putAll(site().routes)
        site.routes["/oauth/token"] = mutableListOf(200 to tokens(2))
        site.routes["/api/pessoal/pacote"] = mutableListOf(200 to """{"person":"bruno","content":"UEsD"}""")
        phone.startZip()
        assertEquals("done", phone.pollZip())
        val output = java.io.ByteArrayOutputStream()
        assertEquals("saved", CsvExport("bruno", "zip").save({ phone.zip(backup, null) }, { output }, {}))
        assertEquals(listOf<Byte>(80, 75, 3), output.toByteArray().toList())
        assertEquals("Bearer access-1", site.seen.last().second)
        phone.clearZip()
        assertEquals("/oauth/revoke", site.seen.last().first)
        assertEquals("token=access-2", site.seen.last().third)
        assertEquals(403, phone.zip(backup, null).first)
    }

    @Test fun csvOnlyUsesTheCurrentVerifiedProfile() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        val body = JSONObject().put("person", "bruno").put("format", "imdb")
        site.routes["/api/pessoal/perfil"] = mutableListOf(
            200 to """{"profile":{"handle":"bruno"}}""", 200 to """{"profile":{"handle":"ana"}}""",
        )
        val path = "/api/pessoal/exportar"
        site.routes[path] = mutableListOf(200 to "csv")
        assertEquals(403, account.exportCsv(body).first)
        account.read("perfil")
        assertEquals(200, account.exportCsv(body).first)
        account.read("perfil")
        assertEquals(403, account.exportCsv(body).first)
        assertEquals(Triple(path, "Bearer access-1", body.toString()), site.seen.single { it.first == path })
    }

    @Test fun personalProgressRequiresThePhoneGrant() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        val show = mapOf("id" to "tt9050701")
        assertEquals(401, account.read("progresso", show).first)
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/progresso"] = mutableListOf(200 to """{"next":"T1E2"}""")
        site.routes["/api/pessoal/marcar"] = mutableListOf(200 to """{"undo":"receipt"}""")
        assertEquals(200, account.read("progresso", show).first)
        assertEquals("tt9050701", site.urls.last().queryParameter("id"))
        assertEquals(200, account.act("marcar", """{"upTo":"tt9050713"}""").first)
        assertEquals("Bearer access-1", site.seen.last().second)
    }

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
        assertFalse(records.read(DeviceRecord.PERSONAL)!!.isEmpty())

        site.routes["/api/pessoal/perfil"] = mutableListOf(200 to """{"person":"bruno"}""")
        assertEquals(200 to """{"person":"bruno"}""", account.read("perfil"))
        assertEquals("Bearer access-1", site.seen.last().second)

        site.routes["/api/pessoal/feed"] = mutableListOf(200 to """{"items":[],"next":null}""", 200 to """{"items":[],"next":null}""")
        site.routes["/api/pessoal/resenhas"] = mutableListOf(200 to """{"items":[],"next":null}""")
        assertEquals(200, account.read("feed").first)
        assertEquals(200, account.read("resenhas").first)
        // The Feed's blocks, and a page of one (#2960).
        site.routes["/api/pessoal/bloco"] = mutableListOf(200 to """{"block":{"watches":[]}}""")
        assertEquals(200, account.read("feed", mapOf("blocos" to "1")).first)
        assertEquals("1", site.urls.last().queryParameter("blocos"))
        assertEquals(200, account.read("bloco", mapOf("de" to "ana", "id" to "semana-2026-11-16")).first)
        // Para ver, with every word of its address (#3684).
        site.routes["/api/pessoal/para-ver"] = mutableListOf(200 to """{"films":[],"total":0,"next":null}""")
        val asked = mapOf("situacao" to "comecados", "ordem" to "curtos", "tipo" to "serie", "sem-tipo" to "anime", "cursor" to "two")
        assertEquals(200, account.read("para-ver", asked).first)
        for ((word, value) in asked) assertEquals(value, site.urls.last().queryParameter(word))
        assertThrows(IllegalArgumentException::class.java) { account.read("seguir") }
    }

    /** The site's return to the app (#3198), with the state this phone asked with. */
    private fun back(asked: String, code: String = "one-use", state: String? = asked.toHttpUrl().queryParameter("state")) =
        "$ORIGIN/oauth/app?code=$code&state=$state&iss=$ORIGIN"

    @Test fun signsInWithTheCodeTheBrowserBringsBackEvenAfterAndroidEndedTheApp() {
        val site = site()
        site.routes["/oauth/token"] = mutableListOf(200 to tokens(1))
        val url = PersonalAccount(site.client, records).askBrowser().toHttpUrl()
        assertEquals("/oauth/authorize", url.encodedPath)
        assertEquals("$ORIGIN/oauth/app", url.queryParameter("redirect_uri"))
        assertEquals("finder", url.queryParameter("scope"))
        assertEquals("S256", url.queryParameter("code_challenge_method"))
        assertTrue(site.seen[0].third.contains("oauth/app") || site.seen[0].third.contains("oauth\\/app"))

        val restarted = PersonalAccount(site.client, records)
        assertEquals("done", restarted.comeBack(back(url.toString())))
        assertTrue(restarted.signedIn())
        val trade = "$ORIGIN/?${site.seen.last().third}".toHttpUrl()
        assertEquals("one-use", trade.queryParameter("code"))
        assertEquals("phone", trade.queryParameter("client_id"))
        // The proof key never went to the browser, only its SHA-256.
        val proof = trade.queryParameter("code_verifier")!!
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(proof.toByteArray())
        assertEquals(url.queryParameter("code_challenge"), java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest))
        assertFalse(url.toString().contains(proof))
        // Once: the same link again finds nothing waiting.
        assertEquals("none", restarted.comeBack(back(url.toString())))
        assertEquals(2, site.seen.size)
    }

    @Test fun aReturnThatComesBeforeTheScreensRunIsTheLinkTheyStartFrom() {
        val activity = Robolectric.buildActivity(Activity::class.java, Intent("launch")).get()
        val link = back("$ORIGIN/oauth/authorize?state=asked")
        activity.keepSignInReturn(Intent(Intent.ACTION_VIEW, Uri.parse(link)))
        assertEquals(link, activity.intent.dataString)
        // Any other link keeps its own way in.
        activity.keepSignInReturn(Intent(Intent.ACTION_VIEW, Uri.parse("$ORIGIN/filme/tt9000102")))
        assertEquals(link, activity.intent.dataString)
    }

    @Test fun aReturnThisPhoneDidNotAskForChangesNothing() {
        val site = site()
        site.routes["/oauth/token"] = mutableListOf(200 to tokens(1))
        val account = PersonalAccount(site.client, records)
        assertEquals("none", account.comeBack("$ORIGIN/oauth/app?code=theirs&state=theirs"))
        val url = account.askBrowser()
        assertEquals("none", account.comeBack(back(url, state = "theirs")))
        assertEquals("none", account.comeBack("$ORIGIN/oauth/app?code=theirs"))
        assertEquals("none", account.comeBack(back(url).replace(ORIGIN, "https://evil.example")))
        assertEquals("none", account.comeBack("not a link"))
        assertEquals(1, site.seen.size)
        // Hers still waits.
        assertEquals("done", account.comeBack(back(url)))
    }

    @Test fun aReturnThatIsLateOrRefusedSignsNoOneIn() {
        val site = site()
        var clock = 0L
        val account = PersonalAccount(site.client, records) { clock }
        val late = account.askBrowser()
        clock += 10 * 60_000L
        assertEquals("expired", account.comeBack(back(late)))
        assertEquals(1, site.seen.size)

        site.routes["/oauth/register"] = MutableList(4) { 201 to """{"client_id":"phone"}""" }
        site.routes["/oauth/token"] = mutableListOf(400 to """{"error":"invalid_grant"}""")
        assertEquals("expired", account.comeBack(back(account.askBrowser())))
        val refused = account.askBrowser()
        assertEquals("expired", account.comeBack(back(refused).replace("code=one-use", "error=access_denied")))
        // The code typed by hand takes its place.
        val given = account.askBrowser()
        account.start()
        assertEquals("none", account.comeBack(back(given)))
        assertFalse(account.signedIn())
    }

    /** A phone in a Casa where [lockedPerson] has a PIN, with the Conta of bruno signed in (#3198). */
    private inner class SharedPhone(
        lockedPerson: String? = "bruno", val token: String = "casa", now: () -> Long = System::currentTimeMillis,
    ) {
        val site = site()
        val store = FinderStore(app, now) { key }
        val requests = FinderRequests(site.client, store)
        val account get() = PersonalAccount(site.client, records)

        init {
            site.routes["/oauth/register"] = MutableList(4) { 201 to """{"client_id":"phone"}""" }
            site.routes["/oauth/token"] = MutableList(4) { 200 to tokens(it + 1) }
            site.routes["/oauth/revoke"] = MutableList(4) { 200 to "" }
            site.routes["/api/pessoal/perfil"] = MutableList(8) { 200 to """{"profile":{"handle":"bruno"}}""" }
            store.pair(token)
            site.routes["/api/tv/perfis"] = mutableListOf(200 to roster(lockedPerson))
            signIn()
            requests.request("perfis", token)
        }

        /** As the site answers: only a locked profile has the field. */
        fun roster(lockedPerson: String?) = JSONObject().put("household", "home").put("profiles", org.json.JSONArray(
            listOf("bruno", "caio").map { JSONObject().put("person", it).put("membership", it).put("locked", if (it == lockedPerson) true else null) },
        )).toString()

        fun signIn() = account.let { assertEquals("done", it.comeBack(back(it.askBrowser()))) }

        fun assertAsksTheBrowserAgain() {
            assertFalse(account.signedIn())
            val asked = site.seen.size
            val opened = account
            assertEquals(401, opened.read("perfil").first)
            assertEquals(401, opened.act("favoritos", "{}").first)
            assertEquals(null, opened.siteLink("/casas"))
            assertEquals(null, opened.reader())
            assertEquals(asked, site.seen.size)
            signIn()
            assertTrue(account.signedIn())
            assertEquals(200, account.read("perfil").first)
        }
    }

    @Test fun leavingTheCasaAsksTheBrowserAgainForAContaWhoseProfileHasAPin() {
        val phone = SharedPhone()
        assertTrue(phone.account.signedIn())
        assertEquals(200, phone.account.read("perfil").first)
        phone.requests.disconnect()
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun anAdminDisconnectingThePhoneAsksTheBrowserAgainForAContaWhoseProfileHasAPin() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.site.routes["/api/tv/administrar"] = mutableListOf(200 to """{"signedOut":true}""")
        phone.requests.request("administrar", phone.token, """{"action":"disconnect"}""")
        assertEquals(null, phone.store.deviceToken())
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun aCasaTokenThatEndedAsksTheBrowserAgainForAContaWhoseProfileHasAPin() {
        // Her Conta was never read here, so which profile is hers is not known: any PIN in the Casa counts.
        for (known in listOf(true, false)) {
            val phone = SharedPhone()
            if (known) phone.account.read("perfil")
            phone.site.routes["/api/tv/perfis"] = mutableListOf(401 to "")
            phone.requests.request("perfis", phone.token)
            assertEquals(null, phone.store.deviceToken())
            phone.assertAsksTheBrowserAgain()
            phone.store.signOut()
        }
    }

    @Test fun thePinStillCountsAfterItOpenedHerProfileAndAfterAnotherCasa() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.site.routes["/api/tv/desbloquear"] = mutableListOf(200 to """{"unlock":"9999999999999.proof"}""")
        phone.requests.request("desbloquear", phone.token, """{"person":"bruno","pin":"1234"}""")
        phone.store.rememberLocks(phone.token, phone.store.bearer(phone.token), JSONObject(phone.roster(null)))
        phone.store.signOut()
        assertFalse(phone.account.signedIn())
        phone.store.pair("other")
        phone.store.rememberLocks("other", "other", JSONObject("""{"household":"other","profiles":[{"person":"caio"}]}"""))
        phone.store.signOut()
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun aContaConfirmedInsideTheCasaIsAskedAgainOnceItLeaves() {
        val phone = SharedPhone()
        phone.signIn()
        phone.account.read("perfil")
        phone.store.signOut()
        phone.assertAsksTheBrowserAgain()
        // Confirmed with no Casa around it, it stays.
        phone.store.signOut()
        assertTrue(phone.account.signedIn())
    }

    @Test fun aContaWithNoPinInTheCasaStaysWhenThePhoneLeavesIt() {
        val phone = SharedPhone(lockedPerson = "caio")
        phone.account.read("perfil")
        phone.store.signOut()
        assertTrue(phone.account.signedIn())
        assertEquals(200, phone.account.read("perfil").first)
    }

    private fun roster(vararg people: String, pin: String? = null) = JSONObject().put("household", "other").put("profiles",
        org.json.JSONArray(people.map { JSONObject().put("person", it).put("membership", it).put("locked", if (it == pin) true else null) }))

    @Test fun anotherCasaKeepsAContaWaitingAndEndsTheSignInThatWaited() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.signOut()
        val asked = phone.account.askBrowser()
        phone.store.pair("other")
        assertFalse(phone.account.signedIn())
        phone.store.rememberLocks("other", "other", roster("caio"))
        assertFalse(phone.account.signedIn())
        assertEquals(401, phone.account.read("perfil").first)
        assertEquals("none", phone.account.comeBack("$ORIGIN/oauth/app?state=${asked.toHttpUrl().queryParameter("state")}"))
        assertEquals("none", phone.account.comeBack(back(asked)))
        // Confirmed there, it opens there.
        phone.signIn()
        assertTrue(phone.account.signedIn())
    }

    @Test fun herProfilesPinInACasaOpensTheContaThereAndItWaitsAgainAfter() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.signOut()
        phone.store.pair("again")
        // A Casa where anyone opens her profile asks nothing, so it does not count.
        phone.store.rememberLocks("again", "again", roster("bruno", "caio"))
        assertFalse(phone.account.signedIn())
        phone.store.rememberLocks("again", "again", roster("bruno", "caio", pin = "bruno"))
        assertTrue(phone.account.signedIn())
        phone.store.signOut()
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun leavingTheCasasListMakesTheContaWaitWhileThePhoneStays() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.rememberLocks(phone.token, phone.token, roster("caio"))
        phone.assertAsksTheBrowserAgain()
        phone.store.rememberLocks(phone.token, phone.token, roster("caio"))
        assertTrue(phone.account.signedIn())
    }

    /** What a version before the mark left: tokens, and nothing that says whether they may open. */
    private fun forgetMark() = JSONObject(records.read(DeviceRecord.PERSONAL)!!).let {
        it.remove("opens")
        it.remove("person")
        records.write(DeviceRecord.PERSONAL, it.toString())
    }

    @Test fun aContaFromAnOlderVersionWaitsWithNoCasa() {
        val phone = SharedPhone()
        phone.store.signOut()
        forgetMark()
        assertFalse(phone.account.signedIn())
        phone.store.pair("other")
        phone.store.rememberLocks("other", "other", roster("caio"))
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun aContaFromAnOlderVersionStaysOpenInItsCasaAndAfterOneWithoutAPin() {
        for (pin in listOf(null, "bruno")) {
            val phone = SharedPhone(pin)
            forgetMark()
            assertTrue(phone.account.signedIn())
            phone.account.read("perfil")
            phone.store.signOut()
            assertEquals(pin == null, phone.account.signedIn())
        }
    }

    /** What the site answers the trade of a phone that asked for a Casa (#3199). */
    private fun connected(household: Any? = JSONObject().put("deviceToken", "hers.secret").put("id", "abc")) =
        JSONObject(tokens(1)).put("person", "bruno").put("household", household ?: JSONObject.NULL).toString()

    /** "Continuar com a minha Conta" on a phone in no Casa, as DeviceModule does it. */
    private fun tapOnce(site: Site, store: FinderStore, answer: String): String {
        site.routes["/oauth/register"] = mutableListOf(201 to """{"client_id":"phone"}""")
        site.routes["/oauth/token"] = mutableListOf(200 to answer)
        val account = PersonalAccount(site.client, records)
        val asked = account.askBrowser(store.canPair())
        return account.comeBack(back(asked)) { store.acceptGrant(it) }
    }

    @Test fun oneConfirmationOpensTheContaAndPutsThePhoneInHerCasa() {
        val site = site()
        val store = FinderStore(app, key = { key })
        assertEquals("done", tapOnce(site, store, connected()))
        assertEquals("sim", PersonalAccount(site().client, records).askBrowser(casa = true).toHttpUrl().queryParameter("casa"))
        assertEquals("hers.secret", store.deviceToken())
        val account = PersonalAccount(site.client, records)
        assertTrue(account.signedIn())
        // Known from the first moment, so only her own PIN counts for her Conta.
        assertEquals("bruno", account.person())
        store.rememberLocks("hers.secret", "hers.secret", roster("bruno", "caio", pin = "caio"))
        store.signOut()
        assertTrue(account.signedIn())
        assertEquals(null, store.deviceToken())
    }

    @Test fun herPinStillGuardsTheContaAfterOneConfirmationConnectedTheCasa() {
        val site = site()
        val store = FinderStore(app, key = { key })
        tapOnce(site, store, connected())
        store.rememberLocks("hers.secret", "hers.secret", roster("bruno", "caio", pin = "bruno"))
        assertTrue(store.locked("bruno"))
        assertFalse(store.using("bruno"))
        val account = PersonalAccount(site.client, records)
        assertTrue(account.signedIn())
        store.signOut()
        assertFalse(account.signedIn())
        assertEquals(null, account.person())
        // A new confirmation opens it, and with no Casa any more it brings none.
        assertEquals("unpaired", tapOnce(site, store, connected(household = null)))
        assertTrue(account.signedIn())
        assertEquals(null, store.deviceToken())
    }

    @Test fun oneConfirmationInPlaceOfAContaThatWaitedOpensOnlyTheNewOne() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.signOut()
        assertFalse(phone.account.signedIn())
        assertEquals("done", tapOnce(phone.site, phone.store, connected().replace("bruno", "caio")))
        assertEquals("caio", phone.account.person())
        assertEquals("hers.secret", phone.store.deviceToken())
    }

    @Test fun aPhoneThatACasaCannotTakeSignsInAlone() {
        val phone = SharedPhone(lockedPerson = null)
        // In a Casa already: it asks for none, and takes none that comes all the same.
        assertFalse(phone.store.canPair())
        assertEquals("done", tapOnce(phone.site, phone.store, connected()))
        assertEquals("casa", phone.store.deviceToken())
        assertEquals(null, phone.site.urls.last().queryParameter("casa"))
        // The Casa could not be kept: she is in all the same.
        phone.store.signOut()
        phone.site.routes["/oauth/register"] = mutableListOf(201 to """{"client_id":"phone"}""")
        phone.site.routes["/oauth/token"] = mutableListOf(200 to connected())
        val account = phone.account
        assertEquals("unpaired", account.comeBack(back(account.askBrowser(casa = true))) { error("Not kept") })
        // The access nothing kept leaves the Casa's list.
        assertEquals(Triple("/api/tv/sair", "Bearer hers.secret", "{}"), phone.site.seen.last())
        assertTrue(account.signedIn())
        // A site from before it says nothing of a Casa.
        assertEquals("done", tapOnce(phone.site, phone.store, tokens(1)))
        assertEquals(null, phone.store.deviceToken())
    }

    @Test fun theCodeConnectsHerCasaTooAndOnlyWhenThePhoneAsked() {
        var site = site()
        val store = FinderStore(app, key = { key })
        fun byCode(casa: Boolean, connect: (JSONObject) -> Unit): String {
            // Each answer of the fake site is good once.
            site = site()
            val account = PersonalAccount(site.client, records)
            site.routes["/oauth/token"] = mutableListOf(200 to connected())
            account.start(casa)
            assertEquals(casa, site.seen.last().third.contains("casa=sim"))
            return account.poll(connect)
        }
        // In a Casa already: it asks for none, and takes none that comes all the same.
        assertEquals("done", byCode(false) { error("Not asked for") })
        // The Casa could not be kept: she is in, and the access leaves the Casa's list.
        assertEquals("unpaired", byCode(true) { error("Not kept") })
        assertEquals(Triple("/api/tv/sair", "Bearer hers.secret", "{}"), site.seen.last())
        val account = PersonalAccount(site.client, records)
        assertTrue(account.signedIn())
        assertEquals("done", byCode(store.canPair()) { store.acceptGrant(it) })
        assertEquals("hers.secret", store.deviceToken())
        assertEquals("bruno", account.person())
    }

    @Test fun aCasaEnteredByItsPasswordMeanwhileEndsTheConfirmationWithItsCasa() {
        val site = site()
        val store = FinderStore(app, key = { key })
        val account = PersonalAccount(site.client, records)
        val asked = account.askBrowser(store.canPair())
        store.pair("other")
        assertEquals("none", account.comeBack(back(asked)) { error("Not asked for") })
        assertEquals("other", store.deviceToken())
        assertFalse(account.signedIn())
    }

    /** Opens the page that edits [person], as the app does from the picker and from Ajustes. */
    private fun SharedPhone.manage(person: String, locked: String? = "bruno") {
        site.routes["/api/tv/perfis"] = mutableListOf(200 to roster(locked))
        requests.request("perfis", token)
        site.routes["/api/tv/administrar"] = mutableListOf(200 to """{"code":"ABC","proof":"proof"}""")
        requests.request("administrar", token, """{"action":"start","personal":"$person"}""")
    }

    private fun SharedPhone.choose(person: String, pin: Boolean) {
        if (pin) {
            site.routes["/api/tv/desbloquear"] = mutableListOf(200 to """{"unlock":"9999999999999.proof"}""")
            requests.request("desbloquear", token, """{"person":"$person","pin":"1234"}""")
        }
        store.selectViewers(JSONObject("""{"household":"home","people":["$person"],"chooser":"$person"}"""))
    }

    @Test fun refusalStaysWithItsProfileWhileAnotherProfileIsOpen() {
        val phone = SharedPhone(lockedPerson = null)
        phone.choose("bruno", pin = false)
        phone.store.refusedCode(StartOutbox.newId())()
        val refusal = StartOutbox.newId()
        val delayed = phone.store.refusedCode(refusal)
        phone.choose("caio", pin = false)
        val other = StartOutbox.newId()
        phone.store.refusedCode(other)()
        delayed()
        assertEquals(other, phone.store.latestCode("caio").getString("code"))
        assertEquals(0, phone.store.latestCode("bruno").length())
        phone.choose("bruno", pin = false)
        assertEquals(refusal, phone.store.latestCode("bruno").getString("code"))
    }

    @Test fun reselectingTheSameProfileKeepsTheRefusalUntilSignOut() {
        val phone = SharedPhone(lockedPerson = null)
        phone.choose("bruno", pin = false)
        phone.store.refusedCode(StartOutbox.newId())()
        val refusal = StartOutbox.newId()
        val delayed = phone.store.refusedCode(refusal)
        phone.choose("bruno", pin = false)
        delayed()
        assertEquals(refusal, phone.store.latestCode("bruno").getString("code"))
        val afterLogout = phone.store.refusedCode(StartOutbox.newId())
        phone.account.signOut()
        phone.choose("bruno", pin = false)
        afterLogout()
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
    }

    @Test fun delayedRefusalCannotReplaceALaterPlayOnAnotherWorker() {
        val phone = SharedPhone(lockedPerson = null)
        phone.choose("bruno", pin = false)
        val delayed = phone.store.refusedCode(StartOutbox.newId())
        val player = FinderStore(app, key = { key })
        val latest = StartOutbox.newId()
        player.playCode(phone.token, "bruno", latest)()
        delayed()
        assertEquals(latest, phone.store.latestCode("bruno").getString("code"))
        val restarted = FinderStore(app, key = { key })
        restarted.rememberLocks(phone.token, restarted.bearer(phone.token), JSONObject(phone.roster(null)))
        restarted.selectViewers(JSONObject("""{"household":"home","people":["bruno"],"chooser":"bruno"}"""))
        assertEquals(latest, restarted.latestCode("bruno").getString("code"))

        val delayedPlay = player.playCode(phone.token, "bruno", StartOutbox.newId())
        val refusal = StartOutbox.newId()
        phone.store.refusedCode(refusal)()
        delayedPlay()
        assertEquals(refusal, phone.store.latestCode("bruno").getString("code"))
    }

    @Test fun signingOutOfTheAccountInvalidatesPendingCodesWhileTheCasaStaysPaired() {
        val phone = SharedPhone(lockedPerson = null)
        phone.choose("bruno", pin = false)
        val player = FinderStore(app, key = { key })
        player.playCode(phone.token, "bruno", StartOutbox.newId())()
        assertTrue(records.read(DeviceRecord.PLAYBACK_CODES) != null)
        val delayed = player.playCode(phone.token, "bruno", StartOutbox.newId())

        phone.account.signOut()
        assertEquals(phone.token, phone.store.deviceToken())
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
        delayed()
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
    }

    /** A play the server does not have yet. */
    private fun SharedPhone.plays() = StartOutbox.newId().also {
        store.starts.keep(JSONObject().put("id", it).put("timeline",
            JSONObject().put("day", java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString())))
    }
    private fun SharedPhone.told() = site.seen.filter { it.first == "/api/tv/desfecho" }
        .map { it.second to JSONObject(it.third).getJSONObject("start").getString("id") }
    private fun waiting() = mutableListOf<String>().also { ids ->
        StartOutbox(app).send { ids += it.getJSONObject("start").getString("id"); 503 }
    }

    @Test fun leavingTheCasaTriesItsStartsOnceByItsOwnAccessAndKeepsNone() {
        for (answer in listOf(204, 503)) {
            val phone = SharedPhone(lockedPerson = null)
            val start = phone.plays()
            phone.site.routes["/api/tv/desfecho"] = mutableListOf(answer to "")
            val finish = phone.requests.disconnect()
            // Gone before the network is asked, so leaving waits for nothing.
            assertEquals(emptyList<String>(), waiting())
            assertEquals(0, phone.told().size)
            phone.store.pair("other")
            finish()
            assertEquals(listOf("Bearer casa" to start), phone.told())
            assertEquals(emptyList<String>(), waiting())
            assertEquals("other", phone.store.deviceToken())
            phone.store.signOut()
        }
    }

    @Test fun withNoNetworkLeavingTriesOneStartAndStillEnds() {
        val phone = SharedPhone(lockedPerson = null)
        repeat(3) { phone.plays() }
        var tries = 0
        val offline = FinderRequests(OkHttpClient.Builder().addInterceptor { tries++; throw java.io.IOException() }.build(), phone.store)
        val tell = offline.leaveStarts()
        tell()
        assertEquals(1, tries)
        assertEquals(emptyList<String>(), waiting())
    }

    @Test fun anAccessTheSiteEndedLeavesNoStartForWhoeverPairsNext() {
        val phone = SharedPhone(lockedPerson = null)
        phone.plays()
        assertTrue(phone.store.revoke(phone.token))
        phone.store.pair("other")
        assertEquals(emptyList<String>(), waiting())
        assertEquals(0, phone.told().size)
    }

    @Test fun startsAnOlderVersionLeftAfterSigningOutAreNotOfTheNextCasa() {
        val phone = SharedPhone(lockedPerson = null)
        phone.store.signOut()
        phone.plays()
        phone.store.pair("other")
        assertEquals(emptyList<String>(), waiting())
    }

    /** A play an earlier launch left with no end, whose report the server has. */
    private fun SharedPhone.cutOff() = StartOutbox.newId().also { id ->
        StartOutbox(app, "earlier").run {
            keep(JSONObject().put("id", id).put("timeline", JSONObject()
                .put("day", java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString())
                .put("entries", org.json.JSONArray("[{\"type\":\"playing\"}]"))))
            send { 204 }
        }
    }

    @Test fun aCutOffPlayIsToldOnlyByTheAccessItWasPlayedWith() {
        for (answer in listOf(204, 503)) {
            val phone = SharedPhone(lockedPerson = null)
            val play = phone.cutOff()
            phone.site.routes["/api/tv/desfecho"] = mutableListOf(answer to "")
            val finish = phone.requests.disconnect()
            phone.store.pair("other")
            finish()
            assertEquals(listOf("Bearer casa" to play), phone.site.seen.filter { it.first == "/api/tv/desfecho" }
                .map { it.second to JSONObject(it.third).getJSONObject("cut").getString("id") })
            StartOutbox(app).send { throw AssertionError("$it") }
            phone.store.signOut()
        }
    }

    @Test fun anAccessTheSiteEndedLeavesNoCutOffPlay() {
        val phone = SharedPhone(lockedPerson = null)
        phone.cutOff()
        assertTrue(phone.store.revoke(phone.token))
        phone.store.pair("other")
        StartOutbox(app).send { throw AssertionError("$it") }
    }

    @Test fun signingOutOfTheAccountTriesItsStartsByTheCasaThatStays() {
        val phone = SharedPhone(lockedPerson = null)
        val start = phone.plays()
        val tell = phone.requests.leaveStarts()
        phone.account.signOut()
        tell()
        assertEquals(listOf("Bearer casa" to start), phone.told())
        assertEquals(emptyList<String>(), waiting())
    }

    @Test fun openingTheAppDropsACodeThatPassedItsSevenDays() {
        var time = 1000L
        val phone = SharedPhone(lockedPerson = null, now = { time })
        phone.store.playCode(phone.token, "bruno", StartOutbox.newId())()
        time += 7 * 86400000L
        FinderStore(app, now = { time }, key = { key }).expireCodes()
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
    }

    @Test fun onlyTheOpenProfileRecoversItsLatestCode() {
        var time = 1000L
        val phone = SharedPhone(lockedPerson = null, now = { time })
        phone.choose("bruno", pin = false)
        val first = StartOutbox.newId()
        val next = StartOutbox.newId()
        phone.store.playCode(phone.token, "bruno", first)()
        phone.store.playCode(phone.token, "bruno", next)()
        phone.choose("caio", pin = false)
        assertEquals(0, phone.store.latestCode("bruno").length())
        assertEquals(0, phone.store.latestCode("caio").length())
        phone.choose("bruno", pin = false)
        assertEquals(next, phone.store.latestCode("bruno").getString("code"))
        time += 7 * 86400000L
        val reopened = FinderStore(app, now = { time }, key = { key })
        reopened.rememberLocks(phone.token, reopened.bearer(phone.token), JSONObject(phone.roster(null)))
        reopened.selectViewers(JSONObject("""{"household":"home","people":["bruno"],"chooser":"bruno"}"""))
        assertEquals(0, reopened.latestCode("bruno").length())
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
        phone.store.playCode(phone.token, "bruno", first)()
        phone.store.signOut()
        phone.store.playCode(phone.token, "bruno", next)()
        assertEquals(null, records.read(DeviceRecord.PLAYBACK_CODES))
    }

    private fun SharedPhone.approvals() = site.seen.count { it.first == "/api/pessoal/autorizar-perfil" }

    @Test fun theContaApprovesByItselfOnlyTheProfileInUse() {
        val phone = SharedPhone()
        val account = phone.account
        account.read("perfil")
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        // From the picker nobody is in, whatever the screen says.
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(account, "tv", null))
        assertEquals(null, phone.requests.approveSelf(account, "tv", "bruno"))
        // Choosing it without its PIN does not open it.
        phone.choose("bruno", pin = false)
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(account, "tv", "bruno"))
        // Someone else's profile in use says nothing of hers.
        phone.choose("caio", pin = false)
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(account, "tv", "caio"))
        assertEquals(null, phone.requests.approveSelf(account, "tv", "bruno"))
        assertEquals(0, phone.approvals())
        // With its PIN she is in it, and Ajustes reading the profiles again changes nothing.
        phone.choose("bruno", pin = true)
        phone.manage("bruno")
        assertEquals(200, phone.approve())
        assertEquals(1, phone.approvals())
        // Back at the picker, the screen names no one.
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(account, "tv", null))
        // Leaving the Casa ends it.
        phone.store.signOut()
        phone.store.pair(phone.token)
        phone.signIn()
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(account, "tv", "bruno"))
        assertEquals(1, phone.approvals())
    }

    @Test fun theCasasPasswordAndLinkComeOnlyInHerOwnProfileInUse() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.site.routes["/api/pessoal/casa"] = MutableList(9) { 200 to """{"password":"uma senha"}""" }
        fun asked() = phone.site.seen.filter { it.first == "/api/pessoal/casa" }
        fun read(person: String?, locked: String? = null): Int {
            phone.site.routes["/api/tv/perfis"] = mutableListOf(200 to phone.roster(locked).toString())
            return phone.requests.householdShare(phone.account, "senha", "home", person).first
        }
        // At the picker, in hers without its PIN, and in someone else's.
        assertEquals(403, read(null))
        phone.choose("bruno", pin = false)
        assertEquals(403, read("bruno"))
        phone.choose("caio", pin = false)
        assertEquals(403, read("caio"))
        assertEquals(403, read("bruno"))
        // Her PIN changed on the site.
        phone.choose("bruno", pin = true)
        assertEquals(403, read("bruno", locked = "bruno"))
        assertEquals(0, asked().size)

        phone.choose("bruno", pin = true)
        assertEquals(200, read("bruno"))
        val (_, bearer, body) = asked().single()
        // Her Conta's token, never the Casa's.
        assertFalse(bearer!!.contains("casa"))
        assertEquals("senha", JSONObject(body).getString("acao"))
        assertEquals("home", JSONObject(body).getString("casa"))
    }

    @Test fun aServiceOpensOnTheSiteAsHerOnItsOwnPageOnly() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        val link = "$ORIGIN/auth/app?chave=one-use"
        phone.site.routes["/api/pessoal/site"] = MutableList(9) { 200 to JSONObject().put("url", link).toString() }
        assertEquals(link, phone.account.siteLink("/servicos?servico=trakt&app=1"))
        assertEquals("/servicos?servico=trakt&app=1", JSONObject(phone.site.seen.last().third).getString("path"))
        for (other in listOf("/servicos?servico=trakt&app=1&voltar=/conta", "/servicos?servico=Trakt", "/servicos/desfazer", "/servicos?servico=&app=1"))
            assertThrows(IllegalArgumentException::class.java) { phone.account.siteLink(other) }
    }

    @Test fun herServicesAreActedOnWithHerContaAndNeverInAProfileTheCasaOpened() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.site.routes["/api/pessoal/servicos"] = mutableListOf(200 to """{"services":[]}""")
        phone.site.routes["/api/pessoal/servico"] = mutableListOf(200 to """{"notice":"lendo"}""")
        assertEquals(200, phone.account.read("servicos").first)
        assertEquals(200, phone.account.act("servico", """{"service":"simkl","action":"sincronizar"}""").first)
        assertFalse(phone.site.seen.last().second!!.contains("casa"))
        phone.choose("bruno", pin = true)
        assertThrows(IllegalArgumentException::class.java) {
            phone.requests.personal("bruno", "servico", emptyMap(), """{"service":"simkl","action":"sincronizar"}""")
        }
        assertEquals(1, phone.site.seen.count { it.first == "/api/pessoal/servico" })
    }

    @Test fun aQrSheReadsOpensTheSiteAsHerOnlyFromHerOwnProfile() {
        val phone = SharedPhone()
        val account = phone.account
        account.read("perfil")
        val link = "$ORIGIN/auth/app?chave=one-use"
        phone.site.routes["/api/pessoal/site"] = MutableList(9) { 200 to JSONObject().put("url", link).toString() }
        val qrs = listOf("/tv?codigo=ABCDEFGH", "/casas/home?aparelho=3f2a9c0d1e4b5a68&aprovar=EU-0123ABCDEF&perfil=bruno#tvs")
        fun opened(inside: String? = null) = qrs.map { phone.requests.siteLink(account, it, inside) }
        phone.manage("bruno")
        assertEquals(listOf(null, null), opened())
        phone.choose("caio", pin = false)
        assertEquals(listOf(null, null), opened("caio"))
        assertEquals(listOf(null, null), opened("bruno"))
        phone.choose("bruno", pin = true)
        phone.site.routes["/api/tv/perfis"] = MutableList(2) { 200 to phone.roster(null) }
        assertEquals(listOf(link, link), opened("bruno"))
        assertThrows(IllegalArgumentException::class.java) { phone.requests.siteLink(account, "/auth/logout") }
        // With no Casa, whoever has the phone is who confirmed the Conta.
        phone.store.signOut()
        assertEquals(listOf(null, null), opened())
        phone.signIn()
        assertEquals(listOf(link, link), opened())
    }

    @Test fun aQrReadWithNoProfileOpenOpensThePlainPage() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        val link = "$ORIGIN/auth/app?chave=one-use"
        phone.site.routes["/api/pessoal/site"] = MutableList(9) { 200 to JSONObject().put("url", link).toString() }
        fun opened(inside: String?) = phone.requests.siteLink(phone.account, "/tv?codigo=ABCDEFGH", inside)
        phone.choose("bruno", pin = true)
        // The profiles come again, locked: she is still in hers, and a page outside any profile is in nobody's.
        phone.site.routes["/api/tv/perfis"] = mutableListOf(200 to phone.roster("bruno"))
        phone.requests.request("perfis", phone.token)
        phone.site.routes["/api/tv/perfis"] = MutableList(2) { 200 to phone.roster(null) }
        assertEquals(link, opened("bruno"))
        assertEquals(null, opened(null))
        // Trocar perfil leaves it, whatever page comes next.
        phone.store.selectViewers(JSONObject("""{"people":[],"chooser":"","switching":true}"""))
        assertEquals(null, opened("bruno"))
    }

    @Test fun aQrOpensTheSiteAsHerOnlyWhileTheSiteSaysThePinStillOpensHerProfile() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        val link = "$ORIGIN/auth/app?chave=one-use"
        phone.site.routes["/api/pessoal/site"] = MutableList(9) { 200 to JSONObject().put("url", link).toString() }
        fun opened(path: String = "/tv?codigo=ABCDEFGH") = phone.requests.siteLink(phone.account, path, "bruno")
        fun lists() = phone.site.seen.filter { it.first == "/api/tv/perfis" }.map { it.second }
        phone.choose("bruno", pin = true)
        phone.site.routes["/api/tv/perfis"] = mutableListOf(200 to phone.roster(null))
        assertEquals(link, opened())
        assertEquals("Bearer casa.9999999999999.proof", lists().last())
        // Another PIN, no answer, or out of the Casa: the plain page, and she chooses her profile again.
        for (answer in listOf(200 to phone.roster("bruno"), 500 to "", 200 to roster("caio").toString())) {
            phone.choose("bruno", pin = true)
            phone.site.routes["/api/tv/perfis"] = mutableListOf(answer, 200 to phone.roster(null))
            assertEquals(null, opened())
            assertEquals(null, opened())
        }
        // A page of the site that is no QR's asks nothing of the profile.
        val asked = lists().size
        assertEquals(link, opened("/casas"))
        assertEquals(asked, lists().size)
    }

    /** Approves the page of bruno, with the site's list saying that [locked] is locked for what the phone sends. */
    private fun SharedPhone.approve(locked: String? = null): Int? {
        site.routes["/api/tv/perfis"] = mutableListOf(200 to roster(locked))
        return requests.approveSelf(account, "tv", "bruno")
    }

    @Test fun theProfileInUseEndsWhenItsPinChangesOnTheSite() {
        val phone = SharedPhone()
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        fun lists() = phone.site.seen.filter { it.first == "/api/tv/perfis" }.map { it.second }
        // Ajustes reads the profiles with the Casa's access alone, so they come locked with the old PIN or the new.
        phone.choose("bruno", pin = true)
        phone.manage("bruno")
        assertEquals("Bearer casa", lists().last())
        assertEquals(null, phone.approve(locked = "bruno"))
        // It ended: a later answer does not bring it back.
        assertEquals(null, phone.approve())
        assertEquals(0, phone.approvals())
        // With the same PIN she is still in it, and asking opens nothing else on the phone.
        phone.choose("bruno", pin = true)
        phone.manage("bruno")
        assertEquals(200, phone.approve())
        assertEquals("Bearer casa.9999999999999.proof", lists().last())
        assertTrue(phone.store.locked("bruno"))
        assertEquals("casa", phone.store.bearer(phone.token))
        // Without an answer, or out of the list, the browser confirms too.
        for (answer in listOf(500 to "", 200 to roster("caio").toString())) {
            phone.choose("bruno", pin = true)
            phone.manage("bruno")
            phone.site.routes["/api/tv/perfis"] = mutableListOf(answer)
            assertEquals(null, phone.requests.approveSelf(phone.account, "tv", "bruno"))
        }
        assertEquals(1, phone.approvals())
    }

    @Test fun aPinMadeAfterThePhoneReadTheProfilesEndsTheOneInUse() {
        val phone = SharedPhone(lockedPerson = null)
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        phone.choose("bruno", pin = false)
        phone.manage("bruno", locked = null)
        assertEquals(200, phone.approve())
        phone.manage("bruno", locked = null)
        assertEquals(null, phone.approve(locked = "bruno"))
        assertEquals(1, phone.approvals())
    }

    @Test fun theProfileInUseEndsWithTheProofOfItsPin() {
        var clock = 1_000_000L
        val phone = SharedPhone(now = { clock })
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        phone.site.routes["/api/tv/desbloquear"] = mutableListOf(200 to """{"unlock":"0000002000000.proof"}""")
        phone.requests.request("desbloquear", phone.token, """{"person":"bruno","pin":"1234"}""")
        phone.choose("bruno", pin = false)
        phone.manage("bruno")
        assertEquals(200, phone.approve())
        clock = 2_000_000L
        phone.manage("bruno")
        assertEquals(null, phone.approve())
        // Her PIN again, and in her profile again.
        phone.choose("bruno", pin = true)
        phone.manage("bruno")
        assertEquals(200, phone.approve())
    }

    @Test fun aProfileOpenedWithNoPinIsNoLongerInUseOnceThePhoneReadsOne() {
        val phone = SharedPhone(lockedPerson = null)
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        phone.choose("bruno", pin = false)
        assertTrue(phone.store.using("bruno"))
        // The list says bruno has a PIN now.
        phone.manage("bruno")
        assertEquals(null, phone.approve())
        // Nor does the PIN alone put anyone back in it.
        phone.site.routes["/api/tv/desbloquear"] = mutableListOf(200 to """{"unlock":"9999999999999.proof"}""")
        phone.requests.request("desbloquear", phone.token, """{"person":"bruno","pin":"1234"}""")
        assertEquals(null, phone.approve())
        assertEquals(0, phone.approvals())
        phone.choose("bruno", pin = true)
        phone.manage("bruno")
        assertEquals(200, phone.approve())
    }

    @Test fun aRefusedProofOrLeavingTheListEndsTheProfileInUse() {
        for (list in listOf(roster("bruno", "caio", pin = "bruno"), roster("caio"))) {
            val phone = SharedPhone()
            phone.choose("bruno", pin = true)
            assertTrue(phone.store.using("bruno"))
            // Sent with the proof, as the Downloads read it.
            phone.store.rememberLocks(phone.token, phone.store.bearer(phone.token), list)
            phone.store.rememberLocks(phone.token, phone.store.bearer(phone.token), roster("bruno", "caio", pin = "bruno"))
            assertFalse(phone.store.using("bruno"))
            phone.store.signOut()
        }
    }

    @Test fun aConfirmationInTheBrowserApprovesOnlyThePageThatAskedForIt() {
        val phone = SharedPhone()
        phone.site.routes["/api/pessoal/autorizar-perfil"] = MutableList(9) { 200 to """{"ok":true}""" }
        phone.site.routes["/oauth/register"] = mutableListOf(201 to """{"client_id":"second"}""")
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(phone.account, "tv", null))
        phone.signIn()
        assertEquals(200, phone.requests.approveSelf(phone.account, "tv", null))
        phone.manage("bruno")
        assertEquals(null, phone.requests.approveSelf(phone.account, "tv", null))
        assertEquals(1, phone.approvals())
    }

    @Test fun aContaFromAnOlderVersionStaysOnlyAfterACasaWhereHerOwnProfileHadNoPin() {
        fun leftWith(person: String?, change: () -> Unit): Boolean {
            val phone = SharedPhone(lockedPerson = null)
            forgetMark()
            if (person != null) records.write(DeviceRecord.PERSONAL, JSONObject(records.read(DeviceRecord.PERSONAL)!!).put("person", person).toString())
            change()
            phone.store.signOut()
            return phone.account.signedIn()
        }
        assertTrue(leftWith("bruno") {})
        // Whose it is, that Casa's people or its PIN not known: it waits.
        assertFalse(leftWith(null) {})
        assertFalse(leftWith("dora") {})
        assertFalse(leftWith("bruno") { records.write(DeviceRecord.LOCKS, """{"caio":false}""") })
        assertFalse(leftWith("bruno") { records.write(DeviceRecord.LOCKS, null) })
        assertFalse(leftWith("bruno") { records.write(DeviceRecord.MEMBERS, null) })
    }

    @Test fun aPinThePhoneHasNotReadOpensNothing() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.signOut()
        phone.store.pair("again")
        phone.store.rememberLocks("again", "again", roster("bruno", "caio", pin = "bruno"))
        assertTrue(phone.account.signedIn())
        // The list is kept before the PINs: between the two, hers is missing.
        for (locks in listOf(null, """{"caio":false}""", """{"bruno":null}""")) {
            records.write(DeviceRecord.LOCKS, locks)
            assertFalse(phone.account.signedIn())
        }
    }

    @Test fun aRefreshUnderWayWhenTheCasaGoesDoesNotOpenTheConta() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        val leaving = phone.site.client.newBuilder().apply {
            interceptors().add(0, okhttp3.Interceptor { chain ->
                chain.proceed(chain.request()).also { if (chain.request().url.encodedPath == "/oauth/token") phone.store.signOut() }
            })
        }.build()
        phone.site.routes["/api/pessoal/perfil"]!!.add(0, 401 to "")
        assertEquals(401, PersonalAccount(leaving, records).read("perfil").first)
        phone.assertAsksTheBrowserAgain()
    }

    @Test fun aContaThatWaitsNamesNoOneInAReport() {
        val phone = SharedPhone()
        phone.account.read("perfil")
        phone.store.signOut()
        assertEquals(null, phone.account.reporter())
        assertEquals(WaitingFailures.Login.GUEST, phone.store.waiting.loginOf(false))
        phone.signIn()
        assertTrue(phone.account.reporter()!!.startsWith("access-"))
        assertEquals(WaitingFailures.Login.ACCOUNT, phone.store.waiting.loginOf(false))
        // In a Casa with nobody chosen, she may not be the one at the picker.
        phone.store.pair("other")
        assertTrue(phone.account.signedIn())
        assertEquals(WaitingFailures.Login.HOUSEHOLD, phone.store.waiting.loginOf(false))
    }

    @Test fun theCasasListComingMeanwhileLeavesTheSignInWaiting() {
        val phone = SharedPhone(lockedPerson = null)
        val asked = phone.account.askBrowser()
        phone.store.rememberLocks(phone.token, phone.token, JSONObject(phone.roster(null)).put("departure", "exit"))
        assertTrue(phone.store.hasDeliveryAccess())
        assertEquals("done", phone.account.comeBack(back(asked)))
        assertTrue(phone.store.hasDeliveryAccess())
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

    /** The site takes a refresh token once: a second try with it would sign her out (#3479). */
    @Test fun readsThatRunAtOnceRenewTheAccessOnce() {
        PersonalAccount(site().client, records).run {
            start()
            poll()
            poll()
        }
        val old = java.util.concurrent.CountDownLatch(2)
        val renewals = java.util.concurrent.atomic.AtomicInteger()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val (code, text) = when {
                request.url.encodedPath == "/oauth/token" ->
                    if (renewals.incrementAndGet() == 1) 200 to tokens(2) else 400 to """{"error":"invalid_grant"}"""
                request.header("Authorization") == "Bearer access-2" -> 200 to "{}"
                else -> {
                    // Both are refused before either renews.
                    old.countDown()
                    check(old.await(30, java.util.concurrent.TimeUnit.SECONDS))
                    401 to ""
                }
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("")
                .body(text.toResponseBody()).build()
        }.build()
        val phone = PersonalAccount(client, records)
        val readers = java.util.concurrent.Executors.newFixedThreadPool(2)
        val reads = listOf("historico", "listas").map { readers.submit(java.util.concurrent.Callable { phone.read(it).first }) }
        assertEquals(listOf(200, 200), reads.map { it.get(60, java.util.concurrent.TimeUnit.SECONDS) })
        readers.shutdown()
        assertEquals(1, renewals.get())
        assertTrue(phone.signedIn())
    }

    @Test fun readsHerListasAndOneListaWithItsQuery() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/listas"] = mutableListOf(200 to """{"person":"ana","lists":[]}""")
        assertEquals(200, account.read("listas", mapOf("de" to "ana")).first)
        assertEquals("ana", site.urls.last().queryParameter("de"))
        site.routes["/api/pessoal/lista"] = mutableListOf(404 to "")
        assertEquals(404, account.read("lista", mapOf("id" to "a1b2c3d4e5")).first)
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

    @Test fun readsOnlyHerScreens() {
        val account = PersonalAccount(site().client, records)
        assertEquals(
            IllegalArgumentException::class.java,
            runCatching { account.read("../tv/perfis") }.exceptionOrNull()?.javaClass,
        )
    }

    @Test fun actsWithHerTokenAsAJsonPostAndOnlyTheActionsItKnows() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        for (act in listOf("convite-criar", "convite-cancelar")) {
            site.routes["/api/pessoal/$act"] = mutableListOf(200 to """{"ok":true}""")
            assertEquals(200, account.act(act, """{"open":true}""").first)
        }
        site.routes["/api/pessoal/seguir"] = mutableListOf(200 to """{"ok":true}""")
        assertEquals(200 to """{"ok":true}""", account.act("seguir", """{"handle":"ana","on":true}"""))
        val (path, auth, body) = site.seen.last()
        assertEquals("/api/pessoal/seguir", path)
        assertEquals("Bearer access-1", auth)
        assertEquals("""{"handle":"ana","on":true}""", body)
        // A refusal keeps its code for the screen to say.
        site.routes["/api/pessoal/lista-criar"] = mutableListOf(400 to """{"error":"name_required"}""")
        assertEquals(400 to """{"error":"name_required"}""", account.act("lista-criar", "{}"))
        // An entry of her Diário (#2983), and why it did not change.
        site.routes["/api/pessoal/diario"] = mutableListOf(404 to """{"error":"alvo"}""")
        assertEquals(404 to """{"error":"alvo"}""", account.act("diario", """{"action":"apagar"}"""))
        // Her Favoritos (#3197), and the titles she picks from.
        site.routes["/api/pessoal/favoritos"] = mutableListOf(200 to """{"ok":true}""")
        assertEquals(200, account.act("favoritos", """{"films":["tt1"]}""").first)
        site.routes["/api/pessoal/favoritos-titulos"] = mutableListOf(200 to "{}")
        assertEquals(200, account.read("favoritos-titulos", mapOf("q" to "cais")).first)
        assertThrows(IllegalArgumentException::class.java) { account.act("perfil", "{}") }
        assertThrows(IllegalArgumentException::class.java) { account.act("../tv/sair", "{}") }
    }

    @Test fun readsAnotherPerfilAndHerPeopleWithTheirQuery() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        account.start()
        account.poll()
        account.poll()
        site.routes["/api/pessoal/reacoes"] = mutableListOf(200 to "{}")
        assertEquals(200, account.read("reacoes", mapOf("alvo" to "seen:ana.tt1")).first)
        site.routes["/api/pessoal/convite"] = mutableListOf(200 to "{}")
        assertEquals(200, account.read("convite").first)
        site.routes["/api/pessoal/pessoas"] = mutableListOf(200 to "{}")
        assertEquals(200, account.read("pessoas", mapOf("q" to "an")).first)
        site.routes["/api/pessoal/seguidores"] = mutableListOf(200 to "{}")
        assertEquals(200, account.read("seguidores", mapOf("de" to "ana", "pag" to "2")).first)
        assertEquals("2", site.urls.last().queryParameter("pag"))
    }

    @Test fun asksForASiteLinkWithHerTokenAndOnlyForTheAdminPages() {
        val site = site()
        val account = PersonalAccount(site.client, records)
        assertEquals(null, account.siteLink("/casas"))
        account.start()
        account.poll()
        account.poll()
        val link = "$ORIGIN/auth/app?chave=" + "k".repeat(43)
        site.routes["/api/pessoal/site"] = mutableListOf(
            200 to JSONObject().put("url", link).toString(),
            200 to """{"url":"https://evil.example/auth/app?chave=x"}""",
            429 to """{"error":"busy"}""",
        )
        assertEquals(link, account.siteLink("/meu-gosto/importar"))
        val (path, auth, body) = site.seen.last()
        assertEquals("/api/pessoal/site", path)
        assertEquals("Bearer access-1", auth)
        assertEquals("/meu-gosto/importar", JSONObject(body).getString("path"))
        // A link to anywhere but this site's sign-in is never opened.
        assertEquals(null, account.siteLink("/casas"))
        assertEquals(null, account.siteLink("/meu-gosto/dados"))
        assertThrows(IllegalArgumentException::class.java) { account.siteLink("/auth/logout") }
        assertThrows(IllegalArgumentException::class.java) { account.siteLink("//evil.example") }
        // The pages of a Finder QR, whole and nothing after them (#3038).
        val approval = "/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar="
        for (page in listOf("/tv?codigo=ABCDEFGH", "${approval}ADM-0123ABCDEF#tvs", "${approval}EU-0123ABCDEF&perfil=iara#tvs")) {
            site.routes["/api/pessoal/site"] = mutableListOf(200 to JSONObject().put("url", link).toString())
            assertEquals(link, account.siteLink(page))
            assertEquals(page, JSONObject(site.seen.last().third).getString("path"))
        }
        for (page in listOf("/tv", "/tv?codigo=ABCDEFGH&voltar=/conta", "${approval}ADM-0123ABCDEF", "/casas/../conta"))
            assertThrows(IllegalArgumentException::class.java) { account.siteLink(page) }
    }
}
