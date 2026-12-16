package cloud.temestudo.finder

import android.app.Application
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.MockResponse
import java.security.MessageDigest
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FinderRequestsTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private val proof = "9999999999999" + "a".repeat(43)
    private val token = "fixture.grant"
    private val film = Download("iara", "Iara", "tt9000102", "Sal e Ferrugem", 720)
    private val store get() = FinderStore(app) { key }
    private val queue get() = ProtectedProfilePreferences(app, "finder_device", "finder_device_$ORIGIN") { key }
    @Test fun administrationKeepsRotatingProofsOffTheBridgeAndDropsThemOnExit() {
        store.pair(token)
        val proofs = mutableListOf<String>()
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            assertEquals("/api/tv/administrar", req.url.encodedPath)
            assertEquals("Bearer $token", req.header("Authorization"))
            val buffer = okio.Buffer()
            req.body!!.writeTo(buffer)
            proofs.add(JSONObject(buffer.readUtf8()).optString("proof"))
            okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("""{"proof":"secret${proofs.size}","code":"ADM-ABCDEFGH"}""".toResponseBody()).build()
        }.build(), store)
        fun send(action: String) = api.request("administrar",token,"""{"action":"$action"}""").second
        assertFalse(send("start").contains("secret"))
        assertFalse(send("open").contains("secret"))
        send("exit")
        send("start")
        assertEquals(listOf("", "secret1", "secret2", ""), proofs)
        assertEquals(token,store.deviceToken())
        store.signOut()
    }

    @Test fun terminalAdministrationSuccessForgetsTheInstallation() {
        for (action in listOf("disconnect", "login")) {
            store.pair(token)
            val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body("""{"saved":true,"signedOut":true}""".toResponseBody()).build()
            }.build(), store)
            val response = api.request("administrar", token, """{"action":"$action"}""")
            assertTrue(JSONObject(response.second).getBoolean("signedOut"))
            assertNull(store.deviceToken())
        }
    }

    @Test fun unlockIsOnlySentToFinderUntilThePickerReopens() {
        store.pair(token)
        val headers = mutableListOf<String?>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            headers.add(request.header("Authorization"))
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("""{"unlock":"$proof","profiles":[]}""".toResponseBody()).build()
        }.build()
        val api = FinderRequests(client, store)
        assertEquals("{}", api.request("desbloquear", token, """{"person":"iara","pin":"0042"}""").second)
        FinderRequests(client, store).request("assistida",token)
        assertEquals(token,store.deviceToken())
        api.request("perfis",token)
        api.request("prateleiras",token)
        assertEquals(listOf("Bearer $token","Bearer $token.$proof","Bearer $token","Bearer $token"),headers)
        store.signOut()
    }

    @Test fun aKnownLockAlsoProtectsLocalPlaybackAfterReturningToDownloads() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara","locked":true},{"person":"teo"}]}"""))
        assertTrue(store.locked("iara"))
        assertFalse(store.locked("teo"))
        store.unlock(token, "iara", proof)
        assertFalse(store.locked("iara"))
        store.lockProfiles()
        assertTrue(store.locked("iara"))
        store.signOut()
    }

    @Test fun legacyDownloadsNeedAnExplicitFlagAndProofsExpireBeforeListingOrPlaying() {
        var now = 1800000000000L
        val device = FinderStore(app, { now }) { key }
        device.pair(token)
        device.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        fun denied() {
            assertThrows(IllegalStateException::class.java) { device.library(film.person) }
            assertNull(device.localFile(film.person, film.id))
            assertEquals("clip", DownloadStore(app).file(film.person, film.id)!!.readText())
        }
        var profiles = """{"profiles":[{"person":"iara"}]}"""
        var online = false
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            if (!online) throw java.io.IOException("offline")
            val request = chain.request()
            assertEquals("/api/tv/perfis", request.url.encodedPath)
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(profiles.toResponseBody()).build()
        }.build(), device)
        api.refreshDownloads()
        denied()
        online = true
        api.refreshDownloads()
        assertEquals(listOf(film), device.library(film.person))
        profiles = """{"profiles":[{"person":"iara","locked":true}]}"""
        api.refreshDownloads()
        denied()
        val expires = now + 1000
        device.unlock(token, film.person, expires.toString() + "b".repeat(43))
        profiles = """{"profiles":[{"person":"iara"}]}"""
        api.refreshDownloads()
        assertEquals(listOf(film), device.library(film.person))
        assertNotNull(device.localFile(film.person, film.id))
        online = false
        now = expires
        api.refreshDownloads()
        denied()
        assertEquals(token, device.bearer(token))
        device.unlock(token, film.person, proof)
        profiles = """{"profiles":[{"person":"iara","locked":true}]}"""
        online = true
        api.refreshDownloads()
        denied()
        device.signOut()
    }

    @Test fun mixedDeliveryKeepsOnlyBlockedViewersAndRetriesRatingsInOrder() {
        store.pair(token)
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        queue.write(1, """{"pairing":"$pairing","entries":[
            {"film":"tt9000102","day":"2026-11-20","viewers":[{"person":"iara"},{"person":"bruno"}]},
            {"film":"tt9000102","day":"2026-11-20","viewers":[{"person":"iara","rating":9}]},
            {"film":"tt9000102","day":"2026-11-20","viewers":[{"person":"teo"}]}]}""")
        val delivered = mutableListOf<String>()
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            if (request.url.encodedPath.endsWith("/desbloquear")) {
                return@addInterceptor okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body("""{"unlock":"$proof"}""".toResponseBody()).build()
            }
            val buffer = okio.Buffer()
            request.body!!.writeTo(buffer)
            val entry = JSONObject(buffer.readUtf8())
            assertEquals("2026-11-20", entry.getString("day"))
            val viewers = entry.getJSONArray("viewers")
            assertEquals(1, viewers.length())
            val viewer = viewers.getJSONObject(0)
            val person = viewer.getString("person")
            val locked = person == "iara" && request.header("Authorization") == "Bearer $token"
            if (!locked) delivered.add(person + viewer.optInt("rating"))
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(if (locked) 400 else 200).message("result").body("{}".toResponseBody()).build()
        }.build(), store)
        api.drain(token)
        assertEquals(listOf("bruno0", "teo0"), delivered)
        api.request("desbloquear", token, """{"person":"iara","pin":"0042"}""")
        assertNull(queue.read(1))
        api.drain(token)
        assertEquals(listOf("bruno0", "teo0", "iara0", "iara9"), delivered)
        assertNull(queue.read(1))
        store.signOut()
    }

    private fun fixture(status: Int, vararg paths: String, run: (FinderRequests) -> Unit) {
        MockWebServer().use { server ->
            server.start()
            val origin = server.url("/").toString().removeSuffix("/")
            val client = OkHttpClient.Builder().followRedirects(false).addInterceptor { chain ->
                val request = chain.request()
                chain.proceed(request.newBuilder().url(request.url.toString().replaceFirst(ORIGIN, origin)).build())
            }.build()
            paths.dropLast(1).forEach { path ->
                val body = if (path == "/media") "new" else """{"url":"$origin/media"}"""
                server.enqueue(MockResponse().setBody(body))
            }
            server.enqueue(MockResponse().setResponseCode(status))
            run(FinderRequests(client, store))
            assertEquals(paths.size, server.requestCount)
            for ((index, path) in paths.withIndex()) {
                val request = server.takeRequest()
                assertEquals(path, request.path)
                assertEquals(if (path == "/media") null else "Bearer $token", request.headers["Authorization"])
                if (index == 0 && paths.size > 1) {
                    val attendees = JSONObject(request.body.readUtf8()).getJSONArray("attendees")
                    assertEquals(1, attendees.length())
                    assertEquals(film.person, attendees.getString(0))
                }
            }
        }
    }

    private fun duringTransfer(action: String, status: Int, reject: (FinderRequests) -> Unit) {
        store.pair(token)
        store.beginDownload(token, film).use {
            it.copy("old".byteInputStream(), 3) {}
            it.publish()
        }
        fixture(status, "/api/tv/resolver", "/media", "/api/tv/$action") { api ->
            store.beginDownload(token, film).use { pending ->
                api.transfer(token, "casa", film, pending) { reject(api) }
                assertNull(store.deviceToken())
                assertThrows(IllegalStateException::class.java) { pending.publish() }
            }
        }
        assertEquals("old", DownloadStore(app).file(film.person, film.id)!!.readText())
        store.signOut()
    }

    @Test fun playbackRejectionDuringDownloadKeepsOnlyTheCompletedFilm() {
        for (status in listOf(401, 410)) duringTransfer("resolver", status) { playback ->
            assertThrows(IllegalStateException::class.java) { playback.resolve(token, JSONObject()) }
        }
    }

    @Test fun positionRejectsStaleRevisionsWithoutRevokingTheGrant() {
        for (status in listOf(400, 401, 403, 410, 503)) {
            store.pair(token)
            fixture(status, "/api/tv/posicao") { api ->
                assertThrows(IllegalStateException::class.java) { api.position(token, JSONObject()) }
            }
            assertEquals(if (status == 401 || status == 410) null else token, store.deviceToken())
            store.signOut()
        }
    }

    @Test fun episodeListingRejectsOnlyInvalidGrants() {
        for (status in listOf(401, 410, 503)) {
            store.pair(token)
            fixture(status, "/api/tv/episodios") { api ->
                assertEquals(status, api.request("episodios", token, "{}").first)
            }
            assertEquals(if (status == 503) token else null, store.deviceToken())
            store.signOut()
        }
    }

    @Test fun rejectedHistoryOnlyRevokesTheSubmittingGrant() {
        for (action in listOf("episodio-visto", "posicao")) for (status in listOf(401, 410)) {
            duringTransfer(action, status) { assertFalse(it.save(action, token, JSONObject())) }
            store.pair("new.grant")
            fixture(status, "/api/tv/$action") { assertFalse(it.save(action, token, JSONObject())) }
            assertEquals("new.grant", store.deviceToken())
            store.signOut()
        }
    }

    @Test fun rejectedWatchDeliveryStaysQueuedAndBlocksPublication() {
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        val saved = """{"pairing":"$pairing","entries":[{"film":"tt9000102","viewers":[{"person":"iara"}]}]}"""
        for (status in listOf(401, 410)) {
            queue.write(1, saved)
            duringTransfer("assistida", status) { it.drain(token) }
            assertEquals(saved, queue.read(1))
        }
    }

    @Test fun onlyFinderCanRevokeTheDownloadGrant() {
        val resolver = listOf("/api/tv/resolver")
        for (paths in listOf(resolver, resolver + "/media")) for (status in listOf(401, 410)) {
            store.pair(token)
            fixture(status, *paths.toTypedArray()) { api ->
                store.beginDownload(token, film).use { pending ->
                    assertThrows(IllegalStateException::class.java) {
                        api.transfer(token, "casa", film, pending) {}
                    }
                }
            }
            assertEquals(if (paths.last() == "/media") token else null, store.deviceToken())
            store.signOut()
        }
    }

    @Test fun lateRejectionLeavesTheNewGrantAndItsTransferAlone() {
        store.pair("new.grant")
        store.beginDownload("new.grant", film).use { pending ->
            pending.copy("new".byteInputStream(), 3) {}
            fixture(410, "/api/tv/resolver") { api ->
                assertThrows(IllegalStateException::class.java) { api.resolve(token, JSONObject()) }
            }
            pending.publish()
        }
        assertEquals("new.grant", store.deviceToken())
    }
}
