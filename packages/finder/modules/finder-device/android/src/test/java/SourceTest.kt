package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowPausedLooper
import org.robolectric.shadows.ShadowToast
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [EpisodeDownloadTest.AtomicRename::class])
class SourceTest {
    @Test fun aPrivateVideoProvesOnlyTheFinderPathForThisDevice() {
        val path = "/api/video/" + "a".repeat(43)
        val source = JSONObject().put("url", ORIGIN + path)
        assertEquals(mapOf("X-Finder-Video" to "lhnuokX648DN9BcbnS16A0hRs73DpgnRO7EPVA+gRYk="),
            linkHeaders(source, "paired"))
        assertEquals(mapOf("X-Finder-Video" to "XyZddAenA7b/pYQhRPibJ5UfD421XJZM8/PkgPDwezY="),
            linkHeaders(source.put("url", ORIGIN + path + ".m3u8"), "paired"))
        assertNull(linkHeaders(source.put("url", "https://other.example$path"), "paired"))
        assertNull(linkHeaders(source.put("url", "$ORIGIN/api/tv/resolver"), "paired"))
    }

    @get:Rule val screens = Screens()
    @After fun itsOwnClock() { PlayerEvents.at = null }
    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun savedPreferencesDownloadOnlyTheSuccessorForThePrimaryViewer() {
        finishEpisode()
        phone.downloads.configure(JSONObject("""{"quality":720,"cellular":true}"""))
        phone.receive(phone.state().put("type", "next"))
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        start()
        val media = player
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"},{"person":"iara"}]}"""))
        download().performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Baixar, Aguardando conexão", download().contentDescription)
        closePanel()
        val library = org.json.JSONArray(phone.downloads.list("""{"person":"bruno"}"""))
        assertEquals(1, library.length())
        assertEquals(Download("bruno", "Bruno", "tt9050714", "Vila Serena · T2E2 · O Farol",
            720, "tt9050701", 2, 2), Download(library.getJSONObject(0)))
        assertSame(media, player)
        assertTrue(player.playWhenReady)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun downloadingFromPlaybackWaitsForWifiWithoutRestartingTheFilm() {
        intent.putExtra("viewing", """{"film":"tt9000101","title":"Farol","household":"home",
            "attendees":["bruno"],"downloadName":"Bruno"}""")
        start()
        val media = player
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"},{"person":"iara"}]}"""))
        download().performClick()
        screen.allViews.single { it.isShown && it.contentDescription == "Qualidade, Padrão" }.performClick()
        shownButton("720p").performClick()
        closePanel()
        assertNull(phone.downloads.preferences())
        assertEquals("[]", phone.downloads.list("""{"person":"bruno"}"""))
        download().performClick()
        screen.allViews.single { it.isShown && it.contentDescription == "Qualidade, Padrão" }.performClick()
        shownButton("1080p").performClick()
        screen.allViews.single { it.isShown && it.contentDescription == "Salvar e baixar" }.performClick()
        assertEquals(13000L, player.currentPosition)
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Baixar, Aguardando Wi-Fi", download().contentDescription)
        val film = org.json.JSONArray(phone.downloads.list("""{"person":"bruno"}""")).getJSONObject(0)
        assertEquals("tt9000101", film.getString("id"))
        assertEquals("wifi", film.getString("progress"))
        assertEquals(1080, film.getInt("quality"))
        assertSame(media, player)
        assertTrue(player.playWhenReady)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun retryPublishesTheFilmWithoutLeavingPlayback() {
        start()
        val media = player
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        phone.downloads.configure(JSONObject("""{"quality":720}"""))
        var failed = true
        phone.network = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val body = if (request.url.encodedPath == "/api/tv/resolver")
                """{"url":"https://fixture.test/clip"}""" else "clip"
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(if (failed) 503 else 200).message("fixture").body(body.toResponseBody()).build()
        }.build()
        // The top bar holds Voltar and Detalhes only: the download is in Opções (#2973).
        assertEquals(listOf("Voltar", "Detalhes"), topBar())
        fun tap() {
            download().performClick()
            phone.worker.runAll()
            shadowOf(Looper.getMainLooper()).idle()
        }
        tap()
        assertEquals("Download interrompido. Tente de novo em Opções.", ShadowToast.getTextOfLatestToast())
        assertEquals("Baixar, Interrompido · Tentar novamente", download().contentDescription)
        failed = false
        tap()
        assertEquals("Baixar, Baixado", download().contentDescription)
        assertFalse(download().isClickable)
        assertEquals("clip", phone.store.localFile("bruno", "tt9000101")!!.readText())
        assertSame(media, player)
        assertTrue(player.playWhenReady)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aDownloadThisPhoneCannotPlayAsksForAnotherQuality() {
        phone.playable = false
        start()
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        phone.downloads.configure(JSONObject("""{"quality":720}"""))
        phone.network = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val body = if (request.url.encodedPath == "/api/tv/resolver")
                """{"url":"https://fixture.test/clip"}""" else "clip"
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("fixture").body(body.toResponseBody()).build()
        }.build()
        download().performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("Vídeo incompatível. Escolha outra qualidade para baixar em Opções.", ShadowToast.getTextOfLatestToast())
        assertEquals("Baixar, Vídeo incompatível · Tente outra qualidade", download().contentDescription)
        download().performClick()
        assertNotNull(screen.allViews.single { it.isShown && it.contentDescription == "Qualidade, 720p" })
    }

    /** Two languages in each stream, with the first track playing. */
    @org.robolectric.annotation.Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
    class BilingualTitle {
        @org.robolectric.annotation.Implementation fun addListener(value: Player.Listener) { PlayerEvents.listener = value }
        @org.robolectric.annotation.Implementation fun getCurrentTracks(): Tracks {
            fun group(mime: String): Tracks.Group {
                val formats = listOf("en", "pt").map { Format.Builder().setSampleMimeType(mime).setLanguage(it).build() }
                return Tracks.Group(TrackGroup(*formats.toTypedArray()), false,
                    intArrayOf(C.FORMAT_HANDLED, C.FORMAT_HANDLED), booleanArrayOf(true, false))
            }
            return Tracks(listOf(group("audio/mp4a-latm"), group("text/vtt")))
        }
    }

    /** The phone's bar is the web's and the TV's (#2720): the shared actions in their order, and no screen lock. */
    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun thePhoneBarHasTheSharedActionsAndNoLock() {
        start()
        val controls = screen.allViews.filterIsInstance<PlayerControls>().single()
        val actions = (0 until controls.actions.childCount).mapNotNull { (controls.actions.getChildAt(it) as? Button)?.contentDescription?.toString() }
        // Mute is at the left, where the TV has its panel (#3649), and the quality says itself (#3653).
        assertEquals(PlayerOptions.bar, actions.map { it.substringBefore(": ") })
        assertTrue(screen.allViews.none { it.contentDescription == "Bloquear tela" || it.contentDescription == "Desbloquear tela" })
    }

    @Config(shadows = [SilentTitle::class, BilingualTitle::class])
    @Test fun thePhoneShowsTheCurrentTracksBeforeOfferingAlternatives() {
        start()
        fun entry(prefix: String) = screen.allViews.single {
            it.isShown && it.contentDescription?.toString()?.startsWith(prefix) == true
        }
        bar("Voz").performClick()
        fun voice(label: String) = screen.allViews.single {
            it.isShown && it.contentDescription?.toString()?.startsWith(label) == true
        }
        assertEquals("Inglês, escolhido", voice("Inglês").contentDescription)
        assertFalse(screen.allViews.any { it.isShown && it.contentDescription?.toString()?.startsWith("Legenda,") == true })
        voice("Português").performClick()
        assertEquals(listOf(1), player.trackSelectionParameters.overrides.values.single().trackIndices)
        closePanel()
        bar("Legenda").performClick()
        entry("Legenda fora de tempo?, abre outra página").performClick()
        shownButton("+").performClick()
        assertEquals(100L, openedPlayback!!.subtitleDelayMs)
        entry("Voltar a Legenda").performClick()
        // As on the TV, the subtitles come first, then the pages of their time and look (#3655).
        val lines = screen.allViews.filterIsInstance<android.widget.TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        val places = listOf("Desligada", "Legenda fora de tempo?", "Aparência").map { name -> lines.indexOfFirst { it.startsWith(name) } }
        assertTrue("$lines", places.first() >= 0)
        assertEquals(places.sorted(), places)
        entry("Aparência, Padrão, abre outra página").performClick()
        entry("Voltar a Legenda").performClick()
        entry("Português, embutida").performClick()
        assertEquals(2, player.trackSelectionParameters.overrides.size)
        shownButton("Desligada").performClick()
        assertTrue(C.TRACK_TYPE_TEXT in player.trackSelectionParameters.disabledTrackTypes)
        assertEquals(listOf(1), player.trackSelectionParameters.overrides.values.single().trackIndices)
    }

    class Phone : ViewingActivity() {
        // No subtitle lookup leaves the test: the lookup is SubtitlesTest's.
        internal val readsByUrl = mutableMapOf<String, RaceCancel>()
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            if (reads != null) readsByUrl[url] = reads
            return FoundSubtitles(emptyList())
        }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy {
            val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also {
                it.pair("fixture")
                if (intent.getBooleanExtra("savedUhd", false)) it.qualities.keep("home", "bruno", "tt9050701", 2160)
                if (intent.getBooleanExtra("remembered", false)) it.saveLastFile("bruno", "tt9050713", "1".repeat(64), intent.getBooleanExtra("picked", false))
            }
        }
        var network: okhttp3.OkHttpClient? = null
        var playable = true
        override val downloads by lazy { PhoneDownloads(this, store, { playable }, {}, { network }, { it.run() }) }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        lateinit var params: android.app.PictureInPictureParams
        override fun enterPictureInPictureMode(value: android.app.PictureInPictureParams): Boolean {
            params = value
            return true
        }
        override fun setPictureInPictureParams(value: android.app.PictureInPictureParams) { params = value }
        var historyOffline = true
        var positionDown = false
        var saveEpisode: ((JSONObject) -> String)? = null
        var savedPosition = 0
        val posts = mutableListOf<Pair<String, JSONObject>>()
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val req = chain.request()
                val input = okio.Buffer().also { req.body!!.writeTo(it) }
                val body = JSONObject(input.readUtf8())
                val action = req.url.pathSegments.last()
                if (action == "episodio-visto" && historyOffline) throw java.io.IOException()
                if (action == "posicao" && positionDown) throw java.io.IOException()
                // PlaybackStartsTest has what a start tells.
                if (!body.has("start")) posts.add(action to body)
                if (action == "resolver" && intent.hasExtra("timeout")) throw java.net.SocketTimeoutException()
                if (body.optBoolean("completed")) throw java.io.IOException()
                val output = if (action == "posicao" && body.has("revisions") && saveEpisode != null)
                    requireNotNull(saveEpisode)(body)
                else if (body.optBoolean("navigationOnly") && intent.hasExtra("navigation")) intent.getStringExtra("navigation")!!
                else if (action == "resolver")
                    intent.getStringExtra("source") ?: """{"url":"https://fixture.test/1","next":1,"nextEpisode":{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}}"""
                else """{"position":$savedPosition,"revisions":[2,5]}"""
                val status = if (action == "resolver") intent.getIntExtra("status", 200) else 200
                okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                    .header("Finder-Discovery", """{"failed":2,"conflicts":1,"listWaitMs":3300,"converterMs":1900,"directMs":4800,"opened":"private","dialogue":"private","providers":[{"slot":1,"variant":"mapped","state":"answered","raw":513,"omittedRows":1,"name":"private","matched":-1,"evaluation":{"missedInspection":1,"wrongLanguage":"private"}},${List(11) { """{"slot":${it + 2},"state":"answered","listed":194,"matched":193,"admitted":193}""" }.joinToString()}]}""")
                    .header("Finder-Resolver", intent.getStringExtra("diagnostic") ?: "private")
                    .code(status).message("OK").body(output.toResponseBody())
                    .apply { intent.getStringExtra("reason")?.let { header("X-Finder-Error", it) } }.build()
            }.build(), store)
        }
        lateinit var answer: (JSONObject?) -> Unit
        /** The alternatives' resolver requests after a failure (#2588), each answered by hand. */
        internal val cancellations = mutableListOf<RaceCancel?>()
        var alternativeAt = 0L
        val alternatives = mutableListOf<Pair<JSONObject, (JSONObject) -> Unit>>()
        override fun requestAlternative(body: JSONObject, cancel: RaceCancel?, done: (JSONObject) -> Unit) {
            alternativeAt = android.os.SystemClock.uptimeMillis()
            cancellations += cancel
            alternatives += body to done
        }
        var resolutions = 0
        lateinit var request: JSONObject
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            resolutions++
            request = body
            if (intent.getBooleanExtra("post", false)) super.requestSource(body, done)
            else answer = done
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneCanSwitchToDubbedAudioAtThePausedPosition() = dubbedSource(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvCanSwitchToDubbedAudioAtThePausedPosition() = dubbedSource(true)

    private fun dubbedSource(tv: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", tv)
        val details = org.json.JSONArray("""[{"next":1,"audio":["en"]},{"next":2,"audio":["pt-BR","pt"],"resolution":720},{"next":3,"audio":["es"]}]""")
        phone.answer(source(1).put("sourceDetails", details))
        ready()
        pauseAtSeventeenSeconds()
        bar("Voz").performClick()
        val alternative = screen.allViews.filterIsInstance<Button>().first {
            it.isShown && it.text.toString() == "Português"
        }
        alternative.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("pt-BR", phone.request.getString("requestedAudio"))
        phone.answer(source(2).put("sourceDetails", details))
        ready()
        assertEquals(17000L, player.currentPosition)
        assertFalse(player.playWhenReady)
    }

    private fun source(n: Int) = JSONObject("""{"url":"https://fixture.test/$n","next":$n,"sources":[1,2]}""")
    private val intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"]}""")
    private val controller by lazy { screens.open(Phone::class.java, intent) }
    private val phone by lazy { controller.get() }
    private val screen by lazy { phone.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup }
    private val views get() = screen.allViews.filterIsInstance<PlayerView>().toList()
    private val player get() = views.single().player!!

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeStartsHdChallengerWithoutResolvingTheLeaderAgain() = directEpisode(listOf(1080, 720, 480))

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeWaitsEightSecondsForRememberedAutomaticUhd() = directEpisode(listOf(2160, 720), Direct.REMEMBERED)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeAdoptsConfirmedCachedLinkWithoutReopeningIt() = directEpisode(listOf(2160, 720), Direct.CACHED)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeRefillsAfterRefusal() = directEpisode(listOf(1080, 720, 480), Direct.REFUSED)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeCancelsThePendingResolverOnExit() = directEpisode(listOf(2160, 720), Direct.EXIT)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeKeepsAPickedFileAlone() = directEpisode(listOf(2160, 720), Direct.PICKED)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeKeepsASingleSourceAlone() = directEpisode(listOf(1080))

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeRejectsDubAndImmediatelyRequestsNextOriginal() = directEpisode(listOf(1080, 720, 480), Direct.DUB)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeCancelsOnlyAfterThePositionAdvances() = directEpisode(listOf(2160, 720), Direct.MOTION)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeDoesNotWaitForUhdWhenHdIsReadyButFrozen() = directEpisode(listOf(1080, 720, 480), Direct.FROZEN)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeFrozenAfterRefusal() = directEpisode(listOf(1080, 720, 480), Direct.FROZEN_REFUSAL)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeCachedLateList() = directEpisode(listOf(2160, 720), Direct.LATE)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeSavedUhdReadyStillAdmitsLateHd() = directEpisode(listOf(2160, 720), Direct.LATE_READY)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeSavedUhdMotionEndsStartupBeforeLateHd() = directEpisode(listOf(2160, 720), Direct.LATE_MOVING)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeOffPhaseHdAt3140WinsAtEightSeconds() = directEpisode(listOf(2160, 720), Direct.DEADLINE)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeOffPhaseHdAt9455WinsImmediately() = directEpisode(listOf(2160, 720), Direct.AFTER)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun directEpisodeOffPhaseMotionJustBeforeDeadlineKeepsTheLeader() = directEpisode(listOf(2160, 720), Direct.ADVANCED)

    private enum class Direct {
        DEADLINE, AFTER, ADVANCED,
        COLD, REMEMBERED, CACHED, REFUSED, EXIT, PICKED, DUB, MOTION, FROZEN, FROZEN_REFUSAL, LATE, LATE_READY, LATE_MOVING
    }

    private fun readyWithOriginalAudio() {
        PlayerEvents.held = PlayerEvents.Held(0)
        val audio = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("en").build()
        val video = Format.Builder().setSampleMimeType("video/avc").setWidth(3840).setHeight(2160).build()
        val tracks = Tracks(listOf(video, audio).map {
            Tracks.Group(TrackGroup(it), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))
        })
        PlayerEvents.tracks = mapOf("https://fixture.test/1" to tracks)
        PlayerEvents.listener.onTracksChanged(tracks)
        ready()
        assertTrue(player.isPlaying)
    }

    private fun directEpisode(heights: List<Int>, scenario: Direct = Direct.COLD) {
        val savedUhd = scenario == Direct.LATE_READY || scenario == Direct.LATE_MOVING
        intent.putExtra("savedUhd", savedUhd)
        val late = scenario == Direct.LATE || savedUhd
        val cached = scenario == Direct.CACHED || late
        val remembered = cached || scenario == Direct.REMEMBERED || scenario == Direct.PICKED
        intent.putExtra("remembered", remembered).putExtra("picked", scenario == Direct.PICKED)
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","chooser":"bruno","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"original","audioLanguages":["original"],"onlyAudioLanguages":true,
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val english = org.json.JSONArray().put("en")
        fun detail(n: Int) = JSONObject().put("next", n).put("fileId", n.toString().repeat(64))
            .put("resolution", heights[n - 1]).put("audio", english)
        val numbers = (1..heights.size).toList()
        val details = org.json.JSONArray(numbers.map(::detail))
        fun answer(n: Int) = detail(n).put("url", "https://fixture.test/$n").put("sources", org.json.JSONArray(numbers))
            .put("remaining", heights.size - n).put("originalAudio", english).put("sourceDetails", details)
        if (cached) {
            val app = org.robolectric.RuntimeEnvironment.getApplication()
            val profile = JSONObject(intent.getStringExtra("viewing")!!).getJSONObject("playbackProfile")
            val key = LastPlays.key("fixture", "bruno", "home", org.json.JSONArray().put("bruno"),
                "tt9050701", "tt9050713", profile, 2160)
            val plays = LastPlays(LastPlays.folder(app.cacheDir))
            val initial = answer(1)
            if (late) initial.put("sources", org.json.JSONArray().put(1)).put("remaining", 0)
                .put("sourceDetails", org.json.JSONArray().put(detail(1))).put("more", true)
            plays.save(key, initial)
            plays.moved(key, 0, 0, null)
            intent.putExtra("post", true).putExtra("source", initial.toString())
        }
        assertEquals(remembered, phone.request.has("preferredFile"))
        assertEquals(scenario == Direct.PICKED, phone.request.optBoolean("pickedFile"))
        val start = android.os.SystemClock.uptimeMillis()
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        PlayerEvents.at = 0L
        try {
            val opened = if (cached) player else null
            if (cached) phone.worker.runAll() else phone.answer(answer(1))
            if (scenario == Direct.FROZEN || scenario == Direct.FROZEN_REFUSAL) {
                PlayerEvents.held = PlayerEvents.Held(0)
                ready()
            }
            idleUntil(start + 2800)
            if (cached) assertSame(opened, player)
            assertEquals("https://fixture.test/1", player.url)
            if (late) {
                val list = phone.alternatives.single()
                assertTrue(list.first.getBoolean("list"))
                if (savedUhd) {
                    assertEquals(2160, phone.request.getInt("exactQuality"))
                    readyWithOriginalAudio()
                    if (scenario == Direct.LATE_MOVING) PlayerEvents.at = 500L
                }
                idleUntil(start + 4200)
                assertEquals(1, phone.alternatives.size)
                list.second(JSONObject().put("sources", org.json.JSONArray(numbers)).put("sourceDetails", details))
                if (scenario == Direct.LATE_MOVING) {
                    assertEquals(1, phone.alternatives.size)
                    assertSame(opened, player)
                    return
                }
                assertEquals(2, phone.alternatives.size)
                val backup = phone.alternatives.last()
                assertEquals("2".repeat(64), backup.first.getString("expectedFile"))
                // A stale second callback must not add another route after the handoff.
                list.second(JSONObject().put("sources", org.json.JSONArray("[1,2,3]"))
                    .put("sourceDetails", org.json.JSONArray().put(detail(2).put("next", 3).put("fileId", "3".repeat(64)))))
                backup.second(answer(2))
                idleUntil(start + 7500)
                assertSame(opened, player)
                idleUntil(start + 8500)
                assertEquals("https://fixture.test/2", player.url)
                assertEquals(2, phone.alternatives.size)
                assertEquals(1, phone.resolutions)
                return
            }
            assertTrue(phone.alternatives.isEmpty())
            if (heights.size == 1 || scenario == Direct.PICKED) {
                idleUntil(start + 8500)
                assertTrue(phone.alternatives.isEmpty())
                assertEquals(1, phone.resolutions)
                return
            }
            if (scenario in setOf(Direct.DEADLINE, Direct.AFTER, Direct.ADVANCED)) {
                idleUntil(start + 3050)
                // The challenger timer fires exactly 3000 ms after the tap, before the control tick shifts.
                val tap = phone.alternativeAt - 3000
                val challenger = phone.alternatives.single()
                val at = if (scenario == Direct.AFTER) 9455L else 3140L
                fun shiftControlTick() {
                    // Delay the 5000 ms control refresh until 5398. Subsequent ticks miss the deadline.
                    idleUntil(tap + 4900)
                    org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofMillis(498))
                    shadowOf(Looper.getMainLooper()).idle()
                }
                if (at > 8000) shiftControlTick()
                idleUntil(tap + at)
                assertEquals("https://fixture.test/1", player.url)
                challenger.second(answer(2))
                if (at < 8000) {
                    shiftControlTick()
                    if (scenario == Direct.ADVANCED) readyWithOriginalAudio()
                    idleUntil(tap + 7999)
                    assertEquals("https://fixture.test/1", player.url)
                    if (scenario == Direct.ADVANCED) {
                        PlayerEvents.at = 500L
                        idleUntil(tap + 8000)
                        shadowOf(Looper.getMainLooper()).idle()
                        assertEquals("https://fixture.test/1", player.url)
                        assertTrue(phone.cancellations.single()!!.cancelled)
                        return
                    }
                    idleUntil(tap + 8000)
                }
                shadowOf(Looper.getMainLooper()).idle()
                assertEquals("https://fixture.test/2", player.url)
                assertTrue(phone.readsByUrl.getValue("https://fixture.test/1").cancelled)
                return
            }
            idleUntil(start + 3200)
            assertEquals(listOf("2".repeat(64)), phone.alternatives.map { it.first.getString("expectedFile") })
            if (scenario == Direct.MOTION) {
                readyWithOriginalAudio()
                idleUntil(start + 4000)
                val cancel = phone.cancellations.single()!!
                assertFalse(cancel.cancelled)
                PlayerEvents.at = 500L
                idleUntil(start + 4700)
                assertTrue(cancel.cancelled)
                phone.alternatives.single().second(answer(2))
                shadowOf(Looper.getMainLooper()).idle()
                assertEquals("https://fixture.test/1", player.url)
                assertEquals(1, phone.resolutions)
                return
            }
            if (scenario == Direct.EXIT) {
                phone.finish()
                assertTrue(phone.cancellations.single()!!.cancelled)
                phone.alternatives.single().second(answer(2))
                assertEquals(1, phone.resolutions)
                return
            }
            val refuse = scenario in setOf(Direct.REFUSED, Direct.DUB, Direct.FROZEN_REFUSAL)
            if (refuse) {
                val wrong = if (scenario == Direct.DUB) answer(2).put("audio", org.json.JSONArray().put("pt"))
                    else JSONObject().put("error", "no_source")
                val rejected = phone.alternatives.single().second
                rejected(wrong)
                if (scenario == Direct.FROZEN_REFUSAL) rejected(answer(2))
                assertEquals(listOf("2".repeat(64), "3".repeat(64)), phone.alternatives.map { it.first.getString("expectedFile") })
            }
            val next = if (refuse) 3 else 2
            phone.alternatives.last().second(answer(next))
            if (heights.first() == 2160) {
                idleUntil(start + 7500)
                assertEquals("https://fixture.test/1", player.url)
            }
            idleUntil(start + if (heights.first() == 2160) 8500 else 4000)
            assertEquals("https://fixture.test/$next", player.url)
            assertEquals(1, phone.resolutions)
            val winner = phone.readsByUrl.getValue("https://fixture.test/$next")
            assertTrue(phone.readsByUrl.getValue("https://fixture.test/1").cancelled)
            assertFalse(winner.cancelled)
            phone.finish()
            assertTrue(winner.cancelled)
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
            PlayerEvents.tracks = emptyMap()
        }
    }

    private fun openOriginal() {
        intent.putExtra("post", true)
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"original","audioLanguages":["original"],"onlyAudioLanguages":true,
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        intent.putExtra("source", source(1).put("fileId", "first").put("originalAudio", org.json.JSONArray("""["ja"]""")).toString())
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        phone.intent.removeExtra("post")
        assertTrue(phone.request.getBoolean("verifiesOriginal"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun pendingOriginalSelectionKeepsJapaneseHdThroughTheStallCheck() = pendingOriginal(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun pendingOriginalSelectionDropsADubAndRefillsWithJapaneseHd() = pendingOriginal(true)

    private fun pendingOriginal(dubFirst: Boolean) {
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","chooser":"bruno","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"original","audioLanguages":["original"],"onlyAudioLanguages":true,
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val japanese = org.json.JSONArray().put("ja")
        fun detail(n: Int) = JSONObject().put("next", n).put("fileId", n.toString().repeat(64))
            .put("resolution", if (n == 1) 2160 else 1080).put("audio", japanese)
        val details = org.json.JSONArray((1..3).map(::detail))
        fun listed(data: JSONObject) = data.put("sources", org.json.JSONArray("[1,2,3]"))
            .put("originalAudio", japanese).put("sourceDetails", details)
        fun answer(n: Int) = listed(detail(n)).put("url", "https://fixture.test/$n")
        val start = android.os.SystemClock.uptimeMillis()
        phone.answer(listed(JSONObject().put("advance", JSONObject().put("fileId", "a".repeat(64))
            .put("next", 4).put("reason", "no_source").put("remaining", 3))))
        idleUntil(start + 1000)
        assertEquals(1, phone.alternatives.size)
        phone.alternatives.single().second(answer(1).put("audio", org.json.JSONArray().put("pt").put("ja")))
        shadowOf(Looper.getMainLooper()).idle()
        val group = TrackGroup(*listOf("pt", "ja").map {
            Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it).build()
        }.toTypedArray())
        val dub = Tracks(listOf(Tracks.Group(group, false, IntArray(2) { C.FORMAT_HANDLED }, booleanArrayOf(true, false))))
        PlayerEvents.held = PlayerEvents.Held(0)
        PlayerEvents.tracks = mapOf("https://fixture.test/1" to dub)
        try {
            PlayerEvents.listener.onTracksChanged(dub)
            ready()
            assertFalse(player.playWhenReady)
            assertEquals(listOf(1), player.trackSelectionParameters.overrides[group]?.trackIndices)
            idleUntil(start + 3500)
            assertEquals(2, phone.alternatives.size)
            if (dubFirst) {
                // The resolver's fresh answer contradicts the listing.
                phone.alternatives[1].second(answer(2).put("audio", org.json.JSONArray().put("pt")))
                idleUntil(start + 4500)
                assertEquals(3, phone.alternatives.size)
            }
            val hd = if (dubFirst) 3 else 2
            // The 4K stands with its frame ready for three seconds: a 1080p that is ready does not wait for it (#6247).
            phone.alternatives[hd - 1].second(answer(hd))
            assertEquals("https://fixture.test/1", player.url)
            assertFalse(player.playWhenReady)
            assertEquals(hd, phone.alternatives.size)
            idleUntil(start + 5500)
            assertEquals("https://fixture.test/$hd", player.url)
            assertFalse(player.playWhenReady)
            PlayerEvents.listener.onTracksChanged(Tracks(listOf(Tracks.Group(TrackGroup(group.getFormat(1)), false,
                intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
            assertTrue(player.playWhenReady)
        } finally {
            PlayerEvents.held = null
            PlayerEvents.tracks = emptyMap()
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun originalHoldKeepsTheChallengerWithoutPlayingTheDub() {
        openOriginal()
        PlayerEvents.held = PlayerEvents.Held(0)
        try {
            ready()
            val playback = openedPlayback!!
            val live = LivePlayer(player, "fixture", 1, playback = playback)
            val clock = SourceRaceTest.Clock()
            val pending = mutableMapOf<String, (Result<String>) -> Unit>()
            var winner = ""
            val race = SourceRace<String, String>(listOf("UHD", "refused", "HD"), { file, _, done -> pending[file] = done },
                { _, _ -> true }, clock, finished = { winner = it.getOrThrow().first },
                clock = { clock.now }, openingTap = 0L, keepsOthers = true, wanted = { true }, height = { if (it == "UHD") 2160 else 1080 }, needed = 1080)
            race.start()
            clock.advance(1000)
            pending.getValue("UHD")(Result.success("UHD"))
            fun observe() = race.observePlayer(player, playback, false, live, 42000)
            PlayerEvents.listener.onPlayWhenReadyChanged(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            assertFalse(player.playWhenReady)
            observe()
            clock.advance(2000)
            assertEquals(listOf("UHD", "refused"), pending.keys.toList())
            pending.getValue("refused")(Result.failure(AlternativeFailure("no_source")))
            pending.getValue("HD")(Result.success("HD"))
            clock.advance(5000)
            live.pause()
            assertFalse(observe())
            live.start()
            assertFalse(player.playWhenReady)
            assertTrue(observe())
            assertFalse(race.mayReplaceOpening(0))
            // It stands for three seconds from where she went on.
            clock.advance(3000)
            assertTrue(observe() && race.mayReplaceOpening(0))
            playback.remember(live)
            assertTrue(playback.playWhenReady)
            race.lost(Exception("stalled"))
            assertEquals("HD", winner)
            assertFalse(player.playWhenReady)
        } finally {
            PlayerEvents.held = null
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun originalHoldRemembersPauseAndResumeWithoutStartingUnverifiedAudio() {
        openOriginal()
        val playback = openedPlayback!!
        val live = LivePlayer(player, "fixture", 1, playback = playback)
        live.pause()
        assertFalse(playback.playWhenReady)
        live.start()
        assertTrue(playback.playWhenReady)
        assertFalse(player.playWhenReady)
        live.pause()
        val original = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("ja").build()
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(Tracks.Group(TrackGroup(original), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        assertFalse(player.playWhenReady)
        live.start()
        assertTrue(player.playWhenReady)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aDubAloneNeverStartsWhenOnlyOriginalAudioWasRequested() {
        openOriginal()
        val dubbed = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("pt").build()
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(Tracks.Group(TrackGroup(dubbed), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        assertFalse(player.playWhenReady)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, phone.resolutions)
        assertEquals("first", phone.request.getJSONArray("failedFiles").getString(0))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun originalOnlyWaitsForTheSelectedOriginalAtTheSavedPositionWithoutSubtitles() {
        openOriginal()
        val media = player
        openedPlayback!!.shiftSubtitles(1200)
        val unknown = Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("und").build()
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(Tracks.Group(TrackGroup(unknown), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        assertFalse(media.playWhenReady)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, phone.resolutions)
        assertEquals("first", phone.request.getJSONArray("failedFiles").getString(0))
        phone.answer(source(2).put("fileId", "second").put("originalAudio", org.json.JSONArray("""["ja"]""")))
        val group = TrackGroup(*listOf("pt", "ja").map { Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it).build() }.toTypedArray())
        fun select(index: Int) = PlayerEvents.listener.onTracksChanged(Tracks(listOf(
            Tracks.Group(group, false, IntArray(2) { C.FORMAT_HANDLED }, BooleanArray(2) { it == index }))))
        select(0)
        assertFalse(player.playWhenReady)
        assertEquals(listOf(1), player.trackSelectionParameters.overrides[group]?.trackIndices)
        select(1)
        assertTrue(player.playWhenReady)
        assertEquals(42000L, player.currentPosition)
        assertEquals(0L, openedPlayback!!.subtitleDelayMs)
    }

    // Measure the restored position before the silent fixture can advance to its end.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun onlineReplayPrefersTheUnlockedDownloadAndKeepsTheSavedPosition() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"resolution":720}""")
        intent.putExtra("post", true)
        phone.savedPosition = 17000
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        val film = Download("bruno", "Bruno", "tt9000101", "Farol", 720)
        phone.store.beginDownload("fixture", film).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        VideoCache.clear(phone)
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf("posicao"), phone.posts.map { it.first })
        assertEquals(phone.store.localFile("bruno", film.id)!!.absolutePath, player.url)
        assertEquals(17000L, player.currentPosition)
        // Detalhes tells of the file on this device, which is no source of the list.
        ready()
        bar("Detalhes").performClick()
        fun shown() = screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        assertTrue(shown().toString(), shown().containsAll(listOf("Em reprodução", "720p", "0 MB", "baixado neste aparelho")))
        shownButton("Dados técnicos").performClick()
        assertTrue(shown().toString(), "Legenda" in shown() && shown().none { it.startsWith("Fonte") })
    }

    // Stay before the credits. This fixture rejects completion saves, which would block replacement.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun downloadedEpisodeHasTheSeasonPickerAndCanStartTheNextEpisode() {
        val first = """{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1","label":"T2E1 · Inverno","current":true}"""
        val next = """{"episode":"tt9050714","season":2,"number":2,"title":"Verão","code":"T2E2","label":"T2E2 · Verão","current":false}"""
        intent.putExtra("post", true).putExtra("source", """{"seasonEpisodes":[$first,$next],"nextEpisode":$next}""")
        intent.putExtra("viewing", """{"film":"tt9050701","episode":$first,"household":"home","attendees":["bruno"]}""")
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        val item = Download("bruno", "Bruno", "tt9050713", "Inverno", 720, "tt9050701", 2, 1)
        phone.store.beginDownload("fixture", item).use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        ready()
        assertEquals(phone.store.localFile("bruno", item.id)!!.absolutePath, player.url)
        assertTrue(phone.posts.single { it.first == "resolver" }.second.getBoolean("navigationOnly"))
        phone.intent.putExtra("source", source(2).toString())
        bar("Episódios").performClick()
        shownButton("T2E2 · Verão").performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("https://fixture.test/2", player.url)
    }

    private fun ready() = PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)

    /** The file she picked is ready beside the film (#3915), and takes its place. */
    private fun takes() {
        ready()
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun start() {
        phone.answer(source(1))
        ready()
        player.seekTo(13000)
    }

    // The simulated audio can run to the end between a seek and a pause.
    private fun pauseAtSeventeenSeconds() {
        player.pause()
        player.seekTo(17000)
    }

    private fun sourceCards() = screen.allViews.filterIsInstance<SourceCardView>().filter { it.isShown }

    private fun quality() = screen.allViews.filterIsInstance<Button>().single { it.contentDescription?.startsWith("Qualidade: ") == true }

    /** Every source of the title, a page of Qualidade. */
    private fun openSources() {
        closePanel()
        quality().performClick()
        screen.allViews.single { it.isShown && it.contentDescription?.startsWith("Ver todas as fontes") == true }.performClick()
    }

    /** The first source not on screen is picked. */
    private fun switch() {
        openSources()
        sourceCards().first { !it.isSelected }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** A button of the bar, named for TalkBack. */
    private fun bar(label: String) = screen.allViews.filterIsInstance<Button>().single { it.contentDescription == label }

    /** Opções' Baixar, two taps from the player. */
    private fun download(): android.view.View {
        closePanel()
        bar("Opções").performClick()
        return screen.allViews.single { it.isShown && it.tag == "menu:Baixar" }
    }

    /** The buttons beside Voltar, at the top of the player. */
    private fun topBar(): List<String> {
        val bar = bar("Voltar").parent as ViewGroup
        return bar.allViews.filterIsInstance<Button>().filter { it.isShown }.map { (it.contentDescription ?: it.text).toString() }.toList()
    }

    private fun closePanel() {
        screen.allViews.filterIsInstance<Button>().singleOrNull { it.isShown && it.contentDescription == "Fechar" }?.performClick()
    }

    private fun shownButton(label: String) =
        screen.allViews.filterIsInstance<Button>().single { it.isShown && (it.text == label || it.text == "✓  $label" || it.tag == "close" && it.contentDescription == label) }

    /** Opções' [row], opened; then its choice [label]. */
    private fun option(row: String, label: String): Button {
        closePanel()
        bar("Opções").performClick()
        screen.allViews.single { it.isShown && it.tag == "menu:$row" }.performClick()
        return shownButton(label)
    }

    private fun pickQuality(label: String) {
        closePanel()
        quality().performClick()
        shownButton(label).performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** The value of Opções' [row]; the panel is closed again after. */
    private fun optionValue(row: String): String {
        closePanel()
        bar("Opções").performClick()
        val value = screen.allViews.single { it.isShown && it.tag == "menu:$row" }.contentDescription.toString().substringAfter(", ")
        closePanel()
        return value
    }

    private fun qualityOnScreen() = quality().contentDescription.toString().removePrefix("Qualidade: ")

    /** The source Qualidade › Fonte marks as on screen; the panel is closed again after. */
    private fun sourceOnScreen(): String {
        openSources()
        val card = sourceCards().single { it.isSelected }
        closePanel()
        return card.contentDescription.toString().substringBefore(",")
    }

    private fun error(events: Player.Listener = PlayerEvents.listener, code: Int = PlaybackException.ERROR_CODE_IO_UNSPECIFIED) {
        events.onPlayerError(PlaybackException("unplayable", null, code))
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** This device does not play it: the film does not come back to that file, as it does after a link that broke (#6036). */
    private fun unplayable() = error(code = PlaybackException.ERROR_CODE_DECODING_FAILED)

    /** The server asks with a 404 (#3940): the question reaches the screen from the answer as it comes over HTTP. */
    @Test fun theServersQuestionReachesTheScreen() {
        intent.putExtra("post", true).putExtra("status", 404).putExtra("source", """{"error":"no_source","asks":{
            "message":"Quer assistir em outro idioma?","languages":[{"code":"it","label":"Italiano"}]}}""")
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white",
            "audioLanguages":["pt-BR"],"onlyAudioLanguages":true}}""")
        // Her own language is asked for first, and then what the title has.
        repeat(2) {
            phone.worker.runAll()
            shadowOf(Looper.getMainLooper()).idle()
        }
        assertTrue(screen.allViews.filterIsInstance<android.widget.TextView>()
            .any { it.isShown && it.text.toString() == "Quer assistir em outro idioma?" })
        assertTrue(shownButton("Italiano").isShown)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFilmResumesOnMedia3WithTheChoosersLanguages() {
        intent.putExtra("post", true)
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(screen.allViews.none { it is android.widget.VideoView || it is android.widget.MediaController })
        assertEquals("https://fixture.test/1", player.url)
        assertEquals(42000L, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
        fun tracks(mime: String, vararg languages: String): Tracks.Group {
            val group = TrackGroup(*languages.map { Format.Builder().setSampleMimeType(mime).setLanguage(it).build() }.toTypedArray())
            return Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length))
        }
        val audio = tracks("audio/mp4a-latm", "en", "pt")
        val text = tracks("text/vtt", "pt")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(text)))
        assertTrue(text.mediaTrackGroup in player.trackSelectionParameters.overrides)
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, text)))
        val chosen = player.trackSelectionParameters
        assertEquals(listOf(1), chosen.overrides[audio.mediaTrackGroup]?.trackIndices)
        // Portuguese audio needs no full Portuguese subtitles.
        assertTrue(C.TRACK_TYPE_TEXT in chosen.disabledTrackTypes)
        phone.finish()
    }

    /** The file in play has a picture this device does not decode, and the next one takes its place where it opened (#3916). */
    private fun leavesDark(place: Long) {
        val asked = phone.resolutions
        val events = PlayerEvents.listener
        val picture = Format.Builder().setSampleMimeType("video/theora").build()
        events.onTracksChanged(Tracks(listOf(Tracks.Group(TrackGroup(picture), false, intArrayOf(C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false)))))
        // Its sound is ready all the same.
        events.onPlaybackStateChanged(Player.STATE_READY)
        shadowOf(Looper.getMainLooper()).idle()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked + 1, phone.resolutions)
        assertTrue(views.isEmpty())
        phone.answer(source(2))
        assertEquals("https://fixture.test/2", player.url)
        assertEquals(place, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFilmThatResumesLeavesAFileWithoutPicture() {
        intent.putExtra("post", true).putExtra("source", source(1).toString())
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(42000L, player.currentPosition)
        phone.intent.removeExtra("post")
        leavesDark(42000)
    }

    /** The resolver refused the first file and named the others: one of them opens where she stopped, and is saved (#4109). */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFilmWhoseFirstFileIsRefusedOpensWhereSheStopped() {
        fun file(n: Int) = n.toString().repeat(64)
        val details = org.json.JSONArray((1..3).map { JSONObject().put("next", it).put("fileId", file(it)) })
        val refused = JSONObject().put("fileId", file(1)).put("next", 1).put("remaining", 2).put("reason", "unavailable")
        intent.putExtra("post", true).putExtra("status", 202)
            .putExtra("source", JSONObject().put("advance", refused).put("sources", org.json.JSONArray("[1,2,3]")).put("sourceDetails", details).toString())
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(file(2), file(3)), phone.alternatives.map { it.first.getString("expectedFile") })
        phone.alternatives[0].second(source(2).put("fileId", file(2)).put("sources", org.json.JSONArray("[1,2,3]")).put("sourceDetails", details))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("https://fixture.test/2", player.url)
        assertEquals(42000L, player.currentPosition)
        ready()
        player.seekTo(50000)
        phone.finish()
        controller.pause().stop()
        phone.worker.runAll()
        assertEquals(50000, phone.posts.last { it.first == "posicao" }.second.getInt("position"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theNextEpisodeLeavesAFileWithoutPicture() {
        finishEpisode()
        phone.receive(phone.state().put("type", "next"))
        phone.answer(source(1))
        leavesDark(0)
        assertEquals("tt9050714", phone.request.getString("episodeId"))
    }

    private fun startAfterNoSource(viewing: String, command: JSONObject) {
        television()
        intent.putExtra("viewing", viewing)
        phone.answer(null)
        phone.intent.putExtra("post", true)
        phone.savedPosition = 42000
        phone.receive(phone.state().put("type", "start").apply {
            command.keys().forEach { put(it, command.get(it)) }
        })
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun anotherFilmKeepsItsOwnStartingPlaceAfterNoSource() {
        startAfterNoSource("""{"film":"tt9000101","household":"home","attendees":["bruno"],
            "resume":{"position":31000,"paused":true}}""", JSONObject().put("film", "tt9000102"))
        assertEquals(42000L, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
        phone.finish()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun retryingTheSameFilmKeepsItsStartingPlaceAfterNoSource() {
        startAfterNoSource("""{"film":"tt9000101","household":"home","attendees":["bruno"],
            "resume":{"position":0}}""", JSONObject().put("film", "tt9000101"))
        assertEquals(0L, player.currentPosition)
        phone.finish()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun anotherEpisodeOfTheSameShowKeepsItsOwnStartingPlaceAfterNoSource() {
        startAfterNoSource("""{"film":"tt9050701","household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "resume":{"position":0}}""", JSONObject().put("film", "tt9050701")
            .put("episodeId", "tt9050714").put("season", 2).put("episode", 2))
        assertEquals(42000L, player.currentPosition)
        phone.finish()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun continuarNoAppRestoresTheBrowsersPlacePauseAudioAndSubtitlesOff() {
        intent.putExtra("post", true)
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"},
            "resume":{"position":31000,"paused":true,"subtitlesOff":true}}""")
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(31000L, player.currentPosition)
        assertFalse(openedPlayback!!.playWhenReady)
        fun tracks(mime: String, vararg languages: String): Tracks.Group {
            val group = TrackGroup(*languages.map { Format.Builder().setSampleMimeType(mime).setLanguage(it).build() }.toTypedArray())
            return Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length))
        }
        val audio = tracks("audio/mp4a-latm", "en", "de")
        val text = tracks("text/vtt", "pt")
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(audio, text)))
        val chosen = player.trackSelectionParameters
        assertEquals(listOf(1), chosen.overrides[audio.mediaTrackGroup]?.trackIndices)
        assertTrue(C.TRACK_TYPE_TEXT in chosen.disabledTrackTypes)
        phone.finish()
    }

    private val saved get() = phone.posts.filter { it.first == "posicao" && it.second.has("revisions") }.map { it.second }

    /** Começar do início on the TV (#3965): a group at 0, over the place it stopped at. */
    private fun startOver() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("post", true)
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"],"chooser":"bruno",
            "resume":{"position":0,"paused":false}}""")
        phone.savedPosition = 42000
        settle()
        assertEquals(0L, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
    }
    private fun settle() {
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun startingOverKeepsThePlaceUntilTheFilmPlaysThenSavesItForWhoWatches() {
        startOver()
        controller.pause()
        settle()
        assertEquals("Still opening", emptyList<JSONObject>(), saved)
        controller.resume()
        ready()
        player.seekTo(5000)
        controller.pause()
        settle()
        assertEquals(5000, saved.last().getInt("position"))
        assertEquals("[\"bruno\",\"iara\"]", saved.last().getJSONArray("attendees").toString())
    }

    private fun breaks() = PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("unplayable", null,
        androidx.media3.common.PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
    private fun kept(n: Int) = source(n).put("fileId", "$n".repeat(64)).put("sources", org.json.JSONArray("[1,2,3]")).toString()

    /** The place she asked for goes with the play to its next files (#4669), and the old one does not come back. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun startingOverGoesOnFromItsOwnPlaceInTheNextFiles() {
        intent.putExtra("source", kept(1))
        startOver()
        // From here on each request is answered by hand.
        phone.intent.removeExtra("post")
        breaks()
        settle()
        phone.answer(JSONObject(kept(2)))
        settle()
        assertEquals("https://fixture.test/2", player.url)
        assertEquals("before any picture", 0L, player.currentPosition)
        ready()
        player.seekTo(5000)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        breaks()
        settle()
        phone.answer(JSONObject(kept(3)))
        settle()
        assertEquals("https://fixture.test/3", player.url)
        assertEquals(5000L, player.currentPosition)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun startingOverStillStartsAtTheBeginningAfterADownload() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("post", true)
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"resume":{"position":0,"paused":false}}""")
        intent.putExtra("source", JSONObject().put("sources", org.json.JSONArray("[1,2]")).put("advance", JSONObject()
            .put("fileId", "1".repeat(64)).put("next", 1).put("reason", "preparing").put("remaining", 0)).toString())
        phone.savedPosition = 42000
        settle()
        repeat(3) {
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(LOOK_MS))
            settle()
        }
        assertEquals(4, phone.resolutions)
        assertEquals(emptyList<PlayerView>(), views)
        intent.putExtra("source", kept(1))
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(LOOK_MS))
        settle()
        assertEquals(0L, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun startingOverAFilmThatDoesNotOpenLeavesThePlaceAsItWas() {
        startOver()
        PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("unplayable", null,
            androidx.media3.common.PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        settle()
        phone.finish()
        settle()
        assertEquals(emptyList<JSONObject>(), saved)
        assertNull("The page keeps the place it shows", shadowOf(phone).resultIntent?.getStringExtra("playback"))
    }

    @org.robolectric.annotation.Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
    class SimulatedTracks {
        companion object { var tracks = Tracks.EMPTY }
        @org.robolectric.annotation.Implementation fun getCurrentTracks() = tracks
        @org.robolectric.annotation.Implementation fun addListener(listener: Player.Listener) { PlayerEvents.listener = listener }
    }

    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @Test fun thePhoneUsesTheOnlySourceLanguageUntilTheTrackIsTagged() = subtitleChoices(false)

    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @Test fun theTvKeepsFullSubtitlesOnDualAudioUntilTheTrackIsTagged() = subtitleChoices(true)

    private fun subtitleChoices(television: Boolean) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", television)
        SimulatedTracks.tracks = Tracks.EMPTY
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"original","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val selected = source(1).put("audio", org.json.JSONArray().put("pt-BR"))
        if (television) selected.put("sourceDetails", org.json.JSONArray("""[{"next":1,"ambiguousAudio":true}]"""))
        phone.answer(selected)
        ready()
        fun group(mime: String, tag: String, forced: Boolean = false): Tracks.Group {
            val format = Format.Builder().setSampleMimeType(mime).setLanguage(tag)
                .setSelectionFlags(if (forced) C.SELECTION_FLAG_FORCED else 0).build()
            return Tracks.Group(TrackGroup(format), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(mime.startsWith("audio")))
        }
        val full = group("text/vtt", "pt")
        val forced = group("text/vtt", "pt", true)
        fun update(tag: String, vararg captions: Tracks.Group) {
            SimulatedTracks.tracks = Tracks(listOf(group("audio/mp4a-latm", tag), *captions))
            PlayerEvents.listener.onTracksChanged(SimulatedTracks.tracks)
        }
        update("und", full)
        assertEquals(television, full.mediaTrackGroup in player.trackSelectionParameters.overrides)
        update(if (television) "pt-BR" else "", full, forced)
        assertTrue(forced.mediaTrackGroup in player.trackSelectionParameters.overrides)
        update("en", full, forced)
        assertTrue(full.mediaTrackGroup in player.trackSelectionParameters.overrides)
        update("por", full)
        assertTrue(C.TRACK_TYPE_TEXT in player.trackSelectionParameters.disabledTrackTypes)
        bar("Legenda").performClick()
        fun pick(name: String) {
            val choice = screen.allViews.single {
                it.isShown && it.isClickable && it.contentDescription?.toString()?.substringBefore(",") == name
            }
            if (television) {
                // The panel opened after the last layout, and a row with no size takes no key.
                screen.measure(android.view.View.MeasureSpec.makeMeasureSpec(960, android.view.View.MeasureSpec.EXACTLY),
                    android.view.View.MeasureSpec.makeMeasureSpec(540, android.view.View.MeasureSpec.EXACTLY))
                screen.layout(0, 0, 960, 540)
                choice.requestFocus()
                for (action in listOf(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP))
                    choice.dispatchKeyEvent(android.view.KeyEvent(action, android.view.KeyEvent.KEYCODE_DPAD_CENTER))
            } else choice.performClick()
        }
        pick("Português")
        update("pt", full, forced)
        assertTrue(full.mediaTrackGroup in player.trackSelectionParameters.overrides)
        pick("Desligada")
        update("en", full)
        assertTrue(C.TRACK_TYPE_TEXT in player.trackSelectionParameters.disabledTrackTypes)
        assertTrue(player.playWhenReady)
        phone.finish()
    }

    /** The source answers but where she stopped does not (#2092): the screen asks before playing. */
    private fun positionFails(): (String) -> Button {
        intent.putExtra("post", true)
        phone.positionDown = true
        phone.savedPosition = 42000
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.text == PlaybackRecovery.Position.MESSAGE })
        return { label -> screen.allViews.filterIsInstance<Button>().single { it.isShown && it.text == label } }
    }

    /** The screen says it in words (#3373): the code is for the failure report. */
    private fun assertNoCode(texts: List<String>) =
        assertFalse(texts.toString(), texts.any { "HTTP" in it || "Detalhes:" in it || Regex("[a-z]+_[a-z]+") in it })

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun searchDetailsAfterFailure() {
        val texts = failedResolution {
            putExtra("status", 404).putExtra("source", """{"error":"no_source"}""")
        }
        assertFalse("Episódio não confirmado" in texts)
        shownButton("Detalhes da busca").performClick()
        val shown = screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        // A conflict can mean the file lacks enough information to identify the episode.
        assertTrue(shown.toString(), "Episódio não confirmado" in shown)
        assertFalse("Outro episódio" in shown)
        assertTrue("Idioma do áudio incerto" in shown)
        assertFalse("Sem o áudio pedido" in shown)
        assertFalse(shown.toString().contains("private"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun searchDetailsWhilePlaying() {
        intent.putExtra("post", true).putExtra("source", source(1).toString())
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        ready()
        bar("Detalhes").performClick()
        shownButton("Detalhes da busca").performClick()
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.toString() == "Episódio não confirmado" })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun searchDetailsOpenWithTheRemote() {
        television()
        failedResolution {
            putExtra("status", 404).putExtra("source", """{"error":"no_source"}""")
        }
        val button = shownButton("Detalhes da busca")
        assertTrue(button.requestFocus())
        press(android.view.KeyEvent.KEYCODE_DPAD_CENTER)
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.toString() == "Episódio não confirmado" })
    }

    /** The resolver fails as [answer] sets it up; the loading screen's texts after it (#2147). */
    private fun failedResolution(answer: Intent.() -> Unit): List<String> {
        intent.putExtra("post", true).answer()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
        return screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun legalDenialOffersOnlyBack() {
        val texts = failedResolution {
            putExtra("status", 451).putExtra("source", """{"error":"file_restricted"}""")
        }
        assertEquals(1, phone.posts.size)
        assertTrue("O serviço de debrid bloqueou o arquivo. Consulte “Onde assistir” na ficha do título para procurar uma opção autorizada." in texts)
        assertNoCode(texts)
        assertFalse("Tentar novamente" in texts)
        assertFalse("Trocar fonte" in texts)
        shownButton("Voltar").performClick()
        assertTrue(phone.isFinishing)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun outagePausesEvenWithSavedQuality() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"resolution":720}""")
        val texts = failedResolution {
            putExtra("status", 502).putExtra("source", """{"error":"provider_unavailable"}""")
        }
        assertEquals(1, phone.posts.size)
        assertTrue("O serviço de debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos." in texts)
        assertNoCode(texts)
        shownButton("Tentar novamente").performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, phone.posts.count { it.first != "desfecho" })
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneWaitsForRetryAfterAnOutage() = replacementOutage(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvWaitsForRetryAfterAnOutage() = replacementOutage(true)

    private fun replacementOutage(television: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", television)
        intent.putExtra("post", true).putExtra("source", source(1).put("fileId", "broken").toString())
        fun settle() {
            phone.worker.runAll()
            shadowOf(Looper.getMainLooper()).idle()
        }
        settle()
        ready()
        player.seekTo(13000)
        phone.intent.putExtra("status", 502).putExtra("source", "<html>").putExtra("reason", "provider_unavailable")
        unplayable()
        settle()
        assertEquals(2, phone.posts.count { it.first == "resolver" })
        assertTrue(screen.allViews.filterIsInstance<TextView>().any {
            it.isShown && it.text == "O serviço de debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos."
        })
        val retry = shownButton("Tentar novamente")
        if (television) assertTrue(retry.hasFocus())
        phone.intent.putExtra("status", 200).putExtra("source", source(2).put("fileId", "backup").toString())
        retry.performClick()
        settle()
        val requests = phone.posts.filter { it.first == "resolver" }.map { it.second }
        assertEquals(3, requests.size)
        for (body in requests.drop(1)) assertEquals("""["broken"]""", body.getJSONArray("failedFiles").toString())
        assertEquals("https://fixture.test/2", player.url)
        assertEquals(13000L, player.currentPosition)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun preparingIsWaitedFor() {
        val texts = failedResolution { putExtra("status", 409).putExtra("source", """{"error":"preparing"}""") }
        assertTrue("$texts", preparingNote(WaitsOver.STARTS) in texts)
        assertNoCode(texts)
        assertTrue("Cancelar" in texts)
        assertEquals(1, phone.posts.size)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(LOOK_MS))
        phone.worker.runAll()
        assertEquals(2, phone.posts.size)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aCasaWithoutPlaybackSaysWhatToDo() {
        val texts = failedResolution { putExtra("status", 403).putExtra("source", """{"error":"playback_off"}""") }
        assertTrue(texts.toString(), "A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar." in texts)
        assertNoCode(texts)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun accountDenialDoesNotAdvance() {
        val texts = failedResolution { putExtra("status", 502).putExtra("source", """{"error":"provider_denied"}""") }
        assertTrue("O serviço de debrid recusou o acesso da conta ou da rede. Confira a conta na Casa." in texts)
        assertNoCode(texts)
        assertTrue("Tentar novamente" in texts)
        assertEquals(1, phone.posts.size)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aThrottledAddonSaysSoWithNoCode() {
        val texts = failedResolution {
            putExtra("status", 502).putExtra("source", """{"error":"addon_throttled"}""")
        }
        assertTrue(texts.toString(), "As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto." in texts)
        assertNoCode(texts)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun structuredResolverFailureCarriesOnlyTheOperationAndCategory() {
        failedResolution {
            putExtra("status", 502).putExtra("diagnostic", "add/rejected")
                .putExtra("source", """{"error":"provider_unavailable","detail":"private"}""")
        }
        val entry = phone.diagnostics().single()
        assertEquals("provider", entry.reason)
        assertEquals("json", entry.format)
        assertEquals("add/rejected", entry.origin)
        val discovery = phone.trace.steps().getJSONObject(0).getJSONObject("discovery")
        assertEquals(2, discovery.getInt("failed"))
        assertEquals(1, discovery.getInt("conflicts"))
        val provider = discovery.getJSONArray("providers").getJSONObject(0)
        assertEquals("mapped", provider.getString("variant"))
        assertEquals(513, provider.getInt("raw"))
        assertEquals(1, provider.getInt("omittedRows"))
        assertFalse(provider.has("matched"))
        assertEquals(3300, discovery.getInt("listWaitMs"))
        assertEquals(1900, discovery.getInt("converterMs"))
        assertEquals(4800, discovery.getInt("directMs"))
        assertEquals(6, discovery.length())
        assertFalse(entry.toString().contains("private"))
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun providerHeaderPreservesUnreadableBodyAndResolverOrigin() {
        failedResolution {
            putExtra("status", 502).putExtra("source", "<html>private</html>")
                .putExtra("reason", "provider_unavailable").putExtra("diagnostic", "add/rejected")
        }
        val entry = phone.diagnostics().single()
        assertEquals("provider", entry.reason)
        assertEquals("unreadable", entry.format)
        assertEquals("add/rejected", entry.origin)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aGatewayPageIsNamedInsteadOfTheGenericText() {
        val gateway = failedResolution { putExtra("status", 502).putExtra("source", """{"error":{}}""") }
        assertEquals(2, phone.posts.size)
        assertTrue("Tentar novamente" in gateway)
        assertEquals(listOf("start", "retry"), phone.diagnostics().map { it.operation })
        assertNoCode(gateway)
        assertTrue(gateway.toString(), "O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente." in gateway)
        phone.finish()
    }

    /** A reply is not a lost connection, and its status names no provider (#4671). */
    private fun gatewayReply(status: Int, body: String) {
        val texts = failedResolution { putExtra("status", status).putExtra("source", body) }
        assertTrue(texts.toString(), "O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente." in texts)
        assertTrue("Tentar novamente" in texts)
        assertNoCode(texts)
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun anHtmlGatewayPageIsAFailureOfTheService() = gatewayReply(502, "<html>private</html>")

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun anEmptyGatewayReplyIsAFailureOfTheService() = gatewayReply(503, "")

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aTimeoutSaysTheFinderTookTooLong() {
        val texts = failedResolution { putExtra("timeout", true) }
        assertEquals(2, phone.posts.size)
        assertTrue("Tentar novamente" in texts)
        assertNoCode(texts)
        assertTrue(texts.toString(), "O Finder demorou demais para responder. Confira a conexão e tente novamente." in texts)
        phone.finish()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aPositionThatCannotBeReadIsAskedAgainAndThenResumes() {
        val button = positionFails()
        phone.positionDown = false
        button(PlaybackRecovery.Position.RETRY).performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("https://fixture.test/1", player.url)
        assertEquals(42000L, player.currentPosition)
        assertTrue(openedPlayback!!.playWhenReady)
        phone.finish()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun startingOverAfterAFailedReadNeverOverwritesTheSavedPosition() {
        val button = positionFails()
        button(PlaybackRecovery.Position.START).performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("https://fixture.test/1", player.url)
        assertEquals(0L, player.currentPosition)
        ready()
        player.seekTo(13000)
        phone.finish()
        phone.worker.runAll()
        assertTrue(phone.posts.none { it.first == "posicao" })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aProviderFileThatDoesNotOpenGivesWayToTheNextUntilExhaustedThenAsks() {
        // #2092: a few files that do not open are switched on their own, then she chooses.
        for (n in 1..3) {
            phone.answer(source(n).put("manualFallback", true).put("sources", org.json.JSONArray(listOf(1, 2, 3))))
            if (n > 1) assertTrue(says(if (n == 2) "a anterior não abriu" else "2 fontes não abriram"))
            error()
            assertEquals(minOf(n + 1, 3), phone.resolutions)
        }
        assertTrue(screen.allViews.filterIsInstance<Button>().any { it.text == "Trocar fonte" })
        assertTrue(screen.allViews.filterIsInstance<TextView>().any {
            it.text == "Tentamos 3 fontes deste título e nenhuma abriu."
        })
        controller.destroy()
    }

    private fun says(change: String) = screen.allViews.filterIsInstance<TextView>()
        .any { it.isShown && it.text.toString() == "Trocamos de fonte: $change" }

    private fun file(n: Int) = source(n).put("fileId", "file-$n").put("remaining", 5)
        .put("sources", org.json.JSONArray(listOf(1, 2, 3, 4)))

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun filesRefusedBeforeAnythingOpenedAreNotCounted() {
        phone.answer(file(1).put("skipped", 5).put("rejectedFiles", org.json.JSONArray(listOf("a", "b", "c", "d", "e"))))
        assertFalse(screen.allViews.filterIsInstance<TextView>().any { it.text.startsWith("Trocamos de fonte") })
        error()
        // One the debrid refuses on the way to the next is not counted either.
        phone.answer(JSONObject("""{"advance":{"fileId":"refused","next":2,"remaining":4,"reason":"no_source"}}"""))
        phone.answer(file(3).put("skipped", 2))
        assertTrue(says("a anterior não abriu"))
        ready()
        assertEquals("A fonte anterior não abriu. Tocando: Fonte 3", org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aSourceThatPlayedAndStoppedIsSaidToHaveStopped() {
        phone.answer(file(1))
        error()
        phone.answer(file(2))
        ready()
        error()
        phone.answer(file(3))
        assertTrue(says("a anterior parou de carregar"))
        error()
        phone.answer(file(4))
        assertTrue(says("a anterior parou de carregar e outra não abriu"))
        ready()
        assertEquals("A fonte anterior parou de carregar. Tocando: Fonte 4", org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class, Stalled::class])
    @Test fun aSourceThatStallsAfterItsPictureIsSaidToHaveStopped() {
        phone.answer(file(1))
        ready()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
        assertEquals(2, phone.resolutions)
        phone.answer(file(2))
        assertTrue(says("a anterior parou de carregar"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun revocationStopsPlaybackAndInvalidatesPendingSourcesAndPhoneRollback() {
        start()
        phone.store.revokeIfRejected("fixture", 403)
        phone.store.revoke("old")
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(player.playWhenReady)
        switch()
        phone.answer(source(2))
        val lateError = PlayerEvents.listener
        phone.store.revokeIfRejected("fixture", 410)
        shadowOf(Looper.getMainLooper()).idle()
        error(lateError)
        phone.answer(source(1))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
        assertTrue(phone.isFinishing)
        assertNull(shadowOf(phone).resultIntent)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun losingASecondViewerStopsTheWholeViewingBeforeALateResolution() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"]}""")
        start()
        switch()
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        phone.answer(source(2))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
        assertTrue(phone.isFinishing)
        assertNull(shadowOf(phone).resultIntent)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun velocidadeSetsTheSpeedAndKeepsItAcrossSources() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"details":{"title":"Farol"}}""")
        start()
        assertEquals("Normal", optionValue("Velocidade"))
        option("Velocidade", "1,5×").performClick()
        assertEquals(1.5f, player.playbackParameters.speed)
        // Velocidade stays open on its list, the pick checked, as on the web.
        assertTrue(shownButton("1,5×").text.startsWith("✓"))
        // Volume goes with it, muted or not (#3556).
        closePanel()
        bar("Volume").performClick()
        switch()
        phone.answer(source(2))
        takes()
        ready()
        assertEquals("https://fixture.test/2", player.url)
        // The source she chose is told when it plays (#2097).
        assertEquals("Tocando: Fonte 2", screen.allViews.filterIsInstance<PickNotice>().single().text.toString())
        assertEquals(1.5f, player.playbackParameters.speed)
        assertEquals("1,5×", optionValue("Velocidade"))
        assertEquals(0f, player.volume)
        assertTrue(bar("Volume, mudo").isShown)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun opcoesKeepsPlaybackSettingsAndReproducaoLeavesForTheProfileSettings() {
        val opened = mutableListOf<String>()
        PlaybackSettingsLink.open = { opened += it }
        try {
            intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"],"chooser":"iara","details":{"title":"Farol"}}""")
            start()
            bar("Opções").performClick()
            assertEquals(listOf("menu:Velocidade", "menu:Imagem", "menu:Baixar", "menu:Você › Reprodução", "menu:Relatar problema"),
                screen.allViews.filter { it.isShown && (it.tag as? String)?.startsWith("menu:") == true }.map { it.tag }.toList())
            // On the phone: Velocidade is only in Opções, Detalhes at the top.
            assertTrue(screen.allViews.none { it.contentDescription == "Velocidade" })
            assertTrue(bar("Detalhes").isShown)
            screen.allViews.single { it.isShown && it.tag == "menu:Você › Reprodução" }.performClick()
            assertEquals(listOf("iara"), opened)
            assertTrue(phone.isFinishing)
        } finally {
            PlaybackSettingsLink.open = null
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun qualidadeLeadsToTheSourcesByResolutionAndSaysWhatEachOneIs() {
        phone.answer(source(1).put("sources", org.json.JSONArray(listOf(1, 2))).put("originalAudio", org.json.JSONArray("""["en"]""")).put("sourceDetails", org.json.JSONArray("""[
            {"next":1,"resolution":1080,"release":"A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay","codec":"H.264","size":2995739771,
             "audio":["pt-BR","en"],"channels":"5.1","addons":["torrentio"]},
            {"next":2,"resolution":2160,"codec":"HEVC","hdr":["DV","HDR10"],"addons":["torrentio","mediafusion"]}]""")))
        ready()
        assertEquals("1080p", qualityOnScreen())
        openSources()
        // The web's groups and order: 4K, then 1080p. What tells one file from another by name is in Detalhes.
        assertEquals(listOf("4K, Dolby Vision", "1080p, 2,8 GB, áudio em português e inglês, dublado, 5.1, recomendada, em reprodução"),
            sourceCards().map { it.contentDescription }.toList())
        // A group reads as the rest of the player, "1080p", not in the panel's caps (#2189).
        val group = screen.allViews.filterIsInstance<PlayerPanel>().single().allViews.filterIsInstance<android.widget.TextView>()
            .first { it.isShown && it.text.toString() == "1080p" }
        assertEquals("1080p", (group.transformationMethod?.getTransformation(group.text, group) ?: group.text).toString())
        sourceCards().single { it.contentDescription.startsWith("4K") }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, phone.request.getInt("from"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun thePauseScreenAndTheSidePanelKeepTheMovie() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"details":{"title":"Farol","synopsis":"Uma noite no mar."}}""")
        // Its sound's clock, read late by a busy machine, is at the end of the film: that is over, and not paused.
        PlayerEvents.at = 13_000
        start()
        fun shown() = screen.allViews.filterIsInstance<android.widget.TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        player.playWhenReady = false
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        // The pause screen shows a while after the controls fade.
        screen.allViews.filterIsInstance<PlayerControls>().single().hide()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
        assertTrue(shown().containsAll(listOf("Você está assistindo", "Farol", "Uma noite no mar.")))
        // Voz and Legenda, each with its own (#2949).
        bar("Voz").performClick()
        assertTrue(shown().containsAll(listOf("Voz")))
        assertFalse("Aparência" in shown())
        closePanel()
        bar("Legenda").performClick()
        assertTrue(shown().containsAll(listOf("Legenda", "Nenhuma legenda disponível nesta fonte.")))
        assertEquals(1, phone.resolutions)
        assertEquals("https://fixture.test/1", player.url)
    }

    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @Test fun legendasShowsTheChoosersAparenciaDaLegendaAndAPickChangesItForThisViewing() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white","subtitleEdge":"none",
            "subtitleBackground":75,"subtitleFont":"sans","subtitlePosition":"bottom"}}""")
        startWith(subtitled(on = true), television = false)
        fun appearance(value: String) = run {
            closePanel()
            bar("Legenda").performClick()
            screen.allViews.single { it.isShown && it.contentDescription == "Aparência, $value, abre outra página" }
        }
        appearance("Com fundo").performClick()
        shownButton("Amarelo clássico").performClick()
        appearance("Amarelo clássico").performClick()
        shownButton("Personalizar").performClick()
        shownButton("Com serifa").performClick()
        appearance("Personalizada")
        phone.worker.runAll()
        assertEquals("serif", phone.store.appearance("bruno")?.font)
    }

    /** A source with one subtitle in the file, on or not. */
    private fun subtitled(on: Boolean): Tracks {
        val format = Format.Builder().setSampleMimeType("text/vtt").setLanguage("pt").build()
        return Tracks(listOf(Tracks.Group(TrackGroup(format), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(on))))
    }

    private fun startWith(tracks: Tracks, television: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", television)
        // A TV has a remote: its buttons take the focus.
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!television)
        SimulatedTracks.tracks = tracks
        start()
    }

    private fun legendaLines(): List<String> {
        closePanel()
        bar("Legenda").performClick()
        return screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString().substringBefore('\n') }.toList()
    }

    // Native graphics, to draw the line's own colour.
    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test fun onTheTvAparenciaOpensOnlyFromLegendaAndBackReturnsToItsLine() {
        startWith(subtitled(on = true), television = true)
        val panel = screen.allViews.filterIsInstance<PlayerPanel>().single()
        fun key(code: Int) = panel.dispatchKeyEvent(android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, code))
        val captions = views.single().subtitleView!!
        fun exactly(size: Int) = android.view.View.MeasureSpec.makeMeasureSpec(size, android.view.View.MeasureSpec.EXACTLY)
        /** The yellow of the line as the film shows it. */
        fun yellow(): Int {
            captions.setCues(listOf(androidx.media3.common.text.Cue.Builder().setText("Inverno").build()))
            captions.measure(exactly(600), exactly(600))
            captions.layout(0, 0, 600, 600)
            val drawn = android.graphics.Bitmap.createBitmap(captions.width, captions.height, android.graphics.Bitmap.Config.ARGB_8888)
            captions.draw(android.graphics.Canvas(drawn))
            val pixels = IntArray(drawn.width * drawn.height)
            drawn.getPixels(pixels, 0, drawn.width, 0, 0, drawn.width, drawn.height)
            return pixels.count { it == 0xFFFFEB3B.toInt() }
        }
        /** Each choice is on the film at once. */
        fun choose(preset: String, yellow: Boolean) {
            shownButton(preset).performClick()
            assertEquals(yellow, yellow() > 0)
            assertTrue(shownButton(preset).text.startsWith("✓"))
        }

        val lines = legendaLines()
        val places = listOf("Desligada", "Legenda fora de tempo?", "Aparência").map(lines::indexOf)
        assertTrue("$lines", places.first() >= 0)
        assertEquals(places.sorted(), places)
        fun line(value: String) = screen.allViews.single { it.isShown && it.contentDescription == "Aparência, $value, abre outra página" }
        // The panel opened after the last layout, and a line with no size takes no focus.
        screen.measure(exactly(960), exactly(540))
        screen.layout(0, 0, 960, 540)
        assertTrue(line("Padrão").requestFocus())
        key(android.view.KeyEvent.KEYCODE_DPAD_RIGHT)
        assertEquals("Aparência", panel.page)
        choose("Amarelo clássico", yellow = true)
        shownButton("Personalizar").performClick()
        val shown = screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
        assertTrue("$shown", shown.containsAll(listOf("Fonte", "Cor do texto", "Borda", "Cor da borda")))
        assertTrue(screen.allViews.any { it.isShown && it.contentDescription == "Altura da legenda" })
        assertTrue(overlay().back())
        assertSame(line("Amarelo clássico"), panel.findFocus())
        phone.worker.runAll()
        assertEquals("#FFEB3B", phone.store.appearance("bruno")?.color)

        closePanel()
        bar("Opções").performClick()
        val rows = panel.allViews.mapNotNull { it.tag as? String }.filter { it.startsWith("menu:") }.toList()
        assertTrue("$rows", "menu:Velocidade" in rows && rows.none { "Aparência" in it })
    }

    private fun overlay() = screen.allViews.filterIsInstance<PlayerControls>().single()

    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @Test fun onTheTvLegendaHasTheAppearanceOnlyWhenTheSourceHasSubtitles() = appearanceNeedsSubtitles(true)

    @Config(shadows = [SilentTitle::class, SimulatedTracks::class])
    @Test fun onThePhoneLegendaHasTheAppearanceOnlyWhenTheSourceHasSubtitles() = appearanceNeedsSubtitles(false)

    private fun appearanceNeedsSubtitles(television: Boolean) {
        startWith(subtitled(on = false), television)
        val lines = legendaLines()
        assertTrue("$lines", "Aparência" in lines)
        assertFalse("Legenda fora de tempo?" in lines)
        SimulatedTracks.tracks = Tracks.EMPTY
        val none = legendaLines()
        assertTrue("$none", "Nenhuma legenda disponível nesta fonte." in none)
        assertFalse("Aparência" in none)
    }

    // Never playing: the simulated audio could take the title to its end, which has no pause screen.
    @Config(shadows = [InitiallyPausedTitle::class, PlayerEvents::class])
    @Test fun thePauseScreenAndDetalhesTellTheFilmAsTheServerReadItForTheChooser() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],"details":{"title":"Farol","runtimeMinutes":98}}""")
        assertTrue(phone.request.getBoolean("details"))
        phone.answer(JSONObject("""{"url":"https://fixture.test/1","next":1,"sources":[1,2],
            "sourceDetails":[{"next":1,"resolution":2160,"codec":"HEVC","hdr":["DV","HDR10"],"size":95100000000,
            "addons":["torrentio","mediafusion"],"release":"Farol.2012.2160p.REMUX"},{"next":2}],
            "details":{"title":"O Farol de Areia","year":2012,"duration":"1h52","genres":["Drama"],"synopsis":"Uma noite no mar.",
            "ageRating":"L","directors":[{"name":"Helena Prado"}],"cast":[],"score":{"predicted":false,"text":"10"},
            "evidence":"dirigido por Helena Prado"}}"""))
        ready()
        fun shown() = screen.allViews.filterIsInstance<android.widget.TextView>().filter { it.isShown }
            .map { it.text.toString().replace("\u200B", "") }.toList()
        player.playWhenReady = false
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        screen.allViews.filterIsInstance<PlayerControls>().single().hide()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
        // The card's title stays; the rest is the server's.
        assertTrue(shown().toString(), shown().containsAll(listOf("Farol", "2012 · 1h52", "L", "Drama", "Sua nota: 5 de 5 estrelas",
            "Uma noite no mar.", "dirigido por Helena Prado", "Direção: Helena Prado")))
        bar("Detalhes").performClick()
        assertTrue(shown().toString(), shown().containsAll(listOf("Farol", "2012 · 1h52 · Drama", "L", "Sua nota: 5 de 5 estrelas",
            "Em reprodução", "4K", "Dolby Vision", "88,6 GB", "Dados técnicos")))
        assertFalse(shown().contains("Farol.2012.2160p.REMUX"))
        screen.allViews.filterIsInstance<android.widget.Button>().single { it.text.toString() == "Dados técnicos" }.performClick()
        assertTrue(shown().toString(), shown().containsAll(listOf("Fonte", "Fonte 1", "Torrentio + MediaFusion", "Farol.2012.2160p.REMUX",
            "HEVC · DV · HDR10", "Legenda", "Sem legendas")))
        // Only the first resolve asks for the film.
        closePanel()
        switch()
        assertFalse(phone.request.has("details"))
    }

    @Test fun phoneOffersPlaybackSettingsWhenNoSourceMatches() = checkProfileRecovery(false)

    @Test fun tvFocusesPlaybackSettingsWhenNoSourceMatches() = checkProfileRecovery(true)

    private fun checkProfileRecovery(television: Boolean) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", television)
        val opened = mutableListOf<String>()
        PlaybackSettingsLink.open = { opened += it }
        try {
            intent.putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena","household":"home",
                "chooser":"iara","attendees":["bruno","iara"],
                "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}""")
            phone.answer(JSONObject("""{"error":"no_source"}"""))
            val loading = screen.allViews.filterIsInstance<PlayerLoading>().single()
            assertTrue(loading.allViews.filterIsInstance<TextView>().any { it.isShown && it.text == "T2E1 · Inverno" })
            val buttons = loading.allViews.filterIsInstance<Button>().filter { it.isShown }.toList()
            assertEquals(listOf("Você › Reprodução", "Tentar novamente"), buttons.map { it.text.toString() })
            if (television) assertTrue(buttons.first().hasFocus())
            buttons.first().performClick()
            assertEquals(listOf("iara"), opened)
            assertEquals(1, phone.resolutions)
            assertTrue(phone.isFinishing)
        } finally {
            PlaybackSettingsLink.open = null
        }
    }

    @Test fun phoneOpensTheCasaWhenTheProviderRefusesItsKey() = checkLinkedRecovery(false, "invalid_key", "Abrir a Casa", "casa")

    @Test fun tvOpensTheCasaWhenTheProviderRefusesItsAccount() = checkLinkedRecovery(true, "provider_denied", "Abrir a Casa", "casa")

    @Test fun phoneSignsInAgainWhenTheDeviceLeftTheAccount() = checkLinkedRecovery(false, "unauthorized", "Entrar de novo", "signin")

    @Test fun tvSignsInAgainWhenTheDeviceLeftTheAccount() = checkLinkedRecovery(true, "unauthorized", "Entrar de novo", "signin")

    /** The next step of [error] leaves the player for the app, as the web's link does (#2171). */
    private fun checkLinkedRecovery(television: Boolean, error: String, label: String, action: String) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", television)
        val opened = mutableListOf<String>()
        PlaybackSettingsLink.recover = { opened += it }
        try {
            phone.answer(JSONObject().put("error", error))
            val loading = screen.allViews.filterIsInstance<PlayerLoading>().single()
            val buttons = loading.allViews.filterIsInstance<Button>().filter { it.isShown }.toList()
            assertEquals(listOf(label, "Tentar novamente"), buttons.map { it.text.toString() })
            if (television) assertTrue(buttons.first().hasFocus())
            buttons.first().performClick()
            assertEquals(listOf(action), opened)
            assertTrue(phone.isFinishing)
        } finally {
            PlaybackSettingsLink.recover = null
        }
    }

    /** The phones' remotes stay on the player while the TV looks for a title, and leave it once it says why it stopped (#3769). */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun thePhonesHearWhichTitleTheTelevisionLoads() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}""")
        val loading = """{"film":"tt9050701","episodeId":"tt9050713","season":2,"episode":1}"""
        // Its buttons are thePhonesOfferWhatTheLoadingScreenOffers'.
        fun title() = phone.state().getJSONObject("loading").apply { remove("choices") }.toString()
        assertEquals(loading, title())
        phone.answer(source(1))
        assertEquals(loading, title())
        ready()
        assertEquals("state", phone.state().getString("type"))
        assertFalse(phone.state().has("loading"))
        // Another source: the film goes on until its file is ready (#3911).
        phone.receive(phone.state().put("type", "source").put("value", 2))
        phone.answer(source(2))
        assertEquals("state", phone.state().getString("type"))
        assertEquals("Mudando para a Fonte 2…", phone.state().getString("pick"))
        assertFalse(phone.state().has("loading"))
        // While its picture comes the remotes hear nothing (PickOverTheFilmTest, #3916).
        takes()
        ready()
        assertEquals(2, phone.state().getInt("source"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun thePhonesOfferWhatTheLoadingScreenOffers() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        fun offers() = phone.state().optJSONObject("loading")?.optJSONArray("choices")?.toString()
        fun choose(words: String) {
            phone.receive(JSONObject().put("type", "choose").put("value", words))
            shadowOf(Looper.getMainLooper()).idle()
        }
        assertEquals("""["Assistir em outro idioma","Cancelar"]""", offers())
        choose("Trocar fonte")
        assertTrue(phone.request.has("requestedAudio"))
        choose("Assistir em outro idioma")
        assertFalse(phone.request.has("requestedAudio"))
        assertEquals("""["Cancelar"]""", offers())
        choose("Assistir em outro idioma")
        assertFalse(phone.isFinishing)
        choose("Cancelar")
        assertTrue(phone.isFinishing)
    }

    @Test fun aTitleThatFailedLoadsNoMore() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        assertTrue(phone.state().has("loading"))
        phone.answer(null)
        assertFalse(phone.state().has("loading"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aTitleThatWaitsForItsFileStillPlaysForThePhones() {
        start()
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        try {
            assertTrue(phone.state().getBoolean("playing"))
            assertTrue(phone.state().getBoolean("buffering"))
            player.pause()
            assertFalse(phone.state().getBoolean("playing"))
            assertFalse(phone.state().has("buffering"))
        } finally {
            PlayerEvents.held = null
        }
    }

    @Test fun theVolumeIconSaysThatAPhoneTookTheTelevisionsSoundOut() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val audio = app.getSystemService(android.media.AudioManager::class.java)
        assertNotNull(bar("Volume"))
        FinderHost.shown = java.lang.ref.WeakReference(phone)
        val remote = TvRemote(app, {}, { _, _ -> })
        try {
            remote.phones(true)
            audio.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.ADJUST_MUTE, 0)
            remote.receive(JSONObject("""{"type":"submit"}"""))
            assertNotNull(bar("Volume, mudo"))
            audio.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.ADJUST_UNMUTE, 0)
            remote.receive(JSONObject("""{"type":"submit"}"""))
            assertNotNull(bar("Volume"))
        } finally {
            remote.phones(false)
            FinderHost.shown = null
        }
    }

    @Test fun castKeepsTheTelevisionChooserAndViewers() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        phone.receive(phone.state().put("type", "start").put("film", "tt9000102")
            .put("chooser", "teo").put("attendees", org.json.JSONArray().put("teo")))
        assertEquals("tt9000102", phone.request.getString("film"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
    }

    @Test fun castStartsAnEpisodeWithOnlyTheTelevisionGroup() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        val command = phone.state().put("type", "start").put("film", "tt9050703")
            .put("episodeId", "tt9050733").put("season", 2).put("episode", 1)
        phone.receive(command)
        assertEquals("tt9050733", phone.request.getString("episodeId"))
        assertEquals(2, phone.request.getInt("season"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
    }

    @Test fun exhaustedCastAcceptsAnotherTitleButNeverTheOriginalInvitation() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["iara"]}""")
        val first = phone.state().put("type", "start").put("film", "tt9000102")
        phone.receive(first)
        phone.answer(null)
        val fresh = phone.state()
        assertEquals("ready", fresh.getString("type"))
        phone.receive(first.put("film", "tt9000103"))
        assertEquals("tt9000102", phone.request.getString("film"))
        phone.receive(fresh.put("type", "start").put("film", "tt9000101"))
        assertEquals("tt9000101", phone.request.getString("film"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun revokedTelevisionStopsAndIgnoresThePendingFallback() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        phone.answer(source(1))
        assertTrue(player.playWhenReady)
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        phone.store.revoke("fixture")
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
        assertTrue(phone.isFinishing)
        assertEquals(0, phone.request.getInt("from"))
    }

    @Config(shadows = [PausedTitle::class])
    @Test fun remoteSourceAndTrackReportsFollowPreparedMedia() {
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","chooser":"iara","attendees":["bruno","iara"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        assertEquals(2160, phone.request.getInt("maxResolution"))
        phone.answer(source(1).put("resolution",720).put("nextEpisode", JSONObject("""{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}""")))
        val view = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single()
        val media = view.player as androidx.media3.exoplayer.ExoPlayer
        // Drain real Media3 callbacks without playing through to the next-episode countdown.
        val main = shadowOf(Looper.getMainLooper()) as ShadowPausedLooper
        val deadline = TimeSource.Monotonic.markNow() + 5.seconds
        while (media.playbackState != Player.STATE_READY || media.currentTracks.groups.isEmpty()) {
            val remaining = -deadline.elapsedNow()
            assertTrue("Media3 did not prepare the silent track", remaining.isPositive())
            main.poll(remaining.inWholeMilliseconds.coerceAtLeast(1))
            main.idle()
        }
        assertFalse(media.playWhenReady)
        assertEquals("720p", qualityOnScreen())
        pickQuality("1080p")
        assertEquals(1080, phone.request.getInt("exactQuality"))
        assertEquals(2160, phone.request.getInt("maxResolution"))
        assertEquals("tt9050713", phone.request.getString("episodeId"))
        phone.answer(null)
        assertSame(media, view.player)
        assertFalse(media.playWhenReady)
        val actual = phone.state()
        assertEquals("state", actual.getString("type"))
        assertEquals("tt9050713", actual.getString("episodeId"))
        assertTrue(actual.getBoolean("hasNext"))
        assertEquals("[1,2]", actual.getJSONArray("sources").toString())
        assertEquals(1, actual.getInt("selectedAudio"))
        phone.receive(actual.put("type","audio").put("value",1))
        assertTrue(media.trackSelectionParameters.overrides.isNotEmpty())
        phone.receive(phone.state().put("type","source").put("value",2))
        assertEquals(1, phone.request.getInt("from"))
        assertEquals(1, phone.state().getInt("source"))
        phone.answer(null)
        assertSame(media,view.player)
        assertEquals(1,phone.state().getInt("source"))
        phone.finish()
    }

    private fun openEpisode() {
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","title":"Vila Serena","downloadName":"Bruno","chooser":"iara","attendees":["bruno","iara"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        assertEquals("iara", phone.request.getString("chooser"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun floatingActionsControlTheActiveEpisodeAcrossQualityChanges() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE, true)
        fun episodeFile(n: Int, height: Int) = source(n).put("resolution", height)
            .put("originalAudio", org.json.JSONArray().put("pt")).put("audio", org.json.JSONArray().put("pt"))
        intent.putExtra("post", true).putExtra("source", episodeFile(1, 1080).toString())
        openEpisode()
        settle()
        phone.intent.putExtra("post", false)
        ready()
        val first = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
        pickQuality("720p")
        val next = episodeFile(2, 720)
        fun selected(format: Format) = Tracks.Group(TrackGroup(format), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))
        PlayerEvents.tracks = mapOf(next.getString("url") to Tracks(listOf(
            selected(Format.Builder().setSampleMimeType("video/avc").setWidth(1280).setHeight(720).build()),
            selected(Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage("pt").build())
        )))
        try {
            phone.answer(next)
            takes()
            ready()
        } finally {
            PlayerEvents.tracks = emptyMap()
        }
        val current = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
        assertNotSame(first, current)
        assertFalse(current.playWhenReady)
        bar("Opções").performClick()
        screen.allViews.single { it.isShown && it.tag == "menu:Janela flutuante" }.performClick()
        val writes = mutableListOf<JSONObject>()
        phone.saveEpisode = { body ->
            writes.add(body)
            if (writes.size == 1) throw java.io.IOException()
            val revisions = if (body.getInt("position") == 13000) "[3,6]" else "[4,7]"
            JSONObject().put("position", body.getInt("position")).put("revisions", org.json.JSONArray(revisions)).toString()
        }
        current.seekTo(13000)
        controller.pause()
        phone.onPictureInPictureModeChanged(true, phone.resources.configuration)
        for (playing in listOf(true, false)) {
            phone.params.actions.single().actionIntent.send()
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(playing, current.playWhenReady)
        }
        phone.onPictureInPictureModeChanged(false, phone.resources.configuration)
        controller.resume()
        current.seekTo(21000)
        phone.finish()
        controller.pause().stop()
        phone.worker.runAll()
        assertEquals(listOf(13000, 13000, 21000), writes.map { it.getInt("position") })
        assertEquals(writes.first().getString("checkpoint"), writes[1].getString("checkpoint"))
        assertEquals("[3,6]", writes.last().getJSONArray("revisions").toString())
    }

    // Paused: a playing fixture moves the position these compare.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun phonePicksAnEpisodeFromThePlayer() = pickEpisode()

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun tvPicksAnEpisodeFromThePlayer() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", true)
        pickEpisode()
    }

    private fun pickEpisode() {
        val episodes = org.json.JSONArray("""[
            {"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1","label":"T2E1 · Inverno","current":true},
            {"episode":"tt9050714","season":3,"number":1,"title":"Verão","code":"T3E1","label":"T3E1 · Verão","current":false},
            {"episode":"tt9050715","season":3,"number":2,"title":"Fim","code":"T3E2","label":"T3E2 · Fim","current":false,"unavailable":true}
        ]""")
        intent.putExtra("post", true).putExtra("source", source(1).put("allEpisodes", episodes).toString())
        openEpisode()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        ready()
        player.seekTo(13000)
        assertTrue(bar("Episódios").isShown)
        bar("Episódios").performClick()
        assertTrue(shownButton("T2E1 · Inverno").isSelected)
        shownButton("›").performClick()
        assertFalse(shownButton("T3E2 · Fim · Indisponível").isEnabled)
        assertEquals(13000L, player.currentPosition)
        closePanel()
        bar("Episódios").performClick()
        shownButton("T2E1 · Inverno").performClick()
        assertEquals(1, phone.resolutions)
        bar("Episódios").performClick()
        shownButton("›").performClick()
        shownButton("T3E1 · Verão").performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        val saved = phone.posts.single { it.first == "posicao" && it.second.has("position") }.second
        assertEquals("tt9050713", saved.getString("episodeId"))
        assertEquals(13000, saved.getInt("position"))
        assertEquals(2, phone.resolutions)
        assertEquals("home", phone.request.getString("household"))
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun theCountStopsWhenTheNextEpisodeIsStillToAir() = countWithDay("tt9050714", advances = false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun theCountGoesOnWhenNobodyKnowsTheNextEpisodesDay() = countWithDay(null, advances = true)

    /** The day was not known as the episode opened; at its end the site says that [stillToAir] waits. */
    private fun countWithDay(stillToAir: String?, advances: Boolean) {
        intent.putExtra("navigation", JSONObject().putOpt("stillToAir", stillToAir).toString())
        finishEpisode()
        phone.worker.runAll()
        val main = shadowOf(Looper.getMainLooper())
        main.idleFor(java.time.Duration.ofSeconds(11))
        assertEquals(if (advances) 2 else 1, phone.resolutions)
        if (!advances) assertTrue(phone.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>()
            .any { it.isShown && it.text == "Reproduzir agora T2E2" })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeCountsDownOnceItsDayArrives() {
        endWithheld(aired)
        assertTrue(phone.state().getBoolean("countdown"))
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(10))
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        assertEquals(2, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvCountsDownToAWithheldEpisodeOnceItsDayArrives() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", true)
        aWithheldEpisodeCountsDownOnceItsDayArrives()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeStillToAirStaysWithheld() {
        endWithheld(future)
        staysWithheld()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeStaysSoWhenTheSiteFails() {
        intent.putExtra("status", 500)
        endWithheld(aired)
        staysWithheld()
        assertTrue(phone.trace.steps().toString().contains("next_day"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeStaysSoWhenTheAnswerIsSlow() {
        endWithheld(aired, answers = false)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        phone.worker.runAll()
        staysWithheld()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aReplayDropsTheAnswerAboutTheWithheldEpisode() {
        endWithheld(aired, answers = false)
        screen.allViews.filterIsInstance<Button>().single { it.contentDescription == "Reproduzir" }.performClick()
        phone.worker.runAll()
        staysWithheld()
    }

    // She has a panel open, or opens it while the site is asked: the offer comes all the same.
    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeIsOfferedOverAnOpenPanel() {
        endWithheld(aired, answers = false)
        bar("Legenda").performClick()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(phone.state().getBoolean("countdown"))
    }

    // Media3 tells the end twice, and the second is a report: an idle there takes the title from the remote.
    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aRemoteKeepsTheTitleWhileTheSiteIsAsked() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", true)
        endWithheld(future, answers = false)
        val asking = phone.state()
        assertEquals("state", asking.getString("type"))
        assertFalse(asking.getBoolean("playing"))
        assertFalse(asking.getBoolean("countdown"))
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(phone.state().has("countdown"))
    }

    // The day turns between the credits and the end: each asks once.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aWithheldEpisodeIsAskedAtTheCreditsAndAgainAtTheEnd() {
        intent.putExtra("navigation", future)
        openEpisode()
        phone.answer(source(1).put("stillToAir", "tt9050714").put("markers", JSONObject("""{"credits":{"start":50,"end":60}}""")))
        ready()
        at(player, 12000, playing = true)
        phone.worker.runAll()
        assertEquals(0, navigations())
        repeat(3) { at(player, 51000L + it * 1000, playing = true) }
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, navigations())
        assertFalse(phone.state().has("countdown"))
        intent.putExtra("navigation", aired)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, navigations())
        assertTrue(phone.state().getBoolean("countdown"))
    }

    private val future = """{"stillToAir":"tt9050714"}"""
    private val aired = """{"nextEpisode":{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2","airDate":"2026-11-21","today":"2026-11-21"}}"""
    private fun navigations() = phone.posts.count { it.second.optBoolean("navigationOnly") }

    /** The episode ends with the next one withheld as it opened; the site then says [navigation]. */
    private fun endWithheld(navigation: String, answers: Boolean = true) {
        intent.putExtra("navigation", navigation)
        openEpisode()
        phone.answer(source(1).put("stillToAir", "tt9050714"))
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        phone.worker.runAll()
        assertEquals(0, navigations())
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        if (!answers) return
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, navigations())
    }

    private fun staysWithheld() {
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        assertFalse(phone.state().has("countdown"))
        assertEquals(1, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun gapRequiresExplicitSkipEvenAfterTheTimerAndMediaNext() {
        openEpisode()
        val next = JSONObject("""{"episode":"tt9050716","season":2,"number":4,"title":"Fim","code":"T2E4","missing":{"episode":"tt9050714","season":2,"number":2,"code":"T2E2","title":"O Farol"}}""")
        phone.answer(source(1).put("nextEpisode", next))
        ready()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        val content = phone.findViewById<ViewGroup>(android.R.id.content)
        fun action(label: String) = content.allViews.filterIsInstance<Button>().single { it.isShown && it.text == label }
        action("Cancelar").performClick()
        phone.dispatchKeyEvent(android.view.KeyEvent(0, android.view.KeyEvent.KEYCODE_MEDIA_NEXT))
        assertEquals(1, phone.resolutions)
        action("Pular para T2E4").performClick()
        phone.worker.runAll()
        assertEquals("tt9050716", phone.request.getString("episodeId"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun conversationKeepsTheNextEpisodeAvailable() {
        val opened = mutableListOf<JSONObject>()
        PlaybackSettingsLink.details = { opened += JSONObject(it) }
        try {
            finishEpisode()
            val buttons = phone.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>().filter { it.isShown }
            assertTrue(buttons.any { it.text == "Reproduzir agora T2E2" })
            buttons.single { it.text == "Comentários" }.performClick()
            assertEquals("T2E1", opened.single().getString("code"))
            assertEquals("tt9050701", opened.single().getString("film"))
            assertTrue(opened.single().getBoolean("conversation"))
        } finally {
            PlaybackSettingsLink.details = null
        }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun conversationIsAvailableBeforeTheCreditsCountdownAdvances() {
        PlaybackSettingsLink.details = {}
        try {
            val media = markedEpisode("""{"credits":{"start":50,"end":60}}""")
            at(media, 51000, playing = true)
            assertTrue(phone.state().getBoolean("countdown"))
            val buttons = phone.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>().filter { it.isShown }
            assertTrue(buttons.any { it.text == "Comentários" })
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
            assertEquals(1, buttons.count { it.text == "Comentários" })
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(10))
            assertEquals("tt9050714", phone.request.getString("episodeId"))
        } finally {
            PlaybackSettingsLink.details = null
        }
    }

    private fun finishEpisode(paused: Boolean = false): Player.Listener {
        openEpisode()
        val next = JSONObject("""{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")
        phone.answer(source(1).put("nextEpisode", next))
        val events = PlayerEvents.listener
        events.onPlaybackStateChanged(Player.STATE_READY)
        if (paused) controller.pause()
        events.onPlaybackStateChanged(Player.STATE_ENDED)
        return events
    }

    /** Only what she presses may be downloaded for her without the account's list (#4669). */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theNextEpisodeOfTheCountdownIsNoneThatShePressedFor() {
        finishEpisode()
        assertEquals(true, phone.request.opt("pressed"))
        assertTrue(phone.state().getBoolean("countdown"))
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        assertFalse(phone.request.has("pressed"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theNextEpisodeShePressesDuringTheCountdownIsPressed() {
        finishEpisode()
        phone.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>()
            .single { it.isShown && it.text == "Reproduzir agora T2E2" }.performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        assertEquals(true, phone.request.opt("pressed"))
    }

    /** An episode whose resolver answer carries IntroDB's Marcadores (#1946), playing. */
    private fun markedEpisode(markers: String?): Player {
        openEpisode()
        val next = JSONObject("""{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")
        phone.answer(source(1).put("nextEpisode", next).apply { if (markers != null) put("markers", JSONObject(markers)) })
        ready()
        return player
    }

    /** The title at `ms`, and playing when `playing`: the ticker reads where it is. */
    private fun at(media: Player, ms: Long, playing: Boolean = false) {
        media.seekTo(ms)
        media.playWhenReady = playing
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(600))
    }

    private fun shownButtons() = screen.allViews.filterIsInstance<Button>().filter { it.isShown }.map { it.text.toString() }.toList()

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun introDbMarkersSkipTheIntroAndOfferTheNextEpisodeAtTheCredits() {
        val media = markedEpisode("""{"recap":{"start":0,"end":8.5},"intro":{"start":10,"end":30},"credits":{"start":50,"end":60}}""")
        at(media, 1000)
        assertTrue(shownButtons().contains("Pular resumo"))
        at(media, 12000)
        screen.allViews.filterIsInstance<Button>().single { it.isShown && it.text == "Pular abertura" }.performClick()
        assertEquals(30000L, media.currentPosition)
        at(media, 31000)
        assertFalse(shownButtons().any { it.startsWith("Pular") })
        assertFalse(phone.state().has("countdown"))
        // Before the activity hears of any end: the credits offer it.
        at(media, 51000, playing = true)
        assertTrue(phone.state().getBoolean("countdown"))
        // The end keeps the countdown the credits started.
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(10))
        assertEquals(2, phone.resolutions)
        assertEquals("tt9050714", phone.request.getString("episodeId"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun anEpisodeWithoutMarkersShowsNoSkipAndWaitsForTheEnd() {
        val media = markedEpisode(null)
        for (ms in listOf(1000L, 12000L, 51000L)) {
            at(media, ms, playing = true)
            assertFalse(shownButtons().any { it.startsWith("Pular") })
        }
        assertFalse(phone.state().has("countdown"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun endedAfterPauseCannotStartAnotherEpisode() {
        finishEpisode(paused = true)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        assertEquals(1, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun nativeReplayBufferingAtExpiryStopsTheOffer() {
        val events = finishEpisode()
        val main = shadowOf(Looper.getMainLooper())
        main.idleFor(java.time.Duration.ofMillis(9999))
        events.onPlaybackStateChanged(Player.STATE_BUFFERING)
        assertFalse(phone.state().has("countdown"))
        main.idleFor(java.time.Duration.ofSeconds(1))
        assertEquals(1, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvReplayClearsTheOfferBeforeMedia3Responds() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", true)
        finishEpisode()
        val main = shadowOf(Looper.getMainLooper())
        main.idleFor(java.time.Duration.ofMillis(9999))
        screen.allViews.filterIsInstance<Button>().single { it.contentDescription == "Reproduzir" }.performClick()
        assertFalse(phone.state().has("countdown"))
        main.idleFor(java.time.Duration.ofSeconds(1))
        assertEquals(1, phone.resolutions)
    }

    // Paused: a playing title may already be in its credits at READY, which saves the completion once more.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun reconnectAfterExpiryRecoversOnlyGroupHistoryOnce() {
        intent.putExtra("post", true)
        openEpisode()
        val main = shadowOf(Looper.getMainLooper())
        fun drain() { phone.worker.runAll(); main.idle() }
        drain()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        drain()
        assertTrue(phone.posts.last { it.first != "resolver" }.second.getBoolean("completed"))
        assertTrue(phone.state().getBoolean("countdown"))
        main.idleFor(java.time.Duration.ofSeconds(10))
        drain()
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        phone.historyOffline = false
        val manager = phone.getSystemService(android.net.ConnectivityManager::class.java)!!
        repeat(2) {
            shadowOf(manager).networkCallbacks.forEach { it.onAvailable(manager.activeNetwork!!) }
            main.idle()
            drain()
        }
        val history = phone.posts.filter { it.first == "episodio-visto" }.single().second
        assertEquals("tt9050701", history.getString("show"))
        assertEquals("tt9050713", history.getString("episode"))
        assertEquals("""["bruno","iara"]""", history.getJSONArray("attendees").toString())
        // The finished episode's completion is sent once and retried once; the next one saves at each reconnect.
        assertEquals(2, phone.posts.count { it.first == "posicao" && it.second.has("position") && it.second.getString("episodeId") == "tt9050713" })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun remoteCancellationThenManualNextUsesTheOriginalGroupOnce() = advance(cancel = true)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun remoteNextAndExpiryCannotSkipTheSuccessor() = advance(cancel = false)

    private fun advance(cancel: Boolean) {
        openEpisode()
        assertTrue(phone.request.getBoolean("successor"))
        val next = JSONObject("""{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}""")
        phone.answer(source(1).put("nextEpisode", next))
        val events = PlayerEvents.listener
        events.onPlaybackStateChanged(Player.STATE_READY)
        val stale = phone.state().put("type", "next")
        events.onPlaybackStateChanged(Player.STATE_ENDED)
        phone.receive(stale)
        val offer = phone.state()
        assertTrue(offer.getBoolean("countdown"))
        val main = shadowOf(Looper.getMainLooper())
        if (cancel) {
            phone.receive(offer.put("type", "cancel"))
            main.idleFor(java.time.Duration.ofSeconds(11))
            assertFalse(phone.state().getBoolean("countdown"))
            assertEquals(1, phone.resolutions)
        } else main.idleFor(java.time.Duration.ofMillis(9999))
        val command = phone.state().put("type", "next")
        phone.receive(command)
        main.idleFor(java.time.Duration.ofSeconds(1))
        phone.receive(command)
        events.onPlaybackStateChanged(Player.STATE_ENDED)
        assertEquals(2, phone.resolutions)
        assertEquals("tt9050714", phone.request.getString("episodeId"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class])
    @Test fun removingAnEpisodeViewerReleasesMedia3() {
        openEpisode()
        phone.answer(source(1))
        val view = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single()
        assertTrue(view.player!!.playWhenReady)
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(view.player)
        assertNull(view.parent)
        assertTrue(phone.isFinishing)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aQualityShePicksIsAskedForInPlaceOfTheLastFile() {
        val last = "a".repeat(64)
        phone.store.saveLastFile("bruno", "tt9000101", last, false)
        // The player asked before the file was kept: its next request is the first to know of it.
        phone.answer(source(1).put("resolution", 1080))
        ready()
        error()
        assertEquals(last, phone.request.getString("preferredFile"))
        assertFalse(phone.request.has("exactQuality"))
        phone.answer(source(2).put("resolution", 1080))
        ready()
        pickQuality("4K")
        assertEquals(2160, phone.request.getInt("exactQuality"))
        assertTrue(phone.request.getBoolean("anyAudio"))
        assertTrue(phone.request.getBoolean("pickedQuality"))
        assertEquals(2160, phone.request.getInt("resolution"))
        assertFalse(phone.request.has("preferredFile"))
        phone.answer(source(1).put("resolution", 2160))
        takes()
        ready()
        pickQuality("Automática")
        assertFalse(phone.request.has("exactQuality"))
        assertFalse(phone.request.getBoolean("pickedQuality"))
        assertFalse(phone.request.has("anyAudio"))
        assertFalse(phone.request.has("preferredFile"))
        phone.finish()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun qualityAndSourceShareTheCursorAndReturnTheLastPausedFilm() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        assertEquals("iara", phone.request.getString("chooser"))
        fun clip(n: Int, height: Int) = source(n).put("resolution", height)
        assertTrue(phone.request.getBoolean("sources"))
        assertEquals(2160, phone.request.getInt("maxResolution"))
        phone.answer(clip(1, 1080))
        ready()
        // The ceiling stays, and the quality is asked for beside it (#3653).
        pickQuality("720p")
        assertEquals(720, phone.request.getInt("exactQuality"))
        assertEquals(2160, phone.request.getInt("maxResolution"))
        assertEquals(0, phone.request.getInt("from"))
        assertTrue(phone.request.getBoolean("pickedQuality"))
        assertEquals(720, phone.request.getInt("resolution"))
        assertTrue(player.playWhenReady)
        pauseAtSeventeenSeconds()
        phone.answer(clip(2, 720))
        takes()
        assertEquals(17000L, player.currentPosition)
        ready()
        assertEquals("Fonte 2", sourceOnScreen())
        assertEquals("720p", qualityOnScreen())
        switch()
        assertEquals(0, phone.request.getInt("from"))
        assertEquals(720, phone.request.getInt("exactQuality"))
        phone.answer(clip(1, 720))
        takes()
        ready()
        assertEquals("720p", qualityOnScreen())
        assertFalse(player.playWhenReady)
        phone.finish()
        val result = JSONObject(shadowOf(phone).resultIntent.getStringExtra("playback")!!)
        assertEquals("iara", result.getString("person"))
        assertEquals(17000, result.getInt("position"))
        assertEquals(720, result.getInt("resolution"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun thePhoneHandsBackTheHeightThatPlayedFromTheSourceDetails() = checkPlayedHeight(television = false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun theTvHandsBackThePlayedHeightAsThePhoneDoes() = checkPlayedHeight(television = true)

    /**
     * Continuar asks for the height that played (#2189). The resolver says it only in `sourceDetails` since
     * Qualidade became a cap, and the TV hands it back as the phone does.
     */
    private fun checkPlayedHeight(television: Boolean) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", television)
        phone.answer(source(2).put("sourceDetails", org.json.JSONArray("""[{"next":1,"resolution":48},{"next":2,"resolution":96}]""")))
        ready()
        player.seekTo(21000)
        player.pause()
        phone.finish()
        val result = JSONObject(shadowOf(phone).resultIntent.getStringExtra("playback")!!)
        assertEquals(21000, result.getInt("position"))
        assertEquals(96, result.getInt("resolution"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun backDuringPreparationReturnsTheLastWorkingPositionAndQuality() {
        fun clip(n: Int, height: Int) = source(n).put("resolution", height)
        phone.answer(clip(1, 1080))
        ready()
        player.seekTo(13000)
        player.pause()
        pickQuality("720p")
        phone.answer(clip(2, 720))
        takes()
        // The replacement can still report zero before it is ready.
        player.seekTo(0)
        phone.finish()
        val result = JSONObject(shadowOf(phone).resultIntent.getStringExtra("playback")!!)
        assertEquals(13000, result.getInt("position"))
        assertEquals(1080, result.getInt("resolution"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun completingDuringASwitchDiscardsTheLateSource() {
        start()
        switch()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        phone.answer(source(2))
        assertEquals("https://fixture.test/1", player.url)
        assertEquals("idle", phone.state().getString("type"))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun unavailableOrMalformedResolutionKeepsThePreparedSource() {
        start()
        val playing = player
        for (response in listOf(null, source(2).put("url", "invalid"), JSONObject())) {
            switch()
            phone.answer(response)
            assertSame(playing, player)
            assertTrue(player.playWhenReady)
            assertEquals("https://fixture.test/1", player.url)
            assertEquals("Fonte 1", sourceOnScreen())
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun unplayableReplacementRestoresThePreviousSourceAtTheLatestPause() {
        start()
        switch()
        pauseAtSeventeenSeconds()
        phone.answer(source(2))
        error()
        assertEquals("https://fixture.test/1", player.url)
        assertFalse(player.playWhenReady)
        assertEquals(17000L, player.currentPosition)
    }

    private fun startWithSubtitles() {
        val viewing = JSONObject(intent.getStringExtra("viewing")!!)
        intent.putExtra("viewing", viewing.put("playbackProfile", JSONObject()
            .put("subtitleLanguage", "pt-BR").put("subtitlesOnlyWhenAudioDiffers", true)
            .put("subtitleSize", "medium").put("subtitleStyle", "white")).toString())
        start()
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun replacementThatFailsBeforeItsFirstFrameRestoresThePausedSource() {
        startWithSubtitles()
        switch()
        pauseAtSeventeenSeconds()
        phone.answer(source(2))
        takes()
        ready()
        val original = phone.readsByUrl.getValue("https://fixture.test/1")
        val replacement = phone.readsByUrl.getValue("https://fixture.test/2")
        error()
        assertFalse(original.cancelled)
        assertTrue(replacement.cancelled)
        assertEquals("https://fixture.test/1", player.url)
        assertFalse(player.playWhenReady)
        assertEquals(17000L, player.currentPosition)
        ready()
        assertEquals("Fonte 1", sourceOnScreen())
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneKeepsTheRenderedManualChoice() = manualChoice(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvKeepsTheRenderedManualChoice() = manualChoice(true)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun manualSwitchKeepsTheWinnerWithTheSameUrl() = manualChoice(false, 1)

    private fun manualChoice(tv: Boolean, link: Int = 2) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        startWithSubtitles()
        switch()
        assertTrue(phone.request.getBoolean("manual"))
        val original = phone.readsByUrl.getValue("https://fixture.test/1")
        phone.answer(source(2).put("url", "https://fixture.test/$link").put("sources", org.json.JSONArray("[1,2,3]")))
        takes()
        ready()
        val winner = phone.readsByUrl.getValue("https://fixture.test/$link")
        assertNotSame(original, winner)
        assertFalse(original.cancelled)
        PlayerEvents.listener.onRenderedFirstFrame()
        assertTrue(original.cancelled)
        assertFalse(winner.cancelled)
        unplayable()
        assertEquals(2, phone.resolutions)
        shownButton("Trocar fonte")
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun failureImmediatelyAfterPauseKeepsThePauseDuringFallback() {
        start()
        player.pause()
        error()
        phone.answer(source(2))
        assertEquals("https://fixture.test/2", player.url)
        assertFalse(player.playWhenReady)
        assertEquals(13000L, player.currentPosition)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun remotePauseBeforeTheNextSampleSurvivesAnImmediateError() {
        phone.answer(source(1))
        ready()
        player.seekTo(13000)
        phone.receive(phone.state().put("type", "pause"))
        assertFalse(player.playWhenReady)
        error()
        phone.answer(source(2))
        assertFalse(player.playWhenReady)
        assertEquals(13000L, player.currentPosition)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneRetriesWithoutTheFailedFile() = retryAfterMediaFailure(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvRetriesWithoutTheFailedFile() = retryAfterMediaFailure(true)

    private fun retryAfterMediaFailure(television: Boolean) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", television)
        phone.answer(source(2).put("fileId", "broken").put("linkId", "opaque").put("rejectedFiles", org.json.JSONArray("""["refused"]""")))
        ready()
        player.seekTo(13000)
        unplayable()
        assertEquals("""["refused","broken"]""", phone.request.getJSONArray("failedFiles").toString())
        phone.answer(JSONObject("""{"error":"provider_unavailable","status":502,"failures":{"dead":"no_source"}}"""))
        shownButton("Tentar novamente").performClick()
        assertEquals("""["refused","broken","dead"]""", phone.request.getJSONArray("failedFiles").toString())
        assertEquals("""["opaque"]""", phone.request.getJSONArray("links").toString())
        phone.answer(source(1).put("fileId", "backup"))
        ready()
        assertEquals("https://fixture.test/1", player.url)
        assertEquals(13000L, player.currentPosition)
        assertEquals(3, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneExhaustion() = boundary(false, true)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvExhaustion() = boundary(true, true)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun phoneAttemptLimit() = boundary(false, false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun tvAttemptLimit() = boundary(true, false)

    private fun boundary(tv: Boolean, exhausted: Boolean) {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        val packages = shadowOf(app.packageManager)
        packages.setSystemFeature("amazon.hardware.fire_tv", tv)
        if (!exhausted) {
            val component = android.content.ComponentName("org.videolan.vlc", "Player")
            packages.addActivityIfNotPresent(component)
            packages.addIntentFilterForActivity(component, android.content.IntentFilter(Intent.ACTION_VIEW).apply {
                addCategory(Intent.CATEGORY_DEFAULT)
                addDataScheme("https")
                addDataType("video/*")
            })
        }
        start()
        unplayable()
        if (exhausted) phone.answer(JSONObject("""{"error":"no_source"}"""))
        else {
            phone.answer(source(2))
            ready()
            unplayable()
            shownButton("Abrir no VLC").performClick()
            assertEquals("https://fixture.test/2", shadowOf(app).nextStartedActivity.dataString)
        }
        if (exhausted) assertFalse(shownButtons().contains("Abrir no VLC"))
        assertEquals(2, phone.resolutions)
        // With nothing to play the bar is away: Opções, behind the sources, still leads to the qualities and the report.
        shownButton("Trocar fonte").performClick()
        screen.allViews.single { it.isShown && it.contentDescription == "Voltar ao menu" }.performClick()
        for (row in listOf("Qualidade", "Relatar problema")) assertTrue(row, screen.allViews.any { it.isShown && it.tag == "menu:$row" })
        screen.allViews.single { it.isShown && it.tag == "menu:Fonte" }.performClick()
        val n = if (exhausted) 1 else 2
        sourceCards().single { it.contentDescription.startsWith("Fonte $n") }.performClick()
        assertTrue(phone.request.getBoolean("manual"))
        assertEquals(n - 1, phone.request.getInt("from"))
        phone.answer(source(n))
        ready()
        assertEquals(13000L, player.currentPosition)
        unplayable()
        assertEquals(3, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun resolverFailureLeavesEveryFileEligible() {
        phone.answer(JSONObject("""{"error":"gateway_error","status":502}"""))
        shownButton("Tentar novamente").performClick()
        assertEquals(0, phone.request.getJSONArray("failedFiles").length())
        phone.answer(source(1).put("fileId", "first"))
        ready()
        assertEquals("https://fixture.test/1", player.url)
        assertEquals(2, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun automaticReplacementMayMoveBeforeTheFailedFileAndReachAThirdFile() {
        phone.answer(source(2).put("fileId", "broken").put("remaining", 2))
        ready()
        error()
        phone.answer(source(1).put("fileId", "backup").put("remaining", 1))
        ready()
        assertEquals("https://fixture.test/1", player.url)
        error()
        assertEquals(3, phone.resolutions)
        phone.answer(source(3).put("sources", org.json.JSONArray("[1,2,3]")).put("fileId", "third").put("remaining", 0))
        ready()
        assertEquals("https://fixture.test/3", player.url)
        error()
        assertEquals(3, phone.resolutions)
    }

    @Test fun phoneCancelDuringResolutionIgnoresTheLateAnswer() = cancelDuringResolution(false)

    @Test fun tvCancelDuringResolutionIgnoresTheLateAnswer() = cancelDuringResolution(true)

    private fun cancelDuringResolution(tv: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", tv)
        phone.answer(JSONObject("""{"advance":{"next":1,"fileId":"blocked","reason":"file_restricted","remaining":2}}"""))
        assertEquals("""["blocked"]""", phone.request.getJSONArray("failedFiles").toString())
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("tentativa 2") })
        val cancel = shownButton("Cancelar")
        if (tv) {
            // The first OK starts the game and the next one plays it; an arrow ends it, and then OK is Cancelar's.
            assertTrue(screen.allViews.filterIsInstance<CutGame>().single().hasFocus())
            press(android.view.KeyEvent.KEYCODE_DPAD_CENTER)
            assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("OK na hora certa") })
            press(android.view.KeyEvent.KEYCODE_DPAD_CENTER)
            assertFalse(phone.isFinishing)
            assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("Sequência") })
            press(android.view.KeyEvent.KEYCODE_DPAD_DOWN)
            assertTrue(cancel.hasFocus())
            press(android.view.KeyEvent.KEYCODE_DPAD_CENTER)
        } else cancel.performClick()
        phone.answer(source(2))
        assertTrue(phone.isFinishing)
        assertEquals(2, phone.resolutions)
    }

    @org.robolectric.annotation.Implements(StallWatch::class)
    class Stalled {
        @org.robolectric.annotation.Implementation
        fun stalled(now: Long, at: Long, end: Long, waiting: Boolean, others: Boolean, arrived: Long, carries: Boolean) = true
    }

    @org.robolectric.annotation.Implements(FinderRequests::class)
    class PendingResolver {
        companion object { var cancelled = false }
        @org.robolectric.annotation.Implementation fun cancelResolution() { cancelled = true }
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class, Stalled::class, PendingResolver::class])
    @Test fun choosingDuringStallRecoveryCancelsTheReplacementAndIgnoresItsReply() {
        PendingResolver.cancelled = false
        start()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
        assertEquals(2, phone.resolutions)
        shownButton("Escolher fonte").performClick()
        assertTrue(PendingResolver.cancelled)
        phone.answer(source(2))
        assertTrue(views.isEmpty())
        assertEquals(2, phone.resolutions)
    }

    /** Fonte 2, chosen by hand after the first one failed, comes with [files] in its list and stops for good. */
    private fun chosenSourceStalls(files: Int) {
        fun answer(n: Int, files: Int) = source(n).put("fileId", "file-$n").put("sources", org.json.JSONArray((1..files).toList()))
            .put("sourceDetails", org.json.JSONArray((1..files).map { JSONObject().put("next", it).put("fileId", "file-$it") }))
        phone.answer(answer(1, 2))
        ready()
        unplayable()
        phone.answer(JSONObject("""{"error":"no_source"}"""))
        shownButton("Trocar fonte").performClick()
        sourceCards().single { it.contentDescription.startsWith("Fonte 2") }.performClick()
        assertTrue(phone.request.getBoolean("manual"))
        phone.answer(answer(2, files))
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class, Stalled::class])
    @Test fun aChosenSourceThatStopsGivesWayToTheOthers() {
        chosenSourceStalls(files = 3)
        assertFalse(phone.request.has("manual"))
        assertEquals(0, phone.request.getInt("from"))
        assertTrue(phone.request.getJSONArray("failedFiles").toString().contains("file-2"))
        assertFalse(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("tentativas automáticas") })
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class, Stalled::class])
    @Test fun aChosenSourceThatStopsWithNoneLeftSaysSo() {
        chosenSourceStalls(files = 2)
        assertTrue(phone.request.getBoolean("manual"))
        // Its own place first, for 2 minutes (#6036).
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(125))
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("parou de avançar") })
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun replacementGatewayAfterMediaFailureIsDistinctFromStart() {
        intent.putExtra("post", true).putExtra("source", source(1).toString())
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        ready()
        phone.intent.putExtra("status", 502).putExtra("source", "<html>private</html>")
        error()
        phone.worker.runAll()
        shadowOf(Looper.getMainLooper()).idle()
        val trace = phone.diagnostics()
        assertEquals(listOf("start", "media", "replacement", "retry"), trace.map { it.operation })
        assertEquals(502, trace.last().status)
        assertEquals("unreadable", trace.last().format)
        assertFalse(Regex("private|fixture|bruno|https|tt9000101").containsMatchIn(trace.toString()))
        phone.finish()
    }

    // Paused: a playing fixture moves the position these compare.
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aBrokenFileOnThePhonePreparesThreeAlternativesAtOnce() = alternativesSideBySide(false)

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aBrokenFileOnTheTvPreparesThreeAlternativesAtOnce() = alternativesSideBySide(true)

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aBrokenFileOnTheAndroidTvPreparesThreeAlternativesAtOnce() {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().getSystemService(android.app.UiModeManager::class.java))
            .setCurrentModeType(android.content.res.Configuration.UI_MODE_TYPE_TELEVISION)
        alternativesSideBySide(true, fire = false)
    }

    /** Runs the main looper until its clock reads [at]: other tasks on it may move the clock as well. */
    private fun idleUntil(at: Long) {
        while (android.os.SystemClock.uptimeMillis() < at)
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(at - android.os.SystemClock.uptimeMillis()))
    }

    /** #2588: the web's race after a broken file, on Media3, with the looper's clock. */
    private fun alternativesSideBySide(tv: Boolean, fire: Boolean = tv) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", fire)
        fun file(n: Int) = n.toString().repeat(64)
        val details = org.json.JSONArray((1..6).map {
            JSONObject().put("next", it).put("fileId", file(it)).put("audio", org.json.JSONArray("[\"pt-BR\"]"))
                .put("unplayable", it == 4)
        })
        fun answer(n: Int) = JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("fileId", file(n))
            .put("sources", org.json.JSONArray("[1,2,3,4,5,6]")).put("sourceDetails", details)
        phone.answer(answer(1))
        assertTrue(phone.request.has("capabilities"))
        assertTrue(phone.request.getJSONObject("capabilities").getBoolean("skipUnplayable"))
        assertTrue(phone.request.getJSONObject("capabilities").has("audio"))
        ready()
        player.seekTo(13000)
        error()
        // The next three files prepare at once, each asked for by its file; the resolver's step waits.
        assertEquals(listOf(file(2), file(3), file(5)), phone.alternatives.map { it.first.getString("expectedFile") })
        assertTrue(phone.alternatives.all { it.first.getBoolean("manual") })
        assertEquals(1, phone.resolutions)
        // Of the bar, which waits over the loading screen, only the quality is a word.
        assertEquals(listOf("Cancelar"), (screen.allViews.filterIsInstance<Button>().filter { it.isShown } - quality()).map { it.text.toString() }
            .filter { it.isNotBlank() }.toList())
        assertEquals("Auto", qualityOnScreen())
        if (tv) assertTrue(screen.allViews.filterIsInstance<CutGame>().single().hasFocus())
        // A file that will not open is replaced by the next.
        phone.alternatives[0].second(JSONObject("""{"error":"no_source"}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(file(6), phone.alternatives[3].first.getString("expectedFile"))
        assertTrue(phone.alternatives[3].first.getJSONArray("failedFiles").toString().contains(file(2)))
        // This play says no language it wants: a worse file ready waits five seconds for the better one.
        val answered = android.os.SystemClock.uptimeMillis()
        phone.alternatives[3].second(answer(6))
        idleUntil(answered + SourceRace.GRACE_MS - 1)
        assertTrue(views.isEmpty())
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text == READY_WAIT })
        idleUntil(answered + SourceRace.GRACE_MS)
        ready()
        assertEquals("https://fixture.test/6", player.url)
        assertEquals(13000L, player.currentPosition)
        // The better file's late answer changes nothing while this one plays.
        phone.alternatives[1].second(answer(3))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("https://fixture.test/6", player.url)
        assertEquals(1, phone.resolutions)
        // This one stops: the other, ready beside it, takes over at the same point (#2780).
        error()
        ready()
        assertEquals("https://fixture.test/3", player.url)
        assertEquals(13000L, player.currentPosition)
        assertEquals(1, phone.resolutions)
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun withOneAlternativeLeftTheResolversStepGoesOn() {
        fun file(n: Int) = n.toString().repeat(64)
        val details = org.json.JSONArray((1..2).map { JSONObject().put("next", it).put("fileId", file(it)) })
        phone.answer(source(1).put("fileId", file(1)).put("sourceDetails", details))
        ready()
        error()
        assertTrue(phone.alternatives.isEmpty())
        assertEquals(2, phone.resolutions)
        assertEquals("""["${file(1)}"]""", phone.request.getJSONArray("failedFiles").toString())
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aProviderFailureDuringTheRaceGoesBackToTheResolversStep() {
        fun file(n: Int) = n.toString().repeat(64)
        val details = org.json.JSONArray((1..3).map { JSONObject().put("next", it).put("fileId", file(it)) })
        phone.answer(source(1).put("fileId", file(1)).put("sources", org.json.JSONArray("[1,2,3]")).put("sourceDetails", details))
        ready()
        unplayable()
        assertEquals(2, phone.alternatives.size)
        phone.alternatives[0].second(JSONObject("""{"error":"invalid_key","status":403}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, phone.resolutions)
        phone.answer(JSONObject("""{"error":"invalid_key","status":403}"""))
        assertTrue(screen.allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains("chave do serviço de debrid") })
        // The other candidate's late answer changes nothing.
        phone.alternatives[1].second(source(3).put("fileId", file(3)))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(views.isEmpty())
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun thePhoneReportsEachFileItPlayedOrTriedOnce() = outcomesOfAPlay(false)

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun theTvReportsEachFileItPlayedOrTriedOnce() = outcomesOfAPlay(true)

    /**
     * #2594, the web's #2576: every resolver request says the device class and the network, and each
     * file handed to Media3 is reported once, played with the time to its first frame or not. The
     * alternatives a failure prepares beside the winner were never played, so they say nothing.
     */
    private fun outcomesOfAPlay(tv: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", tv)
        fun file(n: Int) = n.toString().repeat(64)
        val details = org.json.JSONArray((1..4).map {
            JSONObject().put("next", it).put("fileId", file(it)).put("audio", org.json.JSONArray("[\"pt-BR\"]"))
                .put("addons", org.json.JSONArray(listOf(if (it % 2 == 0) "brazuca" else "torrentio", "comet")))
        })
        fun answer(n: Int) = JSONObject().put("url", "https://fixture.test/$n").put("next", n).put("fileId", file(n))
            .put("linkId", "link-$n").put("sources", org.json.JSONArray("[1,2,3,4]")).put("sourceDetails", details)
        fun outcomes(): List<JSONObject> {
            phone.worker.runAll()
            return phone.posts.filter { it.first == "desfecho" && !it.second.has("stages") }.map { it.second }
        }
        val context = phone.request.getJSONObject("context")
        assertEquals(if (tv) "tv" else "phone", context.getString("device"))
        assertTrue(context.getString("network") in setOf("wifi", "cellular", "wired", "unknown"))
        val asked = android.os.SystemClock.elapsedRealtime()
        idleUntil(android.os.SystemClock.uptimeMillis() + 700)
        phone.answer(answer(1))
        ready()
        PlayerEvents.listener.onRenderedFirstFrame()
        val first = outcomes().single()
        // The play itself is told once it has a frame and enough to go on, stage by stage (#3236).
        val play = phone.posts.map { it.second }.single { it.has("stages") }
        assertEquals(listOf("app", "debrid", context.toString()),
            listOf(play.getString("client"), play.getString("route"), play.getJSONObject("context").toString()))
        val stages = play.getJSONObject("stages")
        assertEquals(setOf("list", "playerReady", "firstFrame"), stages.keys().asSequence().toSet())
        assertTrue(stages.getLong("list") >= 700)
        assertFalse(Regex("1111|fixture|link-|tt9000101|bruno|home").containsMatchIn(play.toString()))
        assertEquals("""{"provider":"torrentio","route":"debrid","context":$context,"played":true}""",
            JSONObject(first.toString()).apply { remove("firstFrame") }.toString())
        assertTrue(first.getLong("firstFrame") >= android.os.SystemClock.elapsedRealtime() - asked - 1)
        // A stall's later failure of a file that already played says nothing more of it.
        error()
        assertEquals(1, outcomes().size)
        // Two alternatives prepare: the one that will not open and the late one never played.
        phone.alternatives[0].second(JSONObject("""{"error":"no_source"}"""))
        shadowOf(Looper.getMainLooper()).idle()
        phone.alternatives[2].second(answer(4))
        idleUntil(android.os.SystemClock.uptimeMillis() + SourceRace.GRACE_MS)
        ready()
        assertTrue(phone.alternatives.all { it.first.getJSONObject("context").toString() == context.toString() })
        phone.alternatives[1].second(answer(3))
        shadowOf(Looper.getMainLooper()).idle()
        // The winner fails before its first frame: not played, and nothing of files 2 and 3.
        error()
        val reports = outcomes()
        assertEquals(listOf(true, false), reports.map { it.getBoolean("played") })
        assertEquals("brazuca", reports[1].getString("provider"))
        assertFalse(reports[1].has("firstFrame"))
        // The play is told once, and the change to file 4 on its own (#3245).
        val told = phone.posts.mapNotNull { it.second.optJSONObject("stages") }
        assertEquals(listOf(false, true), told.map { it.has("switched") })
        for (report in reports) assertFalse(Regex("1111|4444|fixture|link-|tt9000101|bruno|home").containsMatchIn(report.toString()))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun leavingBeforeTheFirstFrameTellsHowLongSheWaited() {
        shadowOf(phone.mainLooper).idleFor(java.time.Duration.ofSeconds(5))
        phone.finish()
        phone.worker.runAll()
        val play = phone.posts.single { it.first == "desfecho" }.second
        val stages = play.getJSONObject("stages")
        assertEquals(setOf("left"), stages.keys().asSequence().toSet())
        assertTrue(play.toString(), stages.getLong("left") >= 5_000)
        assertFalse(Regex("tt9000101|bruno|home").containsMatchIn(play.toString()))
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun aPlayThatFindsNoSourceIsToldAsFailedAndTryingAgainIsAnotherPlay() {
        fun plays(): List<Set<String>> {
            phone.worker.runAll()
            return phone.posts.map { it.second }.filter { it.has("stages") }
                .map { it.getJSONObject("stages").keys().asSequence().toSet() }
        }
        phone.answer(JSONObject("""{"error":"no_source","status":404}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(setOf("failed")), plays())
        shownButton("Tentar novamente").performClick()
        phone.answer(source(1))
        PlayerEvents.listener.onRenderedFirstFrame()
        ready()
        assertEquals(listOf(setOf("failed"), setOf("list", "firstFrame", "playerReady")), plays())
    }

    private fun press(code: Int) {
        for (action in listOf(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP))
            phone.dispatchKeyEvent(android.view.KeyEvent(action, code))
    }

    private fun television() = shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
        .setSystemFeature("amazon.hardware.fire_tv", true)

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun tvPlaybackStartsWithTheFocusOnPlay() {
        television()
        phone.answer(source(1))
        assertTrue(screen.allViews.filterIsInstance<CutGame>().single().hasFocus())
        ready()
        assertTrue(bar("Reproduzir").hasFocus())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun tvPlayPauseOpensTheControlsWithTheFocusOnPlay() {
        television()
        start()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        assertFalse(bar("Reproduzir").isShown)
        press(android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        assertTrue(player.playWhenReady)
        assertTrue(bar("Pausar").hasFocus())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun theEndOfAFilmKeepsTheControlsAndPlayWatchesItAgain() {
        start()
        player.playWhenReady = true
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        val again = bar("Reproduzir")
        assertTrue(again.isShown)
        assertTrue(bar("Opções").isShown)
        assertTrue(screen.allViews.filterIsInstance<android.widget.SeekBar>().any { it.isShown })
        // Skipping on from the end goes nowhere.
        bar("Avançar 10 segundos").performClick()
        assertEquals(13000L, player.currentPosition)
        again.performClick()
        assertEquals(0L, player.currentPosition)
        assertTrue(player.playWhenReady)
        assertEquals(1, phone.resolutions)
    }

    /** What the player asks a link that comes with headers for (#3602), on the phone or the TV: a list and its piece. */
    private fun linkWithHeaders(tv: Boolean) {
        shadowOf(org.robolectric.RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature("amazon.hardware.fire_tv", tv)
        MockWebServer().use { site ->
            site.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest) = MockResponse().setBody(
                    if (request.path != "/film.m3u8") "piece"
                    else "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\none.ts\n#EXT-X-ENDLIST\n")
            }
            val link = "http://localhost:${site.port}/film.m3u8"
            phone.answer(JSONObject("""{"url":"$link","next":1,"headers":{"Referer":"https://site.example/",
                "Origin":"https://site.example","User-Agent":"Player","Authorization":"Bearer key","Cookie":"key","X-Key":"key"}}"""))
            shadowOf(Looper.getMainLooper()).idle()
            for (path in listOf("/film.m3u8", "/one.ts")) {
                val asked = checkNotNull(site.takeRequest(10, java.util.concurrent.TimeUnit.SECONDS)) { path }
                assertEquals(path, asked.path)
                assertEquals("https://site.example/", asked.getHeader("Referer"))
                assertEquals("https://site.example", asked.getHeader("Origin"))
                assertEquals(listOf("Player"), asked.headers.values("User-Agent"))
                for (name in listOf("Authorization", "Cookie", "X-Key")) assertNull(asked.getHeader(name))
            }
            assertTrue(phone.request.getJSONObject("capabilities").getBoolean("linkHeaders"))
            player.stop()
        }
    }

    @Config(shadows = [PlayerEvents::class])
    @Test fun thePhoneSendsALinkOnlyTheHeadersOnTheList() = linkWithHeaders(false)

    @Config(shadows = [PlayerEvents::class])
    @Test fun theTvSendsALinkOnlyTheHeadersOnTheList() = linkWithHeaders(true)

    @Test fun theHeadersOfALinkDoNotGoWithItsSubtitles() {
        MockWebServer().use { finder ->
            finder.enqueue(MockResponse().setBody("WEBVTT"))
            val at = android.net.Uri.parse("http://127.0.0.1:${finder.port}/legendas.vtt")
            val source = VideoCache.linked(org.robolectric.RuntimeEnvironment.getApplication(),
                mapOf("Referer" to "https://site.example/")).createDataSource()
            source.open(androidx.media3.datasource.DataSpec(at))
            source.close()
            assertNull(finder.takeRequest().getHeader("Referer"))
        }
    }
}
