package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import java.time.Duration
import javax.crypto.KeyGenerator
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A film opened again on the device starts with the subtitle in the time its last play confirmed (#5463). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [InitiallyPausedTitle::class, PlayerEvents::class])
class SecondOpeningTest {
    companion object {
        private val key = KeyGenerator.getInstance("AES").generateKey()
    }

    class Screen : ViewingActivity() {
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val torrentEngine: TorrentEngine? = null
        /** The subtitles are looked up by a job that another one starts: they come with [listComes]. */
        var slowList = false
        private var inside = false
        private val waiting = mutableListOf<Runnable>()
        override val torrentWorker = java.util.concurrent.Executor {
            if (slowList && inside) waiting += it else {
                val within = inside
                inside = true
                it.run()
                inside = within
            }
        }
        fun listComes() {
            slowList = false
            waiting.forEach(Runnable::run)
        }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        var playsFile = "f"
        /** How many subtitle files were read. */
        var files = 0
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val last = request.url.pathSegments.last()
                val response = when {
                    last.endsWith(".vtt") -> vtt(last[0]).also { files++ }
                    last == "resolver" -> """{"url":"https://download.test/1.mkv","next":1,"sources":[1],"fileId":"${playsFile.repeat(64)}"}"""
                    else -> """{"position":10000,"revisions":[2]}"""
                }
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body(response.toResponseBody()).build()
            }.build(), store)
        }
        /** A line of a second every 6 s, which says whose it is and its number; `c` is `a` in its right time. */
        private fun vtt(name: Char) = "WEBVTT\n\n" + List(1000) { it }.joinToString("\n\n") {
            val at = 10_000L + it * 6_000 + if (name == 'c') 3_000 else 0
            "${stamp(at)} --> ${stamp(at + 1000)}\n$name$it"
        }
        private fun stamp(ms: Long) = "%02d:%02d:%02d.%03d".format(ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
        internal var found = listOf(subtitle('a'), subtitle('b', 1))
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?): FoundSubtitles {
            // Windows does not rename over a file, as Android does: what is found is written anew.
            LastPlays.folder(cacheDir).listFiles().orEmpty().filter { it.name.endsWith(".json") }.forEach { it.delete() }
            return FoundSubtitles(found, SubtitleFile(JSONObject("""{"hash":"8e245d9679d31e12","size":300000,"language":"pt-BR"}"""), 0))
        }
        override fun saveSubtitleDelay(device: String, body: JSONObject) = Unit
        val asked = mutableListOf<JSONObject>()
        var answer: (JSONObject) -> String = { NOTHING }
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            val alignment = body.getJSONObject("alignment")
            asked += alignment
            return JSONObject(answer(alignment))
        }
    }

    private val main = shadowOf(Looper.getMainLooper())
    private val app get() = RuntimeEnvironment.getApplication()
    private val playback get() = openedPlayback!!

    @After fun clear() {
        PlayerEvents.at = null
        VideoCache.clear(app)
    }

    private fun opening(tv: Boolean = false, run: Screen.() -> Unit) {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","subtitleAutosync":true,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        PlayerEvents.at = 1_000
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            controller.get().run()
        } finally {
            controller.pause().stop().destroy()
        }
    }

    /** The first play of the film: the server gives the file, and the subtitles as they were found. */
    private fun first(tv: Boolean = false, run: Screen.() -> Unit) = opening(tv) {
        serverAnswers()
        plays()
        val (file, asItBegan) = kept().let { it to it.readText() }
        overwritten()
        run()
        // Nothing new was kept.
        if (keptFiles().isEmpty()) file.writeText(asItBegan)
        leaves()
    }

    /** The next one, which starts from what the device kept: the server has not answered yet. */
    private fun second(tv: Boolean = false, run: Screen.() -> Unit) = opening(tv) {
        main.idle()
        plays()
        run()
    }

    private fun Screen.serverAnswers() = repeat(4) {
        worker.runAll()
        main.idle()
    }

    private fun Screen.plays() {
        val field = ViewingActivity::class.java.getDeclaredField("titleListener").also { it.isAccessible = true }
        val listener = field.get(this) as Player.Listener
        listener.onTracksChanged(Tracks(listOf(Tracks.Group(
            TrackGroup(Format.Builder().setId("en").setLanguage("en").setSampleMimeType("audio/aac").build()), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        listener.onRenderedFirstFrame()
        listener.onPlaybackStateChanged(Player.STATE_READY)
        main.idle()
    }

    /** Its place is written as it plays. */
    private fun leaves() = main.idleFor(Duration.ofSeconds(6))

    private fun keptFiles() = LastPlays.folder(app.cacheDir).listFiles()!!.filter { it.name.endsWith(".json") }
    private fun kept() = keptFiles().single()
    /** Windows does not rename over a file, as Android does. */
    private fun overwritten() = assertTrue(kept().delete())
    private fun keptSubtitles() = JSONObject(kept().readText()).getJSONArray("subtitles").let { all -> List(all.length(), all::getJSONObject) }

    private fun said(at: Long): String? {
        PlayerEvents.at = at
        main.idleFor(Duration.ofMillis(100))
        return playback.cues!!.placed.firstOrNull()?.text?.toString()
    }

    private fun Screen.player() = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
    private fun Screen.notice() = window.decorView.allViews.filterIsInstance<PickNotice>().single().text.toString()
    private fun reads(codec: String = "S_TEXT/UTF8") {
        // Images also mark when each one goes.
        val step = if (codec == "S_TEXT/UTF8") 6_000 else 3_000
        playback.file!!.styled!!.read(subtitledFilm(100, Said((13_000 until 100 * 60_000 step step).toList(), codec)), false)
        main.idle()
    }

    /** Two minutes of film, with a line now and then. */
    private fun speaks() {
        val speech = playback.speech!!
        speech.start(0, 1000)
        repeat(126_000) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
        main.idle()
    }

    private fun assertInTime(name: Char = 'a') {
        assertNull(said(10_500))
        assertEquals("${name}0", said(13_500))
        assertEquals("${name}900", said(13_500 + 900 * 6_000))
    }

    @Test fun phone() = again(false)
    @Test fun television() = again(true)
    @Test fun byTheFilesOwnImages() = again(true, "S_HDMV/PGS")
    private fun again(tv: Boolean, codec: String = "S_TEXT/UTF8") {
        first(tv) {
            answer = { fitted }
            assertEquals("a0", said(10_500))
            reads(codec)
            assertTrue(asked.single().has("reference"))
            said(11_500)
            assertInTime()
        }
        second(tv) {
            assertTrue(asked.isEmpty())
            assertInTime()
            assertEquals("", notice())
            assertEquals(SyncState.SYNCED, playback.syncState("finder-imdb-0"))
            // The server's list is the one from before: another device may still confirm it.
            overwritten()
            serverAnswers()
            assertInTime()
            assertTrue(keptSubtitles()[0].has("fit"))
            leaves()
        }
        second(tv) { assertInTime() }
    }

    /** What the Redmi showed: a film with no subtitles of its own was late again until its speech was heard. */
    @Test fun byTheSpeech() {
        first {
            answer = { """{"alignment":{"ratio":1,"offset":3000},"confirmed":true}""" }
            speaks()
            assertTrue(asked.single().has("speech"))
            said(11_500)
            assertInTime()
        }
        second {
            assertTrue(asked.isEmpty())
            assertInTime()
        }
    }

    @Test fun aGuessOfTheSpeechIsNotKept() {
        first {
            answer = { """{"alignment":{"ratio":1,"offset":3000},"confirmed":false}""" }
            speaks()
            main.idleFor(Duration.ofSeconds(65))
            said(11_500)
            assertInTime()
            assertTrue(keptFiles().isEmpty())
        }
    }

    @Test fun aTimeOfSeveralPartsIsKeptWhole() {
        first {
            answer = { """{"answer":"fitted","alignment":{"ratio":1,"offset":3000,"pieces":[{"from":10000,"offset":3000},{"from":70000,"offset":33000}]},"drift":0}""" }
            reads()
            said(11_500)
        }
        second {
            assertEquals("a0", said(13_500))
            assertEquals("a10", said(103_500))
            // The speech knows of one shift alone.
            speaks()
            assertTrue(asked.isEmpty())
        }
    }

    @Test fun whatIsNotSureForTheWholeFilmIsNotKept() {
        first {
            answer = { JSONObject(fitted).put("lasts", false).toString() }
            reads()
            said(11_500)
            assertInTime()
            // Nothing was written again.
            assertTrue(keptFiles().isEmpty())
        }
    }

    @Test fun oneSheUndidOrDelayedStartsAsItWasFound() {
        first {
            answer = { fitted }
            reads()
            said(11_500)
            assertTrue(keptSubtitles()[0].has("fit"))
            overwritten()
            playback.undoSync(player(), "finder-imdb-0")
            playback.shiftSubtitles(500)
            assertFalse(keptSubtitles()[0].has("fit"))
        }
        second {
            assertNull(said(10_300))
            assertEquals("a0", said(10_700))
        }
    }

    /** #5828: neither the file's lines, nor what the server knows by now, nor two minutes with no time move it. */
    @Test fun oneSheUndidStaysSoWhateverIsKnownOnThePhone() = staysUndone(false)
    @Test fun oneSheUndidStaysSoWhateverIsKnownOnTheTv() = staysUndone(true)
    private fun staysUndone(tv: Boolean) {
        first(tv) {
            answer = { fitted }
            reads()
            said(11_500)
            assertInTime()
            overwritten()
            playback.undoSync(player(), "finder-imdb-0")
        }
        fun Screen.stays() {
            // Every question would have an answer that moves or changes it.
            answer = { JSONObject(fitted).put("answer", if (it.has("others")) "another" else "fitted")
                .put("subtitle", "b".repeat(32)).put("url", "/api/legendas/${"c".repeat(32)}.vtt").put("sure", true).toString() }
            reads()
            serverAnswers()
            reads()
            repeat(200) {
                PlayerEvents.at = 41_500L + it * 1_000
                main.idleFor(Duration.ofSeconds(1))
            }
            assertTrue(asked.isEmpty())
            assertNull(playback.speech)
            assertEquals("a900", said(10_500 + 900 * 6_000))
            assertNull(said(13_500 + 900 * 6_000))
            assertEquals(SyncState.RAW, playback.syncState("finder-imdb-0"))
            assertEquals("", notice())
        }
        val timed = listOf(subtitle('c', settled = true), subtitle('d', 1, settled = true, raw = 'b'))
        second(tv) {
            assertEquals("a0", said(10_500))
            found = timed
            stays()
            leaves()
        }
        // What it starts from has the server's time by then.
        second(tv) {
            assertEquals("a0", said(10_500))
            found = timed
            stays()
        }
        // And with nothing kept of the last play, the file is the same one.
        LastPlays.folder(app.cacheDir).deleteRecursively()
        opening(tv) {
            found = timed
            serverAnswers()
            plays()
            stays()
        }
    }

    @Test fun askingForItsTimeEndsTheUndoAlsoForTheNextPlay() {
        first {
            answer = { fitted }
            reads()
            said(11_500)
            overwritten()
            playback.undoSync(player(), "finder-imdb-0")
        }
        second {
            answer = { fitted }
            assertEquals("a0", said(10_500))
            playback.syncAgain(player(), "finder-imdb-0")
            reads()
            said(11_500)
            assertInTime()
        }
        second {
            answer = { fitted }
            reads()
            said(11_500)
            assertInTime()
        }
    }

    @Test fun anotherFileOfTheFilmIsCorrectedAsUsual() {
        first {
            playback.undoSync(player(), "finder-imdb-0")
        }
        LastPlays.folder(app.cacheDir).deleteRecursively()
        opening {
            playsFile = "e"
            answer = { fitted }
            serverAnswers()
            plays()
            reads()
            said(11_500)
            assertInTime()
        }
    }

    @Test fun oneAskedForAgainIsForThatPlayAlone() {
        first {
            answer = { fitted }
            playback.syncAgain(player(), "finder-imdb-0")
            reads()
            said(11_500)
            assertInTime()
            assertTrue(keptFiles().isEmpty())
        }
    }

    /** What an older app kept: the list from before the correction. */
    private fun olderKept(run: Screen.() -> Unit) {
        opening {
            serverAnswers()
            plays()
            leaves()
        }
        val old = JSONObject(kept().readText())
        old.getJSONArray("subtitles").let { all -> repeat(all.length()) { i -> listOf("fit", "kept", "sameRelease").forEach(all.getJSONObject(i)::remove) } }
        kept().writeText(old.toString())
        second(run = run)
    }

    @Test fun theServersTimeIsUsedInThisPlayBetweenTwoLines() = olderKept {
        assertEquals("a0", said(10_500))
        overwritten()
        found = listOf(subtitle('c', settled = true), subtitle('b', 1))
        serverAnswers()
        // The line on the screen ends as it began.
        assertEquals("a0", said(10_900))
        assertNull(said(11_100))
        assertEquals("Legenda sincronizada automaticamente", notice())
        assertInTime('c')
        assertNull(playback.speech)
        reads()
        assertTrue(asked.isEmpty())
        assertEquals(SyncState.SYNCED, playback.syncState("finder-imdb-0"))
        assertTrue(keptSubtitles()[0].getString("url").contains("c".repeat(32)))
        // Desfazer goes to the time it was found with.
        playback.undoSync(player(), "finder-imdb-0")
        assertEquals("a5", said(40_500))
    }

    @Test fun aTimeOneCasaFoundIsUsedAndStillChecked() = olderKept {
        found = listOf(subtitle('c', kept = true))
        serverAnswers()
        said(11_500)
        assertInTime('c')
        assertNotNull(playback.speech)
        reads()
        assertEquals("c".repeat(32), asked.single().getString("subtitle"))
    }

    @Test fun oneSheUndidStaysWhenTheServerKnowsATime() = olderKept {
        found = listOf(subtitle('c', settled = true))
        playback.undoSync(player(), "finder-imdb-0")
        serverAnswers()
        assertNull(said(11_500))
        assertEquals("a5", said(40_500))
        assertEquals("", notice())
    }

    /** Another play of it, by the device's own time: the server's is the same, and nothing is told or heard. */
    @Test fun aTimeOfTheDeviceGivesWayInSilenceToOneThatIsSettled() {
        first {
            answer = { fitted }
            reads()
            said(11_500)
        }
        second {
            found = listOf(subtitle('c', settled = true))
            serverAnswers()
            said(11_500)
            assertInTime('c')
            assertNull(playback.speech)
            assertEquals("", notice())
        }
    }

    @Test fun onePickedByHandGetsItsTimeAndStaysPicked() = olderKept {
        val tracks = playback.listed(player().currentTracks).available(C.TRACK_TYPE_TEXT)
        playback.pickText(player(), tracks.single { it.format.id == "finder-imdb-1" })
        assertEquals("b0", said(10_500))
        found = listOf(subtitle('a'), subtitle('c', 1, settled = true, raw = 'b'))
        serverAnswers()
        said(11_500)
        assertInTime('c')
        assertTrue(playback.captionPicked)
    }

    @Test fun subtitlesThatCameAfterThePictureAreKeptAndShown() {
        keptWithout()
        second {
            assertNull(said(10_500))
            serverAnswers()
            assertEquals("a5", said(40_500))
        }
    }

    /** The film was kept as it began to play, before its subtitles came (#5870). */
    private fun keptWithout() {
        opening {
            serverAnswers()
            plays()
            leaves()
        }
        val old = JSONObject(kept().readText())
        old.remove("subtitles")
        kept().writeText(old.toString())
    }

    @Test fun subtitlesThatCameAfterTheFirstPictureStartTheNextPlay() {
        opening {
            slowList = true
            serverAnswers()
            plays()
            assertEquals(0, files)
            listComes()
            main.idle()
            assertEquals(1, files)
            leaves()
        }
        second { assertEquals("a0", said(10_500)) }
    }

    @Test fun aFilmKeptWithNoneAsksForThemAlsoWhenTheServerWouldPlayAnotherFile() {
        keptWithout()
        second {
            playsFile = "e"
            assertNull(said(10_500))
            serverAnswers()
            assertEquals("a5", said(40_500))
            leaves()
            // The next play asks the server first.
            assertTrue(keptFiles().isEmpty())
        }
    }

    /** The server may know the time of another by then: the one this device confirmed for the whole film still leads (#5457). */
    @Test fun aLeadConfirmedForTheWholeFilmComesBeforeOneTheServerTimed() = leads(true)
    @Test fun aLeadConfirmedForAPartOfItGivesWay() = leads(false)
    private fun leads(lasts: Boolean) {
        first {
            answer = { JSONObject(fitted).put("lasts", lasts).toString() }
            reads()
            said(11_500)
            assertInTime()
        }
        second {
            found = listOf(subtitle('a'), subtitle('c', 1, settled = true, raw = 'b'))
            serverAnswers()
            leaves()
        }
        second { assertInTime(if (lasts) 'a' else 'c') }
    }

    /** #5462: the next play begins with the one that took the place of one with no time, in its time. */
    @Test fun theOneThatTookThePlaceOfAnotherComesFirst() {
        fun Screen.instead() = playback.showInstead(playback.subtitles[1].copy(url = subtitle('c').url, raw = subtitle('b').url, synced = true, kept = true))
        first {
            instead()
            assertEquals(listOf("c", "a"), keptSubtitles().map { it.getString("url").substringAfterLast('/').take(1) })
            // Back to the one from before, that one leads again.
            overwritten()
            playback.backToBefore(player())
            assertEquals(listOf("a", "c"), keptSubtitles().map { it.getString("url").substringAfterLast('/').take(1) })
        }
        first {
            instead()
            leaves()
        }
        second {
            assertInTime('c')
            overwritten()
            // And stays first when the server lists it after.
            found = listOf(subtitle('a'), subtitle('c', 1, settled = true, raw = 'b'))
            serverAnswers()
            assertInTime('c')
            assertEquals(listOf("c", "a"), keptSubtitles().map { it.getString("url").substringAfterLast('/').take(1) })
        }
    }
}

private const val NOTHING = """{"answer":"unsure","alignment":null,"why":"no clear fit"}"""
/** The file's own lines are 3 s later than the subtitle's. */
private const val fitted = """{"answer":"fitted","alignment":{"ratio":1,"offset":3000},"evidence":900,"share":0.9,"covers":[10000,6000000],"drift":0}"""

private fun subtitle(name: Char, i: Int = 0, kept: Boolean = false, settled: Boolean = false, raw: Char = 'a') = ExternalSubtitle("finder-imdb-$i",
    "$ORIGIN/api/legendas/${name.toString().repeat(32)}.vtt", "pt-BR", SubtitleOrigin.IMDB, synced = settled, kept = kept || settled,
    raw = "$ORIGIN/api/legendas/${raw.toString().repeat(32)}.vtt".takeIf { kept || settled })
