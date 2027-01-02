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
import kotlin.math.abs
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

private const val PT = "finder-imdb-0"

/** The subtitle found by the title goes to the time of the file's own ones (#5460), over the player of a title. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [InitiallyPausedTitle::class, PlayerEvents::class])
class FileReferenceTest {
    class Screen : ViewingActivity() {
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        val held = ArrayDeque<Runnable>()
        var holding = false
        override val torrentWorker = java.util.concurrent.Executor { if (holding) held.add(it) else it.run() }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        var cut = 1
        /** The subtitle's own lines, a second long, each saying its number. */
        var lines = List(1000) { 10_000L + it * 6_000 }
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val last = request.url.pathSegments.last()
                val response = when {
                    last.endsWith(".vtt") -> "WEBVTT\n\n" + (if (last.startsWith("b")) lines.map { it + 40_000 } else lines).withIndex().joinToString("\n\n") { (i, at) -> "${stamp(at)} --> ${stamp(at + 1000)}\n$i" }
                    last == "resolver" -> """{"url":"https://download.test/$cut.mkv","next":$cut,"sources":[1,2]}"""
                    else -> """{"position":10000,"revisions":[2]}"""
                }
                okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body(response.toResponseBody()).build()
            }.build(), store)
        }
        private fun stamp(ms: Long) = "%02d:%02d:%02d.%03d".format(ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
        /** The server moved it by a time one Casa found (#5463); its original is 40 s later. */
        var moved = false
        /** More than one said so: nobody checks it. */
        var settled = false
        internal var file: SubtitleFile? = null
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(listOf(ExternalSubtitle(PT, "$ORIGIN/api/legendas/${"a".repeat(32)}.vtt", "pt", SubtitleOrigin.IMDB,
                raw = "$ORIGIN/api/legendas/${"b".repeat(32)}.vtt".takeIf { moved }, kept = settled, synced = settled)), file)
        val questions = mutableListOf<JSONObject>()
        /** What was asked by the file's own times. */
        val asked = mutableListOf<JSONObject>()
        var answer: (JSONObject) -> String = { """{"answer":"unsure","alignment":null,"why":"no clear fit"}""" }
        override fun alignSpeech(device: String, body: JSONObject): JSONObject {
            questions += body
            val alignment = body.getJSONObject("alignment")
            if (!alignment.has("reference")) return JSONObject("""{"alignment":{"ratio":1,"offset":-9000}}""")
            asked += alignment
            return JSONObject(answer(alignment))
        }
    }

    private val main = shadowOf(Looper.getMainLooper())
    private lateinit var events: Player.Listener

    @After fun clock() {
        PlayerEvents.at = null
    }

    private fun viewing(tv: Boolean = false, autosync: Boolean = true, found: Screen.() -> Unit = {}, run: Screen.() -> Unit) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","subtitleAutosync":$autosync,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        PlayerEvents.at = 1_000
        val controller = Robolectric.buildActivity(Screen::class.java, intent).setup()
        try {
            controller.get().found()
            controller.get().open()
            controller.get().run()
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private fun Screen.open() {
        worker.runAll()
        main.idle()
        voice("en")
    }

    /** Late subtitles listen to the player too: the title's own listener is the one from before them. */
    private fun Screen.voice(language: String) {
        val title = ViewingActivity::class.java.getDeclaredField("titleListener").also { it.isAccessible = true }
        events = title.get(this) as Player.Listener
        events.onTracksChanged(Tracks(listOf(Tracks.Group(
            TrackGroup(Format.Builder().setId(language).setLanguage(language).setSampleMimeType("audio/aac").build()), false,
            intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true)))))
        main.idle()
    }

    private val playback get() = openedPlayback!!

    /** The player reads [film] up to where its index is known, or all of it. */
    private fun reads(film: ByteArray, whole: Boolean = false) {
        playback.file!!.styled!!.read(film, whole)
        main.idle()
    }

    private fun Screen.said(at: Long): String? {
        PlayerEvents.at = at
        main.idleFor(Duration.ofMillis(100))
        return playback.cues!!.placed.firstOrNull()?.text?.toString()
    }

    private fun Screen.notice() = window.decorView.allViews.filterIsInstance<PickNotice>().single().text.toString()
    private fun logged() = ShadowLog.getLogsForTag("FinderSubtitle").map { it.msg }.filter { "listening ended" !in it }

    /** A subtitle made for 25 fps, 12 s early: each line shows at its time × 1.0427 + 12 s. */
    private val fast = 25 / 23.976
    private val fitted = """{"answer":"fitted","alignment":{"ratio":$fast,"offset":12000},"evidence":900,"share":0.9,"covers":[10000,6000000],"drift":0}"""
    private val full = (10_000 until 100 * 60_000 step 6_000).toList()
    private fun Screen.assertInTime(vararg lines: Int) = lines.forEach { i ->
        val at = (this.lines[i] * fast + 12_000).toLong()
        assertNotEquals("$i", said(at - 200))
        assertEquals("$i", said(at + 100))
        assertEquals("$i", said(at + (1000 * fast).toLong() - 100))
        assertNotEquals("$i", said(at + (1000 * fast).toLong() + 100))
    }

    @Test fun phone() = wholeFilm(false)
    @Test fun television() = wholeFilm(true)
    private fun wholeFilm(tv: Boolean) = viewing(tv) {
        answer = { fitted }
        assertEquals("0", said(10_500))
        reads(subtitledFilm(100, Said(full)))
        val sent = asked.single()
        assertEquals(setOf("subtitle", "reference"), sent.keys().asSequence().toSet())
        assertEquals("a".repeat(32), sent.getString("subtitle"))
        val reference = sent.getJSONObject("reference")
        assertTrue(reference.getBoolean("whole"))
        assertEquals(full, reference.getJSONArray("starts").let { all -> List(all.length(), all::getInt) })
        // The line on the screen ends as it began, and nobody listens any more.
        assertNull(playback.speech)
        assertEquals("0", said(10_900))
        assertEquals("", notice())
        assertNull(said(11_100))
        assertEquals("Legenda sincronizada automaticamente", notice())
        assertEquals(SyncState.SYNCED, playback.syncState(PT))
        // At the start, in the middle and at the end, and back again.
        assertInTime(0, 1, 450, 940, 300)
        events.onPositionDiscontinuity(place(5_000_000), place(1_000), Player.DISCONTINUITY_REASON_SEEK)
        assertNull(playback.speech)
        assertInTime(2)
        // Another voice of the same file asks nothing again.
        voice("fr")
        assertInTime(3)
        assertEquals(1, asked.size)
        assertTrue("${logged()}", logged().single().let { "fitted by the file's index, text, 999 starts, ratio 1.0427" in it && "shift 12000 ms, 1 pieces" in it })
    }

    @Test fun anMp4IsComparedByTheTimesInItsHeader() = viewing {
        answer = { fitted }
        val file = playback.file!!.styled!!
        file.read(mp4Film(100, Said(full, "tx3g")), whole = false, extractor = file.mp4())
        main.idle()
        val reference = asked.single().getJSONObject("reference")
        assertTrue(reference.getBoolean("whole"))
        assertEquals(full, reference.getJSONArray("starts").let { all -> List(all.length(), all::getInt) })
        assertNull(playback.speech)
        said(11_100)
        assertInTime(0, 450, 940)
    }

    @Test fun theManualDelayCountsOnTopAndDesfazerMovesNothingAnyMore() = viewing {
        answer = { fitted }
        reads(subtitledFilm(100, Said(full)))
        playback.shiftSubtitles(500)
        val at = (lines[5] * fast + 12_000).toLong()
        assertNotEquals("5", said(at + 300))
        assertEquals("5", said(at + 700))
        val player = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        playback.undoSync(player, PT)
        assertEquals(SyncState.RAW, playback.syncState(PT))
        reads(subtitledFilm(100, Said(full)))
        assertEquals("5", said(lines[5] + 700))
        assertEquals(1, asked.size)
        playback.syncAgain(player, PT)
        main.idle()
        assertEquals(2, asked.size)
        assertEquals("5", said(at + 700))
    }

    @Test fun desfazerBeforeTheAnswerHoldsToo() = viewing {
        answer = { fitted }
        holding = true
        reads(subtitledFilm(100, Said(full)))
        playback.undoSync(window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!, PT)
        held.removeFirst().run()
        main.idle()
        assertEquals("5", said(lines[5] + 500))
        assertEquals("", notice())
    }

    @Test fun turnedOffNothingIsAskedOrMoved() = viewing(autosync = false) {
        reads(subtitledFilm(100, Said(full)))
        assertTrue(asked.isEmpty())
        assertEquals("5", said(lines[5] + 500))
    }

    /** The film has 60 s that the subtitle lacks after line 9, and lacks what lines 20 to 24 say. */
    @Test fun eachPartOfAnotherCutHasItsOwnTime() = viewing {
        val pieces = listOf(0L to 2_000L, lines[10] to 62_000L, lines[25] to 32_000L)
        answer = { """{"answer":"fitted","alignment":{"ratio":1,"offset":2000,"pieces":[${pieces.joinToString { (from, by) ->
            """{"from":$from,"offset":$by}""" }}]},"evidence":900,"share":0.9,"covers":[10000,6000000],"drift":0}""" }
        reads(subtitledFilm(100, Said(full)))
        for ((line, by) in listOf(0 to 2_000, 9 to 2_000, 10 to 62_000, 19 to 62_000, 25 to 32_000, 900 to 32_000)) {
            assertNull("$line", said(lines[line] + by - 200))
            assertEquals("$line", said(lines[line] + by + 500))
            assertNull("$line", said(lines[line] + by + 1_200))
        }
        // Between the two parts nothing is said, and no line of the scene the film lacks is.
        for (at in lines[9] + 3_200 until lines[10] + 62_000 step 500) assertNull("$at", said(at))
        val shown = (lines[19] + 62_000 until lines[26] + 32_000 step 250).mapNotNull { said(it) }.distinct()
        assertEquals(listOf("19", "25"), shown)
    }

    @Test fun theNextTrackIsAskedAboutWhenOneFitsNothing() = viewing {
        val other = full.map { it + 700 }.drop(3)
        answer = { if (it.getJSONObject("reference").getJSONArray("starts").getInt(0) == other[0]) fitted else """{"answer":"unsure","alignment":null,"why":"no clear fit","evidence":3,"share":0.1}""" }
        reads(subtitledFilm(100, Said(full), Said(other)))
        assertEquals(2, asked.size)
        assertInTime(5)
        assertEquals(listOf("no fit", "fitted"), logged().map { it.substringBefore(" by") })
    }

    private val right = """{"answer":"right","alignment":{"ratio":1,"offset":0},"evidence":900,"share":0.9,"covers":[0,1],"drift":0}"""

    /** The time one Casa found (#5463): in place from the first line, checked in silence, and Desfazer goes to the original. */
    @Test fun aKeptTimeShowsFromTheFirstLineAndIsConfirmedForItsFile() = viewing(found = {
        moved = true
        file = SubtitleFile(JSONObject("""{"hash":"8e245d9679d31e12","size":300000,"language":"pt-BR"}"""), 0)
        answer = { right }
    }) {
        assertEquals("0", said(lines[0] + 500))
        reads(subtitledFilm(100, Said(full)))
        val question = questions.single()
        assertEquals("8e245d9679d31e12", question.getString("hash"))
        assertEquals(300_000, question.getInt("size"))
        assertEquals(setOf("subtitle", "reference"), question.getJSONObject("alignment").keys().asSequence().toSet())
        assertEquals("", notice())
        assertEquals("5", said(lines[5] + 500))
        val player = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        playback.undoSync(player, PT)
        main.idle()
        assertEquals(SyncState.RAW, playback.syncState(PT))
        assertEquals("5", said(lines[5] + 40_500))
        assertEquals(1, asked.size)
        playback.syncAgain(player, PT)
        main.idle()
        assertEquals("5", said(lines[5] + 500))
        assertEquals(2, asked.size)
    }

    /** Asked for again (#5457): what more than one confirmed stays on, and gives way to what this film says from here. */
    @Test fun aSettledTimeIsTriedAgainWhenSheAsks() = viewing(found = {
        moved = true
        settled = true
        answer = { fitted }
    }) {
        reads(subtitledFilm(100, Said(full)))
        assertTrue(asked.isEmpty())
        assertEquals(SyncState.SYNCED, playback.syncState(PT))
        assertEquals("5", said(lines[5] + 500))
        val player = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        val at = player.currentPosition
        holding = true
        playback.syncAgain(player, PT)
        main.idle()
        assertEquals("5", said(lines[5] + 600))
        holding = false
        while (held.isNotEmpty()) held.removeFirst().run()
        main.idle()
        assertEquals("a".repeat(32), asked.single().getString("subtitle"))
        assertEquals(at, asked.single().getLong("from"))
        said(lines[5] + 1_200)
        assertInTime(6, 940)
        assertEquals(SyncState.SYNCED, playback.syncState(PT))
        // Undone and asked for again, it is tried again too.
        playback.undoSync(player, PT)
        main.idle()
        assertEquals("5", said(lines[5] + 40_500))
        playback.syncAgain(player, PT)
        main.idle()
        assertEquals(2, asked.size)
        assertInTime(6)
    }

    @Test fun aFileWithoutAHashIsNotNamed() = viewing {
        reads(subtitledFilm(100, Said(full)))
        assertFalse(questions.first().has("hash"))
    }

    @Test fun aSubtitleThatIsRightStaysAndEndsTheListeningInSilence() = viewing {
        answer = { """{"answer":"right","alignment":{"ratio":1,"offset":0},"evidence":900,"share":0.9,"covers":[0,1],"drift":0}""" }
        assertNotNull(playback.speech)
        reads(subtitledFilm(100, Said(full)))
        assertNull(playback.speech)
        assertEquals("5", said(lines[5] + 500))
        assertEquals("", notice())
    }

    /** The film stands still, and only what the test says is heard: the simulated player would play on beside it. */
    private fun Screen.quiet() {
        val player = window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!
        player.pause()
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build()
        player.settle()
    }

    /** A server from before refuses the question: the speech is heard and moves the subtitle, as it always did. */
    @Test fun anOlderServerLeavesItToTheSpeech() = viewing {
        quiet()
        answer = { throw Refusal(400) }
        reads(subtitledFilm(100, Said(full)))
        main.idleFor(Duration.ofSeconds(30))
        assertEquals(1, asked.size)
        val speech = playback.speech!!
        speech.start(0, 1000)
        repeat(126_000) { ms -> speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f) }
        main.idle()
        // It is not sure, and what is read ahead may take a minute to say more.
        main.idleFor(Duration.ofSeconds(65))
        assertEquals("5", said(lines[5] - 9_000 + 500))
        assertTrue("${logged()}", logged().any { "not compared" in it && "400" in it })
    }

    @Test fun aServerThatDoesNotAnswerIsAskedAgain() = viewing {
        var down = true
        answer = { if (down) throw java.io.IOException("down") else fitted }
        reads(subtitledFilm(100, Said(full)))
        down = false
        main.idleFor(Duration.ofSeconds(6))
        assertInTime(5)
    }

    /** As HandBrake writes a file. Later answers refine the first, and a small change is not told. */
    @Test fun withNoLinesInTheIndexThoseReadAreCompared() = viewing {
        var offset = 12_000
        answer = {
            if (it.getJSONObject("reference").getJSONArray("starts").length() < 30) """{"answer":"unsure","alignment":null,"why":"no clear fit"}"""
            else fitted.replace("12000", "$offset").also { offset = 12_300 }
        }
        val film = subtitledFilm(5, Said(full.filter { it < 300_000 }), indexed = false)
        reads(film)
        assertTrue(asked.isEmpty())
        reads(film, whole = true)
        val counts = asked.map { it.getJSONObject("reference").getJSONArray("starts").length() }
        assertTrue("$counts", counts.first() >= 20 && counts.size <= 5)
        assertFalse(asked.last().getJSONObject("reference").getBoolean("whole"))
        assertNull(playback.speech)
        assertNull(said(1_000))
        assertTrue(abs(playback.fit!!.offset - 12_150) == 150L)
        assertEquals("Legenda sincronizada automaticamente", notice())
        main.idleFor(Duration.ofSeconds(5))
        assertEquals("", notice())
        // More of the film, and a little closer.
        reads(subtitledFilm(9, Said(full.filter { it < 540_000 }), indexed = false), whole = true)
        said(1_000)
        assertEquals(12_300L, playback.fit!!.offset)
        assertEquals("", notice())
    }

    @Test fun anotherFileIsComparedByItsOwnTimes() = viewing {
        answer = { fitted }
        holding = true
        reads(subtitledFilm(100, Said(full)))
        val first = playback.file!!.styled!!
        cut = 2
        events.onPlayerError(PlaybackException("lost", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        main.idle()
        holding = false
        open()
        assertNotSame(first, playback.file!!.styled)
        // The answer about the file that is gone, and what is still read of it.
        while (held.isNotEmpty()) held.removeFirst().run()
        first.read(subtitledFilm(100, Said(full)), whole = false)
        main.idle()
        assertNull(playback.fit)
        val before = asked.size
        val next = full.map { it + 40_000 }.dropLast(8)
        reads(subtitledFilm(100, Said(next)))
        assertEquals(before + 1, asked.size)
        assertEquals(next[0], asked.last().getJSONObject("reference").getJSONArray("starts").getInt(0))
        assertInTime(5)
    }

    private fun place(ms: Long) = Player.PositionInfo(null, 0, null, null, 0, ms, ms, -1, -1)
}
