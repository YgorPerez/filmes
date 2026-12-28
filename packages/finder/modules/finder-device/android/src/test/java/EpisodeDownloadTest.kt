package cloud.temestudo.finder

import androidx.core.view.allViews
import org.robolectric.Shadows.shadowOf
import android.app.Application
import android.view.KeyEvent
import android.widget.Button
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [EpisodeDownloadTest.AtomicRename::class])
class EpisodeDownloadTest {
    /** A player a test leaves open posts to the main thread of the next one, whose shadow of it is another class (#4351). */
    @get:Rule val screens = Screens()

    // Android rename replaces the old queue atomically. File.renameTo on Windows
    // otherwise leaves the previous job queued forever under Robolectric.
    @org.robolectric.annotation.Implements(android.util.AtomicFile::class)
    class AtomicRename {
        companion object {
            @JvmStatic @org.robolectric.annotation.Implementation
            fun rename(source: java.io.File, target: java.io.File) {
                java.nio.file.Files.move(source.toPath(), target.toPath(),
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            }
        }
    }

    private val app get() = RuntimeEnvironment.getApplication()
    private val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
    private val device = FinderStore(app) { key }
    private val token = "fixture.grant"
    private fun pair(grant: String) {
        device.pair(grant)
        device.rememberLocks(grant, grant, JSONObject("""{"profiles":[{"person":"bruno"},{"person":"iara"}]}"""))
    }

    private val season = JSONObject("""{"person":"bruno","name":"Bruno","household":"casa",
        "show":"tt9050701","quality":720,"episodes":[
        {"id":"tt9050713","title":"Vila Serena · T2E1 · Inverno","season":2,"number":1},
        {"id":"tt9050714","title":"Vila Serena · T2E2 · O Farol","season":2,"number":2}]}""")
    private val requests = mutableListOf<JSONObject>()
    private val events = mutableListOf<JSONObject>()
    private val tasks = ArrayDeque<Runnable>()
    @Test fun aDownloadedFillerIsPassedAndTheNextOneAfterItIsOffered() {
        fun saved(season: Int, number: Int, successor: String = "") =
            Download("bruno", "Bruno", "tt$season$number", "", 720, "tt9050701", season, number, successor)
        val first = saved(1, 1, successor = "T2E1")
        val filler = saved(1, 2, successor = "T2E1")
        val following = saved(2, 1)
        assertEquals(following, first.next(listOf(first, filler, following)))
        assertNull(first.next(listOf(first, filler)))
        assertEquals(saved(2, 2), first.next(listOf(first, filler, saved(2, 2))))
        // Without a successor in what was saved, the next one here.
        assertEquals(filler, saved(1, 1).next(listOf(first, filler, following)))
    }

    @Test fun theLastProfileChoiceCoversQueuedAndSavedEpisodesOffline() {
        pair(token)
        val queue = phone()
        val body = """{"person":"bruno"}"""
        queue.enqueue(season, token)
        assertTrue(queue.list(body).contains("Inverno"))
        events.clear()
        device.rememberLocks(token, token, JSONObject(
            """{"profiles":[{"person":"bruno","playbackProfile":{"hideSpoilers":true}}]}"""))
        assertFalse(queue.list(body).contains("Inverno"))
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertFalse(events.toString().contains("Inverno"))
        assertEquals("Vila Serena · T2E1", device.library("bruno").first { it.number == 1 }.title)
        assertFalse(queue.list(body).contains("O Farol"))
        device.keepPlace(device.library("bruno").first { it.number == 1 }, 0)
        assertTrue(queue.list(body).contains("Inverno"))
        assertFalse(queue.list(body).contains("O Farol"))
    }

    @Test fun protectionSavedJustBeforeGoingOfflineCoversOldFiles() {
        pair(token)
        val queue = phone()
        queue.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        val answer = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK")
                .body("""{"person":"bruno","saved":true,"playback":{"hideSpoilers":true}}""".toResponseBody()).build()
        }.build()
        FinderRequests(answer, device).request("meu-perfil", token, """{"action":"playback","person":"bruno"}""")
        val restarted = FinderStore(app) { key }
        assertEquals("Vila Serena · T2E1", restarted.library("bruno").first { it.number == 1 }.title)
    }

    @Test fun unsupportedVideoCannotBecomePlayable() {
        pair(token)
        val queue = PhoneDownloads(app, device, ::locallyPlayable, {}, { client }, { it.run() })
        queue.enqueue(season, token)
        assertNull(device.localFile("bruno", "tt9050713"))
        assertEquals("unsupported", JSONArray(queue.list("""{"person":"bruno"}""")).getJSONObject(0).getString("progress"))
    }

