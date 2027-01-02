package cloud.temestudo.finder

import android.app.Application
import androidx.core.view.allViews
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
    private val queue get() = DeviceRecords(app) { key }

    private fun FinderStore.select(person: String) =
        selectViewers(JSONObject("""{"household":"home","people":["$person"],"chooser":"$person"}"""))

    @Test fun aRefusedContinuationSaysWhy() {
        store.pair(token)
        val client = OkHttpClient.Builder().addInterceptor {
            okhttp3.Response.Builder().request(it.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(403)
                .message("Forbidden").body("""{"error":"other_profile","person":"bruno"}""".toResponseBody()).build()
        }.build()
        val (status, data) = FinderRequests(client, store).request("retomar", token, """{"person":"iara","handoff":"h"}""")
        assertEquals(403, status)
        assertEquals("other_profile", JSONObject(data).getString("error"))
    }

    @Test fun onlyTheOriginalViewerResolvesAndAnUnrelatedEditStillArrives() {
        val device = store
        device.pair(token)
        val roster = JSONObject("""{"household":"home","profiles":[{"person":"iara","membership":"one"},{"person":"bruno","membership":"two"}]}""")
        device.rememberLocks(token, token, roster)
        val first = JSONObject("""{"film":"tt9000102","viewers":[{"person":"iara","rating":7}]}""")
        val id = device.saveViewing(token, first).single()
        val other = device.saveViewing(token, first.put("film", "tt9000103"))
        device.sendViewings(token) {
            if (it.getString("id") == id) 409 to """{"conflict":4}""" else 200 to """{"saved":true}"""
        }
        assertFalse(device.pendingViewing(other))
        device.sendViewings(token) { error("The author has not chosen yet") }
        fun rows(input: JSONObject) = device.viewingChoices(token, input).getJSONArray("choices")
        val author = JSONObject().put("person", "iara")
        val choice = JSONObject().put("person", "bruno").put("id", id).put("mine", true).put("current", 4)
        device.select("bruno")
        assertEquals(0, rows(author).length())
        assertEquals(0, rows(choice.put("person", "iara")).length())
        assertFalse(device.exitViewings("iara", true))
        device.select("iara")
        assertEquals(7, rows(author).getJSONObject(0).getInt("mine"))
        assertEquals(0, rows(choice.put("person", "iara")).length())
        device.sendViewings(token) {
            assertEquals(4, it.getInt("expectedRating"))
            409 to """{"conflict":6}"""
        }
        assertEquals(6, rows(choice).getJSONObject(0).getInt("current"))
        device.disconnect()
        device.pair(token)
        device.rememberLocks(token, token, roster)
        assertEquals(0, rows(author).length())
        device.select("iara")
        assertEquals(6, rows(author).getJSONObject(0).getInt("current"))
        rows(choice.put("mine", false).put("current", 6))
        assertFalse(device.pendingViewing(setOf(id)))
    }

    @Test fun reconnectResendsOnlyTheOriginalViewingAfterRenewalAndKeepsItsReceipt() {
        val device = store
        device.pair(token)
        var house = "casa"
        var locked = false
        var membership = "m1"
        var lost = true
        val sent = mutableListOf<JSONObject>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val data = when (request.url.pathSegments.last()) {
                "perfis" -> """{"household":"$house","profiles":[{"person":"iara","locked":$locked,"membership":"$membership"},{"person":"bruno"}]}"""
                "sincronizar" -> {
                    val body = okio.Buffer()
                    request.body!!.writeTo(body)
                    sent.add(JSONObject(body.readUtf8()))
                    if (lost) throw java.io.IOException("Acknowledgement lost")
                    """{"saved":true}"""
                }
                else -> error("Unexpected call")
            }
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(data.toResponseBody()).build()
        }.build()
        val first = FinderRequests(client, device)
        first.request("perfis", token)
        val watch = JSONObject("""{"film":"tt9000102","viewers":[{"person":"iara","rating":8}]}""")
        assertFalse(first.saveViewing(token, watch))
        val id = sent.single().getString("id")
        lost = false
        device.signOut()
        val other = store
        val reopened = FinderRequests(client, other)
        val renewed = "renewed.grant"
        other.pair(renewed)
        house = "elsewhere"
        reopened.request("perfis", renewed)
        assertEquals(1, sent.size)
        house = "casa"
        membership = "revoked"
        reopened.request("perfis", renewed)
        assertEquals(1, sent.size)
        membership = "m1"
        locked = true
        reopened.request("perfis", renewed)
        assertEquals(1, sent.size)
        locked = false
        reopened.refreshDownloads()
        reopened.refreshDownloads()
        assertEquals(2, sent.size)
        assertEquals(id, sent.last().getString("id"))
        assertEquals("iara", sent.last().getString("person"))
        assertEquals(8, sent.last().getInt("rating"))
        assertFalse(other.pendingSync())
    }

    @Test fun theDownloadsWaitOnlyBrieflyForASilentServer() {
        store.pair(token)
        val waits = mutableListOf<Long>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            waits.add(chain.call().timeout().timeoutNanos())
            throw java.net.SocketTimeoutException("No answer")
        }.build()
        FinderRequests(client, store).refreshDownloads()
        assertEquals(listOf(java.util.concurrent.TimeUnit.SECONDS.toNanos(5)), waits)
    }

    @Test fun leavingTheCasaOnlyOffersTheActiveAuthorsEditsAndFinishesWithTheOriginalGrant() {
        val device = store
        device.pair(token)
        val sent = mutableListOf<JSONObject>()
        val signedOut = mutableListOf<String>()
        var status = 200
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val path = req.url.pathSegments.last()
            val expected = if (path == "sair") "exit" else if (device.deviceToken() == null) "scoped" else token
            assertEquals("Bearer $expected", req.header("Authorization"))
            if (path == "sincronizar") {
                val body = okio.Buffer()
                req.body!!.writeTo(body)
                sent.add(JSONObject(body.readUtf8()))
                if (status == 0) throw java.io.IOException("Offline")
            } else if (path == "sair") signedOut.add(path)
            else error("Unexpected call")
            okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(if (path == "sair") 200 else status).message("Fixture").body("""{"saved":true}""".toResponseBody()).build()
        }.build()
        val requests = FinderRequests(client, device)
        fun roster() = JSONObject("""{"household":"home","departure":"exit","profiles":[{"person":"ana","delivery":"scoped","membership":"a"},{"person":"bruno","membership":"b"}]}""")
        val watch = JSONObject("""{"film":"tt9000102","viewers":[{"person":"ana","rating":8}]}""")
        device.rememberLocks(token, token, roster())
        device.select("bruno")
        val ana = device.saveViewing(token, watch)
        assertFalse(requests.exitEdits("bruno", "pending"))
        assertFalse(requests.exitEdits("ana", "discard"))
        val bruno = device.saveViewing(token, JSONObject("""{"film":"tt9000102","viewers":[{"person":"bruno"}]}"""))
        assertTrue(requests.exitEdits("bruno", "pending"))
        status = 0
        assertThrows(java.io.IOException::class.java) { requests.exitEdits("bruno", "sync") }
        assertEquals("bruno", sent.single().getString("person"))
        assertTrue(device.pendingViewing(bruno))
        requests.exitEdits("bruno", "discard")
        assertFalse(device.pendingViewing(bruno))
        assertTrue(device.pendingViewing(ana))
        val finish = requests.disconnect()
        assertNull(device.deviceToken())
        assertFalse(requests.exitEdits("ana", "pending"))
        assertTrue(signedOut.isEmpty())
        assertThrows(java.io.IOException::class.java) { finish() }
        assertTrue(device.pendingViewing(ana))
        assertTrue(signedOut.isEmpty())
        val restarted = store
        val background = FinderRequests(client, restarted)
        status = 503
        background.refreshDownloads()
        assertTrue(restarted.pendingViewing(ana))
        status = 200
        background.refreshDownloads()
        background.refreshDownloads()
        assertFalse(restarted.pendingSync())
        assertEquals(1, signedOut.size)
        assertEquals(List(3) { ana.single() }, sent.drop(1).map { it.getString("id") })
        restarted.pair(token)
        restarted.rememberLocks(token, token, roster())
        val denied = restarted.saveViewing(token, watch)
        status = 401
        background.disconnect()()
        background.refreshDownloads()
        assertTrue(restarted.pendingViewing(denied))
        assertEquals(5, sent.size)
        restarted.pair("renewed")
        restarted.rememberLocks("renewed", "renewed", roster())
        restarted.sendViewings("renewed") {
            assertEquals(denied.single(), it.getString("id"))
            200 to """{"saved":true}"""
        }
        assertFalse(restarted.pendingSync())
    }

    @Test fun recoveryRetainsRejectedFilesWhenTheOtherReadIsThrottled() {
        store.pair(token)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(502).message("Bad gateway")
                .body("""{"error":"provider_unavailable","failures":{"dead":"no_source"}}""".toResponseBody()).build()
        }.build()
        val failure = assertThrows(PlaybackFailure::class.java) {
            FinderRequests(client, store).resolve(token, JSONObject("""{"attendees":["iara"]}"""))
        }
        assertEquals("provider_unavailable", failure.reason)
        assertEquals("no_source", failure.failures?.getString("dead"))
    }

    @Test fun onlyRecommendationsWaitForColdShelves() {
        store.pair(token)
        val budgets = mutableMapOf<String, Int>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            budgets[req.url.pathSegments.last()] = chain.readTimeoutMillis()
            assertEquals("Bearer $token", req.header("Authorization"))
            okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("{}".toResponseBody()).build()
        }.build()
        val api = FinderRequests(client, store)
        api.request("prateleiras", token, """{"person":"iara"}""")
        api.request("sessao", token, """{"attendees":["iara","bruno"]}""")
        api.request("buscar", token, """{"person":"iara","query":"Sal"}""")
        assertEquals(mapOf("prateleiras" to 60000, "sessao" to 60000, "buscar" to client.readTimeoutMillis), budgets)
    }

    @Test fun disabledAutoplaySurvivesOfflineRecordingRestartAndReconnect() {
        store.pair(token)
        val roster = JSONObject("""{"profiles":[{"person":"iara","playbackProfile":{"autoplay":false}}]}""")
        store.rememberLocks(token, token, roster)
        assertFalse(store.autoplay(film.person))
        assertFalse(store.hasEvents())
        store.record(film, 4500)
        val positions = mutableListOf<Int>()
        store.sync(token) { positions.add(it.getInt("position")); 200 }
        assertEquals(listOf(4500), positions)
        assertFalse(store.hasEvents())
        assertFalse(store.autoplay(film.person))
        store.signOut()
    }

    @Test fun removedEpisodeDoesNotBlockFilmAfterLostAcknowledgement() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
        store.record(film.copy(show = "tt9050701", id = "tt9050712", season = 1, number = 2), 0, true)
        var lost = ""
        store.sync(token) { lost = it.getString("id"); 503 }
        store.record(film, 4500)
        val sent = mutableListOf<String>()
        store.sync(token) {
            sent.add(it.getString("film"))
            if (it.getString("id") == lost) 400 else 503
        }
        assertEquals(listOf("tt9050701", film.id), sent)
        store.sync(token) { assertEquals(4500, it.getInt("position")); 200 }
        assertFalse(store.hasEvents())
        store.signOut()
    }

    private fun tracks(mime: String, vararg languages: String): androidx.media3.common.Tracks.Group {
        val group = androidx.media3.common.TrackGroup(*languages.map {
            androidx.media3.common.Format.Builder().setSampleMimeType(mime).setLanguage(it).build()
        }.toTypedArray())
        return androidx.media3.common.Tracks.Group(group, false,
            IntArray(group.length) { androidx.media3.common.C.FORMAT_HANDLED }, BooleanArray(group.length))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun downloadedPlaybackRecordsAPauseCompletionAndOptionalRating() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        val intent = android.content.Intent().putExtra("viewing",
            """{"offline":true,"person":"iara","film":"tt9000102"}""")
        val controller = org.robolectric.Robolectric.buildActivity(LocalPlayer::class.java, intent)
        controller.get().store = store
        val activity = controller.setup().get()
        val video = activity.window.decorView.allViews.filterIsInstance<PhoneVideo>().single()
        val player = video.view!!.player!!
        val events = PlayerEvents.listener
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        player.seekTo(18000)
        events.pause(player)
        player.play()
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_ENDED)
        val dialog = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        assertNotNull(dialog)
        dialog.window!!.decorView.allViews.single { it.contentDescription == starsLabel(9) }.performClick()
        controller.pause().stop().destroy()
        val reports = mutableListOf<JSONObject>()
        store.sync(token) { reports.add(it); 200 }
        assertEquals(listOf(18000, 0, 0), reports.map { it.getInt("position") })
        assertTrue(reports[1].getBoolean("completed"))
        assertEquals(9, reports.last().getInt("rating"))
        assertEquals(reports[1].getLong("at"), reports.last().getLong("at"))
        store.signOut()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aDownloadGoesOnFromWhereItStoppedAndSaysSo() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        fun open(place: Int): org.robolectric.android.controller.ActivityController<LocalPlayer> {
            val intent = android.content.Intent().putExtra("viewing",
                JSONObject().put("offline", true).put("person", "iara").put("film", film.id).put("position", place).toString())
            return org.robolectric.Robolectric.buildActivity(LocalPlayer::class.java, intent).also { it.get().store = store; it.setup() }
        }
        fun player(controller: org.robolectric.android.controller.ActivityController<LocalPlayer>) =
            controller.get().window.decorView.allViews.filterIsInstance<PhoneVideo>().single().view!!.player!!
        // It never played here: where her shelves say she stopped.
        val first = open(7000)
        assertEquals(7000L, player(first).currentPosition)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        player(first).seekTo(18000)
        PlayerEvents.listener.pause(player(first))
        first.pause().stop().destroy()
        assertEquals(18000, DownloadStore(app).place("iara", film.id))
        assertEquals(listOf(film), DownloadStore(app).library("iara"))
        // It played here since: this device knows better.
        val second = open(7000)
        assertEquals(18000L, player(second).currentPosition)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_ENDED)
        second.pause().stop().destroy()
        assertEquals(0, DownloadStore(app).place("iara", film.id))
        store.signOut()
    }

    @Test fun aLocalPinNeverSendsHistoryWithoutAnOnlineUnlock() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara","locked":true}]}"""))
        fixtureUnlock()
        store.lockProfiles()
        assertTrue(store.unlockLocal("iara", "0042"))
        store.record(film, 3400)
        assertTrue(store.hasEvents())
        store.sync(token) { error("Local PIN sent a position") }
        store.unlock(token, "iara", proof, "0042")
        store.sync(token) { 200 }
        assertFalse(store.hasEvents())
        store.signOut()
    }

    @Test fun aRejectedRosterNeverReceivesThePendingViewingAndKeepsTheFile() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        store.record(film, 0, true, 9)
        fixture(401, "/api/tv/perfis") { it.refreshDownloads() }
        assertNull(store.deviceToken())
        assertFalse(store.hasEvents())
        assertEquals("clip", store.localFile(film.person, film.id)!!.readText())
        store.signOut()
    }

    @Test fun backgroundDeliveryAfterChangingViewerRechecksBothMemberships() {
        val phone = store
        phone.pair(token)
        val roster = """{"profiles":[{"person":"iara","membership":"one"},{"person":"bruno","membership":"two"}]}"""
        phone.rememberLocks(token, token, JSONObject(roster))
        val instant = java.time.Instant.parse("2026-11-20T18:00:00Z").toEpochMilli()
        phone.record(film, 0, true, 8, instant)
        phone.record(film.copy(person = "bruno", name = "Bruno"), 0, true, 6, instant + 1)
        val locked = JSONObject(roster)
        locked.getJSONArray("profiles").getJSONObject(0).put("locked", true)
        var current = locked.toString()
        val sent = mutableListOf<Pair<String, Int>>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val reply = when (request.url.encodedPath) {
                "/api/tv/perfis" -> current
                "/api/tv/sincronizar" -> {
                    val buffer = okio.Buffer()
                    request.body!!.writeTo(buffer)
                    val event = JSONObject(buffer.readUtf8())
                    sent.add(event.getString("person") to event.getInt("rating"))
                    "{}"
                }
                else -> error("Unexpected route")
            }
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(reply.toResponseBody()).build()
        }.build()
        fun reconnect() = FinderRequests(client, store).refreshDownloads()
        reconnect()
        assertEquals(listOf("bruno" to 6), sent)
        current = roster
        reconnect()
        reconnect()
        assertEquals(listOf("bruno" to 6, "iara" to 8), sent)
        assertFalse(store.pendingSync())
    }

    @Test fun offlineRetriesSurviveRestartAndValidateTheRosterBeforePosting() {
        val instant = java.time.Instant.parse("2026-09-14T18:00:00Z").toEpochMilli()
        val phone = FinderStore(app, { instant }) { key }
        phone.pair(token)
        var roster = """{"profiles":[{"person":"iara","membership":"one"}]}"""
        phone.rememberLocks(token, token, JSONObject(roster))
        phone.record(film, 2300)
        val episode = film.copy(show = "tt9050701", id = "tt9050712", season = 1, number = 2)
        phone.record(episode, 0, true, 9)
        val sent = mutableListOf<JSONObject>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val profiles = req.url.encodedPath.endsWith("/perfis")
            if (!profiles) {
                assertEquals("/api/tv/sincronizar", req.url.encodedPath)
                val buffer = okio.Buffer()
                req.body!!.writeTo(buffer)
                sent.add(JSONObject(buffer.readUtf8()))
                if (sent.size == 1) throw java.io.IOException("lost acknowledgement")
            }
            okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body((if (profiles) roster else "{}").toResponseBody()).build()
        }.build()
        fun reconnect() = FinderRequests(client, store).refreshDownloads()
        reconnect()
        reconnect()
        reconnect()
        assertEquals(3, sent.size)
        assertEquals(sent.first().getString("id"), sent[1].getString("id"))
        assertNotEquals(sent.first().getString("id"), sent.last().getString("id"))
        assertEquals("2026-09-14",sent.last().getString("day"))
        assertEquals(2300, sent.first().getInt("position"))
        assertEquals(episode.id, sent.last().getString("episodeId"))
        assertEquals(9, sent.last().getInt("rating"))
        phone.record(film, 3400)
        roster = roster.replace("one", "two")
        reconnect()
        phone.revoke(token)
        phone.record(film, 5000)
        reconnect()
        assertEquals(3, sent.size)
        phone.signOut()
    }

    @Test fun administrationKeepsRotatingProofsOffTheBridgeAndDropsThemOnExit() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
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
        for (action in listOf("por", "tirar")) {
            val result = api.request("administrar", token, """{"action":"$action","person":"teo"}""")
            assertEquals(200, result.first)
            assertEquals(403, api.request("resolver", token, """{"attendees":["teo"]}""").first)
        }
        send("exit")
        send("start")
        assertEquals(listOf("", "secret1", "secret2", "secret3", "secret4", ""), proofs)
        assertEquals(token,store.deviceToken())
        store.signOut()
    }

    @Test fun aLostConfirmationOnlyRetriesTheStatusAndKeepsBothProofsNative() {
        store.pair(token)
        fixtureUnlock()
        val steps = mutableListOf<String>()
        var expected = "first"
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val buffer = okio.Buffer()
            request.body!!.writeTo(buffer)
            val input = JSONObject(buffer.readUtf8())
            val step = input.optString("step")
            steps.add(step)
            if (step == "confirm") {
                assertEquals("first", input.getString("proof"))
                expected = input.getString("next")
                throw java.io.IOException("Lost reply")
            }
            val allowed = step.isEmpty() || input.getString("proof") == expected
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(if (allowed) 200 else 403).message("Fixture")
                .body("""{"proof":"$expected","stage":"done"}""".toResponseBody()).build()
        }.build(), store)
        api.request("administrar", token, """{"action":"start"}""")
        fun send(step: String) = api.request("administrar", token, """{"action":"files","step":"$step","person":"iara"}""")
        assertThrows(java.io.IOException::class.java) { send("confirm") }
        assertEquals(200 to """{"stage":"done"}""", send("status"))
        assertEquals(listOf("", "confirm", "status", "status"), steps)
        store.signOut()
    }

    @Test fun personalTransfersSendTheUnlockWhileOtherAdministrationUsesOnlyTheDevice() {
        store.pair(token)
        fixtureUnlock()
        val headers = mutableListOf<String?>()
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            headers.add(chain.request().header("Authorization"))
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("{}".toResponseBody()).build()
        }.build(), store)
        for (action in listOf("start", "exportar", "backup", "preview", "restore", "cancel", "files",
            "servico-lista", "servico-codigo", "servico-espera", "exit")) {
            api.request("administrar", token, """{"action":"$action","person":"iara"}""")
        }
        assertEquals(listOf("Bearer $token") + List(9) { "Bearer $token.$proof" } + "Bearer $token", headers)
        store.signOut()
    }

    @Test fun administrationCanInviteSomeoneOutsideTheCachedRoster() {
        store.pair(token)
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
        fixture(403, "/api/tv/administrar") {
            it.request("administrar", token, """{"action":"por","person":"teo"}""")
        }
        store.signOut()
    }

    @Test fun terminalAdministrationSuccessForgetsTheInstallation() {
        for (action in listOf("disconnect", "login")) {
            store.pair(token)
            fixtureUnlock()
            store.beginDownload(token, film).use {
                it.copy("clip".byteInputStream(), 4) {}
                it.publish()
            }
            store.lockProfiles()
            val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body("""{"saved":true,"signedOut":true}""".toResponseBody()).build()
            }.build(), store)
            val response = api.request("administrar", token, """{"action":"$action"}""")
            assertTrue(JSONObject(response.second).getBoolean("signedOut"))
            assertNull(store.deviceToken())
            assertNull(store.localFile("iara", film.id))
            assertTrue(store.unlockLocal("iara", "0042"))
            assertEquals("clip", store.localFile("iara", film.id)!!.readText())
            store.logout { fail("Already revoked") }
            assertFalse(store.unlockLocal("iara", "0042"))
            assertTrue(DownloadStore(app).profiles().isEmpty())
        }
    }

    class LocalPlayer : ViewingActivity() {
        override lateinit var store: FinderStore
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            fail("A local file must never use the resolver")
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun newPinBeforeRevocationCanStillProtectTheExistingLibrary() = enrollDownloads(true)
    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun downloadsEnrollsALegacyPinOnlyOnceBeforeRevocationAndRestart() = enrollDownloads(false)

    private fun enrollDownloads(revoked: Boolean) {

        store.pair(token)
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        val roster = JSONObject("""{"profiles":[{"person":"iara"}]}""")
        store.rememberLocks(token, token, roster)
        val profile = roster.getJSONArray("profiles").getJSONObject(0).put("locked", true)
        profile.put("playbackProfile", JSONObject("""{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}"""))
        if (revoked) profile.put("recovery", "local.device.signature")
        store.rememberLocks(token, token, roster)
        if (revoked) store.revoke(token)
        store.lockProfiles()
        assertNull(store.localFile("iara", film.id))
        var attempts = 0
        val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("/api/tv/desbloquear", request.url.encodedPath)
            val buffer = okio.Buffer()
            request.body!!.writeTo(buffer)
            val input = JSONObject(buffer.readUtf8())
            assertEquals("iara", input.getString("person"))
            val response = if (revoked) {
                assertEquals("Bearer local.device.signature", request.header("Authorization"))
                """{"confirmed":true}"""
            } else """{"unlock":"$proof"}"""
            attempts++
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(if (input.getString("pin") == "0042") 200 else 403)
                .message("result").body(response.toResponseBody()).build()
        }.build(), store)
        // The site says that it was wrong; about a device it no longer knows, it does not.
        val wrong = runCatching { api.unlockDownloads("iara", "0041") }
        if (revoked) assertFalse(wrong.getOrThrow()) else assertNull((wrong.exceptionOrNull() as PinRefused).wait)
        assertNull(store.localFile("iara", film.id))
        assertTrue(api.unlockDownloads("iara", "0042"))
        assertEquals(token, store.bearer(token))
        store.lockProfiles()
        assertFalse(api.unlockDownloads("iara", "0041"))
        assertEquals(2, attempts)
        store.revoke(token)
        store.lockProfiles()
        val restarted = FinderRequests(OkHttpClient(), store)
        assertNull(store.localFile("iara", film.id))
        assertTrue(restarted.unlockDownloads("iara", "0042"))
        val intent = android.content.Intent().putExtra("viewing",
            """{"offline":true,"person":"iara","film":"tt9000102"}""")
        val controller = org.robolectric.Robolectric.buildActivity(LocalPlayer::class.java, intent)
        controller.get().store = store
        val activity = controller.setup().get()
        val video = activity.window.decorView.allViews.filterIsInstance<PhoneVideo>().single()
        val player = video.view!!.player!!
        assertEquals(store.localFile("iara", film.id)!!.absolutePath, player.url)
        assertTrue(player.playWhenReady)
        val audio = tracks("audio/mp4a-latm", "eng", "por")
        val text = tracks("text/vtt", "por")
        PlayerEvents.listener.onTracksChanged(androidx.media3.common.Tracks(listOf(audio, text)))
        val chosen = player.trackSelectionParameters.overrides
        assertEquals(listOf(1), chosen[audio.mediaTrackGroup]?.trackIndices)
        assertEquals(listOf(0), chosen[text.mediaTrackGroup]?.trackIndices)
        controller.pause().stop().destroy()
        store.signOut()
    }

    @Test fun logoutDuringDeliveryCannotRestoreOldGroupActivity() {
        store.pair(token)
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        queue.write(DeviceRecord.OLD_DELIVERIES, """{"pairing":"$pairing","entries":[{"viewers":[{"person":"iara"},{"person":"teo"}]}]}""")
        store.drain(token) {
            store.logout { }
            assertNull(queue.read(DeviceRecord.OLD_DELIVERIES))
            store.pair("other")
            200
        }
        assertNull(queue.read(DeviceRecord.OLD_DELIVERIES))
        store.signOut()
    }

    @Test fun localPinSurvivesServerOutageAndRevocationBetweenEpisodes() {
        store.pair(token)
        fixtureUnlock()
        store.lockProfiles()
        assertTrue(store.unlockLocal("iara", "0042"))
        for (status in listOf(503, 410)) {
            fixture(status, "/api/tv/perfis") { it.refreshDownloads() }
            assertFalse(store.locked("iara"))
            assertEquals(if (status == 503) token else null, store.deviceToken())
        }
        store.lockProfiles()
        assertTrue(store.locked("iara"))
        store.signOut()
    }

    @Test fun removingAControllerClosesItsSocketAndDropsAlreadyQueuedCommands() {
        store.pair(token)
        val sent = mutableListOf<String>()
        var cancelled = false
        var opened = 0
        lateinit var observer: okhttp3.WebSocketListener
        val socket = object : okhttp3.WebSocket {
            override fun request(): okhttp3.Request = error("Unused")
            override fun queueSize() = 0L
            override fun send(text: String) = sent.add(text)
            override fun send(bytes: okio.ByteString) = false
            override fun close(code: Int, reason: String?) = false
            override fun cancel() { cancelled = true }
        }
        val factory = object : okhttp3.WebSocket.Factory {
            override fun newWebSocket(request: okhttp3.Request, listener: okhttp3.WebSocketListener): okhttp3.WebSocket {
                opened++
                observer = listener
                return socket
            }
        }
        val received = mutableListOf<String>()
        val remote = LiveSocket(store, factory) { received.add(it.getString("type")) }
        val hello = """{"type":"list","person":"iara"}"""
        remote.connect(token, hello)
        observer.onMessage(socket, """{"type":"play"}""")
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"teo"}]}"""))
        remote.send("pause")
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertTrue(cancelled)
        assertTrue(sent.isEmpty())
        assertEquals(listOf("closed"), received)
        remote.connect(token, hello)
        assertEquals(1, opened)
        store.signOut()
    }


    @Test fun aRevokedPlayerCannotSyncOrFetchBytesFromAnAlreadyResolvedUrl() {
        store.pair(token)
        val paths = mutableListOf<String>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            paths.add(chain.request().url.encodedPath)
            store.revoke(token)
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("""{"url":"https://media.example/clip"}""".toResponseBody()).build()
        }.build()
        val api = FinderRequests(client, store)
        store.beginDownload(token, film).use { pending ->
            assertThrows(IllegalStateException::class.java) { api.transfer(token, "casa", film, pending) {} }
        }
        assertFalse(api.save("posicao", token, JSONObject().put("person", film.person)))
        assertEquals(listOf("/api/tv/resolver"), paths)
    }

    @Test fun removedMembersKeepTheirFilesWithoutTransfersOrHistoryDelivery() {
        store.pair(token)
        val roster = JSONObject("""{"profiles":[{"person":"iara"},{"person":"teo"}]}""")
        store.rememberLocks(token, token, roster)
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        queue.write(DeviceRecord.OLD_DELIVERIES, """{"pairing":"$pairing","entries":[{"film":"tt9000102","viewers":[{"person":"iara"},{"person":"teo"}]}]}""")
        store.beginDownload(token, film).use { pending ->
            pending.copy("new".byteInputStream(), 3) {}
            roster.getJSONArray("profiles").remove(0)
            store.rememberLocks(token, token, roster)
            assertThrows(IllegalStateException::class.java) { pending.publish() }
        }
        assertEquals("clip", store.localFile("iara", film.id)!!.readText())
        assertThrows(IllegalStateException::class.java) { store.beginDownload(token, film) }
        val delivered = mutableListOf<String>()
        store.drain(token) {
            delivered.add(it.getJSONArray("viewers").getJSONObject(0).getString("person"))
            200
        }
        assertEquals(listOf("teo"), delivered)
        store.signOut()
    }

    @Test fun protectedLibrarySurvivesRevocationAndRestartWithoutAnOnlineProof() {
        store.pair(token)
        fixtureUnlock()
        store.beginDownload(token, film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        store.lockProfiles()
        fixture(401, "/api/tv/perfis") { it.refreshDownloads() }
        val restarted = FinderStore(app, { 9999999999999L }) { key }
        assertNull(restarted.deviceToken())
        assertNull(restarted.localFile("iara", film.id))
        assertFalse(restarted.unlockLocal("iara", "0041"))
        assertFalse(restarted.unlockLocal("teo", "0042"))
        assertTrue(restarted.unlockLocal("iara", "0042"))
        assertEquals("clip", store.localFile("iara", film.id)!!.readText())
        assertNull(store.localFile("teo", film.id))
        assertEquals(token, store.bearer(token))
        store.lockProfiles()
        assertNull(store.localFile("iara", film.id))
        restarted.logout { fail("Already revoked") }
        assertFalse(store.unlockLocal("iara", "0042"))
        assertTrue(DownloadStore(app).profiles().isEmpty())
    }

    private fun fixtureUnlock() {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body("""{"unlock":"$proof"}""".toResponseBody()).build()
        }.build()
        FinderRequests(client, store).request("desbloquear", token, """{"person":"iara","pin":"0042"}""")
    }

    @Test fun aProfileThatWaitsSaysForHowLong() {
        store.pair(token)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(429).message("Busy").body("{\"error\":\"busy\",\"wait\":300}".toResponseBody()).build()
        }.build()
        val api = FinderRequests(client, store)
        val (status, data) = api.request("desbloquear", token, "{\"person\":\"iara\",\"pin\":\"0042\"}")
        assertEquals(300, pinRefused(status, data)!!.wait)
        val refused = runCatching { api.castPin(token, "iara", "0042") }.exceptionOrNull() as PinRefused
        assertEquals("Muitas tentativas. Tente de novo em 5 minutos.", pinRefusalWords(refused))
        assertEquals("Muitas tentativas. Tente de novo em 1 minuto.", pinRefusalWords(PinRefused(1)))
        assertEquals("Muitas tentativas. Tente de novo em 6 horas.", pinRefusalWords(PinRefused(21600)))
        assertEquals("Confira o PIN e tente de novo.", pinRefusalWords(pinRefused(403, "{}")!!))
        assertEquals(60, pinRefused(429, "")!!.wait)
        // Not the site's: nothing says whether the PIN was wrong.
        assertNull(pinRefused(403, ""))
        assertNull(pinRefused(503, "{}"))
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
        queue.write(DeviceRecord.OLD_DELIVERIES, """{"pairing":"$pairing","entries":[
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
        assertNull(queue.read(DeviceRecord.OLD_DELIVERIES))
        api.drain(token)
        assertEquals(listOf("bruno0", "teo0", "iara0", "iara9"), delivered)
        assertNull(queue.read(DeviceRecord.OLD_DELIVERIES))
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

    private fun duringTransfer(action: String, status: Int, saved: String? = null, reject: (FinderRequests) -> Unit) {
        store.pair(token)
        store.beginDownload(token, film).use {
            it.copy("old".byteInputStream(), 3) {}
            it.publish()
        }
        fixture(status, "/api/tv/resolver", "/media", "/api/tv/$action") { api ->
            store.beginDownload(token, film).use { pending ->
                // Windows cannot unlink the open staging file. Reject before publication
                // once its stream closes there, and during the write on Android-like hosts.
                val windows = java.io.File.separatorChar == '\\'
                api.transfer(token, "casa", film, pending) { if (!windows) reject(api) }
                if (windows) reject(api)
                assertNull(store.deviceToken())
                assertThrows(IllegalStateException::class.java) { pending.publish() }
            }
        }
        assertEquals("old", DownloadStore(app).file(film.person, film.id)!!.readText())
        if (saved != null) assertEquals(saved, queue.read(DeviceRecord.OLD_DELIVERIES))
        store.signOut()
    }

    @Test fun playbackRejectionDuringDownloadKeepsOnlyTheCompletedFilm() {
        for (status in listOf(401, 410)) duringTransfer("resolver", status) { playback ->
            assertThrows(IllegalStateException::class.java) { playback.resolve(token, JSONObject()) }
        }
    }

    @Test fun staleGroupBeforeRosterRefreshKeepsTheRemainingViewersDownload() {
        store.pair(token)
        val roster = JSONObject("""{"profiles":[{"person":"iara"},{"person":"teo"}]}""")
        store.rememberLocks(token, token, roster)
        val group = JSONObject("""{"household":"casa","film":"tt9000102","attendees":["teo","iara"]}""")
        val other = film.copy(person = "teo", name = "Teo")
        store.beginDownload(token, other).use { pending ->
            pending.copy("clip".byteInputStream(), 4) {}
            fixture(400, "/api/tv/resolver") { api ->
                assertThrows(IllegalStateException::class.java) { api.resolve(token, group) }
            }
            fixture(400, "/api/tv/posicao") { api ->
                assertThrows(IllegalStateException::class.java) { api.position(token, group) }
            }
            group.put("position", 900).put("revisions", org.json.JSONArray("[1,1]"))
            fixture(400, "/api/tv/posicao") { assertFalse(it.save("posicao", token, group)) }
            assertEquals(token, store.deviceToken())
            roster.getJSONArray("profiles").remove(0)
            store.rememberLocks(token, token, roster)
            pending.publish()
        }
        assertEquals("clip", store.localFile("teo", other.id)!!.readText())
        store.signOut()
    }

    @Test fun positionReportsOnlyKnownRefusalCodes() {
        store.pair(token)
        for (reason in listOf("stale_revisions", "invalid_progress", "untrusted")) {
            val api = FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(400).message("Bad request").body(JSONObject().put("reason", reason).toString().toResponseBody()).build()
            }.build(), store)
            val error = assertThrows(Refusal::class.java) { api.position(token, JSONObject()) }
            assertEquals(if (reason == "untrusted") "refusal" else reason, error.kind())
            assertEquals(400, error.code)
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

    class QueuedPlayer : ViewingActivity() {
        // No subtitle lookup leaves the test: the lookup is SubtitlesTest's.
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        val reports = mutableListOf<JSONObject>()
        var countdownStart: Long? = null
        override fun report() {
            val frame = state()
            if (countdownStart == null && frame.optBoolean("countdown")) {
                countdownStart = android.os.SystemClock.uptimeMillis()
            }
            reports.add(frame)
        }
        override lateinit var store: FinderStore
        internal var live: LiveHost? = null
        override val host: LiveHost? get() = live ?: super.host
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val paths = mutableListOf<String>()
        val bodies = mutableListOf<JSONObject>()
        /** What the resolver says beside the source. */
        var more = JSONObject()
        var completionFailures = 0
        var pinRequired = true
        var placesFail = false
        var offlineHistory = false
        val positions = mutableMapOf<String, Pair<String, Int>>()
        val acceptedHistory = mutableListOf<JSONObject>()
        private val revisions = mutableListOf(2,5)
        override val requests by lazy {
            FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                paths.add(request.url.encodedPath)
                val buffer = okio.Buffer()
                request.body?.writeTo(buffer)
                bodies.add(if (request.body == null) JSONObject() else JSONObject(buffer.readUtf8()))
                // PlaybackStartsTest has what a start tells.
                if (bodies.last().has("start")) {
                    paths.removeAt(paths.lastIndex)
                    bodies.removeAt(bodies.lastIndex)
                    return@addInterceptor okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                        .code(204).message("").body("".toResponseBody()).build()
                }
                if (bodies.last().optBoolean("completed") && completionFailures > 0) {
                    completionFailures--
                    throw java.io.IOException("Offline")
                }
                val input = bodies.last()
                if (paths.last().endsWith("episodio-visto")) {
                    if (offlineHistory) throw java.io.IOException("Offline")
                    acceptedHistory.add(input)
                }
                val write = paths.last().endsWith("posicao") && input.has("revisions") && input.has("episodeId")
                val stale = write && input.getJSONArray("revisions").toString() != org.json.JSONArray(revisions).toString()
                if (write && !stale) {
                    revisions.indices.forEach { i ->
                        positions[input.getJSONArray("attendees").getString(i)] = input.getString("episodeId") to input.getInt("position")
                        revisions[i]++
                    }
                }
                val body = if (paths.last().endsWith("perfis")) {
                    """{"household":"home","target":true,"profiles":[{"person":"iara","name":"Iara"},{"person":"teo","name":"Teo","locked":$pinRequired,
                    "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"pt","subtitleLanguage":"en",
                    "maxResolution":720,"subtitlesOnlyWhenAudioDiffers":false}}]}"""
                } else if (paths.last().endsWith("transmitir")) """[{"film":"tt9000101","title":"Outro"},{"film":"tt9000102","title":"Maré Baixa"},{"film":"tt9050703","title":"Estação Norte",
                    "item":{"episode":"tt9050705","season":1,"number":2,"title":"Plataforma 2","code":"T1E2"}}]"""
                else if (paths.last().endsWith("desbloquear")) """{"unlock":"fixture"}"""
                else if (request.url.encodedPath.endsWith("resolver")) {
                    val source = JSONObject("""{"url":"https://fixture.test/movie","next":1,
                        "nextEpisode":{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}}""")
                    if (input.optString("film") == "tt9000102") {
                        source.put("sources", org.json.JSONArray("[1,2]")).put("next", input.optInt("from") + 1)
                        if (input.optBoolean("title") && input.optInt("from") == 0) source.put("title", "Maré Baixa")
                    }
                    more.keys().forEach { source.put(it, more.get(it)) }
                    source.toString()
                }
                    else """{"position":${input.optInt("position")},"revisions":$revisions}"""
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(if (stale) 400 else if (placesFail && paths.last().endsWith("posicao") && input.has("revisions")) 503 else if (paths.last().endsWith("desbloquear") && input.optString("pin") != "0042") 403 else 200).message("OK").body(body.toResponseBody()).build()
            }.build(), store)
        }
    }

    private fun episodeTv(autoplay: Boolean = false, check: QueuedPlayer.() -> Unit) {
        org.robolectric.Shadows.shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        store.pair(token)
        val intent = android.content.Intent().putExtra("viewing", """{"film":"tt9050701","films":[{"id":"tt9000101","title":"Outro"}],"household":"home",
            "chooser":"iara","attendees":["bruno","iara"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "autoplay":$autoplay,"subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = org.robolectric.Robolectric.buildActivity(QueuedPlayer::class.java, intent)
        controller.get().store = store
        val activity = controller.setup().get()
        try {
            activity.drain()
            activity.settledMedia()
            activity.check()
        } finally {
            controller.pause().stop().destroy()
            store.signOut()
        }
    }

    /** What the TV of [sentTitle] said to its phones. */
    private val said = mutableListOf<JSONObject>()
    private fun answers() = said.filter { it.getString("type") == "title" }.map { it.getString("answer") }.also { said.clear() }

    /** A player opened for a title Teo's phone sent as [chooser] (#3037), from [place] when it was playing there (#3768). */
    private fun sentTitle(chooser: String, place: Int? = null, film: String = """"film":"tt9000101"""", more: String = "{}",
        check: QueuedPlayer.() -> Unit) {
        org.robolectric.Shadows.shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val paired = store
        paired.pair(token)
        lateinit var server: okhttp3.WebSocketListener
        val socket = object : okhttp3.WebSocket {
            override fun request(): okhttp3.Request = error("Unused")
            override fun queueSize() = 0L
            override fun send(text: String) = said.add(JSONObject(text))
            override fun send(bytes: okio.ByteString) = true
            override fun close(code: Int, reason: String?) = true
            override fun cancel() = Unit
        }
        val live = LiveHost(app, { paired }, object : okhttp3.WebSocket.Factory {
            override fun newWebSocket(request: okhttp3.Request, listener: okhttp3.WebSocketListener): okhttp3.WebSocket {
                server = listener
                return socket
            }
        }, {})
        live.onScreen(true)
        server.onMessage(socket, phones(connected = true).put("type", "opened").put("id", "tv").toString())
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        val intent = android.content.Intent().putExtra("viewing", """{"films":[],"household":"home","chooser":"iara","attendees":["bruno","iara"],
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "autoplay":false,"subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"},
            "cast":{"type":"title",$film,"chooser":"$chooser","controller":"phone"${place?.let { ""","position":$it""" }.orEmpty()}}}""")
        val controller = org.robolectric.Robolectric.buildActivity(QueuedPlayer::class.java, intent)
        controller.get().more = JSONObject(more)
        controller.get().store = paired
        controller.get().live = live
        val activity = controller.setup().get()
        try {
            activity.drain()
            activity.check()
        } finally {
            controller.pause().stop().destroy()
            live.onScreen(false)
            store.signOut()
        }
    }

    /** The TV's phones, as the connection tells them: Teo's, and one more. */
    private fun phones(connected: Boolean, other: Boolean = true) = JSONObject("""{"type":"remotes","remotes":[
        {"id":"phone","name":"Celular de Teo","connected":$connected},{"id":"other","name":"Celular de Bruno","connected":$other}]}""")

    private fun QueuedPlayer.drain() {
        worker.runAll()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    }

    private fun QueuedPlayer.settledMedia(): androidx.media3.exoplayer.ExoPlayer {
        val view = window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single()
        val media = view.player as androidx.media3.exoplayer.ExoPlayer
        repeat(6) {
            val done = java.util.concurrent.CountDownLatch(1)
            android.os.Handler(media.playbackLooper).post { done.countDown() }
            assertTrue(done.await(5, java.util.concurrent.TimeUnit.SECONDS))
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        }

        return media
    }

    private fun QueuedPlayer.endEpisode() {
        val media = settledMedia()
        // The minute of silence can drain on its own in real time; otherwise the episode ends here.
        if (media.playbackState == androidx.media3.common.Player.STATE_READY) {
            media.removeMediaItem(0)
            settledMedia()
        }
        assertEquals(androidx.media3.common.Player.STATE_ENDED,media.playbackState)
        drain()
    }

    /** What the TV says to the phone that asked for a panel, or took a row of it. */
    private fun QueuedPlayer.ask(name: String, what: String, more: JSONObject.() -> Unit = {}): JSONObject {
        said.clear()
        receive(JSONObject().put("type", "panel").put("name", name).put("do", what).put("controller", "phone").apply(more))
        return said.last { it.getString("type") == "panel" }
    }
    private fun JSONObject.labels() = getJSONArray("sections").let { all -> List(all.length()) { all.getJSONObject(it) } }
        .flatMap { section -> section.optJSONArray("rows")?.let { rows -> List(rows.length()) { rows.getJSONObject(it).getString("label") } }.orEmpty() }

    /** Voz, Legenda and Qualidade of the remote (#3765) are the player's, and the film shows whole. */
    @Config(shadows = [PausedTitle::class])
    @Test fun aPhoneOpensThePlayersPanelsWithNothingOverTheFilm() = sentTitle("iara") {
        repeat(2) { drain() }
        settledMedia()
        val asked = resolutions().size
        assertEquals("Voz", ask("voice", "open").getString("title"))
        assertEquals("Legenda", ask("subtitles", "open").getString("title"))
        val quality = ask("quality", "open")
        assertEquals("Qualidade", quality.getString("title"))
        assertEquals("Automática", quality.labels().first())
        val panel = window.decorView.allViews.filterIsInstance<PlayerPanel>().single()
        assertFalse(panel.isOpen)
        assertNull(org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
        // Each quality closes the panel, as on the TV, and the player looks for its file.
        val closed = ask("quality", "take") { put("sample", quality.getLong("sample")).put("row", 1) }
        assertTrue("$closed", closed.optBoolean("closed"))
        drain()
        assertEquals(asked + 1, resolutions().size)
        assertFalse(panel.isOpen)
        // Her remote shows what she chose: the TV says nothing once it opens either.
        settledMedia()
        drain()
        assertNull(org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
    }

    /** Episódios, Detalhes and Opções of the remote (#3766), and the skip while the player offers it. */
    @Config(shadows = [PausedTitle::class])
    @Test fun aPhoneHasTheRestOfThePlayerToo() = sentTitle("iara", film =
        """"film":"tt9050701","episodeId":"tt9050713","season":2,"episode":1""", more =
        """{"markers":{"intro":{"start":10,"end":30}},"allEpisodes":[
            {"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1","label":"T2E1 · Inverno","current":true},
            {"episode":"tt9050714","season":3,"number":1,"title":"Verão","code":"T3E1","label":"T3E1 · Verão","current":false}]}""") {
        repeat(2) { drain() }
        val media = settledMedia()
        fun at(ms: Long) {
            media.seekTo(ms)
            reports.clear()
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(600))
        }
        assertFalse(state().has("skip"))
        at(12_000)
        assertEquals("""{"label":"Pular abertura","to":30000}""", reports.last().getJSONObject("skip").toString())
        at(30_000)
        assertFalse(reports.last().has("skip"))

        val details = ask("details", "open")
        assertEquals("Detalhes", details.getString("title"))
        assertFalse("The phone opens the page by itself", details.toString().contains("Ver mais detalhes"))
        assertTrue("$details", details.toString().contains("Em reprodução"))

        val options = ask("options", "open")
        assertEquals(listOf("Velocidade", "Imagem", "Volume do filme", "Relatar problema"), options.labels())
        val report = ask("options", "take") { put("sample", options.getLong("sample")).put("row", 3) }
        assertEquals("Relatar problema", report.getString("title"))
        assertNull(org.robolectric.shadows.ShadowDialog.getLatestDialog())

        val playing = ask("episodes", "open")
        assertEquals(listOf("T2E1 · Inverno"), playing.labels())
        val next = ask("episodes", "take") { put("sample", playing.getLong("sample")).put("row", 0).put("by", 1) }
        assertEquals(listOf("T3E1 · Verão"), next.labels())
        assertFalse(window.decorView.allViews.filterIsInstance<PlayerPanel>().single().isOpen)
        val closed = ask("episodes", "take") { put("sample", next.getLong("sample")).put("row", 1) }
        assertTrue("$closed", closed.optBoolean("closed"))
        repeat(3) { drain() }
        assertEquals("tt9050714", resolutions().last().getString("episodeId"))
    }

    /** The places this TV asked the site to keep. */
    private fun QueuedPlayer.kept() = paths.indices.filter { paths[it].endsWith("posicao") && bodies[it].has("revisions") }
        .map { bodies[it].getInt("position") }
    private fun letGo() = said.count { it.getString("type") == "here" }
    private fun here(film: String = "tt9000101") =
        JSONObject().put("type", "here").put("film", film).put("controller", "phone")

    /** Ver aqui (#3767). */
    @Config(shadows = [PausedTitle::class])
    @Test fun aFilmThePhoneShowsNowIsKeptAndClosedOnItsPageBeforeTheTvSaysSo() = sentTitle("iara") {
        repeat(2) { drain() }
        settledMedia().seekTo(13_000)
        drain()
        settledMedia()
        drain()
        said.clear()
        // It moved on by itself: what plays goes on.
        receive(here("tt9000102"))
        assertEquals(1, letGo())
        assertFalse(isFinishing)
        said.clear()

        val pages = mutableListOf<JSONObject>()
        PlaybackSettingsLink.details = { pages += JSONObject(it) }
        try {
            receive(here())
            assertEquals("The place is not kept yet", 0, letGo())
            assertFalse(settledMedia().playWhenReady)
            drain()
            assertTrue(isFinishing)
            assertEquals(13_000, kept().last())
            assertEquals("tt9000101", pages.single().getString("film"))
            assertEquals("phone", said.single { it.getString("type") == "here" }.getString("controller"))
            // From here only the phone writes.
            val writes = kept().size
            drain()
            assertEquals(writes, kept().size)
        } finally {
            PlaybackSettingsLink.details = null
        }
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun leavingAnUnlockedCastDoesNotReturnItsPositionToTheTvProfile() = episodeTv {
        pinRequired = false
        fun dialog() = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        receive(phones(connected = true))
        receive(state().apply { remove("episodeId") }.put("type","replace").put("film","tt9000101")
            .put("chooser","teo").put("controller","phone"))
        drain()
        assertTrue(dialog().window!!.decorView.allViews.none { it is android.widget.EditText })
        dialog().getButton(-1).performClick()
        repeat(4) { drain() }
        assertEquals("teo", resolutions().last().getString("chooser"))
        settledMedia().seekTo(13000)
        finish()
        drain()
        assertNull(org.robolectric.Shadows.shadowOf(this).resultIntent)
        assertEquals(13000, bodies.last().getInt("position"))
        assertEquals("""["teo"]""", bodies.last().getJSONArray("attendees").toString())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun incomingChooserRequiresConfirmationAndKeepsTheTvOutOfPersonalHistory() = episodeTv {
        fun dialog() = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        receive(phones(connected = true))
        fun cast() {
            receive(state().apply { remove("episodeId") }.put("type","replace").put("film","tt9000101").put("chooser","teo").put("controller","phone"))
            drain()
            val text = dialog().window!!.decorView.allViews.filterIsInstance<android.widget.TextView>().joinToString { it.text }
            for (name in listOf("Teo", "Iara", "Outro")) assertTrue("$paths: $text", name in text)
        }
        cast()
        dialog().cancel()
        drain()
        assertEquals(1, resolutions().size)
        cast()
        dialog().getButton(-2).performClick()
        drain()
        assertEquals(1, resolutions().size)
        cast()
        val question = dialog()
        val pin = question.window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single()
        pin.setText("1111")
        question.getButton(-1).performClick()
        repeat(2) { drain() }
        assertEquals(1, resolutions().size)
        // A wrong PIN says so and leaves the question open for another try.
        assertTrue(question.isShowing)
        assertEquals("", pin.text.toString())
        assertTrue(question.window!!.decorView.allViews.filterIsInstance<android.widget.TextView>().any { it.isShown && "Confira o PIN e tente de novo." in it.text })
        pin.setText("0042")
        dialog().getButton(-1).performClick()
        repeat(4) { drain() }
        assertEquals("teo", resolutions().last().getString("chooser"))
        assertEquals(720, resolutions().last().getInt("maxResolution"))
        assertEquals("""["bruno","iara","teo"]""", resolutions().last().getJSONArray("attendees").toString())
        assertEquals("""["teo"]""", bodies.last().getJSONArray("attendees").toString())
        assertEquals(token, store.bearer(token))
        settledMedia().seekTo(15000)
        receive(phones(connected = true, other = false))
        // The phone closed its remote, or lost its connection (#3758).
        receive(phones(connected = false))
        assertFalse(isFinishing)
        receive(left("other"))
        assertFalse(isFinishing)
        receive(left("phone"))
        assertTrue(isFinishing)
        drain()
        assertEquals(15000, bodies.last().getInt("position"))
        assertEquals("""["teo"]""", bodies.last().getJSONArray("attendees").toString())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleSentWithItsPlaceStartsThere() = sentTitle("iara", 21_000) {
        repeat(3) { drain() }
        assertEquals(21_000, settledMedia().currentPosition.toInt())
        assertEquals(listOf("opening"), answers())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleSentToTheTvLeavesAFileWithoutPictureAtItsPlace() = sentTitle("iara", 21_000, """"film":"tt9000102"""") {
        repeat(3) { drain() }
        val first = settledMedia()
        val asked = paths.count { it.endsWith("resolver") }
        val picture = androidx.media3.common.Format.Builder().setSampleMimeType("video/theora").build()
        PlayerEvents.listener.onTracksChanged(androidx.media3.common.Tracks(listOf(androidx.media3.common.Tracks.Group(
            androidx.media3.common.TrackGroup(picture), false, intArrayOf(androidx.media3.common.C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false)))))
        repeat(3) { drain() }
        assertTrue(paths.count { it.endsWith("resolver") } > asked)
        assertTrue(settledMedia() !== first)
        assertEquals(21_000, settledMedia().currentPosition.toInt())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleWithNoPlaceIsNotAnswered() = sentTitle("iara") {
        repeat(3) { drain() }
        assertEquals(0, settledMedia().currentPosition.toInt())
        receive(state().apply { remove("position") }.put("type", "replace").put("film", "tt9000102").put("chooser", "iara").put("controller", "phone"))
        repeat(4) { drain() }
        assertEquals("tt9000102", resolutions().last().getString("film"))
        assertEquals(emptyList<String>(), answers())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aPlaceTakesTheOneOfWhatPlaysAndTheNextTitleHasItsOwn() = sentTitle("iara") {
        repeat(3) { drain() }
        settledMedia().seekTo(5000)
        fun replace(film: String) = state().apply { remove("position") }.put("type", "replace").put("film", film).put("chooser", "iara").put("controller", "phone")
        // The same film, from the phone's place.
        receive(replace("tt9000101").put("position", 33_000))
        repeat(4) { drain() }
        assertEquals(33_000, settledMedia().currentPosition.toInt())
        assertEquals(listOf("opening"), answers())
        receive(replace("tt9000102"))
        repeat(4) { drain() }
        assertEquals(0, settledMedia().currentPosition.toInt())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aPlaceForAnotherProfileWaitsForTheTvAndIsToldEitherWay() {
        fun question() = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        sentTitle("teo", 21_000) {
            answers()
            question().getButton(-2).performClick()
            drain()
            assertEquals(listOf("declined"), answers())
            assertTrue(isFinishing)
        }
        sentTitle("teo", 21_000) {
            question().window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single().setText("0042")
            answers()
            question().getButton(-1).performClick()
            repeat(5) { drain() }
            assertEquals(listOf("opening"), answers())
            assertEquals(21_000, settledMedia().currentPosition.toInt())
        }
    }

    /** A title the phone [from] sent, once its person said yes to replacing what the TV has (#4921). */
    private fun confirmed(film: String, chooser: String = "iara", from: String = "other") = JSONObject().put("type", "title")
        .put("replace", true).put("film", film).put("chooser", chooser).put("controller", from)
    private fun replaced() = said.filter { it.getString("type") == "replaced" }
        .map { it.getString("controller") to it.getString("film") }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleStillOpeningGivesItsPlaceToTheOneConfirmedOverIt() = sentTitle("iara") {
        // Its source came, and nothing of it is on the screen yet.
        val before = kept().size
        said.clear()
        receive(confirmed("tt9000102"))
        repeat(4) { drain() }
        assertEquals("tt9000102", resolutions().last().getString("film"))
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        assertEquals(listOf("opening"), answers())
        settledMedia()
        assertEquals("tt9000102", state().getString("film"))
        assertEquals("Nothing played, and nothing is saved", before, kept().size)
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleThatPlaysIsKeptAtItsPlaceBeforeTheConfirmedOneOpens() = sentTitle("iara") {
        repeat(3) { drain() }
        settledMedia().seekTo(13_000)
        said.clear()
        // The last of two in a row has the TV, and the one between them never opens.
        receive(confirmed("tt9000103"))
        receive(confirmed("tt9000102", from = "phone"))
        repeat(4) { drain() }
        assertEquals(listOf("tt9000101", "tt9000102"), resolutions().map { it.getString("film") })
        assertTrue(13_000 in kept())
        assertEquals(listOf("other" to "tt9000103", "phone" to "tt9000101"), replaced())
        assertEquals(listOf("opening"), answers())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aConfirmedTitleOpensThoughThePlaceOfTheOneThatPlaysCannotBeSaved() = sentTitle("iara") {
        repeat(3) { drain() }
        settledMedia().seekTo(13_000)
        placesFail = true
        said.clear()
        receive(confirmed("tt9000102"))
        repeat(4) { drain() }
        assertTrue("It is tried first", 13_000 in kept())
        assertEquals("tt9000102", resolutions().last().getString("film"))
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        assertEquals(listOf("opening"), answers())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun anotherPhoneTakesTheTvFromAProfileHandedOverOnlyWithItsOwnPin() = acceptedForTeo {
        said.clear()
        receive(confirmed("tt9000102", "teo"))
        drain()
        assertEquals(listOf("asking"), answers())
        val question = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        val pin = question.window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single()
        assertEquals("tt9000101", resolutions().last().getString("film"))
        pin.setText("0042")
        question.getButton(-1).performClick()
        repeat(5) { drain() }
        assertEquals("tt9000102", resolutions().last().getString("film"))
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        // The first phone holds nothing here any more.
        receive(left("phone"))
        assertFalse(isFinishing)
        receive(left("other"))
        assertTrue(isFinishing)
    }

    private fun asked() = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()

    /** What the TV has plays on, and [answers] is all its phones heard. */
    private fun QueuedPlayer.untouched(vararg heard: String) {
        assertFalse(isFinishing)
        assertEquals(emptyList<Any>(), replaced())
        assertEquals(heard.toList(), answers())
        assertEquals("tt9000101", resolutions().last().getString("film"))
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aConfirmedTitleOfAnotherProfileWithoutPinAsksNothingOnTheTv() = sentTitle("iara") {
        pinRequired = false
        repeat(3) { drain() }
        settledMedia().seekTo(13_000)
        said.clear()
        receive(confirmed("tt9000102", "teo"))
        repeat(5) { drain() }
        assertNull(asked())
        assertTrue(13_000 in kept())
        val opened = resolutions().last()
        assertEquals("tt9000102", opened.getString("film"))
        assertEquals("teo", opened.getString("chooser"))
        assertEquals("""["teo"]""", said.last { it.getString("type") == "viewing" }.getJSONArray("attendees").toString())
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        assertEquals(listOf("opening"), answers())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aConfirmedTitleOfAProfileWithPinWaitsForItWhileTheFirstPlaysOn() = sentTitle("iara") {
        repeat(3) { drain() }
        val playing = settledMedia()
        val going = playing.playWhenReady
        said.clear()
        receive(confirmed("tt9000102", "teo"))
        drain()
        val pin = asked().window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single()
        pin.setText("9999")
        asked().getButton(-1).performClick()
        repeat(2) { drain() }
        assertTrue(asked().isShowing)
        assertEquals(going, playing.playWhenReady)
        untouched("asking")
        pin.setText("0042")
        asked().getButton(-1).performClick()
        repeat(5) { drain() }
        assertEquals("tt9000102", resolutions().last().getString("film"))
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        assertEquals(listOf("opening"), answers())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun refusingThePinLeavesWhatPlaysAndWhatOpens() {
        for (steps in listOf(0, 3)) sentTitle("iara") {
            repeat(steps) { drain() }
            said.clear()
            receive(confirmed("tt9000102", "teo"))
            drain()
            asked().getButton(-2).performClick()
            repeat(3) { drain() }
            untouched("asking", "declined")
        }
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun refusingThePinLeavesTheSearchOfWhatOpens() = refusedOver {}

    @Config(shadows = [PausedTitle::class])
    @Test fun refusingThePinLeavesATitleThatWaitsForTheFirstToBeKept() = refusedOver {
        repeat(3) { drain() }
        settledMedia().seekTo(13_000)
    }

    /** A PIN refused right after another title was confirmed over what [before] left on. */
    private fun refusedOver(before: QueuedPlayer.() -> Unit) = sentTitle("iara") {
        before()
        fun answered() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        // The worker stands: nothing is saved or found yet.
        receive(confirmed("tt9000102", from = "phone"))
        said.clear()
        receive(confirmed("tt9000101", "teo"))
        answered()
        asked().getButton(-2).performClick()
        answered()
        assertFalse(isFinishing)
        assertEquals(emptyList<Any>(), replaced())
        assertEquals(listOf("asking", "declined"), answers())
        repeat(4) { drain() }
        assertEquals("tt9000102", resolutions().last().getString("film"))
        settledMedia()
        assertEquals("tt9000102", state().getString("film"))
    }

    // A title a phone sends while a file is prepared (#4669, #4921). Only a TV takes one: a phone has no connection of its own.
    private val toFetch = "b".repeat(64)
    private fun waiting(more: String = "") =
        JSONObject("""{"fileId":"$toFetch","next":2,"reason":"preparing","remaining":0$more}""")
    private fun QueuedPlayer.views() = window.decorView.allViews
    private fun QueuedPlayer.held() = views().filter { it.keepScreenOn }.toList()
    private fun QueuedPlayer.notice() = views().filterIsInstance<PickNotice>().single().text.toString()
    private fun QueuedPlayer.says(text: String) =
        views().filterIsInstance<android.widget.TextView>().any { it.isShown && it.text.toString() == text }
    private fun QueuedPlayer.passes(seconds: Int) = repeat(seconds) { advanceClock(1_000) }
    private fun answered() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()

    /** The first title is prepared before it opens, and the debrid says so. */
    private fun preparing(check: QueuedPlayer.() -> Unit) = sentTitle("iara", more = """{"advance":${waiting()}}""") {
        passes(12)
        assertTrue(says(preparingNote(WaitsOver.STARTS)))
        assertTrue("the screen stays on for it", held().single().isShown)
        said.clear()
        check()
    }

    /** The film plays in 720p, and the 1080p she picked on the TV is prepared. */
    private fun preparingOverTheFilm(check: QueuedPlayer.() -> Unit) = sentTitle("iara", more = """{"fileId":"${"a".repeat(64)}",
        "audio":["pt"],"sources":[1,2],"sourceDetails":[{"next":1,"fileId":"${"a".repeat(64)}","resolution":720,"audio":["pt"]},
        {"next":2,"fileId":"$toFetch","resolution":1080,"audio":["pt"],"toFetch":true}]}""") {
        repeat(3) { drain() }
        settledMedia()
        views().filterIsInstance<PlayerControls>().single().show()
        more.put("advance", waiting())
        views().first { it.isShown && it.contentDescription?.startsWith("Qualidade: ") == true }.performClick()
        answered()
        views().first { it.isShown && (it.tag as? String)?.startsWith("quality:") == true &&
            (it as? android.widget.Button)?.text?.startsWith("1080p") == true }.performClick()
        drain()
        passes(12)
        assertEquals(preparingNote(WaitsOver.PAUSED), notice())
        assertTrue("the screen stays on for it", held().single().isShown)
        said.clear()
        check()
    }

    /** Nothing of the wait is left: no word of it, no look at it, and nothing that keeps the screen on. */
    private fun QueuedPlayer.waitsNoMore(film: String) {
        assertEquals(film, state().getString("film"))
        val asked = resolutions().size
        passes(180)
        assertEquals("nothing looks for it", asked, resolutions().size)
        assertEquals("", notice())
        assertFalse(state().has("pick"))
        assertEquals(emptyList<android.view.View>(), held())
        for (said in listOf(preparingNote(WaitsOver.STARTS), UNKNOWN_PREPARATION, PREPARATION_AGAIN, PREPARATION_NEXT)) assertFalse(said, says(said))
    }

    private fun QueuedPlayer.takesThePlace() {
        more = JSONObject()
        receive(confirmed("tt9000102"))
        repeat(4) { drain() }
        settledMedia()
        assertEquals(listOf("phone" to "tt9000101"), replaced())
        waitsNoMore("tt9000102")
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleInThePlaceOfOneThatIsPreparedEndsItsWait() = preparing { takesThePlace() }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleInThePlaceOfOneThatNobodyCanTellOfTakesItsQuestionAway() = preparing {
        more.put("advance", waiting(""","unknown":true"""))
        passes(12)
        assertTrue(says(UNKNOWN_PREPARATION))
        takesThePlace()
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aTitleInThePlaceOfAFilmEndsTheWaitForItsQuality() = preparingOverTheFilm { takesThePlace() }

    @Config(shadows = [PausedTitle::class])
    @Test fun aFilmWhosePlaceIsNotSavedStaysWithoutTheWaitForItsQuality() = preparingOverTheFilm {
        settledMedia().seekTo(13_000)
        placesFail = true
        // From a phone of before: nobody said yes to losing the place.
        receive(state().apply { remove("position") }.put("type", "replace").put("film", "tt9000102").put("chooser", "iara")
            .put("controller", "phone"))
        drain()
        assertTrue("It was tried", 13_000 in kept())
        assertEquals("Continua em 720p.", notice())
        waitsNoMore("tt9000101")
    }

    /** One title was let in and waited for the film's place to be saved; another took its turn, and its PIN was refused. */
    @Config(shadows = [PausedTitle::class])
    @Test fun aSwapThatIsCalledOffLeavesTheFilmWithoutTheWaitForItsQuality() = preparingOverTheFilm {
        val film = settledMedia()
        film.playWhenReady = true
        answered()
        pinRequired = false
        receive(confirmed("tt9000102", "teo"))
        repeat(3) { answered() }
        assertFalse("paused to save its place", film.playWhenReady)
        pinRequired = true
        receive(confirmed("tt9000102", "teo", from = "phone"))
        repeat(3) { answered() }
        assertTrue("the film goes on", film.playWhenReady)
        // The simulated sound would run to the end of it.
        film.playWhenReady = false
        asked().getButton(-2).performClick()
        answered()
        assertEquals("Continua em 720p.", notice())
        drain()
        assertSame(film, settledMedia())
        waitsNoMore("tt9000101")
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aQuestionOnTheTvGivesItsPlaceToo() = sentTitle("teo") {
        val question = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        assertTrue(question.isShowing)
        said.clear()
        receive(confirmed("tt9000102"))
        repeat(4) { drain() }
        assertFalse(question.isShowing)
        assertFalse(isFinishing)
        assertEquals("tt9000102", resolutions().single().getString("film"))
        assertEquals(listOf("phone" to "tt9000101"), replaced())
    }

    /** Enviar on the phone, or the keyboard's Enter, leaves the TV one OK away from the answer (#3034). */
    @Config(shadows = [PausedTitle::class])
    @Test fun theFocusGoesFromThePinToTheAnswerThatAccepts() = sentTitle("teo") {
        val question = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        val pin = question.window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single()
        val accepts = question.getButton(-1).apply { isFocusableInTouchMode = true }
        pin.requestFocus()
        pin.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_DONE)
        assertTrue(accepts.isFocused)
        assertTrue(question.isShowing)
    }

    /** The phone sends only the ids, and the TV reads the names (#3034). */
    @Config(shadows = [PausedTitle::class])
    @Test fun anEpisodeFromAPhoneIsNamedAsTheTvNamesIt() = episodeTv {
        receive(phones(connected = true))
        receive(state().put("type","replace").put("film","tt9050703").put("episodeId","tt9050705").put("season",1).put("episode",2)
            .put("chooser","iara").put("controller","phone"))
        repeat(4) { drain() }
        val text = window.decorView.allViews.filterIsInstance<android.widget.TextView>().joinToString { it.text }
        assertTrue(text, "Estação Norte" in text)
        assertTrue(text, "T1E2 · Plataforma 2" in text)
        assertFalse(text, "tt90507" in text)
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aSentTitlePlaysAtOnceForTheProfileChosenOnTheTv() = sentTitle("iara") {
        assertFalse(isFinishing)
        assertEquals("tt9000101", resolutions().single().getString("film"))
        assertEquals("iara", resolutions().single().getString("chooser"))
        assertEquals("""["bruno","iara"]""", resolutions().single().getJSONArray("attendees").toString())
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aSentTitleAsksForAnotherProfileAndLeavesWhenRefused() = sentTitle("teo") {
        assertFalse(isFinishing)
        assertTrue(resolutions().isEmpty())
        val dialog = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        assertEquals(1, dialog.window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().count())
        dialog.getButton(-2).performClick()
        drain()
        assertTrue(resolutions().isEmpty())
        assertTrue(isFinishing)
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aSentTitleLeavesWithThePhoneThatAskedForIt() = sentTitle("teo") {
        receive(phones(connected = false))
        assertTrue(isFinishing)
        assertTrue(resolutions().isEmpty())
    }

    /** Sair do controle on [phone]. */
    private fun left(phone: String) = JSONObject().put("type", "left").put("controller", phone)

    private fun acceptedForTeo(check: QueuedPlayer.() -> Unit) = sentTitle("teo", 21_000) {
        val question = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        question.window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single().setText("0042")
        question.getButton(-1).performClick()
        repeat(5) { drain() }
        check()
    }

    /** Ver aqui (#3767) asks the phones of whoever is not in this list. */
    @Config(shadows = [PausedTitle::class])
    @Test fun thePhonesHearWhoWatchesOnceTheProfileIsHandedOver() = acceptedForTeo {
        val viewings = said.withIndex().filter { it.value.getString("type") == "viewing" }
        assertEquals(listOf("""["bruno","iara"]""", """["teo"]"""), viewings.map { it.value.getJSONArray("attendees").toString() }.distinct())
        assertTrue("Teo's film is told as Teo's", said.withIndex().filter { it.value.optString("film") == "tt9000101" }
            .all { it.index > viewings.last().index })
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun aRemovedPhoneTakesItsProfileWithIt() = acceptedForTeo {
        receive(phones(connected = false))
        assertFalse(isFinishing)
        receive(JSONObject("""{"type":"remotes","remotes":[{"id":"other","name":"Celular de Bruno","connected":true}]}"""))
        assertTrue(isFinishing)
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun completedEpisodeRetriesForTheOriginalViewersBeforeOneAdvance() = episodeTv {
        val stale = state().put("type","next")
        completionFailures = 1
        endEpisode()
        receive(stale)
        val offer = state()
        assertEquals("tt9050713",offer.getString("episodeId"))
        assertFalse(offer.getBoolean("countdown"))
        val next = offer.put("type","next")
        receive(next)
        receive(next)
        drain()
        drain()
        val attempts = bodies.filter { it.optBoolean("completed") }
        assertEquals(2,attempts.size)
        for (body in attempts) {
            assertEquals("tt9050713",body.getString("episodeId"))
            assertEquals("[2,5]",body.getJSONArray("revisions").toString())
            assertEquals("""["bruno","iara"]""",body.getJSONArray("attendees").toString())
        }
        val resolved = paths.zip(bodies).filter { it.first.endsWith("resolver") }
        assertEquals(listOf("tt9050713","tt9050714"), resolved.map { it.second.getString("episodeId") })
    }

    // Keep the synthetic audio clock fixed between explicit seeks and remote commands.
    @Config(shadows = [PausedTitle::class])
    @Test fun reconnectAfterAdvanceOnlyRepairsHistoryBeforeTheNewPause() = episodeTv {
        completionFailures = 2
        offlineHistory = true
        endEpisode()
        receive(state().put("type","next"))
        drain()
        val media = settledMedia()
        assertTrue(paths.any { it.endsWith("episodio-visto") })
        assertTrue(acceptedHistory.isEmpty())
        offlineHistory = false
        val manager = getSystemService(android.net.ConnectivityManager::class.java)!!
        org.robolectric.Shadows.shadowOf(manager).networkCallbacks.single().onAvailable(manager.activeNetwork!!)
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        drain()
        val history = acceptedHistory.single()
        media.play()
        media.seekTo(17000)
        receive(state().put("type","pause"))
        drain()
        val pause = "tt9050714" to 17000
        assertEquals(mapOf("bruno" to pause, "iara" to pause), positions)
        assertEquals(2,bodies.count { it.optBoolean("completed") })
        assertEquals("tt9050713",history.getString("episode"))
        assertEquals("""["bruno","iara"]""",history.getJSONArray("attendees").toString())
    }

    private fun QueuedPlayer.advanceClock(ms: Long) {
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(ms))
        drain()
    }

    /** The sources asked for. The question about the next one's day, at the count, asks for none. */
    private fun QueuedPlayer.resolutions() = paths.zip(bodies).filter { it.first.endsWith("resolver") }.map { it.second }
        .filterNot { it.optBoolean("navigationOnly") }

    @Config(shadows = [SilentTitle::class])
    @Test fun localNextBeatsExpiryAndTheSendersNextOnce() = episodeTv(true) {
        endEpisode()
        // Layout frames can advance the virtual clock before endEpisode returns.
        val lastMillisecond = requireNotNull(countdownStart) + 9999
        var dispatched = false
        android.os.Handler(android.os.Looper.getMainLooper()).postAtTime({
            val remote = state().put("type","next")
            assertTrue(remote.getBoolean("countdown"))
            dispatchKeyEvent(android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_MEDIA_NEXT))
            receive(remote)
            dispatched = true
        }, lastMillisecond)
        advanceClock(10000)
        assertTrue(dispatched)
        assertEquals(listOf("tt9050713","tt9050714"), resolutions().map { it.getString("episodeId") })
    }

    // Keep the synthetic audio clock fixed between explicit seeks and remote commands.
    @Config(shadows = [PausedTitle::class])
    @Test fun expiryBeatsLateNextAndStaleSeek() = episodeTv(true) {
        val stale = state().put("type","seek").put("position",12000)
        endEpisode()
        val next = state().put("type","next")
        advanceClock(10000)
        val media = settledMedia()
        receive(next)
        receive(stale)
        drain()
        assertEquals(0L,media.currentPosition)
        assertEquals(listOf("tt9050713","tt9050714"), resolutions().map { it.getString("episodeId") })
    }

    @Config(shadows = [SilentTitle::class])
    @Test fun confirmedReplacementWinsDuringCountdownWithTheTvChooser() = episodeTv(true) {
        val before = state()
        reports.clear()
        endEpisode()
        val offer = state()
        assertFalse(reports.any { it.getString("type") == "idle" })
        assertTrue(offer.getBoolean("countdown"))
        for (key in listOf("film","generation","episodeId")) assertEquals(before.get(key),offer.get(key))
        val replace = JSONObject().put("type","replace").put("film","tt9000101").put("chooser","teo")
            .put("generation",offer.getInt("generation")).put("sample",offer.getLong("sample"))
        receive(replace)
        receive(offer.put("type","next"))
        advanceClock(11000)
        assertEquals(listOf("tt9050701","tt9000101"), resolutions().map { it.getString("film") })
        assertEquals("iara",resolutions().last().getString("chooser"))
        assertEquals("""["bruno","iara"]""",resolutions().last().getJSONArray("attendees").toString())
    }

    // Paused: a playing minute of silence can end in real time on a busy machine, and the next-episode offer then
    // hides the bar this test reads.
    @Config(shadows = [PausedTitle::class])
    @Test fun onTvVelocidadeIsInOpcoesOnlyAndSetsTheSpeed() = episodeTv {
        val bar = window.decorView.allViews.filterIsInstance<android.widget.Button>().filter { it.isShown }
            .mapNotNull { it.contentDescription?.toString() }.toList()
        assertTrue(bar.containsAll(listOf("Voltar 10 segundos", "Avançar 10 segundos", "Voz", "Legenda", "Opções", "Detalhes")))
        // One place for it, as on a touch screen on the web (#2098).
        assertFalse("Velocidade" in bar)
        window.decorView.allViews.filterIsInstance<android.widget.Button>().single { it.contentDescription == "Opções" }.performClick()
        window.decorView.allViews.single { it.isShown && it.tag == "menu:Velocidade" }.performClick()
        window.decorView.allViews.filterIsInstance<android.widget.Button>().single { it.isShown && it.text == "2×" }.performClick()
        assertEquals(2f, settledMedia().playbackParameters.speed)
    }

    @Config(shadows = [SilentTitle::class])
    @Test fun theTvsPhonesAreOnlyInPlaybackOptions() = episodeTv {
        receive(phones(connected = true, other = false))
        val buttons = window.decorView.allViews.filterIsInstance<android.widget.Button>().toList()
        assertFalse(buttons.any { it.text == "Sair" || "Controles" in it.text || "Celular" in it.text })
        fun shown() = window.decorView.allViews.filterIsInstance<android.widget.TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        buttons.single { it.contentDescription == "Opções" }.performClick()
        assertTrue("1 conectado" in shown())
        window.decorView.allViews.single { it.isShown && it.tag == "menu:Controles conectados" }.performClick()
        assertTrue(shown().containsAll(listOf("Controles conectados", "Remover Celular de Teo · conectado", "Remover Celular de Bruno")))
        // The open list follows the phones.
        receive(phones(connected = false, other = false))
        assertTrue("Remover Celular de Teo" in shown())
    }

    @Config(shadows = [SilentTitle::class])
    @Test fun conectarCelularShowsTheQrWithItsCodeBehindALinkAndClosesWhenItsOwnCodeIsSpent() = episodeTv {
        window.decorView.allViews.filterIsInstance<android.widget.Button>().single { it.contentDescription == "Opções" }.performClick()
        window.decorView.allViews.single { it.isShown && it.tag == "menu:Conectar celular" }.performClick()
        val dialog = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
        val invite = JSONObject("""{"type":"invite","code":"ABCDEFGH","url":"$ORIGIN/controle?codigo=ABCDEFGH","expiresIn":300}""")
        receive(requireNotNull(controlInvite(invite, this)))
        fun shown() = dialog.window!!.decorView.allViews.filterIsInstance<android.widget.TextView>()
            .filter { it.visibility == android.view.View.VISIBLE }.joinToString { it.text }
        assertNotNull(dialog.window!!.decorView.allViews.filterIsInstance<android.widget.ImageView>()
            .single { it.contentDescription == "QR para conectar o celular" }.drawable)
        assertFalse("ABCDEFGH" in shown())
        dialog.window!!.decorView.allViews.filterIsInstance<android.widget.Button>()
            .single { it.text == "Não consigo ler o QR" }.performClick()
        assertTrue("ABCDEFGH" in shown())
        assertTrue("Você › Controlar TV" in shown())
        assertTrue("Ajustes técnicos › Aparelhos" in shown())
        // A phone it remembers came back, and another code was spent: this one still waits.
        receive(phones(connected = true))
        receive(JSONObject("""{"type":"claimed","code":"HGFEDCBA","name":"Celular de Teo"}"""))
        assertTrue(dialog.isShowing)
        assertTrue("ABCDEFGH" in shown())
        receive(JSONObject("""{"type":"claimed","code":"ABCDEFGH","name":"Celular de Teo"}"""))
        assertFalse(dialog.isShowing)
    }

    @Config(shadows = [SilentTitle::class])
    @Test fun senderCanReplaceAfterCancellingWithoutALocalFilmPicker() = episodeTv(true) {
        endEpisode()
        receive(state().put("type","cancel"))
        advanceClock(11000)
        assertFalse(state().getBoolean("countdown"))
        assertEquals(1,resolutions().size)
        assertFalse(window.decorView.allViews.filterIsInstance<android.widget.Button>().any { it.text == "Trocar filme" })
        receive(state().put("type","replace").put("film","tt9000101"))
        drain()
        assertEquals(listOf("tt9050701","tt9000101"), resolutions().map { it.getString("film") })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun replacementSavesTheOutgoingPlayerBeforeResolvingOnceForTheSameViewers() {
        org.robolectric.Shadows.shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        store.pair(token)
        val intent = android.content.Intent().putExtra("viewing",
            """{"film":"tt9000104","films":[{"id":"tt9000104","title":"As Horas Lentas"}],"household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        val controller = org.robolectric.Robolectric.buildActivity(QueuedPlayer::class.java, intent)
        controller.get().store = store
        val activity = controller.setup().get()
        fun drain() {
            activity.worker.runAll()
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        }
        drain()
        fun ready() {
            val player = activity.window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
            player.settle()
            PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        }
        assertTrue(activity.window.decorView.allViews.none { it is android.widget.VideoView })
        ready()
        activity.window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!.seekTo(17000)
        val controls = activity.window.decorView.allViews
        val seek = controls.filterIsInstance<android.widget.SeekBar>().single { it.contentDescription == "Posição de reprodução" }
        val toggle = controls.filterIsInstance<android.widget.Button>().single { it.contentDescription == "Pausar" }
        assertTrue(toggle.isFocusable)
        assertEquals(60000, seek.max)
        assertEquals(10000, seek.keyProgressIncrement)
        assertTrue(controls.filterIsInstance<android.widget.TextView>().any { it.text.matches(Regex("−\\d+:\\d{2}")) })
        val replace = activity.state().put("type","replace").put("film","tt9000102").put("chooser","teo").put("title","Untrusted")
        activity.receive(replace)
        activity.receive(replace)
        drain()
        drain()
        assertEquals(listOf("resolver","posicao","posicao","desfecho","resolver","posicao"), activity.paths.map { it.substringAfterLast('/') })
        assertEquals(17000, activity.bodies[2].getInt("position"))
        assertEquals("tt9000104", activity.bodies[2].getString("film"))
        // No frame showed: the outgoing play was left, and says so without the viewers.
        val left = activity.bodies[3]
        assertTrue(left.getJSONObject("stages").has("left"))
        assertFalse(left.has("film") || left.has("chooser") || left.has("attendees"))
        assertEquals("tt9000102", activity.bodies[4].getString("film"))
        for (body in activity.bodies - left) {
            assertEquals("iara", body.getString("chooser"))
            assertEquals("""["bruno","iara"]""", body.getJSONArray("attendees").toString())
        }
        ready()
        // The heading, the pause screen and the loading screen all name the film.
        val titles = activity.window.decorView.allViews.filterIsInstance<android.widget.TextView>().filter { it.text == "Maré Baixa" }.toList()
        assertEquals(3, titles.size)
        activity.receive(activity.state().put("type", "source").put("value", 2))
        drain()
        assertEquals(1, activity.bodies.last().getInt("from"))
        ready()
        assertTrue(titles.all { it.text == "Maré Baixa" })
        controller.pause().stop().destroy()
        store.signOut()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun groupRemovalBeforeQueuedCheckpointStopsPlaybackAndDropsTheWrite() {
        store.pair(token)
        val intent = android.content.Intent().putExtra("viewing",
            """{"film":"tt9000102","household":"home","attendees":["bruno","iara"]}""")
        val controller = org.robolectric.Robolectric.buildActivity(QueuedPlayer::class.java, intent)
        controller.get().store = store
        val activity = controller.setup().get()
        activity.worker.runAll()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        val video = activity.window.decorView.allViews.filterIsInstance<PhoneVideo>().single()
        val player = video.view!!.player!!
        val events = PlayerEvents.listener
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        player.seekTo(2000)
        events.pause(player)
        assertTrue(activity.worker.hasQueuedTasks())
        player.play()
        store.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertNull(video.view)
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_ENDED)
        assertEquals(1, activity.worker.runAll())
        assertEquals(listOf("/api/tv/resolver", "/api/tv/posicao"), activity.paths)
        assertEquals(token, store.deviceToken())
        controller.pause().stop().destroy()
        store.signOut()
    }

    @Test fun rejectedHistoryOnlyRevokesTheSubmittingGrant() {
        for (action in listOf("episodio-visto", "posicao")) for (status in listOf(401, 410)) {
            duringTransfer(action, status) { assertFalse(it.save(action, token, JSONObject())) }
            store.pair("new.grant")
            fixture(status) { assertFalse(it.save(action, token, JSONObject())) }
            assertEquals("new.grant", store.deviceToken())
            store.signOut()
        }
    }

    @Test fun rejectedWatchDeliveryStaysQueuedAndBlocksPublication() {
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        val saved = """{"pairing":"$pairing","entries":[{"film":"tt9000102","viewers":[{"person":"iara"}]}]}"""
        for (status in listOf(401, 410)) {
            queue.write(DeviceRecord.OLD_DELIVERIES, saved)
            duringTransfer("assistida", status, saved) { it.drain(token) }
            assertNull(queue.read(DeviceRecord.OLD_DELIVERIES))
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

    @Test fun rejectionAlreadyInFlightCannotRevokeAReplacementPairing() {
        store.pair(token)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            store.signOut()
            store.pair("new.grant")
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(410).message("Gone").body("{}".toResponseBody()).build()
        }.build()
        assertFalse(FinderRequests(client, store).save("posicao", token, JSONObject()))
        assertEquals("new.grant", store.deviceToken())
        store.signOut()
    }

    @Test fun staleResolutionNeverLeavesThePhoneOrDisturbsANewTransfer() {
        store.pair("new.grant")
        store.beginDownload("new.grant", film).use { pending ->
            pending.copy("new".byteInputStream(), 3) {}
            fixture(410) { api ->
                assertThrows(IllegalStateException::class.java) { api.resolve(token, JSONObject()) }
            }
            pending.publish()
        }
        assertEquals("new.grant", store.deviceToken())
    }

    /** What `/api/falhas` got as its login, for a report about [watchers] from this device. */
    private fun loginsOf(guest: Boolean, watchers: List<String>, account: PersonalAccount, token: String? = "fixture.grant"): List<String?> {
        val logins = mutableListOf<String?>()
        val requests = FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("/api/falhas", request.url.encodedPath)
            assertNull(request.header("Cookie"))
            logins += request.header("Authorization")
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"automatic":true}""".toResponseBody()).build()
        }.build(), store)
        val bearer = requests.reporter(guest, token, account)
        requests.failures.leave(bearer, watchers)
        requests.failures.post(bearer, watchers, JSONObject().put("code", "render"))
        return logins
    }

    @Test fun aGuestsReportLeavesWithoutTheLoginOfThisDevice() {
        // The phone is paired with a Casa and signed in to a Conta: neither may say who the guest is.
        val records = DeviceRecords(app) { key }
        records.write(DeviceRecord.PERSONAL, """{"client":"phone","access":"conta","refresh":"r","expires":${Long.MAX_VALUE},"opens":true}""")
        val account = PersonalAccount(okhttp3.OkHttpClient(), records)
        assertEquals(listOf(null, null), loginsOf(true, emptyList(), account))
        // Even if a screen named someone.
        assertEquals(listOf(null, null), loginsOf(true, listOf("iara"), account))
        assertEquals(List(2) { "Bearer fixture.grant" }, loginsOf(false, listOf("iara"), account))
        // At the picker nobody is in: the Casa's login names no one.
        assertEquals(List(2) { "Bearer fixture.grant" }, loginsOf(false, emptyList(), account))
        assertEquals(List(2) { "Bearer conta" }, loginsOf(false, emptyList(), account, token = null))
    }

    /** The site for one Casa of Iara, with no PIN, and Bruno, with one: what each request asked, by path. */
    private fun openedSite(answers: MutableList<Pair<Int, String>>, asked: MutableList<okhttp3.Request>, casa: () -> Int = { 200 }) =
        OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            asked.add(request)
            val (code, text) = when (request.url.encodedPath) {
                "/api/tv/perfis" -> casa() to """{"household":"home","profiles":[{"person":"iara"},{"person":"bruno","locked":true}]}"""
                "/api/tv/desbloquear" -> 200 to """{"unlock":"$proof"}"""
                else -> answers.removeAt(0)
            }
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(code).message("").body(text.toResponseBody()).build()
        }.build()

    @Test fun aProfileOfTheCasaReadsAndWritesAsHerselfWithNoContasTokenAndOnlyWhileItIsOpen() {
        val device = store
        device.pair(token)
        val asked = mutableListOf<okhttp3.Request>()
        val answers = mutableListOf(200 to """{"items":[]}""", 200 to """{"ok":true}""")
        val requests = FinderRequests(openedSite(answers, asked), device)
        requests.request("perfis", token)
        asked.clear()
        // Behind her PIN nothing is asked of the site.
        assertEquals(403, requests.personal("bruno", "historico", emptyMap(), null).first)
        assertEquals(403, requests.personal("ninguem", "historico", emptyMap(), null).first)
        assertEquals(0, asked.size)
        requests.request("desbloquear", token, """{"person":"bruno","pin":"0123"}""")
        asked.clear()
        assertEquals(200 to """{"items":[]}""", requests.personal("bruno", "historico", mapOf("antes" to "x"), null))
        assertEquals(200, requests.personal("bruno", "seguir", emptyMap(), """{"handle":"iara","on":true}""").first)
        assertEquals(listOf("/api/pessoal/historico", "/api/pessoal/seguir"), asked.map { it.url.encodedPath })
        assertEquals(listOf("GET", "POST"), asked.map { it.method })
        asked.forEach {
            assertEquals("Bearer $token.$proof", it.header("Authorization"))
            assertEquals("bruno", it.header("X-Finder-Profile"))
        }
        // What takes her own sign-in never leaves this phone.
        for (path in listOf("site", "casa", "autorizar-perfil", "exportar", "pacote", "relatorios"))
            assertThrows(IllegalArgumentException::class.java) { requests.personal("bruno", path, emptyMap(), "{}") }
        assertEquals(2, asked.size)
    }

    @Test fun onlyTheCasasOwnRouteEndsTheAccessWhenAPersonalOneRefusesIt() {
        val device = store
        device.pair(token)
        var casa = 200
        val answers = mutableListOf(401 to "", 401 to "")
        val requests = FinderRequests(openedSite(answers, mutableListOf()) { casa }, device)
        requests.request("perfis", token)
        // A site that does not know the Casa here yet.
        assertEquals(503, requests.personal("iara", "listas", emptyMap(), null).first)
        assertEquals(token, device.deviceToken())
        casa = 401
        assertEquals(401, requests.personal("iara", "listas", emptyMap(), null).first)
        assertNull(device.deviceToken())
    }

    @Test fun editsWaitByPessoaAndOnlyAnOpenProfileReadsOrChangesThem() {
        val device = store
        device.pair(token)
        val requests = FinderRequests(openedSite(mutableListOf(), mutableListOf()), device)
        requests.request("perfis", token)
        val account = PersonalAccount(OkHttpClient(), queue)
        fun rows(person: String, rows: String? = null) = account.edits(
            JSONObject().put("person", person).apply { rows?.let { put("rows", org.json.JSONArray(it)) } }, device::opens,
        ).getJSONArray("rows").length()
        assertEquals(1, rows("iara", """[{"id":"one"}]"""))
        assertThrows(IllegalArgumentException::class.java) { rows("bruno") }
        requests.request("desbloquear", token, """{"person":"bruno","pin":"0123"}""")
        assertEquals(0, rows("bruno"))
        assertEquals(1, rows("bruno", """[{"id":"two"}]"""))
        assertEquals(1, rows("iara"))
        device.lockProfiles()
        assertThrows(IllegalArgumentException::class.java) { rows("bruno") }
        assertThrows(IllegalArgumentException::class.java) { rows("iara"); device.disconnect(); rows("iara") }
    }
}
