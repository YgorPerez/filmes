package cloud.temestudo.finder

import android.app.AlertDialog
import android.app.Application
import android.content.DialogInterface
import android.content.Intent
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog
import org.robolectric.shadows.ShadowToast

/** Ver na TV (#3768): the phone's player, with the app's pages played by the test. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class])
class HandToTvTest {
    @get:Rule val screens = Screens()

    class Viewing : ViewingActivity() {
        /** The places saved, and whether the site takes them. */
        val saved = mutableListOf<Int>()
        var saves = true
        /** What was asked of the place, and whether the site says it. */
        val asked = mutableListOf<JSONObject>()
        var reads = true
        /** The Relatórios de falha the site took. */
        val reports = mutableListOf<JSONObject>()
        /** The places of a download the site took, and whether it takes them. */
        val synced = mutableListOf<Int>()
        var syncs = true
        /** The title is in 720p, which plays, and in 1080p. */
        private val qualities by lazy { intent.getBooleanExtra("qualities", false) }
        private fun source(n: Int) = """{"url":"https://fixture.test/$n","next":$n,"fileId":"${"$n".repeat(64)}","sources":[1,2],
            "sourceDetails":[{"next":1,"fileId":"${"1".repeat(64)}","resolution":720},{"next":2,"fileId":"${"2".repeat(64)}","resolution":1080}]}"""
        override val requests by lazy {
            FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val body = request.body?.let { sent -> JSONObject(okio.Buffer().also(sent::writeTo).readUtf8()) } ?: JSONObject()
                val answer = when (request.url.pathSegments.last()) {
                    "resolver" -> if (qualities) source(if (body.has("exactQuality")) 2 else 1)
                        else """{"url":"https://fixture.test/1","next":1,"sources":[1]}"""
                    "posicao" -> {
                        asked += body
                        if (!reads) throw java.io.IOException("Offline")
                        if (body.has("revisions")) {
                            if (!saves) throw java.io.IOException("Offline")
                            saved += body.getInt("position")
                        }
                        """{"position":${saved.lastOrNull() ?: 0},"revisions":[${saved.size}]}"""
                    }
                    "falhas" -> """{"automatic":true}""".also { body.optJSONObject("report")?.let(reports::add) }
                    "perfis" -> PEOPLE
                    "sincronizar" -> {
                        if (!syncs) throw java.io.IOException("Offline")
                        synced += body.getInt("position")
                        "{}"
                    }
                    else -> "{}"
                }
                Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body(answer.toResponseBody()).build()
            }.build(), store)
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        companion object {
            const val PEOPLE = """{"household":"home","target":true,"profiles":[{"person":"bruno","name":"Bruno"}]}"""
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private companion object {
        /** One TV with Finder open. */
        const val TVS = """{"step":"tvs","open":true,"choices":[{"route":"finder","id":"aabbccdd","label":"TV da sala · Finder"}]}"""
        const val MOVIE = """{"film":"tt9000102","title":"Maré Baixa","household":"home","attendees":["bruno"]}"""
    }

    private val told = mutableListOf<JSONObject>()
    /** When the network is searched, and when that ends (#4924). */
    private val searches = mutableListOf<String>()

    @Before fun pages() {
        HandToTv.tell = { said ->
            val frame = JSONObject(said)
            val what = frame.getString("do")
            if (what == "search" || what == "searched") searches += what else told += frame
        }
        ShadowToast.reset()
    }
    @After fun noPages() {
        HandToTv.tell = null
        PlayerEvents.at = null
    }

    private lateinit var viewing: Viewing
    /** What the pages, the site and the player still had to do, and then this long. */
    private fun idle(seconds: Long = 0) {
        repeat(3) {
            viewing.worker.runAll()
            shadowOf(Looper.getMainLooper()).idle()
        }
        if (seconds > 0) shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))
    }
    private fun pages(frame: String) {
        HandToTv.player?.invoke(JSONObject(frame))
        idle()
    }
    private fun did() = told.map { it.getString("do") }.also { told.clear() }

    private fun playing(session: String = MOVIE): Viewing {
        viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing", session)).get()
        idle()
        // Without its audio the film plays by the test's clock, and not by the simulated sound's, which runs to the end in
        // a thread of its own and saves the start of the film as her place (#4474).
        viewing.player().run {
            trackSelectionParameters = trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
        }
        prepared()
        viewing.player().seekTo(42_000)
        prepared()
        return viewing
    }
    /** What the player's own thread has to do, done and told. */
    private fun prepared() = repeat(6) {
        val done = CountDownLatch(1)
        Handler((viewing.player() as ExoPlayer).playbackLooper).post { done.countDown() }
        assertTrue(done.await(5, TimeUnit.SECONDS))
        idle()
    }
    private fun Viewing.player() = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
    private fun Viewing.options(): List<String> {
        val controls = window.decorView.allViews.filterIsInstance<PlayerControls>().single()
        controls.panel.close()
        window.decorView.allViews.first { it.contentDescription == "Opções" }.performClick()
        return controls.panel.allViews.filterIsInstance<TextView>().map { it.text.toString() }.toList()
    }
    /** Opens the list of Ver na TV. */
    private fun Viewing.list() {
        options()
        window.decorView.allViews.first { it.tag == "menu:Ver na TV" }.performClick()
        idle()
    }
    private fun rows() = question().listView.adapter.let { list -> List(list.count) { list.getItem(it).toString() } }
    /** Takes the first TV of the list, with the film [playing] or paused. */
    private fun Viewing.send(playing: Boolean = true) {
        list()
        player().playWhenReady = playing
        shadowOf(question()).clickOnItem(0)
        assertFalse(player().playWhenReady)
        idle()
    }
    private fun question(): AlertDialog = ShadowAlertDialog.getLatestAlertDialog()

    @Test fun theRowIsThereOnlyWhileATvIsOpen() {
        val viewing = playing()
        assertEquals(listOf("look"), did())
        assertFalse("Ver na TV" in viewing.options())
        pages(TVS)
        assertTrue("Ver na TV" in viewing.options())
        pages("""{"step":"tvs","open":false}""")
        assertFalse("Ver na TV" in viewing.options())
        val network = viewing.getSystemService(ConnectivityManager::class.java)
        pages(TVS)
        shadowOf(network).setActiveNetworkInfo(null)
        assertFalse("Ver na TV" in viewing.options())
    }

    @Test fun theRowIsThereTooOnceTheSiteSaysThatNoTvIsOpen() {
        val viewing = playing()
        assertFalse("Ver na TV" in viewing.options())
        pages("""{"step":"tvs","open":false,"none":true}""")
        // The guide is in the list, beside the TVs of this network where Finder is closed (#4924).
        assertTrue("Ver na TV" in viewing.options())
        pages("""{"step":"tvs","open":false,"none":false}""")
        assertFalse("Ver na TV" in viewing.options())
    }

    /** Takes the guide, with the film playing. */
    private fun Viewing.guide() {
        pages("""{"step":"tvs","open":false,"none":true,"choices":[{"route":"guide","label":"Finder na sua TV"}]}""")
        did()
        list()
        player().playWhenReady = true
        shadowOf(question()).clickOnItem(0)
        assertFalse(player().playWhenReady)
    }

    @Test fun theGuideOpensOnlyOnceThePlaceIsSaved() {
        val viewing = playing()
        viewing.player().seekTo(50_000)
        prepared()
        viewing.guide()
        // The site does not have the place yet.
        assertEquals(emptyList<String>(), did())
        idle()
        assertEquals(50_000, viewing.saved.last())
        assertEquals(listOf("guide"), did())
        assertFalse(viewing.isFinishing)
        assertFalse(viewing.player().playWhenReady)
    }

    @Test fun aPlaceThatWasNotSavedKeepsTheFilmHereAndTheGuideClosed() {
        val viewing = playing()
        viewing.saves = false
        viewing.player().seekTo(50_000)
        prepared()
        viewing.guide()
        idle()
        assertEquals(emptyList<String>(), did())
        assertTrue(viewing.player().playWhenReady)
        assertFalse(viewing.isFinishing)
    }

    @Test fun thePhoneShowsOneEntryAndKeepsTheIdChosenBeforeSaving() {
        val viewing = playing()
        pages("""{"step":"tvs","open":true,"cast":true,"choices":[
            {"route":"finder","id":"aabbccdd","label":"TV da sala · Finder"},
            {"route":"cast","label":"Chromecast pelo Chrome"}]}""")
        did()
        val options = viewing.options()
        assertEquals(1, options.count { it == "Ver na TV" })
        assertFalse("Transmitir" in options)
        viewing.window.decorView.allViews.first { it.tag == "menu:Ver na TV" }.performClick()
        idle()
        assertTrue(told.isEmpty())
        shadowOf(question()).clickOnItem(0)
        idle()
        assertEquals("start", told.single().getString("do"))
        assertEquals("aabbccdd", told.single().getString("id"))
    }

    @Test fun theNetworkIsSearchedOnlyWhileTheListIsOnTheScreen() {
        val viewing = playing()
        pages(TVS)
        viewing.options()
        assertEquals(emptyList<String>(), searches)
        viewing.list()
        assertEquals(listOf("search"), searches)
        question().cancel()
        idle()
        assertEquals(listOf("search", "searched"), searches)
        assertTrue(did().none { it == "start" })
    }

    @Test fun aTvWithFinderClosedEntersTheListAsItIsFoundAndIsPickedByWhatTheNetworkCallsIt() {
        val viewing = playing()
        pages(TVS)
        viewing.list()
        assertEquals(listOf("TV da sala · Finder"), rows())
        pages("""{"step":"tvs","open":true,"note":"Procurando…","choices":[
            {"route":"finder","id":"aabbccdd","label":"TV da sala · Finder"},
            {"route":"closed","service":"Quarto","label":"Quarto · abrir o Finder"},
            {"route":"cast","label":"Chromecast pelo Chrome"}]}""")
        assertEquals(listOf("TV da sala · Finder", "Quarto · abrir o Finder", "Chromecast pelo Chrome"), rows())
        val note = question().window!!.decorView.allViews.filterIsInstance<TextView>().single { it.text.toString() == "Procurando…" }
        val list = question().listView
        assertEquals(note.paddingLeft, list.adapter.getView(1, null, list).paddingLeft)
        // It turned out to be one that is open: it is there once, and nothing else moves.
        pages("""{"step":"tvs","open":true,"choices":[
            {"route":"finder","id":"aabbccdd","label":"TV da sala · Finder"},
            {"route":"finder","id":"eeff0011","label":"TV do quarto · Finder"},
            {"route":"cast","label":"Chromecast pelo Chrome"}]}""")
        assertEquals(listOf("TV da sala · Finder", "Chromecast pelo Chrome", "TV do quarto · Finder"), rows())
        pages("""{"step":"tvs","open":true,"choices":[{"route":"closed","service":"Quarto","label":"Quarto · abrir o Finder"}]}""")
        did()
        shadowOf(question()).clickOnItem(rows().indexOf("Quarto · abrir o Finder"))
        idle()
        assertEquals("Quarto", told.single { it.getString("do") == "start" }.getString("service"))
        // The search goes on for the setup of the TV she picked.
        assertEquals(listOf("search"), searches)
    }

    @Test @Config(sdk = [25, 35])
    fun theTvsCodeIsAskedOverThePlayerAndGoesAsSheTypedIt() {
        val viewing = playing()
        pages(TVS)
        viewing.send()
        did()
        pages("""{"step":"code","title":"Quarto","text":"Digite o código que está na TV.","wrong":false}""")
        val field = question().window!!.decorView.allViews.filterIsInstance<android.widget.EditText>().single()
        assertEquals("Código que está na TV", field.contentDescription)
        field.setText("12ab c3")
        question().getButton(DialogInterface.BUTTON_POSITIVE).performClick()
        idle()
        assertEquals("12ab c3", told.single().getString("code"))
        did()
        pages("""{"step":"code","title":"Quarto","text":"Digite o código que está na TV.","wrong":true}""")
        assertTrue(question().window!!.decorView.allViews.filterIsInstance<TextView>()
            .any { "O código não confere" in it.text })
        question().getButton(DialogInterface.BUTTON_NEGATIVE).performClick()
        idle()
        assertEquals(listOf("cancel"), did())
        assertTrue(viewing.player().playWhenReady)
    }

    /** Takes Chromecast at 50 seconds, with the film playing. */
    private fun Viewing.transmit() {
        pages("""{"step":"tvs","open":false,"none":true,"cast":true,"choices":[
            {"route":"cast","label":"Chromecast pelo Chrome"},
            {"route":"guide","label":"Finder na sua TV"}]}""")
        player().seekTo(50_000)
        prepared()
        did()
        assertFalse("Finder na sua TV" in options())
        window.decorView.allViews.first { it.tag == "menu:Ver na TV" }.performClick()
        idle()
        assertEquals("Chromecast pelo Chrome", question().listView.adapter.getItem(0))
        player().playWhenReady = true
        shadowOf(question()).clickOnItem(0)
        assertFalse(player().playWhenReady)
    }

    @Test fun chromeOpensOnlyOnceThePlaceIsSavedAndThePlayerClosesWhenItIsThere() {
        val viewing = playing()
        viewing.transmit()
        // The site does not have the place yet.
        assertEquals(emptyList<String>(), did())
        idle()
        assertEquals(50_000, viewing.saved.last())
        val asked = told.single()
        assertEquals("cast", asked.getString("do"))
        assertEquals("tt9000102", asked.getJSONObject("title").getString("film"))
        assertEquals(50_000, asked.getJSONObject("title").getInt("position"))
        assertFalse(viewing.isFinishing)
        pages("""{"step":"accepted"}""")
        assertTrue(viewing.isFinishing)
    }

    @Test fun withoutChromeTheWordsSaySoAndTheFilmGoesOnHere() {
        val viewing = playing()
        viewing.transmit()
        idle()
        HandToTv.player!!(JSONObject("""{"step":"refused","words":"Sem o Chrome.","reason":"no_chrome"}"""))
        assertEquals("Sem o Chrome.", ShadowToast.getTextOfLatestToast())
        assertTrue(viewing.player().playWhenReady)
        // Before the main looper runs: the simulated sound can take a playing film to its end, where Opções has no such row.
        viewing.player().playWhenReady = false
        idle()
        assertFalse(viewing.isFinishing)
        // And it can be tried again.
        viewing.transmit()
        idle()
        assertEquals(listOf("cast"), did())
    }

    @Test fun aPlaceThatWasNotSavedOpensNoChrome() {
        val viewing = playing()
        viewing.saves = false
        viewing.transmit()
        idle()
        assertEquals(emptyList<String>(), did())
        assertTrue(viewing.player().playWhenReady)
    }

    @Test fun theFilmStopsAtItsPlaceAndThePlayerClosesOnlyOnceTheTvAccepts() {
        val viewing = playing()
        pages(TVS)
        did()
        viewing.send()
        assertEquals(listOf(42_000), viewing.saved)
        val start = told.single()
        assertEquals("start", start.getString("do"))
        assertEquals("""{"film":"tt9000102","position":42000}""", start.getJSONObject("title").toString())
        assertEquals("Maré Baixa", start.getString("name"))
        pages("""{"step":"wait","words":"Esperando TV da sala…","seconds":15}""")
        assertTrue(question().isShowing)
        assertFalse(viewing.isFinishing)
        pages("""{"step":"accepted"}""")
        assertTrue(viewing.isFinishing)
        assertFalse(question().isShowing)
        // The TV's place is the one that counts from here.
        assertEquals(listOf(42_000), viewing.saved)
    }

    @Test fun anEpisodeGoesAsOne() {
        val viewing = playing("""{"film":"tt9050703","household":"home","attendees":["bruno"],
            "episode":{"episode":"tt9050733","season":2,"number":1,"code":"T2E1","title":"Parte 1"}}""")
        pages(TVS)
        did()
        viewing.send()
        val title = told.single().getJSONObject("title")
        assertEquals("tt9050703", title.getString("film"))
        assertEquals("tt9050733", title.getString("episodeId"))
        assertEquals(listOf(2, 1), listOf(title.getInt("season"), title.getInt("episode")))
    }

    @Test fun aRefusalLeavesTheFilmPlayingAndSaysWhy() {
        val viewing = playing()
        pages(TVS)
        viewing.send()
        pages("""{"step":"wait","words":"Esperando TV da sala…","seconds":15}""")
        pages("""{"step":"refused","words":"Na TV, escolha quem vai assistir e tente de novo.","reason":"declined"}""")
        assertFalse(viewing.isFinishing)
        assertFalse(question().isShowing)
        assertTrue(viewing.player().playWhenReady)
        assertEquals("Na TV, escolha quem vai assistir e tente de novo.", ShadowToast.getTextOfLatestToast())
    }

    @Test fun aFilmSheHadPausedStaysPausedAfterARefusal() {
        val viewing = playing()
        pages(TVS)
        viewing.send(playing = false)
        pages("""{"step":"refused","words":"A TV não aceitou o título.","reason":"declined"}""")
        assertFalse(viewing.player().playWhenReady)
    }

    @Test fun aTvThatDoesNotAnswerIsGivenUpInTime() {
        val viewing = playing()
        pages(TVS)
        viewing.send()
        pages("""{"step":"wait","words":"Esperando TV da sala…","seconds":15}""")
        did()
        idle(14)
        assertEquals(emptyList<String>(), did())
        // The TV asks who is there: another time starts.
        pages("""{"step":"wait","words":"Confirme na TV.","seconds":120}""")
        idle(119)
        assertEquals(emptyList<String>(), did())
        idle(2)
        assertEquals(listOf("late"), did())
    }

    @Test fun sheAnswersOverThePlayerOrGivesUp() {
        val viewing = playing()
        pages(TVS)
        viewing.send()
        did()
        pages("""{"step":"ask","title":"Ver em qual TV?","answers":["TV da sala","TV do quarto"]}""")
        shadowOf(question()).clickOnItem(1)
        idle()
        assertEquals(1, told.single().getInt("index"))
        did()
        pages("""{"step":"ask","title":"Substituir?","text":"Maré Baixa entra no lugar.","answers":["Substituir na TV"]}""")
        question().getButton(DialogInterface.BUTTON_NEGATIVE).performClick()
        idle()
        assertEquals(listOf("cancel"), did())
        assertTrue(viewing.player().playWhenReady)
        // Late words are about a hand-over that is over.
        pages("""{"step":"accepted"}""")
        assertFalse(viewing.isFinishing)
    }

    @Test fun aPlaceThatCouldNotBeKeptSendsNothing() {
        val viewing = playing()
        pages(TVS)
        did()
        viewing.saves = false
        viewing.player().seekTo(50_000)
        prepared()
        viewing.send()
        assertEquals(emptyList<String>(), did())
        assertTrue(viewing.player().playWhenReady)
        assertTrue(ShadowToast.showedToast("Não foi possível guardar o ponto agora. Tente de novo."))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aDownloadGoesOnlyOnceTheSiteHasItsPlace() {
        val app = RuntimeEnvironment.getApplication()
        FinderStore(app) { Viewing.key }.apply {
            pair("fixture")
            rememberLocks("fixture", "fixture", JSONObject(Viewing.PEOPLE))
        }
        DownloadStore(app).Pending(Download("bruno", "Bruno", "tt9000102", "Sal e Ferrugem", 720)) { true }.use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        viewing = screens.open(Viewing::class.java, Intent()
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102"}""")).get()
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        idle()
        pages(TVS)
        did()
        viewing.syncs = false
        viewing.player().seekTo(42_000)
        viewing.send()
        assertEquals(emptyList<String>(), did())
        assertTrue(ShadowToast.showedToast("Não foi possível guardar o ponto agora. Tente de novo."))
        assertTrue(viewing.player().playWhenReady)
        viewing.syncs = true
        viewing.player().playWhenReady = false
        viewing.player().seekTo(50_000)
        viewing.send(playing = false)
        assertEquals(50_000, viewing.synced.last())
        assertEquals(50_000, told.single { it.getString("do") == "start" }.getJSONObject("title").getInt("position"))
    }

    /** The film in 720p at 42 s, with 1080p asked for and its file still opening; what makes that one ready. */
    private fun changing(): () -> Unit {
        viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing", MOVIE).putExtra("qualities", true)).get()
        idle()
        picture()
        viewing.player().seekTo(42_000)
        viewing.window.decorView.allViews.first { it.contentDescription?.startsWith("Qualidade: ") == true }.performClick()
        viewing.window.decorView.allViews.filterIsInstance<TextView>()
            .first { (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first() == "1080p" }.performClick()
        idle()
        assertEquals("Mudando para 1080p…", notice())
        val beside = PlayerEvents.listener
        return {
            beside.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
            idle()
        }
    }
    private fun notice() = viewing.window.decorView.allViews.filterIsInstance<PickNotice>().single().text.toString()

    /** A pick on its way (#3911) while the TV decides: the place she sent is the last this player saves. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileThatGetsReadyMeanwhileIsGoneWithTheFilmOnceTheTvAccepts() {
        val saved = readyWhileTheTvDecides()
        pages("""{"step":"accepted"}""")
        assertTrue(viewing.isFinishing)
        assertEquals(saved, viewing.saved)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileThatGetsReadyMeanwhilePlaysOnceTheTvRefuses() = takesOverAt(42_000)

    /** The film had gone on from the place she sent. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileThatGetsReadyMeanwhileStartsWhereTheFilmIsAndNotAtThePlaceSheSent() = takesOverAt(43_500)

    private fun takesOverAt(place: Long) {
        readyWhileTheTvDecides()
        PlayerEvents.at = place
        pages("""{"step":"refused","words":"A TV não aceitou o título.","reason":"declined"}""")
        assertEquals("https://fixture.test/2", viewing.player().url)
        assertTrue(openedPlayback!!.playWhenReady)
        // Where the new file itself starts, and the place the site has.
        PlayerEvents.at = null
        assertEquals(place, viewing.player().currentPosition)
        assertEquals(place, viewing.saved.last().toLong())
    }

    private fun readyWhileTheTvDecides(): List<Int> {
        val ready = changing()
        pages(TVS)
        PlayerEvents.at = 42_000
        // The source opens paused in a test.
        viewing.player().playWhenReady = true
        viewing.send()
        assertFalse(viewing.player().playWhenReady)
        val saved = viewing.saved.toList()
        assertEquals(42_000, saved.last())
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
        return saved
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileOnItsWaySavesNothingOnceAPhoneTookTheFilm() {
        val ready = changing()
        viewing.receive(JSONObject("""{"type":"here","controller":"phone","film":"tt9000102"}"""))
        ready()
        assertTrue(viewing.isFinishing)
        assertEquals(1, viewing.saved.count { it == 42_000 })
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleThatDoesNotTakeThePlaceEndsThePickOnItsWay() {
        val ready = changing()
        viewing.saves = false
        viewing.player().seekTo(50_000)
        val now = viewing.state()
        viewing.receive(JSONObject("""{"type":"replace","film":"tt9000101"}""")
            .put("generation", now.getInt("generation")).put("sample", now.getLong("sample")))
        idle()
        assertEquals("Continua em 720p.", notice())
        ready()
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    /** Opens what the TV played (#3767), up to its picture when it is [shown]. */
    private fun fromTheTv(shown: Boolean = true): Viewing {
        viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9000102","household":"home",
            "attendees":["bruno"],"resume":{"position":31000,"paused":false},"fromTv":{"film":"tt9000102"}}""")).get()
        idle()
        if (shown) picture()
        return viewing
    }
    private fun picture() {
        PlayerEvents.listener.onRenderedFirstFrame()
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        idle()
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTitleFromTheTvOpensAtItsPlaceAndSavesOnlyOnceTheTvLetGo() {
        val viewing = fromTheTv(shown = false)
        assertEquals(31_000L, viewing.player().currentPosition)
        assertFalse("here" in did())
        picture()
        assertEquals("tt9000102", told.last { it.getString("do") == "here" }.getJSONObject("title").getString("film"))
        viewing.player().seekTo(35_000)
        idle()
        assertTrue(viewing.asked.none { it.has("position") || it.has("revisions") })
        assertEquals("The server's place is the TV's still", 0, viewing.asked.size)
        did()
        pages("""{"step":"letGo"}""")
        assertEquals(listOf(35_000), viewing.saved)
        assertEquals(35_000L, viewing.player().currentPosition)
        // Another picture of the same title is no news for the TV.
        picture()
        assertFalse("here" in did())
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aTvThatNeverLetsGoLeavesThePlaceToThisPlayerInTime() {
        val viewing = fromTheTv()
        idle(14)
        idle()
        assertEquals(emptyList<Int>(), viewing.saved)
        idle(2)
        idle()
        assertEquals(1, viewing.saved.size)
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aPlaceTheSiteDoesNotReadIsReadAgain() {
        val viewing = fromTheTv()
        viewing.reads = false
        pages("""{"step":"letGo"}""")
        assertEquals(emptyList<Int>(), viewing.saved)
        viewing.reads = true
        idle(5)
        idle()
        assertEquals(1, viewing.saved.size)
    }

    /** A file whose picture this phone does not decode plays its sound alone, and Media3 calls that ready. */
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun aFileWithSoundAndNoPictureStaysOnTheTv() {
        val viewing = fromTheTv(shown = false)
        viewing.player().settle()
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        idle()
        assertTrue(viewing.isFinishing)
        assertEquals("Não foi possível abrir aqui. O título continua na TV.", ShadowToast.getTextOfLatestToast())
        assertFalse("here" in did())
        assertEquals(emptyList<Int>(), viewing.saved)
        val report = viewing.reports.single()
        assertEquals("media_decoding_format_unsupported", report.getString("code"))
        val steps = report.getJSONArray("steps").let { list -> List(list.length(), list::getJSONObject) }
        assertEquals("no_picture", steps.single { it.getString("step") == "from_tv" }.getString("reason"))
    }

    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    @Test fun closedBeforeThePictureTheTvHearsNothing() {
        val viewing = fromTheTv(shown = false)
        viewing.finish()
        idle()
        assertFalse("here" in did())
        assertEquals(0, viewing.asked.size)
    }

    @Test fun closingThePlayerTellsThePages() {
        val viewing = playing()
        did()
        viewing.finish()
        assertEquals(listOf("closed"), did())
        assertNull(HandToTv.player)
    }
}