    @Test fun insufficientStorageExplainsHowToRetryWithoutPublishing() {
        pair(token)
        val queue = phone()
        advertised = Long.MAX_VALUE
        queue.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        val rows = JSONArray(queue.list("""{"person":"bruno"}"""))
        assertTrue(rows.getJSONObject(0).getString("progress").contains("Libere espaço"))
        assertNull(device.localFile("bruno", "tt9050713"))
        advertised = null
        queue.retry("bruno", "tt9050713", token)
        tasks.removeFirst().run()
        val restarted = FinderStore(app) { key }
        assertEquals("clip/1", restarted.localFile("bruno", "tt9050713")!!.readText())
        assertNull(restarted.localFile("ana", "tt9050713"))
    }

    /** What a Download that failed tells (#2935): once for each, and nothing of a full disk or a refusal. */
    @Test fun aDownloadThatFailsIsReported() {
        pair(token)
        val told = mutableListOf<JSONObject>()
        fun queue(playable: Boolean) = PhoneDownloads(app, device, { playable }, {}, { client }, { it.run() }) { grant, person, failure ->
            assertEquals(token to "bruno", grant to person)
            told += failure
        }
        queue(playable = false).enqueue(season, token)
        assertEquals(listOf("unsupported_video", "unsupported_video"), told.map { it.getString("code") })
        val first = told.first()
        assertEquals("download", first.getString("operation"))
        assertEquals("tt9050701", first.getString("film"))
        assertEquals("tt9050713", first.getString("episodeId"))
        assertTrue(first.getJSONArray("stack").everyString().any { it.startsWith("cloud.temestudo.finder.PhoneDownloads.") })
        told.clear()
        status = 500
        queue(playable = true).retry("bruno", "tt9050713", token)
        assertEquals(500, told.single().getInt("status"))
        told.clear()
        status = 403
        queue(playable = true).retry("bruno", "tt9050713", token)
        status = 200
        advertised = Long.MAX_VALUE
        queue(playable = true).retry("bruno", "tt9050713", token)
        assertEquals(emptyList<JSONObject>(), told)
    }

