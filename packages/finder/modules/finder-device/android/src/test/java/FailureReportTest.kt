package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.content.res.Configuration
import android.os.Looper
import android.os.SystemClock
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import java.time.Duration
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

/** Relatórios de falha of the player (#2930): what a play that goes wrong tells the server, on the phone and on the TV. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, FailureReportTest.Played::class])
class FailureReportTest {
    @get:Rule val screens = Screens()
    /** A player the test moves by hand. */
    @Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
    class Played {
        companion object {
            lateinit var listener: Player.Listener
            var position = 0L
            var state = Player.STATE_IDLE
            var held = 0L
            var tracks: Tracks = Tracks.EMPTY
        }
        @Implementation fun addListener(value: Player.Listener) { listener = value }
        /** Nothing is decoded, so only the test says what was heard. */
        @Implementation fun prepare() = Unit
        @Implementation fun getCurrentPosition() = position
        @Implementation fun getPlaybackState() = state
        @Implementation fun getPlayWhenReady() = true
        @Implementation fun getCurrentTracks() = tracks
        @Implementation fun getDuration() = 3_600_000L
        @Implementation fun getTotalBufferedDuration() = held
    }

    class Screen : ViewingActivity() {
        /** The file on a server of the test's, read as the player does; none, and nothing is read. */
        var chapters: okhttp3.mockwebserver.MockWebServer? = null
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            chapters?.let { super.lookUpSubtitles(device, body, it.url("/film.mkv").toString(), language, null, reads) }
                ?: FoundSubtitles(emptyList())
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        companion object { val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        var automatic = true
        var status = 200
        /** What a file's link answers. */
        var linkType = "video/x-matroska"
        val asked = mutableListOf<List<String?>>()
        val sent = mutableListOf<JSONObject>()
        val linksRead = mutableListOf<String>()
        /** Whether the button takes a text and an image, and what each of its reports is answered. */
        var words = true
        var answers = mutableListOf(204)
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val req = chain.request()
                val falhas = req.url.encodedPath == "/api/falhas"
                if (falhas) assertEquals("Bearer fixture", req.header("Authorization"))
                if (falhas && req.method == "GET") asked += req.url.queryParameterValues("quem")
                if (falhas && req.method == "POST")
                    sent += JSONObject(okio.Buffer().also { req.body!!.writeTo(it) }.readUtf8())
                val link = req.header("Range") != null
                if (link) linksRead += req.url.toString()
                okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1).message("fixture")
                    .code(if (link) 206 else if (req.url.queryParameter("botao") != null) answers.removeAt(0) else if (falhas) status else 503)
                    .body((if (falhas) """{"automatic":$automatic,"words":$words}""" else "x").toResponseBody(
                        if (link) okhttp3.MediaType.Companion.run { linkType.toMediaType() } else null)).build()
            }.build(), store)
        }
        lateinit var answer: (JSONObject?) -> Unit
        val bodies = mutableListOf<JSONObject>()
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            bodies += JSONObject(body.toString())
            answer = done
        }
    }

    @Before fun reset() {
        Played.position = 0
        Played.state = Player.STATE_IDLE
        Played.held = 0
        Played.tracks = Tracks.EMPTY
    }

    private var viewing = """{"film":"tt9000101","household":"home","attendees":["iara","bruno"],"chooser":"bruno",
        "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
        "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}"""
    private val screen by lazy {
        screens.open(Screen::class.java, Intent().putExtra("viewing", viewing)).get()
    }
    private val file = "ab".repeat(32)

    private fun television() = shadowOf(RuntimeEnvironment.getApplication().packageManager)
        .setSystemFeature("amazon.hardware.fire_tv", true)

    /** The only source of the title plays. */
    private fun play(audio: String = "pt-BR", sources: String = "[1]", ambiguous: Boolean = false) {
        source(audio, sources, ambiguous)
        become(Player.STATE_READY)
    }

    private fun source(audio: String = "pt-BR", sources: String = "[1]", ambiguous: Boolean = false, more: JSONObject = JSONObject()) {
        val answer = JSONObject(more.toString())
        screen.answer(answer.put("url", "https://fixture.test/1").put("next", 1).put("fileId", file).put("linkId", "link-1")
            .put("sources", JSONArray(sources)).put("audio", JSONArray().put(audio))
            .put("sourceDetails", JSONArray().put(JSONObject().put("next", 1).put("fileId", file)
                .put("release", "Farol.2020.1080p.mkv").put("size", 7_000_000_000).put("codec", "HEVC").put("resolution", 1080)
                .put("audio", JSONArray().put(audio)).put("ambiguousAudio", ambiguous).put("addons", JSONArray().put("torrentio")))))
    }

    private fun become(state: Int) {
        Played.state = state
        Played.listener.onPlaybackStateChanged(state)
        if (state == Player.STATE_READY) Played.listener.onRenderedFirstFrame()
    }

    private fun turnTo(audio: String, text: String? = null, on: Boolean = true) {
        fun group(mime: String, language: String, selected: Boolean) = Tracks.Group(
            TrackGroup(Format.Builder().setId(language).setSampleMimeType(mime).setLanguage(language).build()), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(selected))
        Played.tracks = Tracks(listOf(group("audio/mp4a-latm", audio, on)) +
            listOfNotNull(text?.let { group("text/vtt", it, false) }))
        Played.listener.onTracksChanged(Played.tracks)
    }

    /** [seconds] go by; the title moves with them while it plays. */
    private fun goOn(seconds: Int) = repeat(seconds * 2) {
        if (Played.state == Player.STATE_READY) Played.position += 500
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(500))
    }

    private fun fail(code: Int = PlaybackException.ERROR_CODE_DECODER_INIT_FAILED) {
        Played.listener.onPlayerError(PlaybackException("https://private.test", null, code))
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Nor in her language, nor in any other. */
    private fun findNothing() = repeat(3) {
        screen.answer(JSONObject("""{"error":"no_source","status":404}"""))
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun reports() = screen.sent.map { it.getJSONObject("report") }
    private fun codes() = reports().map { it.getString("code") }

    @Test fun aFailedPlayOnThePhoneIsReported() = failedPlay("phone")
    @Test fun aFailedPlayOnTheTvIsReported() {
        television()
        failedPlay("tv")
    }

    private fun failedPlay(client: String) {
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        fail()
        findNothing()
        val body = screen.sent.single()
        assertEquals("""["bruno","iara"]""", body.getJSONArray("watchers").toString())
        val report = body.getJSONObject("report")
        val playbackStart = report.getJSONObject("playbackStart")
        assertTrue(Regex("[a-f0-9]{32}").matches(playbackStart.getString("id")))
        assertEquals("unavailable", playbackStart.getString("cues"))
        assertEquals("unavailable", playbackStart.getString("audible"))
        assertEquals("unavailable", playbackStart.getString("movingAudio"))
        assertEquals(1, playbackStart.getJSONArray("delivery").getJSONObject(0).getInt("attempt"))
        assertEquals(client, report.getString("client"))
        assertEquals("media_decoder_init_failed", report.getString("code"))
        assertEquals("tt9000101", report.getString("film"))
        assertEquals(12, report.getInt("position"))
        assertEquals("pt", report.getString("audio"))
        assertEquals(cloud.temestudo.finder.device.BuildConfig.VERSION_CODE.toString(), report.getString("version"))
        val device = report.getJSONObject("device")
        assertEquals(client, device.getString("kind"))
        assertEquals("android", device.getString("system"))
        assertEquals("15", device.getString("systemVersion"))
        assertTrue(device.getString("model").isNotBlank())
        val told = report.getJSONObject("file")
        assertEquals(file, told.getString("id"))
        assertEquals("mkv", told.getString("container"))
        assertEquals("hevc", told.getString("codec"))
        assertEquals("debrid", told.getString("route"))
        val link = told.getJSONObject("link")
        assertTrue(link.getBoolean("readable") && link.getBoolean("ranges"))
        assertEquals("video/x-matroska", link.getString("type"))
        // The TV keeps what plays from a link as well (#3612).
        assertTrue(link.has("cache"))
        val steps = report.getJSONArray("steps")
        assertTrue(steps.toString(), (0 until steps.length()).map { steps.getJSONObject(it) }.any {
            it.getString("step") == "media" && it.getString("origin") == "media_decoder_init_failed" })
        // The message Media3 gives an error and the link it read never leave.
        assertFalse(body.toString().contains("test/"))
    }

    /** A play failed, and the optional chapters of its file, [answered] so, come to nothing while that is on the screen. */
    private fun chaptersAfterAFailure(answered: () -> okhttp3.mockwebserver.MockResponse) {
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        fail()
        findNothing()
        assertEquals(listOf("media_decoder_init_failed"), codes())
        screen.chapters = chaptersFurtherIn(answered)
        try {
            screen.lookUpSubtitles("fixture", JSONObject().put("film", "tt9000101"), "", "pt", null, null)
        } finally {
            screen.chapters!!.shutdown()
        }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun reportedNow(): JSONObject {
        report()
        press("Enviar")
        return reports().last()
    }

    private fun chaptersNotRead() {
        chaptersAfterAFailure {
            okhttp3.mockwebserver.MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.DISCONNECT_AFTER_REQUEST)
        }
        assertEquals(listOf("media_decoder_init_failed"), codes())
        val said = reportedNow()
        assertEquals("media_decoder_init_failed", said.getString("code"))
        val steps = said.getJSONArray("steps")
        assertTrue(steps.toString(), List(steps.length(), steps::getJSONObject).any {
            it.getString("step") == "track" && it.getString("reason").startsWith("chapter_") })
    }

    /** Reported failure 107: they cost the skip button, and no play failed. */
    @Test fun chaptersTheNetworkDidNotBringAreNoFailureOnThePhone() = chaptersNotRead()
    @Test fun chaptersTheNetworkDidNotBringAreNoFailureOnTheTv() {
        television()
        chaptersNotRead()
    }

    @Test fun chaptersTheAppCannotReadAreReportedApartFromTheFailureOnTheScreen() {
        // Other bytes than the ones asked for.
        chaptersAfterAFailure {
            okhttp3.mockwebserver.MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 0-3/300000").setBody("else")
        }
        assertEquals(listOf("media_decoder_init_failed", "app_error"), codes())
        assertEquals("media_decoder_init_failed", reportedNow().getString("code"))
    }

    @Test fun aLinkThatAnswersAWebPageIsNoFileThePlayerMayRead() {
        screen.linkType = "text/html; charset=utf-8"
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        fail()
        findNothing()
        val report = reports().single()
        val link = report.getJSONObject("file").getJSONObject("link")
        assertFalse(link.getBoolean("readable"))
        assertEquals("text/html", link.getString("type"))
        assertEquals(206, link.getInt("status"))
        val steps = report.getJSONArray("steps")
        val read = List(steps.length(), steps::getJSONObject).single { it.getString("step") == "link_test" }
        assertEquals("unreadable", read.getString("reason"))
        assertEquals("text/html", read.getString("format"))
    }

    @Test fun aPlayThatFindsNoSourceIsReportedAndARefusedOneIsNot() {
        screen.answer(JSONObject("""{"error":"forbidden","status":403}"""))
        assertEquals(emptyList<String>(), codes())
        findNothing()
        assertEquals("no_source", codes().single())
        assertEquals(404, reports().single().getInt("status"))
    }

    /** Nothing broke (#4920): there is no file yet. */
    @Test fun anEpisodeThatHasNotAiredIsNotReported() {
        repeat(3) {
            screen.answer(JSONObject("""{"error":"no_source","status":404,"notAired":{"message":"Este episódio ainda não estreou"}}"""))
            shadowOf(Looper.getMainLooper()).idle()
        }
        assertEquals(emptyList<String>(), codes())
    }

    @Test fun theDayOfAWithheldEpisodeThatNobodyAnswersIsReported() {
        viewing = JSONObject(viewing).put("episode",
            JSONObject("""{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}""")).toString()
        screen.answer(JSONObject("""{"url":"https://fixture.test/1","next":1,"sources":[1],"stillToAir":"tt9050714"}"""))
        become(Player.STATE_READY)
        become(Player.STATE_ENDED)
        screen.worker.runAll()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(6))
        val report = reports().single()
        assertEquals(503, report.getInt("status"))
        val steps = report.getJSONArray("steps")
        assertTrue((0 until steps.length()).any { steps.getJSONObject(it).getString("step") == "next_day" })
    }

    @Test fun aDownloadThatDoesNotPlayIsReported() {
        val store = FinderStore(RuntimeEnvironment.getApplication()) { Screen.key }.also { it.pair("fixture") }
        store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        store.beginDownload("fixture", Download("bruno", "Bruno", "tt9050713", "Inverno", 720, "tt9050701", 2, 1)).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        viewing = """{"film":"tt9050713","offline":true,"person":"bruno"}"""
        screen
        fail()
        val body = screen.sent.single()
        assertEquals("""["bruno"]""", body.getJSONArray("watchers").toString())
        val report = body.getJSONObject("report")
        assertEquals("tt9050701", report.getString("film"))
        assertEquals("tt9050713", report.getString("episodeId"))
        assertFalse(report.has("file"))
    }

    /** #4051: a first transient stall that recovers in place emits no report of its own; a repeated stall still does. */
    @Test fun aTransientStallThatRecoversInPlaceIsNotReported() {
        play()
        openedPlayback!!.sounded = true
        goOn(4)
        become(Player.STATE_BUFFERING)
        goOn(16)
        assertEquals(emptyList<String>(), codes())
        become(Player.STATE_READY)
        goOn(10)
        assertEquals(emptyList<String>(), codes())
        become(Player.STATE_BUFFERING)
        goOn(16)
        // The file is left: the stop it recovered from is a pause (#4057), without the one that is a stall.
        assertEquals(listOf("media_stalled", "media_paused"), codes())
        val stutter = reports().last().getJSONObject("stutter")
        assertEquals(1, stutter.getInt("times"))
        assertTrue(stutter.toString(), stutter.getInt("total") in 15_000..17_000)
    }

    /** #4057: the retry in place tells no stall, so the whole stop, retry included, is one pause. */
    @Test fun aStallThatRecoversInPlaceIsAPause() {
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        become(Player.STATE_BUFFERING)
        goOn(18)
        become(Player.STATE_READY)
        goOn(4)
        assertEquals(emptyList<String>(), codes())
        screen.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(screen)
        assertEquals("media_paused", codes().single { it != "missed_quality" })
        val stutter = reports().single { it.getString("code") == "media_paused" }.getJSONObject("stutter")
        assertEquals(1, stutter.getInt("times"))
        assertTrue(stutter.toString(), stutter.getInt("total") in 17_000..19_000)
    }

    @Test fun aStallIsReportedOnceAndThePlayGoesOn() {
        play()
        openedPlayback!!.sounded = true
        goOn(4)
        become(Player.STATE_BUFFERING)
        goOn(40)
        assertEquals("media_stalled", codes().single())
        assertEquals(1, screen.linksRead.size)
        assertEquals("no_jump", stall().getString("origin"))
    }

    /** What the report says of the first stall among its steps. */
    private fun stall() = reports().single().getJSONArray("steps").let { steps -> List(steps.length()) { steps.getJSONObject(it) } }
        .first { it.getString("step") == "media" }

    /** #3720: with no title, link or name, only that she had jumped. */
    @Test fun aStallAfterAJumpSaysSo() {
        play()
        openedPlayback!!.sounded = true
        goOn(4)
        fun at(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
        Played.listener.onPositionDiscontinuity(at(2_000), at(30_000), Player.DISCONTINUITY_REASON_SEEK)
        become(Player.STATE_BUFFERING)
        goOn(40)
        assertEquals("after_jump", stall().getString("origin"))
    }

    /** #4057: the film goes on by itself, so nothing else would say it stopped. */
    private fun aPauseThatPassesIsReportedAsSheLeaves() {
        Played.held = 1_000
        play()
        val began = SystemClock.elapsedRealtime()
        openedPlayback!!.sounded = true
        goOn(12)
        Played.held = 0
        val stopped = SystemClock.elapsedRealtime()
        become(Player.STATE_BUFFERING)
        goOn(4)
        // Between two looks.
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(120))
        val wentOn = SystemClock.elapsedRealtime()
        become(Player.STATE_READY)
        goOn(4)
        assertEquals(emptyList<String>(), codes())
        screen.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(screen)
        assertEquals("media_paused", codes().single { it != "missed_quality" })
        val report = reports().single { it.getString("code") == "media_paused" }
        assertEquals(file, report.getJSONObject("file").getString("id"))
        val stutter = report.getJSONObject("stutter")
        assertEquals(1, stutter.getInt("times"))
        // The looks come twice a second, and none is needed to know it.
        assertEquals(wentOn - stopped, stutter.getLong("total"))
        assertEquals(stopped - began, stutter.getLong("first"))
        assertEquals("start", stutter.getString("after"))
        assertEquals(listOf(1_000, 0), listOf("heldStart", "heldStop").map(stutter::getInt))
        assertTrue(stutter.toString(), stutter.getInt("pace") in 85..95)
        assertFalse(report.getJSONObject("device").has("test"))
    }

    /** What the first stop followed, by what the player says as [cause] happens. */
    private fun after(cause: () -> Unit): JSONObject {
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        Played.held = 9_000
        goOn(1)
        cause()
        goOn(4)
        become(Player.STATE_READY)
        goOn(1)
        become(Player.STATE_BUFFERING)
        goOn(4)
        become(Player.STATE_READY)
        goOn(1)
        screen.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(screen)
        return reports().single { it.getString("code") == "media_paused" }.getJSONObject("stutter")
    }

    @Test fun aPauseSaysASubtitleSetTheFilmAgain() {
        val stutter = after {
            Played.held = 0
            Played.listener.onMediaItemTransition(null, Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED)
            become(Player.STATE_BUFFERING)
        }
        assertEquals(listOf("subtitle", 9_000, 2), listOf("after", "heldStop", "times").map(stutter::get))
    }

    @Test fun aPauseSaysSheHadJumped() {
        val stutter = after {
            fun at(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
            val from = Played.position
            Played.position += 30_000
            Played.listener.onPositionDiscontinuity(at(from), at(Played.position), Player.DISCONTINUITY_REASON_SEEK)
            become(Player.STATE_BUFFERING)
        }
        assertEquals(listOf("jump", 9_000, 1), listOf("after", "heldStop", "times").map(stutter::get))
    }

    /** #5290: the kept devices' queue marks the device, and its reports still leave. */
    @Test fun aReportFromADeviceUnderTestSaysSo() {
        android.provider.Settings.Global.putInt(RuntimeEnvironment.getApplication().contentResolver, "finder_device_test", 1)
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        fail()
        findNothing()
        assertTrue(reports().single().getJSONObject("device").getBoolean("test"))
    }

    @Test fun aPauseThatPassesIsReportedOnThePhone() = aPauseThatPassesIsReportedAsSheLeaves()

    @Test fun aPauseThatPassesIsReportedOnTheTv() {
        television()
        aPauseThatPassesIsReportedAsSheLeaves()
    }

    /** The only file is in 1080p, and in Portuguese. */
    @Test fun aPlayBelowTheQualityAskedForSaysWhatWasListed() {
        viewing = viewing.replace(""""preferredAudioLanguage"""", """"maxResolution":2160,"preferredAudioLanguage"""")
        play()
        openedPlayback!!.sounded = true
        goOn(40)
        assertEquals("missed_quality", codes().single())
        val missed = reports().single().getJSONObject("missed")
        assertEquals(listOf(2160, 1080, 1080), listOf("resolution", "listed", "inLanguage").map(missed::getInt))
    }

    @Test fun aPlayInAnotherLanguageSaysWhich() {
        viewing = viewing.replace(""""preferredAudioLanguage"""", """"maxResolution":1080,"preferredAudioLanguage"""")
        play(audio = "en")
        openedPlayback!!.sounded = true
        turnTo("en")
        goOn(40)
        assertEquals("missed_audio", codes().single())
        val missed = reports().single().getJSONObject("missed")
        assertEquals("en", missed.getString("heard"))
        assertEquals(0, missed.getInt("inLanguage"))
    }

    /** The profile asks for the original, and the server's answer says [known]. */
    private fun playsOriginal(known: JSONObject) {
        viewing = viewing.replace(""""preferredAudioLanguage":"pt"""", """"preferredAudioLanguage":"original"""")
        source("en", more = known)
        turnTo("en")
        become(Player.STATE_READY)
        turnTo("en")
        goOn(1)
    }
    private fun unknownOriginal(report: JSONObject = reports().single { it.getString("code") == "original_unknown" }) =
        report.getJSONArray("steps").let { steps -> (0 until steps.length()).map(steps::getJSONObject) }
            .single { it.optString("reason") == "original_unknown" }

    /** Nobody knows the title's original language (#6141): once for the title, as the site says it. */
    @Test fun anUnknownOriginalIsReportedWithTheCountry() {
        playsOriginal(JSONObject("""{"guessedOriginal":["en"]}"""))
        assertEquals(listOf("track", "country"), listOf("step", "origin").map(unknownOriginal()::getString))
        assertEquals(listOf("en"), openedPlayback!!.guessedOriginal)
        // A guess is no original.
        assertEquals(emptyList<String>(), openedPlayback!!.originalAudio)
        // The tracks changed twice, and the next report tells it once.
        fail()
        goOn(1)
        assertEquals(2, reports().size)
        unknownOriginal(reports().last())
    }

    @Test fun anUnknownOriginalIsReportedWithNothing() {
        playsOriginal(JSONObject("""{"guessedOriginal":[]}"""))
        assertEquals("nothing", unknownOriginal().getString("origin"))
    }

    @Test fun aKnownOriginalOrAnOlderServerReportsNothing() {
        playsOriginal(JSONObject("""{"originalAudio":["en"]}"""))
        assertEquals(emptyList<String>(), codes())
    }

    /** The source stops before its first frame and is tried again: the game goes on beside the choices (#3238). */
    private fun aStallWhileLoadingKeepsTheGame() {
        source()
        become(Player.STATE_BUFFERING)
        goOn(50)
        assertEquals("media_stalled", codes().single())
        val loading = screen.findViewById<android.view.ViewGroup>(android.R.id.content).allViews
            .filterIsInstance<PlayerLoading>().single()
        assertTrue(loading.action.isShown && loading.alternative.isShown)
        assertTrue(loading.allViews.filterIsInstance<CutGame>().single().isShown)
    }

    @Test fun aStallWhileLoadingKeepsTheGameOnThePhone() = aStallWhileLoadingKeepsTheGame()

    @Test fun aStallWhileLoadingKeepsTheGameOnTheTv() {
        television()
        aStallWhileLoadingKeepsTheGame()
    }

    @Test fun aTitleWithNoSoundIsReported() {
        play()
        goOn(4)
        assertEquals("media_silent", codes().single())
    }

    /** As on the site, which leaves a file with no sound for the next one (`web-player.ts`). */
    private fun aSilentFileGivesWay() {
        twoSources()
        turnTo("pt")
        become(Player.STATE_READY)
        goOn(4)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("""["$file"]""", screen.bodies.last().getJSONArray("failedFiles").toString())
        assertEquals("media_silent", codes().single())
    }

    @Test fun aFileWithNoSoundGivesWayOnThePhone() = aSilentFileGivesWay()

    @Test fun aFileWithNoSoundGivesWayOnTheTv() {
        television()
        aSilentFileGivesWay()
    }

    /** The tracks a report of silence names, in order. */
    private fun silentTracks() = reports().single().getJSONArray("steps").let { steps -> List(steps.length()) { steps.getJSONObject(it) } }
        .filter { it.getString("step") == "track" && it.getString("reason") != "subtitle" }
        .map { it.getString("reason") to it.getString("language") }

    @Test fun aReportOfSilenceSaysWhatTheFileHas() {
        play()
        turnTo("pt")
        goOn(4)
        assertEquals("media_silent", codes().single())
        assertEquals(listOf("audio" to "pt", "in_file" to "pt"), silentTracks())
    }

    @Test fun aReportOfSilenceSaysOnceThatNoAudioIsOn() {
        play()
        repeat(2) { turnTo("pt", on = false) }
        goOn(4)
        assertEquals(listOf("audio" to "off", "in_file" to "pt"), silentTracks())
    }

    @Test fun theOnlyFilePlaysOnWithNoSound() {
        play()
        val asked = screen.bodies.size
        goOn(4)
        assertEquals(asked, screen.bodies.size)
        assertEquals("media_silent", codes().single())
    }

    @Test fun anotherLanguageThanTheFilesIsReported() {
        play()
        openedPlayback!!.sounded = true
        turnTo("en")
        goOn(4)
        assertEquals("wrong_audio", codes().single())
        assertEquals("pt", reports().single().getString("audio"))
    }

    private val another = "cd".repeat(32)

    /** Two files said to be in Portuguese: the first one's tracks are about to be read. */
    private fun twoSources(duration: String? = null, sources: String = "[1,2]") {
        fun detail(next: Int, file: String) = JSONObject().put("next", next).put("fileId", file)
            .put("audio", JSONArray().put("pt-BR"))
        screen.answer(JSONObject().put("url", "https://fixture.test/1").put("next", 1).put("fileId", file).put("remaining", 1)
            .put("sources", JSONArray(sources)).put("audio", JSONArray().put("pt-BR"))
            .put("sourceDetails", JSONArray().put(detail(1, file)).put(detail(2, another)))
            .put("details", JSONObject().put("duration", duration)))
    }

    @Test fun aFileWithoutTheLanguageItsListingSaidGivesWayBeforeThePicture() {
        twoSources()
        turnTo("ar")
        shadowOf(Looper.getMainLooper()).idle()
        val asked = screen.bodies.last()
        assertEquals("""["$file"]""", asked.getJSONArray("failedFiles").toString())
        assertEquals("pt", asked.getString("requestedAudio"))
        // It went on by itself: nothing failed for whoever watches.
        assertEquals(emptyList<String>(), codes())
    }

    /** One broke, and the next was not the film: the report is of that one, by its own reason (#4998). */
    @Test fun aPlayThatEndsOnAFileOfAnotherLengthDoesNotBlameTheOneBefore() {
        twoSources("2h35")
        fail()
        fun detail(next: Int, file: String) = JSONObject().put("next", next).put("fileId", file).put("resolution", 2160).put("audio", JSONArray().put("pt-BR"))
        screen.answer(JSONObject().put("url", "https://fixture.test/2").put("next", 2).put("fileId", another).put("remaining", 1)
            .put("sources", JSONArray("[1,2,3]")).put("audio", JSONArray().put("pt-BR"))
            .put("sourceDetails", JSONArray().put(detail(1, file)).put(detail(2, another)).put(detail(3, "ef".repeat(32))))
            .put("details", JSONObject().put("duration", "2h35")))
        turnTo("pt")
        shadowOf(Looper.getMainLooper()).idle()
        findNothing()
        val report = reports().single()
        val steps = report.getJSONArray("steps")
        val mismatch = List(steps.length(), steps::getJSONObject).single { it.optString("reason") == "wrong_length" && it.getString("step") == "recovery" }
        assertEquals(2160, mismatch.getInt("resolution"))
        assertEquals(3_600_000L, mismatch.getLong("videoMs"))
        assertEquals(9_300_000L, mismatch.getLong("catalogMs"))
        assertFalse(mismatch.has("previousMs"))
        assertEquals("media_wrong_length", report.getString("code"))
        assertEquals(another, report.getJSONObject("file").getString("id"))
    }

    /** The player says an hour of video. */
    @Test fun aVideoMuchShorterThanTheFilmGivesWayBeforeThePicture() {
        twoSources("2h35")
        turnTo("pt")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("""["$file"]""", screen.bodies.last().getJSONArray("failedFiles").toString())
        assertEquals(emptyList<String>(), codes())
    }

    @Test fun aVideoTwiceAsLongAsTheFilmIsAnotherOneToo() {
        twoSources("25min")
        turnTo("pt")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("""["$file"]""", screen.bodies.last().getJSONArray("failedFiles").toString())
    }

    @Test fun aSomewhatShorterVideoIsStillTheFilm() {
        twoSources("1h30")
        val asked = screen.bodies.size
        turnTo("pt")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, screen.bodies.size)
    }

    @Test fun theOnlyFilePlaysHoweverShort() {
        twoSources("2h35", sources = "[1]")
        val asked = screen.bodies.size
        turnTo("pt")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, screen.bodies.size)
    }

    @Test fun aLengthNobodyKnowsSaysNothing() {
        assertTrue(notAsLongAs("2h35", 5_000))
        assertTrue(notAsLongAs("45min", 60_000))
        for (duration in listOf(null, "", "2 horas")) assertFalse(notAsLongAs(duration, 5_000))
        assertFalse(notAsLongAs("2h35", androidx.media3.common.C.TIME_UNSET))
        // Another cut of the film is the film.
        for (minutes in listOf(100, 155, 300)) assertFalse(notAsLongAs("2h35", minutes * 60_000L))
    }

    /** What a device plays from `frontend/e2e/device-cases.ts`: a clip of 60 s for a film it says lasts a minute (#4669). */
    @Test fun aClipOfTheDeviceFixtureIsAsLongAsItsFilm() {
        assertFalse(notAsLongAs(durationLabel(1), 60_000))
        assertTrue(notAsLongAs(durationLabel(101), 60_000))
    }

    @Test fun aFileThatDoesNotSayItsLanguageIsNotPassedOver() {
        twoSources()
        val asked = screen.bodies.size
        turnTo("und")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, screen.bodies.size)
    }

    @Test fun theOnlyFilePlaysInTheLanguageItHasAndTheReportNamesItsTracks() {
        source()
        val asked = screen.bodies.size
        turnTo("ar")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, screen.bodies.size)
        become(Player.STATE_READY)
        openedPlayback!!.sounded = true
        goOn(4)
        assertEquals("wrong_audio", codes().single())
        val steps = reports().single().getJSONArray("steps")
        assertTrue((0 until steps.length()).map { steps.getJSONObject(it) }.any {
            it.optString("reason") == "in_file" && it.optString("language") == "ar" })
    }

    @Test fun aFileThatNeverHadTheLanguageIsNoFailure() {
        play(audio = "en")
        openedPlayback!!.sounded = true
        turnTo("en")
        goOn(4)
        assertEquals(emptyList<String>(), codes())
    }

    /** The server guesses English for a release that names no language (Falha #122). */
    private fun aGuessedLanguage() {
        viewing = viewing.replace(""""preferredAudioLanguage":"pt"""", """"preferredAudioLanguage":"en"""")
        play(audio = "en", ambiguous = true)
        openedPlayback!!.sounded = true
        turnTo("ar")
        goOn(4)
        assertEquals(emptyList<String>(), codes())
    }

    @Test fun aLanguageTheServerOnlyGuessedIsNoPromiseOnThePhone() = aGuessedLanguage()

    @Test fun aLanguageTheServerOnlyGuessedIsNoPromiseOnTheTv() {
        television()
        aGuessedLanguage()
    }

    @Test fun aLanguageADualAudioReleaseNamesIsStillPromised() {
        play(ambiguous = true)
        openedPlayback!!.sounded = true
        turnTo("ar")
        goOn(4)
        assertEquals("wrong_audio", codes().single())
    }

    @Test fun aSubtitleThatDoesNotComeOnIsReported() {
        play()
        openedPlayback!!.sounded = true
        turnTo("pt", text = "pt")
        goOn(4)
        assertEquals("wrong_subtitle", codes().single())
        assertEquals("pt", reports().single().getString("subtitle"))
    }

    @Test fun aSeekThatLandsElsewhereIsReported() {
        play()
        openedPlayback!!.sounded = true
        goOn(4)
        fun place(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, C.INDEX_UNSET, C.INDEX_UNSET)
        fun seek(to: Long, landed: Long) {
            Played.listener.onPositionDiscontinuity(place(Played.position), place(to), Player.DISCONTINUITY_REASON_SEEK)
            Played.position = landed
            become(Player.STATE_READY)
        }
        seek(600_000, 598_000)
        assertEquals(emptyList<String>(), codes())
        seek(900_000, 0)
        assertEquals("seek_elsewhere", codes().single())
    }

    @Test fun withTheSwitchOffNothingLeavesAndNoLinkIsRead() {
        screen.automatic = false
        play()
        goOn(4)
        fail()
        assertEquals(listOf("bruno", "iara"), screen.asked.first())
        assertEquals(emptyList<String>(), codes())
        assertEquals(emptyList<String>(), screen.linksRead)
    }

    private fun sheet() = org.robolectric.shadows.ShadowDialog.getLatestDialog()
    private fun shown() = sheet().window!!.decorView.allViews.filterIsInstance<TextView>().filter { it.isShown }
    private fun press(label: String) {
        shown().single { it.text.toString() == label }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Opções › Relatar problema. */
    private fun report() {
        val root = screen.window.decorView
        root.allViews.filterIsInstance<Button>().single { it.contentDescription == "Opções" }.performClick()
        root.allViews.single { it.tag == "menu:Relatar problema" }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun onTheTvOneOkSendsWhatIsPlayingWithNoTyping() {
        television()
        screen.automatic = false
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        report()
        assertEquals("Enviar", (sheet().currentFocus as Button).text)
        assertTrue(shown().any { it.text == "00:00:12" })
        press("Enviar")
        val body = screen.sent.single()
        assertEquals("""["bruno","iara"]""", body.getJSONArray("watchers").toString())
        assertFalse(body.has("text") || body.has("image"))
        val said = body.getJSONObject("report")
        assertEquals("reported", said.getString("code"))
        assertEquals("tv", said.getString("client"))
        assertEquals("tt9000101", said.getString("film"))
        assertEquals(file, said.getJSONObject("file").getString("id"))
        assertTrue(shown().any { it.text == "Problema enviado. Obrigado!" })
        assertEquals("Fechar", (sheet().currentFocus as Button).text)
        press("Fechar")
        assertFalse(sheet().isShowing)
    }

    @Test fun herTextStaysWhenThePhoneTurnsAndWhenItDoesNotArrive() {
        play()
        report()
        shown().filterIsInstance<EditText>().single().setText(" A legenda está adiantada. ")
        screen.onConfigurationChanged(Configuration(screen.resources.configuration).apply { orientation = Configuration.ORIENTATION_PORTRAIT })
        screen.answers = mutableListOf(503, 429, 204)
        press("Enviar")
        assertTrue(shown().any { it.text == "Não deu para enviar. Confira a conexão e tente de novo." })
        press("Enviar")
        assertTrue(shown().any { it.text.startsWith("Você já mandou vários") })
        press("Enviar")
        assertEquals(List(3) { "A legenda está adiantada." }, screen.sent.map { it.getString("text") })
        assertTrue(shown().any { it.text == "Problema enviado. Obrigado!" })
    }

    @Test fun aChildsReportTakesNoTextAndNoImage() {
        screen.words = false
        play()
        report()
        assertTrue(shown().none { it is EditText })
        assertFalse(shown().any { it.text == "Juntar a tela" })
        assertTrue(shown().any { it.text.startsWith("Vai sem nome.") })
        press("Enviar")
        assertFalse(screen.sent.single().has("text"))
    }

    @Test fun aFailureOnTheScreenKeepsItsOwnCode() {
        screen.automatic = false
        play(sources = "[1,2]")
        goOn(4)
        fail()
        findNothing()
        // The way to the options from there: it lists the files, and the message stays under it.
        screen.window.decorView.allViews.filterIsInstance<Button>().single { it.isShown && it.text == "Trocar fonte" }.performClick()
        report()
        press("Enviar")
        val said = reports().single()
        assertEquals("media_decoder_init_failed", said.getString("code"))
        assertEquals(file, said.getJSONObject("file").getString("id"))
    }

    /** An older server knows no device token here. */
    @Test fun anAnswerThatRefusesTheDeviceDoesNotUnpairIt() {
        for (status in listOf(401, 410)) {
            screen.status = status
            screen.requests.failures.leave("fixture", listOf("bruno"))
            assertEquals(FailureReports.Answer.REFUSED,
                screen.requests.failures.post("fixture", listOf("bruno"), JSONObject().put("code", "no_source")))
        }
        assertEquals("fixture", screen.store.deviceToken())
    }

    @Test fun theModelSaysTheMakerOnce() {
        assertEquals("Google Pixel 8", deviceModel("Google", "Pixel 8"))
        assertEquals("motorola edge 40", deviceModel("motorola", "motorola edge 40"))
    }

    /** The files that this play says it left before their picture (#5013). */
    private fun left() = screen.trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
        .filter { it.getString("step") == "left_file" }

    private fun refuse(status: Int) {
        val spec = androidx.media3.datasource.DataSpec(android.net.Uri.parse("https://private.test"))
        Played.listener.onPlayerError(PlaybackException("https://private.test", androidx.media3.datasource.HttpDataSource
            .InvalidResponseCodeException(status, "private", null, emptyMap(), spec, ByteArray(0)),
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun aRefusedFileSaysItsStatusAndHowLongItHad() {
        source()
        goOn(3)
        refuse(403)
        findNothing()
        val report = reports().single()
        val steps = report.getJSONArray("steps").let { steps -> List(steps.length(), steps::getJSONObject) }
        val told = steps.single { it.getString("step") == "left_file" }
        assertEquals("refused", told.getString("reason"))
        assertEquals(403, told.getInt("status"))
        assertEquals("debrid", told.getString("route"))
        assertEquals("media_io_bad_http_status", told.getString("origin"))
        assertTrue(told.toString(), told.getLong("duration") in 3_000L..3_500L)
        assertFalse(screen.sent.toString().contains("private"))
    }

    @Test fun aFileTheDeviceDoesNotReadSaysSoAndOneThatPlayedSaysNothing() {
        source()
        fail()
        assertEquals(listOf("unplayable"), left().map { it.getString("reason") })
        assertEquals("media_decoder_init_failed", left().single().getString("origin"))
    }

    @Test fun aFileThatShowedItsPictureIsNotLeftBeforeIt() {
        play()
        openedPlayback!!.sounded = true
        goOn(12)
        fail()
        findNothing()
        assertEquals(emptyList<JSONObject>(), left())
    }

    @Test fun aLinkThatNeverAnswersSaysSoOnceWithTheWholeWait() {
        source()
        become(Player.STATE_BUFFERING)
        goOn(90)
        val told = left().single()
        assertEquals("no_answer", told.getString("reason"))
        // The try in place is of the same file.
        assertTrue(told.toString(), told.getLong("duration") > 20_000)
    }

    @Test fun aFileInAnotherLanguageThanSaidSaysSo() {
        twoSources()
        goOn(2)
        turnTo("ar")
        shadowOf(Looper.getMainLooper()).idle()
        val told = left().single()
        assertEquals("wrong_file", told.getString("reason"))
        assertEquals("wrong_language", told.getString("origin"))
        assertTrue(told.toString(), told.getLong("duration") in 2_000L..2_500L)
    }

    private fun aSlowStartIsReported(client: String) {
        source()
        goOn(9)
        become(Player.STATE_READY)
        openedPlayback!!.sounded = true
        assertEquals(listOf("slow_start"), codes())
        val report = reports().single()
        assertEquals("playback", report.getString("operation"))
        assertEquals(client, report.getString("client"))
        assertTrue(report.toString(), report.getLong("took") >= 9_000L)
        assertEquals(file, report.getJSONObject("file").getString("id"))
        assertTrue(report.getJSONArray("steps").length() > 0)
        // Leaving later does not emit slow_start a second time.
        screen.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(screen)
        assertEquals(1, codes().count { it == "slow_start" })
    }

    @Test fun aSlowPlaybackStartOnThePhoneIsReported() = aSlowStartIsReported("phone")

    @Test fun aSlowPlaybackStartOnTheTvIsReported() {
        television()
        aSlowStartIsReported("tv")
    }

    @Test fun anAbandonedSlowStartIsReported() {
        source()
        goOn(9)
        screen.finish()
        shadowOf(Looper.getMainLooper()).idle()
        screens.close(screen)
        assertEquals(listOf("slow_start"), codes())
        val report = reports().single()
        assertEquals("playback", report.getString("operation"))
        assertTrue(report.toString(), report.getLong("took") >= 9_000L)
        assertEquals(file, report.getJSONObject("file").getString("id"))
        assertTrue(report.getJSONArray("steps").length() > 0)
        // The report is made as she leaves, and the file on its way is already in it.
        val steps = report.getJSONArray("steps")
        val told = List(steps.length(), steps::getJSONObject).single { it.getString("step") == "left_file" }
        assertEquals("closed", told.getString("reason"))
        assertTrue(told.toString(), told.getLong("duration") >= 9_000L)
    }

    @Test fun aFastStartEmitsNoSlowStart() {
        source()
        goOn(7)
        become(Player.STATE_READY)
        openedPlayback!!.sounded = true
        assertEquals(emptyList<String>(), codes())
    }
}
