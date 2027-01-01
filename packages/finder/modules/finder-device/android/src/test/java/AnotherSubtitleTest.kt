package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import java.time.Duration
import javax.crypto.KeyGenerator
import okhttp3.ResponseBody.Companion.toResponseBody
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
import org.robolectric.shadows.ShadowLog

/** Another subtitle of the language, for one with no time after two minutes of film (#5462), over the player of a title. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [InitiallyPausedTitle::class, PlayerEvents::class])
class AnotherSubtitleTest {
    class Screen : ViewingActivity() {
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        /** The addresses whose file does not come. */
        val missing = mutableSetOf<String>()
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val last = request.url.pathSegments.last()
                // Each file has a line of a second every 6 s, which says whose it is.
                val response = when {
                    last.endsWith(".vtt") -> "WEBVTT\n\n" + List(1000) { 10_000L + it * 6_000 }.joinToString("\n\n") { "${stamp(it)} --> ${stamp(it + 1000)}\n${last[0]}" }
                    last == "resolver" -> {
                        val sent = okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8()
                        val next = JSONObject(sent).optInt("from") + 1
                        """{"url":"https://download.test/$next.mkv","next":$next,"sources":[1,2,3]}"""
                    }
                    else -> """{"position":10000,"revisions":[2]}"""
                }
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(if (last.take(1) in missing) 503 else 200).message("OK").body(response.toResponseBody()).build()
            }.build(), store)
        }
        private fun stamp(ms: Long) = "%02d:%02d:%02d.%03d".format(ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
        private fun found(i: Int, name: Char, language: String = "pt-BR", settled: Boolean = false, kept: Boolean = settled) = ExternalSubtitle("finder-imdb-$i",
            "$ORIGIN/api/legendas/${name.toString().repeat(32)}.vtt", language, SubtitleOrigin.IMDB, synced = settled, kept = kept,
            raw = "$ORIGIN/api/legendas/${"f".repeat(32)}.vtt".takeIf { kept })
        /** The ones a file does not list. */
        val gone = mutableSetOf<String>()
        /** The time of the first one was confirmed by more than one Casa. */
        var settled = false
        /** And by one, so that it is still checked. */
        var kept = false
        /** The time this device confirmed for it in another play of the file. */
        var fit: SpeechFit? = null
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(listOf(found(0, 'a', settled = settled, kept = settled || kept).copy(fit = fit), found(1, 'b'), found(2, 'c'), found(3, 'e', "en"))
                .filter { it.url.substringAfterLast('/').take(1) !in gone })
        /** What was asked for another subtitle. */
        val asked = mutableListOf<JSONObject>()
        var answer: (JSONObject) -> String = { """{"answer":"none"}""" }
        /** What the file's own lines say of the present one. */
        var present = """{"answer":"unsure","alignment":null,"why":"no clear fit"}"""
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            val alignment = body.getJSONObject("alignment")
            if (alignment.has("reference")) return JSONObject(present)
            if (!alignment.has("others")) return JSONObject("""{"alignment":null}""")
            asked += alignment
            return JSONObject(answer(alignment))
        }
    }

    private val main = shadowOf(Looper.getMainLooper())
    private val playback get() = openedPlayback!!

    @After fun clock() {
        PlayerEvents.at = null
    }

    private fun viewing(tv: Boolean = false, autosync: Boolean = true, confirmed: Boolean = false, run: Screen.() -> Unit) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","subtitleAutosync":$autosync,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        PlayerEvents.at = 1_000
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            controller.get().run {
                settled = confirmed
                opens()
                run()
            }
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private val Screen.listener get() =
        ViewingActivity::class.java.getDeclaredField("titleListener").also { it.isAccessible = true }.get(this) as Player.Listener

    /** The file on its way is the one that plays, with its sound. */
    private fun Screen.opens() {
        // The place of the title before is saved first, and then the file is asked for.
        repeat(4) {
            worker.runAll()
            main.idle()
        }
        listener.onTracksChanged(Tracks(listOf(Tracks.Group(
            TrackGroup(Format.Builder().setId("en").setLanguage("en").setSampleMimeType("audio/aac").build()), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        main.idle()
    }

    /** The film plays for so long, in steps no line ends in the middle of. */
    private fun plays(seconds: Int) = repeat(seconds) {
        PlayerEvents.at = PlayerEvents.at!! + 1_000
        main.idleFor(Duration.ofSeconds(1))
    }

    private fun Screen.said(at: Long): String? {
        PlayerEvents.at = at
        main.idleFor(Duration.ofMillis(100))
        return playback.cues!!.placed.firstOrNull()?.text?.toString()
    }

    private fun Screen.player() = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
    private fun Screen.notice() = window.decorView.allViews.filterIsInstance<PickNotice>().single().text.toString()
    /** Each notice told while the film plays. */
    private fun Screen.told(seconds: Int): List<String> {
        val all = mutableListOf<String>()
        var last = notice()
        repeat(seconds) {
            plays(1)
            notice().let { if (it != last && it.isNotEmpty()) all += it; last = it }
        }
        return all
    }

    private val off = "Ainda não deu para acertar o tempo da legenda. Você pode ajustar em Legenda."
    private val changed = "A legenda estava fora de tempo e foi trocada por outra. Para voltar, abra Legenda."
    private val other = """{"answer":"another","subtitle":"${"c".repeat(32)}","url":"/api/legendas/${"d".repeat(32)}.vtt","sure":true}"""
    private fun Screen.reads() {
        playback.file!!.styled!!.read(subtitledFilm(100, Said((10_000 until 100 * 60_000 step 6_000).toList())), false)
        main.idle()
    }

    @Test fun phone() = another(false)
    @Test fun television() = another(true)
    private fun another(tv: Boolean) = viewing(tv) {
        answer = { other }
        reads()
        plays(110)
        assertTrue(asked.isEmpty())
        assertEquals("a", said(130_500))
        // The jump there is no film played.
        while (asked.isEmpty()) plays(1)
        plays(2)
        val question = asked.single()
        assertEquals("a".repeat(32), question.getString("subtitle"))
        // Only those of its language, and only times.
        assertEquals(listOf("b", "c").map { it.repeat(32) }, question.getJSONArray("others").let { all -> List(all.length(), all::getString) })
        assertTrue(question.getJSONArray("references").getJSONObject(0).getBoolean("whole"))
        assertEquals(changed, notice())
        assertEquals("d", said(1_000_500))
        assertEquals(SyncState.SYNCED, playback.syncState("finder-imdb-2"))
        // It has its time: nothing is asked any more, nor told.
        assertEquals(emptyList<String>(), told(400).filter { it != changed })
        assertEquals(1, asked.size)

        assertTrue(playback.tookPlace("finder-imdb-2"))
        playback.backToBefore(player())
        main.idle()
        assertEquals("a", said(2_002_500))
        assertFalse(playback.tookPlace("finder-imdb-0"))
        assertEquals(emptyList<String>(), told(400))
        assertEquals("a", said(3_004_500))
    }

    @Test fun theLineOnTheScreenEndsBeforeTheChange() = viewing {
        answer = { other }
        reads()
        plays(114)
        var shown = ""
        while (asked.isEmpty()) {
            plays(1)
            shown = playback.cues!!.placed.firstOrNull()?.text?.toString().orEmpty()
        }
        if (shown == "a") assertEquals("a", said(PlayerEvents.at!! + 100))
        assertNotEquals("d", shown)
    }

    @Test fun withNoneBetterSheIsToldOnceAndItGoesOn() = viewing {
        reads()
        assertEquals(listOf(off), told(300))
        assertEquals("a", said(1_000_500))
        // The same is known of the file: the same is not asked again.
        assertEquals(asked.joinToString("\n") { it.toString().take(300) + it.keys().asSequence().toList() }, 1, asked.size)
        playback.speechSync!!.seek()
        assertEquals(emptyList<String>(), told(300))
    }

    @Test fun onePickedByHandIsNeverChanged() = viewing {
        answer = { other }
        reads()
        val b = playback.listed(player().currentTracks).available(C.TRACK_TYPE_TEXT).first { it.format.id == "finder-imdb-1" }
        playback.pickText(player(), b)
        answer = { if (it.getJSONArray("others").length() == 0) """{"answer":"none"}""" else other }
        assertEquals(listOf(off), told(300))
        assertEquals(0, asked.single().getJSONArray("others").length())
        assertEquals("b", said(1_000_500))
    }

    @Test fun oneThatHasItsTimeIsLeftAlone() = viewing {
        present = """{"answer":"right","alignment":{"ratio":1,"offset":0},"evidence":900,"share":0.9,"covers":[0,1],"drift":0}"""
        reads()
        assertEquals(emptyList<String>(), told(300))
        assertTrue(asked.isEmpty())
    }

    @Test fun turnedOffNothingIsAskedOrTold() = viewing(autosync = false) {
        reads()
        assertEquals(emptyList<String>(), told(300))
        assertTrue(asked.isEmpty())
    }

    @Test fun afterDesfazerNothingIsAskedOrTold() = viewing {
        present = """{"answer":"fitted","alignment":{"ratio":1,"offset":3000},"evidence":900,"share":0.9,"covers":[0,1],"drift":0}"""
        reads()
        main.idleFor(Duration.ofSeconds(5))
        playback.undoSync(player(), "finder-imdb-0")
        assertEquals(emptyList<String>(), told(300))
        assertTrue(asked.isEmpty())
    }

    /** A guess has to be checked too, and the one that had no time does not come back. */
    @Test fun itDoesNotGoRoundBetweenTwo() = viewing {
        answer = { other.replace("true", "false") }
        reads()
        told(130)
        assertEquals("d", said(202_500))
        answer = { """{"answer":"none"}""" }
        assertEquals(emptyList<String>(), told(300).filter { it != changed })
        assertEquals(listOf("b".repeat(32)), asked.last().getJSONArray("others").let { all -> List(all.length(), all::getString) })
        assertEquals("d".repeat(32), asked.last().getString("subtitle"))
    }

    @Test fun aFileThatDoesNotComeLeavesTheSubtitleAsItIs() = viewing {
        answer = { other }
        missing += "d"
        reads()
        assertEquals(emptyList<String>(), told(130))
        assertEquals("a", said(160_500))
        assertTrue(ShadowLog.getLogsForTag("FinderSubtitle").any { it.msg == "another subtitle not read, refusal, 503" })
        missing.clear()
        told(70)
        assertEquals("d", said(1_000_500))
    }

    /** She asked for the time to be tried again (#5457), not for another subtitle. */
    @Test fun aSettledOneIsNotChangedForBeingAskedAgain() = viewing(confirmed = true) {
        answer = { other }
        reads()
        assertEquals(SyncState.SYNCED, playback.syncState("finder-imdb-0"))
        playback.syncAgain(player(), "finder-imdb-0")
        main.idle()
        assertNotNull(playback.speech)
        assertEquals(emptyList<String>(), told(200))
        assertTrue(asked.isEmpty())
    }

    @Test fun anOlderServerIsAskedOnce() = viewing {
        answer = { throw Refusal(400) }
        reads()
        assertEquals(emptyList<String>(), told(300))
        assertEquals(1, asked.size)
    }

    @Test fun aJumpIsNoFilmPlayed() = viewing {
        reads()
        plays(60)
        PlayerEvents.at = 3_000_000
        plays(50)
        assertTrue(asked.isEmpty())
        plays(20)
        assertEquals(1, asked.size)
    }

    @Test fun theNextEpisodeTakesNothingOfTheOneBefore() = takesNothing {
        ViewingActivity::class.java.getDeclaredMethod("beginTitle", String::class.java, JSONObject::class.java, Int::class.javaObjectType)
            .also { it.isAccessible = true }.invoke(this, "tt9000102", JSONObject("""{"episode":"tt9000602","season":1,"number":2,"title":"","code":"T1E2"}"""), null)
    }

    @Test fun theNextFileTakesNothingOfTheOneBefore() = takesNothing {
        listener.onPlayerError(PlaybackException("gone", null, PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND))
    }

    /** The file in play fails, and the next one opens. */
    private fun Screen.nextFile() {
        val before = player().url
        listener.onPlayerError(PlaybackException("gone", null, PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND))
        for (i in 1..20) {
            main.idleFor(Duration.ofSeconds(1))
            worker.runAll()
            main.idle()
            val view = window.decorView.allViews.filterIsInstance<PlayerView>().singleOrNull()
            if (view?.player != null && view.player!!.url != before) break
        }
        opens()
        assertNotEquals(before, player().url)
    }

    /** A place of the film a little ahead, where a line is on: nothing of it counts as played. */
    private fun Screen.line() = said(PlayerEvents.at!! / 6_000 * 6_000 + 64_500)

    /** Only the lines go on: their time, the two minutes and the notice are of each file (#5462, #5607). */
    @Test fun theOneThatTookThePlaceGoesOnInTheNextFile() = viewing {
        answer = { other }
        reads()
        told(130)
        assertEquals("d", line())
        playback.shiftSubtitles(300)
        answer = { """{"answer":"none"}""" }
        nextFile()
        assertEquals("c", line())
        assertNull(playback.fit)
        assertEquals(0L, playback.subtitleDelayMs)
        assertFalse(playback.captionPicked)
        assertNotEquals(changed, notice())
        reads()
        plays(110)
        assertEquals(1, asked.size)
        assertEquals(emptyList<String>(), told(20))
        assertEquals("c".repeat(32), asked.last().getString("subtitle"))
        assertEquals(2, asked.size)

        // She can still go back, and then it is hers in every file.
        assertTrue(playback.tookPlace("finder-imdb-2"))
        playback.backToBefore(player())
        main.idle()
        assertEquals("a", line())
        answer = { other }
        nextFile()
        assertEquals("a", line())
        assertTrue(playback.captionPicked)
        assertFalse(playback.tookPlace("finder-imdb-0"))
        reads()
        told(130)
        assertEquals("a", line())
        assertEquals(0, asked.last().getJSONArray("others").length())
    }

    @Test fun oneThatHasItsTimeInTheNextFileComesFirst() = timedNext { settled = true }
    @Test fun oneThatOneCasaConfirmedThereComesFirstToo() = timedNext { kept = true }
    @Test fun oneThatThisDeviceConfirmedThereComesFirstToo() = timedNext { fit = SpeechFit(1.0, 0) }
    private fun timedNext(knows: Screen.() -> Unit) = viewing {
        answer = { other }
        reads()
        told(130)
        assertEquals("d", line())
        knows()
        nextFile()
        assertEquals("a", line())
        assertFalse(playback.tookPlace("finder-imdb-0"))
        assertFalse(playback.captionPicked)
    }

    @Test fun onePickedByHandIsHersInTheNextFileToo() = viewing {
        reads()
        val b = playback.listed(player().currentTracks).available(C.TRACK_TYPE_TEXT).first { it.format.id == "finder-imdb-1" }
        playback.pickText(player(), b)
        answer = { if (it.getJSONArray("others").length() == 0) """{"answer":"none"}""" else other }
        nextFile()
        assertEquals("b", line())
        // The one after it lists another in her language alone, which stands for hers.
        gone += "b"
        nextFile()
        reads()
        told(130)
        assertEquals("a", line())
        assertEquals(0, asked.last().getJSONArray("others").length())
    }

    /** The answer about one file comes as [next] takes its place (#5457, #5345). */
    private fun takesNothing(next: Screen.() -> Unit) = viewing {
        val before = playback.speechSync
        answer = {
            next()
            other
        }
        reads()
        while (asked.isEmpty()) plays(1)
        answer = { """{"answer":"none"}""" }
        main.idleFor(Duration.ofSeconds(1))
        val told = notice()
        opens()
        assertNotEquals(changed, told)
        assertNotEquals(changed, notice())
        assertNotSame(before, playback.speechSync)
        assertNotNull(playback.speechSync)
        assertFalse(playback.tookPlace("finder-imdb-2"))
        assertNull(playback.fit)
        reads()
        plays(110)
        assertEquals("a", said(PlayerEvents.at!! / 6_000 * 6_000 + 10_500))
        assertEquals(1, asked.size)
        plays(20)
        assertEquals(2, asked.size)
        assertEquals("a".repeat(32), asked.last().getString("subtitle"))
    }
}
