package cloud.temestudo.finder

import android.app.Application
import okhttp3.*
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class CastConnectTest {
    private val sent = mutableListOf<Request>()
    private var status = 200
    private var placeStatus = 200
    private val client = OkHttpClient.Builder().addInterceptor {
        val request = it.request()
        sent.add(request)
        val trade = request.url.encodedPath.endsWith("/receber")
        val body = if (trade) """{"household":"casa","playback":true,"profiles":[{"person":"vera","playbackProfile":{"maxResolution":720,"subtitlesOnlyWhenAudioDiffers":true}}]}"""
            else """{"position":10,"revisions":[1]}"""
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (request.url.encodedPath.endsWith("/posicao")) placeStatus else status).message("answer")
            .header("Set-Cookie", "__Host-cast=grant; Path=/; Secure; HttpOnly")
            .body(body.toResponseBody()).build()
    }.build()
    private val title = JSONObject("""{"type":"title","film":"tt9000403","position":12000,"chooser":"other","url":"https://invalid"}""")
        .put("code", "x".repeat(43))

    @Test fun playsOnlyAsTheSenderAfterTheSiteAcceptsTheTitle() {
        val grant = CastGrant.open(client, title)!!
        val viewing = grant.viewing
        assertEquals("vera", viewing.getString("chooser"))
        assertEquals(720, viewing.getJSONObject("playbackProfile").getInt("maxResolution"))
        assertFalse(viewing.has("url"))
        assertFalse(viewing.has("code"))
        assertEquals(12000, viewing.getInt("position"))
        assertEquals(listOf("/api/tv/receber", "/api/tv/posicao"), sent.map { it.url.encodedPath })
        assertEquals("__Host-cast=grant", sent.last().header("Cookie"))
        assertTrue(sent.all { it.header("Authorization") == null && it.header("X-Finder-Device") == "chromecast" })
        val body = JSONObject(Buffer().apply { sent.last().body!!.writeTo(this) }.readUtf8())
        assertEquals("vera", body.getJSONArray("attendees").getString(0))
        assertEquals("tt9000403", body.getString("film"))
        assertEquals(403, grant.ask("resolver", JSONObject().put("film", "tt9000404")).first)
        assertEquals(403, grant.ask("administrar", JSONObject()).first)
        assertEquals(2, sent.size)
        grant.ask("resolver", JSONObject("""{"chooser":"other","household":"other","attendees":["other"]}"""))
        val scoped = JSONObject(Buffer().apply { sent.last().body!!.writeTo(this) }.readUtf8())
        assertEquals("casa", scoped.getString("household"))
        assertEquals("vera", scoped.getString("chooser"))
        assertEquals("""["vera"]""", scoped.getJSONArray("attendees").toString())
    }

    @Test fun anExpiredGrantStopsPlaybackAndNeverFallsBackToTheDevice() {
        val grant = CastGrant.open(client, title)!!
        var ended = false
        grant.expired = { ended = true }
        val store = FinderStore(org.robolectric.RuntimeEnvironment.getApplication())
        val requests = FinderRequests(client, store, grant = grant)
        status = 401
        val failure = assertThrows(PlaybackFailure::class.java) {
            requests.resolve("local-token", JSONObject().put("film", "tt9000403"))
        }
        assertEquals(401, failure.status)
        assertTrue(ended)
        assertNull(sent.last().header("Authorization"))
        assertEquals("__Host-cast=grant", sent.last().header("Cookie"))
        assertNull(CastGrant.open(client, title))
    }

    @Test fun aCommandFromTheLastPlayerCannotPauseItsReplacement() {
        val media = androidx.media3.exoplayer.ExoPlayer.Builder(org.robolectric.RuntimeEnvironment.getApplication()).build()
        try {
            media.play()
            val controls = ViewingControls({}) {}
            val sent = mutableListOf<JSONObject>()
            fun play(): CastChannel {
                controls.prepared = LivePlayer(media, "tt9000403", 1)
                return CastChannel { sent.add(it) }.also { channel ->
                    channel.receive = controls::receive
                    channel.report(controls.state())
                }
            }
            play()
            val stale = sent.last().put("type", "pause")
            val current = play()
            val pause = sent.last().put("type", "pause")
            current.command(stale)
            assertTrue(media.playWhenReady)
            current.command(pause)
            assertFalse(media.playWhenReady)
            current.command(pause.put("type", "play"))
            assertFalse(media.playWhenReady)
            current.report(controls.state())
            current.transport("seek", 12000)
            assertEquals(12000L, media.currentPosition)
            current.report(controls.state())
            current.transport("play")
            assertTrue(media.playWhenReady)
        } finally {
            media.release()
        }
    }

    @get:org.junit.Rule val screens = Screens()
    class TV : ViewingActivity() {
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        lateinit var asked: JSONObject
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked = body
        }
    }

    @Test fun onlyAndroidTvOpensTheScopedPlayerWithTheGrantedPreferences() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        val mode = org.robolectric.Shadows.shadowOf(app.getSystemService(android.app.UiModeManager::class.java))
        assertFalse(app.supportsCastConnect())
        mode.currentModeType = android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        assertTrue(app.supportsCastConnect())
        val grant = CastGrant.open(client, title)!!
        val frames = mutableListOf<JSONObject>()
        val cast = CastViewing(grant, CastChannel { frames.add(it) })
        cast.channel.previousCode = "a".repeat(32)
        val tv = screens.open(TV::class.java, cast.intent(app)).get()
        val report = frames.single { it.optString("type") == "playback-code" }
        assertEquals("a".repeat(32), report.getString("previous"))
        assertEquals(36, report.getString("code").length)
        assertEquals(3, report.length())
        assertEquals("vera", tv.asked.getString("chooser"))
        assertEquals(720, tv.asked.getInt("maxResolution"))
        assertTrue(tv.asked.getBoolean("verifiesOriginal"))
        assertEquals("[\"original\"]", tv.asked.getJSONArray("acceptedAudio").toString())
        assertNull(tv.host)
        assertTrue(frames.any { it.optJSONObject("loading")?.optString("film") == "tt9000403" })
        cast.stop()
        assertTrue(tv.isFinishing)
        org.robolectric.Shadows.shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        assertFalse(app.supportsCastConnect())
    }

    /** A film that waits for its only file (#6050): the sender has its controls, as while it plays. */
    @Test fun theSenderControlsTheFilmThatWaits() {
        val sent = mutableListOf<JSONObject>()
        val taken = mutableListOf<JSONObject>()
        val channel = CastChannel { sent.add(it) }.apply { receive = { taken.add(it) } }
        val held = JSONObject().put("type", "state").put("film", "tt9000403").put("generation", 2).put("sample", 3L).put("playing", true)
        channel.report(JSONObject().put("type", "idle").put("loading", JSONObject().put("film", "tt9000403").put("held", held)))
        assertEquals("state", sent.single().getString("type"))
        channel.command(JSONObject(sent.single().toString()).put("type", "pause"))
        channel.transport("seek", 12_000)
        assertEquals(listOf("pause", "seek"), taken.map { it.getString("type") })
        assertEquals(listOf(3L, 3L), taken.map { it.getLong("sample") })
    }

    @Test fun theSenderCanOpenOnlyPlaybackPanelsAndTakeTheirCurrentRows() {
        val sent = mutableListOf<JSONObject>()
        val channel = CastChannel { sent.add(it) }
        var selected = false
        val panels = RemotePanels({ RemotePanels.Source("Qualidade") {
            listOf(PanelSection("quality", "Qualidade", choices = listOf(PanelChoice("720p", selected) { selected = true })))
        } }, { 1 }, channel::report)
        channel.receive = panels::receive
        val open = JSONObject("""{"type":"panel","name":"options","do":"open","controller":"other"}""")
        channel.command(open)
        assertTrue(sent.isEmpty())
        channel.command(open.put("name", "quality"))
        val sample = sent.single().getLong("sample")
        assertFalse(sent.single().has("controller"))
        val take = open.put("do", "take").put("row", 0)
        channel.command(take.put("sample", sample - 1))
        assertFalse(selected)
        channel.command(take.put("sample", sample))
        assertTrue(selected)
    }

    @Test fun onlyTheSenderThatOpenedThePlayerMayControlOrReplaceIt() {
        val frames = mutableListOf<JSONObject>()
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val opened = mutableListOf<CastViewing>()
        val receiver = CastReceiver(client, worker, { _, frame -> frames.add(frame) }, { opened.add(it) }, {})
        fun settle() {
            worker.runAll()
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        }
        val resume = "a".repeat(32)
        receiver.hear("phone", title.put("resume", resume).toString())
        settle()
        val first = opened.single()
        val commands = mutableListOf<String>()
        first.channel.receive = { commands.add(it.getString("type")) }
        first.channel.report(JSONObject("""{"type":"state","sample":1,"generation":1}"""))
        val pause = frames.last().put("type", "pause").toString()
        receiver.hear("phone", title.put("replace", true).put("resume", "b".repeat(32)).toString())
        worker.runAll()
        receiver.disconnected("phone")
        receiver.hear("stranger", """{"type":"hello"}""")
        receiver.hear("stranger", pause)
        receiver.hear("stranger", title.put("replace", true).toString())
        settle()
        worker.runAll()
        assertEquals(1, sent.count { it.url.encodedPath.endsWith("/sair") })
        assertTrue(commands.isEmpty())
        assertEquals(1, opened.size)
        receiver.hear("phone", pause)
        assertTrue(commands.isEmpty())
        receiver.hear("returned", """{"type":"hello","resume":"$resume"}""")
        assertEquals("returned", receiver.sender)
        receiver.hear("phone", pause)
        receiver.hear("returned", pause)
        assertTrue(commands.isEmpty())
        first.channel.report(JSONObject("""{"type":"state","sample":2,"generation":1,"position":510000}"""))
        receiver.hear("returned", frames.last().put("type", "pause").toString())
        assertEquals(listOf("pause"), commands)
        receiver.hear("returned", title.put("replace", false).toString())
        settle()
        assertEquals("busy", frames.last().getString("answer"))
        assertEquals(1, opened.size)
        receiver.hear("phone", """{"type":"hello"}""")
        assertEquals(1, opened.size)
        receiver.stop()
    }

    @Test fun aLostOpeningCanBeRecoveredWithoutAnotherLaunchOrPositionRequest() {
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val frames = mutableListOf<JSONObject>()
        val opened = mutableListOf<CastViewing>()
        val receiver = CastReceiver(client, worker, { _, frame -> frames.add(frame) }, { opened.add(it) }, {})
        val token = "a".repeat(32)
        receiver.hear("phone", title.put("resume", token).toString())
        worker.runAll()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals("opening", frames.last().getString("answer"))
        frames.clear()
        receiver.disconnected("phone")
        receiver.hear("returned", """{"type":"hello","pendingResume":"$token"}""")
        assertEquals("returned", receiver.sender)
        assertEquals("opening", frames.single { it.optString("type") == "title" }.getString("answer"))
        worker.runAll()
        val active = opened.single()
        assertEquals(1, sent.count { it.url.encodedPath.endsWith("/posicao") })
        active.channel.receive = {
            if (it.getString("type") == "pause") active.grant.ask("posicao", JSONObject().put("position", 510000))
        }
        active.channel.report(JSONObject("""{"type":"state","generation":1,"sample":2,"position":510000}"""))
        val pause = frames.last().put("type", "pause").toString()
        receiver.hear("phone", pause)
        receiver.hear("returned", pause)
        val positions = sent.filter { it.url.encodedPath.endsWith("/posicao") }
        assertEquals(2, positions.size)
        assertEquals(510000, JSONObject(Buffer().apply { positions.last().body!!.writeTo(this) }.readUtf8()).getInt("position"))
        receiver.stop()
    }

    @Test fun onlyTheLastSuccessfulViewingCanReconnect() {
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        var fail = false
        val intents = mutableListOf<android.content.Intent>()
        val frames = mutableListOf<JSONObject>()
        val receiver = CastReceiver(client, worker, { _, frame -> frames.add(frame) }, {
            intents.add(it.intent(org.robolectric.RuntimeEnvironment.getApplication()))
            if (fail) throw IllegalStateException()
        }, {})
        fun open(token: String) {
            receiver.hear("phone", title.put("replace", true).put("resume", token).toString())
            worker.runAll()
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        }
        val old = "a".repeat(32)
        val active = "b".repeat(32)
        val refused = "c".repeat(32)
        open(old)
        open(old)
        assertEquals("declined", frames.last().getString("answer"))
        open(active)
        assertNull(CastViewing.take(intents.first()))
        receiver.disconnected("phone")
        frames.clear()
        receiver.hear("phone", """{"type":"hello","resume":"$old","pendingResume":"$refused"}""")
        assertTrue(frames.isEmpty())
        receiver.hear("returned", """{"type":"hello","resume":"$old","pendingResume":"$active"}""")
        assertEquals("returned", receiver.sender)
        assertEquals("opening", frames.single { it.optString("type") == "title" }.getString("answer"))
        assertEquals(2, intents.size)
        receiver.disconnected("returned")
        receiver.hear("phone", """{"type":"hello","resume":"$active"}""")
        fail = true
        open(refused)
        assertNull(CastViewing.take(intents.last()))
        assertNotNull(CastViewing.take(intents[1]))
        assertTrue(receiver.playing)
        receiver.disconnected("phone")
        frames.clear()
        receiver.hear("other", """{"type":"hello","pendingResume":"$refused"}""")
        assertTrue(frames.isEmpty())
        receiver.hear("returned", """{"type":"hello","resume":"$active","pendingResume":"$refused"}""")
        assertEquals("returned", receiver.sender)
        assertEquals("declined", frames.single { it.optString("type") == "title" }.getString("answer"))
        assertEquals(3, intents.size)
        receiver.stop()
    }

    @Test fun disconnectBeforeAuthorizationReleasesTheReceiverAndDiscardsTheLateGrant() {
        val frames = mutableListOf<JSONObject>()
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val opened = mutableListOf<CastViewing>()
        val receiver = CastReceiver(client, worker, { _, frame -> frames.add(frame) }, { opened.add(it) }, {})
        val main = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper())
        receiver.hear("phone", title.toString())
        worker.runAll()
        receiver.disconnected("phone")
        receiver.hear("web", title.toString())
        receiver.disconnected("phone")
        main.idle()
        assertTrue(opened.isEmpty())
        assertTrue(frames.isEmpty())
        worker.runAll()
        main.idle()
        assertEquals("web", receiver.sender)
        assertEquals("opening", frames.single().getString("answer"))
        assertEquals(1, opened.size)
        assertEquals(1, sent.count { it.url.encodedPath.endsWith("/sair") })
        receiver.stop()
    }

    @Test fun failedActivityLaunchDeclinesAndInvalidatesTheOneShotHandoff() {
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val frames = mutableListOf<JSONObject>()
        lateinit var intent: android.content.Intent
        var closed = false
        val receiver = CastReceiver(client, worker, { _, frame -> frames.add(frame) }, {
            intent = it.intent(org.robolectric.RuntimeEnvironment.getApplication())
            throw android.content.ActivityNotFoundException()
        }, { closed = true })

        receiver.hear("phone", title.toString())
        worker.runAll()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals("declined", frames.single().getString("answer"))
        assertTrue(frames.single().getBoolean("launchFailed"))
        assertNull(CastViewing.take(intent))
        assertFalse(receiver.playing)
        assertTrue(closed)
    }

    @Test fun aSessionEndedDuringAuthorizationNeverLaunchesThePlayer() {
        val frames = mutableListOf<JSONObject>()
        val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val receiver = CastReceiver(client, worker, { id, frame ->
            assertEquals("web", id)
            frames.add(frame)
        }, { fail("Playback after stop") }, {})
        receiver.hear("web", """{"type":"hello"}""")
        assertEquals("idle", frames.last().getString("type"))
        assertNull(receiver.sender)
        receiver.hear("phone", title.toString())
        worker.runAll()
        receiver.stop()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        worker.runAll()
        assertEquals("/api/tv/sair", sent.last().url.encodedPath)
        assertFalse(frames.any { it.optString("answer") == "opening" })
    }

    @Test fun theWrongTitleReturnsTheCookieWithoutEverResolvingAMediaUrl() {
        placeStatus = 403
        assertNull(CastGrant.open(client, title))
        assertEquals(listOf("/api/tv/receber", "/api/tv/posicao", "/api/tv/sair"), sent.map { it.url.encodedPath })
    }
}