    private var advertised: Long? = null
    private var status = 200
    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val content = if (request.url.encodedPath == "/api/tv/resolver") {
            val buffer = okio.Buffer()
            request.body!!.writeTo(buffer)
            val body = JSONObject(buffer.readUtf8())
            requests.add(body)
            """{"url":"https://media.example/${body.optInt("episode")}"}"""
        } else {
            assertNull(request.header("Authorization"))
            "clip" + request.url.encodedPath
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status)
            .message("OK").body(if (advertised != null && content.startsWith("clip")) object : okhttp3.ResponseBody() {
                override fun contentLength() = advertised!!
                override fun contentType() = null
                override fun source() = okio.Buffer().writeUtf8(content)
            } else content.toResponseBody()).build()
    }.build()
    private fun phone() = PhoneDownloads(app, device, { true }, { events.add(it) }, { cellular ->
        assertFalse(cellular)
        client
    }, { tasks.add(it) })

    @Test fun cancelDuringTransferThenRetryAndRemoveOneEpisodeAcrossRestarts() {
        pair(token)
        val profile = """{"person":"bruno"}"""
        lateinit var first: PhoneDownloads
        first = PhoneDownloads(app, device, { true }, { event ->
            if (event.optString("id") == "tt9050713" && event.optString("progress").startsWith("Etapa 2")) {
                first.discard("bruno", "tt9050713", false)
            }
        }, { client }, { tasks.add(it) })
        first.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        first.close()
        val partial = phone()
        assertEquals(1, JSONArray(partial.list(profile)).length())
        assertEquals("clip/2", device.localFile("bruno", "tt9050714")!!.readText())
        status = 500
        partial.enqueue(season, token)
        tasks.removeFirst().run()
        assertEquals("failed", JSONArray(partial.list(profile)).getJSONObject(0).getString("progress"))
        status = 200
        partial.retry("bruno", "tt9050713", token)
        tasks.removeFirst().run()
        partial.close()
        val complete = phone()
        assertEquals(2, JSONArray(complete.list(profile)).length())
        assertEquals("clip/1", device.localFile("bruno", "tt9050713")!!.readText())
        complete.discard("bruno", "tt9050713", true)
        complete.close()
        assertEquals(1, JSONArray(phone().list(profile)).length())
        assertNull(device.localFile("bruno", "tt9050713"))
        assertEquals("clip/2", device.localFile("bruno", "tt9050714")!!.readText())
        device.signOut()
    }

    @Test fun filmWaitsForWifiThenUsesSavedQualityAfterReopening() {
        pair(token)
        val first = PhoneDownloads(app, device, { true }, { events.add(it) }, { if (it) client else null }, { it.run() })
        assertNull(first.preferences())
        first.configure(JSONObject("""{"quality":1080}"""))
        first.enqueue(JSONObject("""{"person":"bruno","name":"Bruno","household":"casa","id":"tt9050700","title":"Luz"}"""), token)
        assertTrue(requests.isEmpty())
        assertEquals("wifi", events.last().getString("progress"))
        first.close()
        val restarted = phone()
        assertFalse(restarted.preferences()!!.getBoolean("cellular"))
        restarted.resume()
        tasks.single().run()
        assertEquals(1080, requests.single().getInt("quality"))
        assertEquals("tt9050700", requests.single().getString("film"))
        assertTrue(events.any { it.optString("progress") == "100%" })
        assertEquals("Luz", device.library("bruno").single().title)
        device.signOut()
    }

    @Test fun switchingBackToWifiStopsMobileDataAndReopeningKeepsTheSeasonWaiting() {
        pair(token)
        lateinit var downloads: PhoneDownloads
        downloads = PhoneDownloads(app, device, { true }, { event ->
            events.add(event)
            if (event.optString("progress").startsWith("Etapa 2") && downloads.preferences()!!.getBoolean("cellular")) {
                downloads.configure(JSONObject("""{"quality":720,"cellular":false}"""))
            }
        }, { if (it) client else null }, { tasks.add(it) })
        downloads.configure(JSONObject("""{"quality":1080,"cellular":true}"""))
        downloads.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertTrue(device.library("bruno").isEmpty())
        val rows = JSONArray(downloads.list("""{"person":"bruno"}"""))
        assertEquals("wifi", rows.getJSONObject(0).getString("progress"))
        assertEquals("wifi", rows.getJSONObject(1).getString("progress"))
        downloads.close()
        val restarted = PhoneDownloads(app, device, { true }, {}, { if (it) client else null }, { it.run() })
        restarted.resume()
        assertEquals(1, requests.size)
        restarted.configure(JSONObject("""{"quality":720,"cellular":true}"""))
        assertEquals(2, device.library("bruno").size)
        assertEquals(listOf(1080, 1080, 1080), requests.map { it.getInt("quality") })
        device.signOut()
    }

    @Test fun aSeasonSurvivesRestartAndOverlappingRequestsResolveOnlyOncePerProfile() {
        pair(token)
        val first = phone()
        first.enqueue(season, token)
        first.enqueue(season, token)
        first.close()
        tasks.clear()
        val restarted = phone()
        restarted.resume()
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
        for (body in requests) {
            assertEquals("tt9050701", body.getString("film"))
            assertEquals(2, body.getInt("season"))
            assertEquals(720, body.getInt("quality"))
            assertEquals("""["bruno"]""", body.getJSONArray("attendees").toString())
        }
        assertTrue(events.any { it.optString("progress").startsWith("Etapa 2 de 3 · Baixando · ≈1%") })
        assertTrue(events.any { it.optString("progress").startsWith("Etapa 3 de 3 · Salvando · ≈99%") })
        val finished = events.filter { it.optString("progress") == "100%" }
        assertEquals(listOf("tt9050713", "tt9050714"), finished.map { it.getString("id") })
        val store = DownloadStore(app)
        assertEquals("clip/1", store.file("bruno", "tt9050713")!!.readText())
        assertNull(store.file("iara", "tt9050713"))
        device.signOut()
        assertEquals("[]", phone().list(null))
    }

    @Test fun singleResumeContinuesWithTheNextProfileAfterRemovalDuringTransfer() {
        pair(token)
        val first = phone()
        first.enqueue(season, token)
        first.enqueue(JSONObject(season.toString()).put("person", "iara").put("name", "Iara"), token)
        first.close()
        tasks.clear()
        val restarted = PhoneDownloads(app, device, { true }, { event ->
            if (event.getString("person") == "bruno") {
                device.rememberLocks(token, token, JSONObject("""{"profiles":[{"person":"iara"}]}"""))
            }
        }, { client }, { tasks.add(it) })
        restarted.resume()
        tasks.single().run()
        assertTrue(device.library("bruno").isEmpty())
        assertEquals(2, device.library("iara").size)
        assertTrue(DownloadStore(app).jobs().isEmpty())
        device.signOut()
    }

    /** The site's list of Episódios once the IMDb gave the first one its id (#4137). */
    private val renamed = """{"show":"tt9050701","episodes":[
        {"episode":"tt9408211","season":2,"number":1,"former":["tt9050713"]},{"episode":"tt9050714","season":2,"number":2}]}"""

    @Test fun aDownloadFollowsItsEpisodeToTheNewIdAndIsNotMadeAgain() {
        pair(token)
        val first = phone()
        first.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        device.keepPlace(device.library("bruno").single { it.id == "tt9050713" }, 60_000)
        first.follow(renamed)
        val ids = { row: JSONObject -> row.getString("id") }
        val shown = events.last().getJSONArray("films")
        assertEquals(listOf("tt9408211", "tt9050714"), (0 until shown.length()).map(shown::getJSONObject).map(ids))
        first.close()

        val restarted = phone()
        assertEquals("clip/1", device.localFile("bruno", "tt9408211")!!.readText())
        assertEquals(60_000, device.localPlace("bruno", "tt9408211"))
        // The player that was open says the old id, and so may a request of the TV.
        assertEquals("clip/1", device.localFile("bruno", "tt9050713")!!.readText())
        for (id in listOf("tt9050713", "tt9408211")) {
            season.getJSONArray("episodes").getJSONObject(0).put("id", id)
            restarted.enqueue(season, token)
        }
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
        restarted.follow(renamed)
        assertEquals(listOf("tt9050713"), device.library("bruno").single { it.id == "tt9408211" }.former)
        restarted.discard("bruno", "tt9408211", true)
        assertEquals(listOf("tt9050714"), device.library("bruno").map { it.id })
        device.signOut()
    }

    @Test fun anEpisodeRenamedDuringItsTransferIsSavedOnceUnderTheNewId() {
        pair(token)
        lateinit var phone: PhoneDownloads
        phone = PhoneDownloads(app, device, { true }, { event ->
            events.add(event)
            if (event.optString("id") == "tt9050713" && event.optString("progress").startsWith("Etapa 2")) phone.follow(renamed)
        }, { client }, { tasks.add(it) })
        phone.enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
        assertTrue(DownloadStore(app).jobs().isEmpty())
        assertEquals(setOf("tt9408211", "tt9050714"), device.library("bruno").map { it.id }.toSet())
        assertEquals("tt9408211", events.first { it.optString("progress") == "100%" }.getString("id"))
        device.signOut()
    }

    @Test fun aCopyUnderEachIdStaysAndAnUnreadableListChangesNothing() {
        pair(token)
        for ((id, text) in listOf("tt9050713" to "old!", "tt9408211" to "new!"))
            device.beginDownload(token, Download("bruno", "Bruno", id, "Inverno", 720, "tt9050701", 2, 1)).use {
                it.copy(text.byteInputStream(), 4) {}
                it.publish()
            }
        val phone = phone()
        phone.follow(renamed)
        phone.follow("not json")
        assertEquals("old!", device.localFile("bruno", "tt9050713")!!.readText())
        assertEquals("new!", device.localFile("bruno", "tt9408211")!!.readText())
        // With the new one gone, the old one takes its id.
        phone.discard("bruno", "tt9408211", true)
        phone.follow(renamed)
        assertEquals("old!", device.localFile("bruno", "tt9408211")!!.readText())
        device.signOut()
    }

    @Test fun unauthorizedResolverStopsTheSeason() = rejectedSeason(401)
    @Test fun expiredResolverStopsTheSeason() = rejectedSeason(410)

    private fun rejectedSeason(code: Int) {
        pair(token)
        val saved = Download("bruno", "Bruno", "tt9000102", "Sal e Ferrugem", 720)
        device.beginDownload(token, saved).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        status = code
        val phone = phone()
        phone.enqueue(season, token)
        tasks.removeFirst().run()
        assertNull(device.deviceToken())
        assertTrue(events.single().getBoolean("revoked"))
        assertEquals(listOf(1), requests.map { it.getInt("episode") })
        val store = DownloadStore(app)
        assertTrue(store.jobs().isEmpty())
        assertEquals(listOf(saved), store.library("bruno"))
        assertEquals("clip", store.file("bruno", saved.id)!!.readText())
    }

    @Test fun staleWorkerCannotRunOrUpdateAnotherPairingsQueue() {
        pair(token)
        val phone = phone()
        phone.enqueue(season, token)
        device.revoke(token)
        pair("other.grant")
        phone.enqueue(season, "other.grant")
        tasks.removeFirst().run()
        assertTrue(events.isEmpty())
        assertTrue(requests.isEmpty())
        assertTrue(DownloadStore(app).jobs().all { it.getString("progress") == "queued" })
        tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
    }

    @Test fun lateRejectionCannotClearOrFailAnIdenticalJobFromANewGrant() {
        pair(token)
        val next = phone()
        val delayed = client.newBuilder().apply {
            interceptors().add(0) { chain ->
                device.signOut()
                pair("other.grant")
                next.enqueue(season, "other.grant")
                chain.proceed(chain.request())
            }
        }.build()
        status = 401
        PhoneDownloads(app, device, { true }, { events.add(it) }, { delayed }, { it.run() }).enqueue(season, token)
        assertEquals("other.grant", device.deviceToken())
        assertTrue(events.isEmpty())
        assertEquals(listOf("queued", "queued"), DownloadStore(app).jobs().map { it.getString("progress") })
        status = 200
        tasks.removeFirst().run()
        assertEquals(listOf(1, 1, 2), requests.map { it.getInt("episode") })
    }

    @Test fun storageFailureAllowsRetryInTheOpenLibrary() {
        pair(token)
        val phone = phone()
        phone.enqueue(season, token)
        phone.enqueue(season, token)
        val blocked = java.io.File(app.filesDir, "downloads/queue.new")
        assertTrue(blocked.resolve("occupied").mkdirs())
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        val visible = events.last().getJSONArray("films")
        assertFalse(visible.getJSONObject(0).has("progress"))
        assertEquals("failed", visible.getJSONObject(1).getString("progress"))
        assertEquals(visible.toString(), phone.list("""{"person":"bruno"}"""))
        assertTrue(blocked.deleteRecursively())
        repeat(2) { phone.retry("bruno", "tt9050714", token) }
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
        assertTrue(DownloadStore(app).jobs().isEmpty())
    }

    @Test fun queueWriteFailureAfterPublicationResumesWithoutDownloadingTwice() {
        pair(token)
        val phone = phone()
        phone.enqueue(season, token)
        // Block AtomicFile's staging path while keeping the durable queue readable.
        val blocked = java.io.File(app.filesDir, "downloads/queue.new")
        assertTrue(blocked.resolve("occupied").mkdirs())
        tasks.removeFirst().run()
        assertEquals(listOf(1), requests.map { it.getInt("episode") })
        assertEquals("clip/1", DownloadStore(app).file("bruno", "tt9050713")!!.readText())
        phone.close()
        assertTrue(blocked.deleteRecursively())
        phone().resume()
        tasks.removeFirst().run()
        assertEquals(listOf(1, 2), requests.map { it.getInt("episode") })
        assertTrue(DownloadStore(app).jobs().isEmpty())
    }

    @Test fun pickingAnInterruptedEpisodeAgainCanChangeQualityAndNetwork() {
        pair(token)
        val disconnected = client.newBuilder().apply {
            interceptors().add(0) { throw java.net.SocketException("Wi-Fi lost") }
        }.build()
        val phone = PhoneDownloads(app, device, { true }, { events.add(it) }, { cellular ->
            if (cellular) client else disconnected
        }, { it.run() })
        season.getJSONArray("episodes").remove(0)
        phone.enqueue(season, token)
        assertEquals("failed", events.last().getString("progress"))
        assertNull(DownloadStore(app).file("bruno", "tt9050714"))
        phone.enqueue(season.put("quality", 1080).put("cellular", true), token)
        assertEquals(1080, requests.single().getInt("quality"))
        assertEquals("clip/2", DownloadStore(app).file("bruno", "tt9050714")!!.readText())
    }

    @Test fun failureDoesNotBlockTheSeasonAndRetryOnlyReplacesTheMissingEpisode() {
        pair(token)
        var wifi = false
        val phone = PhoneDownloads(app, device, { true }, { events.add(it) }, {
            if (wifi) client else { wifi = true; null }
        }, { it.run() })
        phone.enqueue(season, token)
        val profile = """{"person":"bruno"}"""
        val rows = JSONArray(phone.list(profile))
        assertEquals("wifi", rows.getJSONObject(0).getString("progress"))
        assertFalse(rows.getJSONObject(1).has("progress"))
        assertEquals(listOf(2), requests.map { it.getInt("episode") })
        phone.retry("bruno", "tt9050713", token)
        phone.enqueue(season, token)
        assertEquals(listOf(2, 1), requests.map { it.getInt("episode") })
        val ready = JSONArray(phone.list(profile))
        assertEquals(2, ready.length())
        assertEquals("tt9050713", ready.getJSONObject(0).getString("id"))
        assertEquals("tt9050714", ready.getJSONObject(1).getString("id"))
        assertEquals("[]", phone.list("""{"person":"iara"}"""))
    }

    @Test fun expiredProofDeniesPendingEpisodesAndRetry() {
        var now = 1800000000000L
        val scoped = FinderStore(app, { now }) { key }
        scoped.pair(token)
        scoped.unlock(token, "bruno", (now + 1).toString() + "b".repeat(43))
        val phone = PhoneDownloads(app, scoped, { true }, { events.add(it) }, { null }, { it.run() })
        phone.enqueue(season, token)
        val body = """{"person":"bruno"}"""
        assertEquals(2, JSONArray(phone.list(body)).length())
        now++
        assertTrue(JSONArray(phone.list(null)).getJSONObject(0).getBoolean("locked"))
        assertThrows(IllegalStateException::class.java) { phone.list(body) }
        assertThrows(IllegalStateException::class.java) { phone.retry("bruno", "tt9050713", token) }
        assertTrue(DownloadStore(app).jobs().all { it.getString("progress") == "wifi" })
    }

    // Share the same offline flags between the queue and the activity without AndroidKeyStore.
    @org.robolectric.annotation.Implements(DeviceRecords::class)
    internal class OfflinePreferences {
        companion object { val slots = mutableMapOf<DeviceRecord, String?>() }

        @org.robolectric.annotation.Implementation
        fun read(record: DeviceRecord): String? = slots[record]

        @org.robolectric.annotation.Implementation
        fun write(record: DeviceRecord, value: String?) { slots[record] = value }
    }

    @Config(shadows = [OfflinePreferences::class, PausedTitle::class, PlayerEnd::class])
    @Test fun aDownloadThatEndedPlaysAgainFromTheStart() {
        OfflinePreferences.slots.clear()
        pair(token)
        phone().enqueue(season, token)
        tasks.removeFirst().run()
        device.revoke(token)
        val intent = android.content.Intent(app, ViewingActivity::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9050714"}""")
        val controller = screens.open(FinderRequestsTest.QueuedPlayer::class.java, intent) { it.store = FinderStore(app) }
        val content = controller.get().findViewById<android.view.ViewGroup>(android.R.id.content)
        val player = content.allViews.filterIsInstance<PhoneVideo>().single().view!!.player!!
        player.seekTo(13_000)
        player.playWhenReady = true
        PlayerEnd.ended = true
        shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        content.allViews.filterIsInstance<Button>().single { it.contentDescription == "Reproduzir" }.performClick()
        PlayerEnd.ended = false
        assertTrue(player.playWhenReady)
        assertEquals(0L, player.currentPosition)
        controller.pause().stop().destroy()
    }

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun detalhesOfADownloadHasItsOwnCardAndThePageOnlyWithAConnection() {
        OfflinePreferences.slots.clear()
        pair(token)
        phone().enqueue(season, token)
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        val intent = android.content.Intent(app, ViewingActivity::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9050714"}""")
        val controller = screens.open(FinderRequestsTest.QueuedPlayer::class.java, intent) { it.store = FinderStore(app) }
        val content = controller.get().findViewById<android.view.ViewGroup>(android.R.id.content)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        fun button(label: String) = content.allViews.filterIsInstance<Button>().single { it.contentDescription == label }
        fun details(): List<String> {
            button("Detalhes").performClick()
            return content.allViews.filterIsInstance<android.widget.TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        }
        PlaybackSettingsLink.details = {}
        try {
            assertTrue("Ver mais detalhes" in details())
            button("Fechar").performClick()
            val connectivity = app.getSystemService(android.net.ConnectivityManager::class.java)
            org.robolectric.Shadows.shadowOf(connectivity).setActiveNetworkInfo(null)
            val shown = details()
            assertFalse("Ver mais detalhes" in shown)
            assertTrue("$shown", shown.containsAll(listOf("Vila Serena", "T2E2 · O Farol", "Em reprodução", "720p", "baixado neste aparelho")))
            content.allViews.filterIsInstance<Button>().single { it.text.toString() == "Dados técnicos" }.performClick()
            // It is no source of a list: it has no number.
            assertFalse(content.allViews.filterIsInstance<android.widget.TextView>().any { it.isShown && it.text.toString() == "Fonte" })
        } finally {
            PlaybackSettingsLink.details = null
            controller.pause().stop().destroy()
        }
    }

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun theOfflinePlayerCanReturnToAnEarlierDownloadWithoutNetworkWork() {
        OfflinePreferences.slots.clear()
        pair(token)
        season.getJSONArray("episodes").put(JSONObject(
            """{"id":"tt9050712","title":"Vila Serena · T1E1 · Verão","season":1,"number":1}"""))
        phone().enqueue(season, token)
        tasks.removeFirst().run()
        device.revoke(token)
        val intent = android.content.Intent(app, ViewingActivity::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9050714"}""")
        val controller = screens.open(FinderRequestsTest.QueuedPlayer::class.java, intent) { it.store = FinderStore(app) }
        val activity = controller.get()
        val content = activity.findViewById<android.view.ViewGroup>(android.R.id.content)
        val buttons = content.allViews.filterIsInstance<Button>()
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        val video = content.allViews.filterIsInstance<PhoneVideo>().single()
        // The saved title holds the show, the code and the name; the bar says each once.
        assertTrue(content.allViews.filterIsInstance<android.widget.TextView>().any { it.text.toString() == "Vila Serena · T2E2 · O Farol" })
        video.view!!.player!!.seekTo(13000)
        buttons.single { it.contentDescription == "Episódios" }.performClick()
        assertTrue(buttons.single { it.text.endsWith("T2E2 · O Farol") }.isSelected)
        buttons.single { it.text == "‹" }.performClick()
        assertEquals(13000L, video.view!!.player!!.currentPosition)
        assertEquals(DownloadStore(app).file("bruno", "tt9050714")!!.absolutePath, video.view!!.player!!.url)
        buttons.single { it.text.endsWith("T1E1 · Verão") }.performClick()
        assertEquals(DownloadStore(app).file("bruno", "tt9050712")!!.absolutePath, video.view!!.player!!.url)
        controller.pause().stop().destroy()
        assertFalse(activity.worker.hasQueuedTasks())
        assertTrue(activity.paths.isEmpty())
    }

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun pairedOfflineEpisodesNeverScheduleNetworkWork() = playSeason(paired = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlinePlaybackAdvancesWithinTheDownloadedSeasonWithoutAGrant() = playSeason()

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlinePlaybackFindsAnEpisodePublishedDuringPlayback() = playSeason(downloadDuringPlayback = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlinePlaybackChecksTheLockAgainBeforeAdvancing() = playSeason(lockDuringPlayback = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun protectedSeasonRequiresItsOwnPinAfterRemovalAndRestart() = playSeason(protectedSeason = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun futureDownloadWaitsForManualPlay() = playSeason(future = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun backCancelsAndKeepsManualNext() = playSeason(cancel = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun theLastProfilePreferenceSurvivesRevocation() = playSeason(autoplay = false)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun remoteNextAtExpiryConsumesTheOfferOnce() = playSeason(remote = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlineGapWaitsForAnExplicitSkip() = playSeason(gap = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlineCatalogSuccessorCanCrossSeasons() = playSeason(boundary = true)

    @Config(shadows = [OfflinePreferences::class, SilentTitle::class, PlayerEvents::class])
    @Test fun offlineLookupAsksForTheMissingEpisodeOnline() = playSeason(gap = true, lookup = true)

    private fun playSeason(lookup: Boolean = false, gap: Boolean = false, boundary: Boolean = false, downloadDuringPlayback: Boolean = false, lockDuringPlayback: Boolean = false,
                           protectedSeason: Boolean = false, paired: Boolean = false,
                           cancel: Boolean = false, autoplay: Boolean = true, remote: Boolean = false, future: Boolean = false) {
        OfflinePreferences.slots.clear()
        pair(token)
        if (!autoplay) device.rememberLocks(token, token, JSONObject(
            """{"profiles":[{"person":"bruno","playbackProfile":{"autoplay":false}},{"person":"iara"}]}"""))
        if (protectedSeason) device.unlock(token, "bruno", "9999999999999" + "a".repeat(43), "0802")
        val first = JSONObject(season.toString())
        if (future) first.getJSONArray("episodes").getJSONObject(1).put("airDate", "2999-01-01")
        if (downloadDuringPlayback) first.getJSONArray("episodes").remove(1)
        val store = DownloadStore(app)
        if (gap || boundary) {
            val episodes = listOf(
                Download("bruno", "Bruno", "tt9050713", "Inverno", 720, "tt9050701", 2, 1, if (boundary) "T3E1" else "T2E2"),
                Download("bruno", "Bruno", "tt9050714", "O Farol", 720, "tt9050701", if (boundary) 3 else 2, if (boundary) 1 else 4)
            )
            for (episode in episodes) store.Pending(episode) { true }.use {
                it.copy("clip".byteInputStream(), 4) {}
                it.publish()
            }
        } else {
            phone().enqueue(first, token)
            tasks.removeFirst().run()
        }
        if (!paired) device.revoke(token)
        val intent = android.content.Intent(app, ViewingActivity::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9050713"}""")
        if (protectedSeason) {
            val restarted = FinderStore(app)
            assertFalse(restarted.unlockLocal("bruno", "0803"))
            assertTrue(org.robolectric.Robolectric.buildActivity(ViewingActivity::class.java, intent).setup().get().isFinishing)
            assertTrue(restarted.unlockLocal("bruno", "0802"))
        }
        val controller = screens.open(FinderRequestsTest.QueuedPlayer::class.java, intent) { it.store = FinderStore(app) }
        val activity = controller.get()
        val content = activity.findViewById<android.view.ViewGroup>(android.R.id.content)
        val video = content.allViews.filterIsInstance<PhoneVideo>().single()
        fun player() = video.view!!.player!!
        assertEquals(store.file("bruno", "tt9050713")!!.absolutePath, player().url)
        if (downloadDuringPlayback) {
            assertNull(store.file("bruno", "tt9050714"))
            val next = Download("bruno", "Bruno", "tt9050714", "O Farol", 720, "tt9050701", 2, 2)
            store.Pending(next) { true }.use {
                it.copy("clip".byteInputStream(), 4) {}
                it.publish()
            }
        }
        val events = PlayerEvents.listener
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        player().seekTo(13000)
        events.pause(player())
        if (lockDuringPlayback) OfflinePreferences.slots[DeviceRecord.LOCKS] = """{"bruno":true}"""
        events.onPlaybackStateChanged(androidx.media3.common.Player.STATE_ENDED)
        if (lockDuringPlayback) {
            assertTrue(activity.isFinishing)
            assertEquals(store.file("bruno", "tt9050713")!!.absolutePath, player().url)
            return
        }
        assertEquals(store.file("bruno", "tt9050713")!!.absolutePath, player().url)
        val buttons = content.allViews.filterIsInstance<Button>()
        if (boundary) {
            shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
            assertEquals(store.file("bruno", "tt9050714")!!.absolutePath, player().url)
            return
        }
        if (gap) {
            shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
            assertEquals(store.file("bruno", "tt9050713")!!.absolutePath, player().url)
            if (lookup) {
                buttons.single { it.text == "Procurar T2E2 online" }.performClick()
                val result = JSONObject(shadowOf(activity).resultIntent.getStringExtra("playback")!!)
                assertEquals("tt9050701", result.getString("findShow"))
                assertEquals("bruno", result.getString("person"))
                assertEquals("T2E2", result.getString("code"))
                assertTrue(activity.isFinishing)
                return
            }
            buttons.single { it.text == "Pular para T2E4" }.performClick()
            assertEquals(store.file("bruno", "tt9050714")!!.absolutePath, player().url)
            return
        }
        val now = buttons.single { it.text == "Reproduzir agora T2E2" }
        val stop = buttons.single { it.text == "Cancelar" }
        assertEquals(autoplay && !future, stop.isShown)
        val main = shadowOf(android.os.Looper.getMainLooper())
        fun key(code: Int) = activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        if (cancel) assertTrue(key(KeyEvent.KEYCODE_BACK))
        if (remote) {
            main.idleFor(java.time.Duration.ofMillis(9999))
            assertTrue(key(KeyEvent.KEYCODE_MEDIA_NEXT))
        }
        main.idleFor(java.time.Duration.ofSeconds(10))
        if (cancel || !autoplay || future) {
            assertFalse(stop.isShown)
            assertEquals(store.file("bruno", "tt9050713")!!.absolutePath, player().url)
            now.performClick()
        }
        assertFalse(now.isShown)
        assertEquals(store.file("bruno", "tt9050714")!!.absolutePath, player().url)
        assertTrue(player().playWhenReady)
        if (paired) {
            content.allViews.filterIsInstance<android.widget.Button>()
                .single { it.contentDescription == "Avaliar episódio anterior" }.performClick()
            val dialog = org.robolectric.shadows.ShadowAlertDialog.getLatestAlertDialog()
            val scale = dialog.findViewById<android.view.View>(android.R.id.custom).allViews
                .filter { it.isClickable && it.contentDescription != null }
            // Ten halves of a star (#2967), given as the stored 1 to 10.
            assertEquals(listOf("0,5", "1", "1,5", "2", "2,5", "3", "3,5", "4", "4,5", "5").map { "$it de 5 estrelas" },
                scale.map { it.contentDescription }.toList())
            scale.elementAt(7).performClick()
            assertFalse(dialog.isShowing)
            val events = mutableListOf<JSONObject>()
            device.sync(token) { events.add(it); 200 }
            assertEquals(listOf(13000, 0, 0), events.map { it.getInt("position") })
            assertTrue(events.all { it.getString("episodeId") == "tt9050713" })
            assertEquals(8, events.last().getInt("rating"))
        }
        controller.pause().stop().destroy()
        assertFalse(activity.worker.hasQueuedTasks())
        assertTrue(activity.paths.isEmpty())
    }

    @Test fun signingOutClearsPendingAndCompletedEpisodesAcrossProfiles() {
        pair(token)
        val phone = phone()
        phone.enqueue(season, token)
        tasks.removeFirst().run()
        phone.enqueue(season.put("person", "iara").put("name", "Iara"), token)
        assertEquals(2, JSONArray(phone.list(null)).length())
        assertEquals("queued", JSONArray(phone.list("""{"person":"iara"}""")).getJSONObject(0).getString("progress"))
        phone.cancel()
        device.signOut()
        pair("other.grant")
        tasks.removeFirst().run()
        assertEquals("[]", phone().list(null))
        assertEquals(2, requests.size)
    }

    @Test fun restartAfterPublicationDoesNotRequireWifiToFinishTheQueue() {
        pair(token)
        season.getJSONArray("episodes").remove(1)
        phone().enqueue(season, token)
        val first = Download("bruno", "Bruno", "tt9050713", "Inverno", 720, "tt9050701", 2, 1)
        device.beginDownload(token, first).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        val restarted = PhoneDownloads(app, device, { true }, { events.add(it) }, { fail("Already saved"); null }, { it.run() })
        restarted.resume()
        assertFalse(JSONArray(restarted.list("""{"person":"bruno"}""")).getJSONObject(0).has("progress"))
    }
}
