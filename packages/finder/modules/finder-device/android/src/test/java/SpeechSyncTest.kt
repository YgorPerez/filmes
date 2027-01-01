package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** When the speech is listened for, and when that ends (#5438). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SpeechSyncTest {
    private val main = shadowOf(Looper.getMainLooper())
    private val playback = TitlePlayback(null)
    private val sent = mutableListOf<JSONObject>()
    private var answer: (JSONObject) -> String = { NOTHING }
    private var told = 0
    private val film = AskedFilm(talkingFilm(100))
    private val reads = ArrayDeque<Runnable>()
    private var waits = false
    private val reader = SteppedClock()

    private fun sync(ahead: Boolean = false, file: AskedFilm = film, found: List<ExternalSubtitle> = listed("", "")) = SpeechSync(playback, JSONObject(), found,
        Handler(Looper.getMainLooper()), { it.run() }, { sent += it.getJSONObject("alignment"); JSONObject(answer(sent.last())) }, {},
        ahead = if (!ahead) null else { audio, cancelled ->
            SpeechAhead(file, Uri.parse("https://download.test/film.mkv"), audio, { FakeSpeechDecoder() }, cancelled, { waits }, reader)
        }, reader = { reads += it }) { told++ }.also {
        playback.speechSync = it
        it.select(tracks("a"))
        main.idle()
    }

    /** The server's list, with [fields] of each subtitle. */
    private fun listed(vararg fields: String) = ExternalSubtitle.list(JSONArray("[" + fields.withIndex().joinToString { (i, more) ->
        """{"url":"/api/legendas/${"ab"[i].toString().repeat(32)}.vtt","language":"pt","match":"imdb"$more}""" } + "]"))
        .mapIndexed { i, it -> it.copy(id = "finder-imdb-${"ab"[i]}") }

    private fun tracks(subtitle: String, audio: String = "2") = Tracks(listOf("0:$audio" to "audio/ac3", "1:finder-imdb-$subtitle" to "text/vtt").map { (id, mime) ->
        Tracks.Group(TrackGroup(Format.Builder().setId(id).setSampleMimeType(mime).build()), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))
    })

    private fun plays(fromS: Int, seconds: Int) {
        val speech = playback.speech ?: return
        speech.start(fromS * 1_000_000L, 1000)
        repeat(seconds * 1000) { i ->
            val ms = fromS * 1000 + i
            speech.feed(if (ms % 1400 in 500..900) (ms % 3 - 1) * 0.3f else 0.0001f)
        }
        speech.stop()
        main.idle()
    }

    /** The parts asked for are read. */
    private fun readAll() {
        while (reads.isNotEmpty()) {
            reads.removeFirst().run()
            main.idle()
        }
    }

    private fun after(seconds: Long) = main.idleFor(Duration.ofSeconds(seconds))
    private fun logged() = ShadowLog.getLogsForTag("FinderSubtitle").map { it.msg }
    private fun JSONObject.stretches() = getJSONArray("heard").let { all -> List(all.length()) { all.getJSONArray(it).getLong(0) to all.getJSONArray(it).getLong(1) } }

    @Test fun theListeningEndsWhenTheTimeIsSure() {
        sync()
        answer = { FITTED }
        plays(0, 70)
        assertTrue(sent.isEmpty())
        plays(70, 30)
        assertEquals(1, sent.size)
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
        assertNull(playback.speech)
        assertEquals(1, told)
        assertEquals(SyncState.SYNCED, playback.syncState("1:finder-imdb-a"))
        assertTrue("${logged()}", logged().first().startsWith("fitted by speech") && "ratio 1.0, shift 3000 ms, for the whole film" in logged().first())
    }

    /** A guess from the same kind of release is checked too: it is right, and stays. */
    @Test fun aTimeThatIsRightStaysInSilence() {
        sync()
        answer = { """{"alignment":null,"confirmed":true}""" }
        plays(0, 100)
        assertNull(playback.fit)
        assertNull(playback.speech)
        assertEquals(0, told)
    }

    /** What another viewing of this file confirmed (#5463). */
    @Test fun aKeptTimeIsHeardOnlyUntilItIsConfirmed() {
        val raw = ""","kept":true,"raw":"/api/legendas/${"c".repeat(32)}.vtt""""
        val sync = sync(ahead = true, found = listed("$raw,\"synced\":true", raw))
        assertNull(playback.speech)
        after(120)
        assertTrue(reads.isEmpty())
        assertTrue("${logged()}", logged().isEmpty())
        // By one Casa alone, it is checked, and its own id asked about.
        answer = { """{"alignment":null,"confirmed":true}""" }
        sync.select(tracks("b"))
        plays(0, 100)
        assertEquals("b".repeat(32), sent.single().getString("subtitle"))
        assertNull(playback.speech)
        assertEquals(0, told)
    }

    @Test fun aFitThatIsNotSureIsUsedAndRefined() {
        sync()
        answer = { """{"alignment":{"ratio":1.001,"offset":2900}}""" }
        plays(0, 100)
        assertEquals(SpeechFit(1.001, 2900), playback.fit)
        assertNotNull(playback.speech)
        answer = { FITTED }
        // A jump keeps what was heard.
        playback.speechSync!!.seek()
        plays(3000, 40)
        assertEquals(listOf(0L to 100_000L, 3_000_000L to 3_040_000L), sent.last().stretches())
        assertEquals(1.001, sent.last().getJSONObject("previous").getDouble("ratio"), 0.0)
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
        // She would not see so small a change.
        assertEquals(1, told)
    }

    @Test fun itIsNotListenedForForever() {
        sync()
        for (at in 0 until 1800 step 300) plays(at, 300)
        assertNull(playback.speech)
        assertEquals(SyncState.PENDING, playback.syncControls("1:finder-imdb-a"))
        assertTrue("${logged()}", logged().last().startsWith("kept its own time, no fit, its limit of time"))
        assertTrue(sent.all { it.getJSONArray("speech").length() <= 300 })
        // Another subtitle gets its own time, from what was heard already.
        answer = { FITTED }
        playback.speechSync!!.select(tracks("b"))
        main.idle()
        assertEquals("b".repeat(32), sent.last().getString("subtitle"))
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
    }

    @Test fun whyTheSubtitleKeptItsTimeIsSaid() {
        for ((seconds, why) in listOf(0 to "no sound to hear", 50 to "too little speech", 100 to "no fit")) {
            ShadowLog.clear()
            sync()
            plays(0, seconds)
            playback.speechSync = null
            main.idle()
            assertTrue("${logged()}", logged().last().startsWith("kept its own time, $why, the source or the subtitle changed"))
        }
    }

    @Test fun partsOfTheFilmAreReadUntilTheTimeIsSure() {
        sync(ahead = true)
        plays(0, 10)
        assertTrue(reads.isEmpty())
        after(16)
        // Two parts are needed here, and nothing of the third is read.
        answer = { if (it.stretches().size < 3) """{"alignment":{"ratio":1.001,"offset":9000}}""" else FITTED }
        var most: SpeechFit? = null
        while (reads.isNotEmpty()) {
            reads.removeFirst().run()
            main.idle()
            most = most ?: playback.fit
        }
        // The first fit was not sure, and waited.
        assertEquals(SpeechFit(1.0, 3000), most)
        assertEquals(1, told)
        assertEquals(listOf(0L, 49L, 84L), sent.last().stretches().map { it.first / 60_000 })
        assertNull(playback.speech)
        assertFalse(film.open)
        assertTrue("${logged()}", logged().any { it.startsWith("no more is read ahead") && "2 parts" in it })
    }

    @Test fun aFitThatIsNotSureDoesNotWaitForAReadingThatStandsStill() {
        sync(ahead = true)
        plays(0, 100)
        answer = { """{"alignment":{"ratio":1.0,"offset":9000}}""" }
        after(16)
        plays(100, 40)
        assertNull(playback.fit)
        after(61)
        assertEquals(SpeechFit(1.0, 9000), playback.fit)
    }

    /** What is heard meanwhile says nothing of it any more (#5457). */
    @Test fun aFitThatWaitsIsForgottenWhenTheNextAnswerDoesNotGiveIt() {
        sync(ahead = true)
        plays(0, 100)
        answer = { """{"alignment":{"ratio":1.0,"offset":9000}}""" }
        after(16)
        plays(100, 40)
        answer = { NOTHING }
        val before = sent.size
        plays(140, 40)
        assertEquals(before + 1, sent.size)
        after(61)
        assertNull(playback.fit)
        assertEquals(0, told)
    }

    @Test fun aFileThatCannotBeReadAheadIsHeardAsItPlays() {
        sync(ahead = true, file = AskedFilm(ByteArray(4096)))
        after(16)
        readAll()
        assertTrue("${logged()}", logged().single().startsWith("no more is read ahead, not_matroska"))
        answer = { """{"alignment":{"ratio":1.0,"offset":9000}}""" }
        plays(0, 100)
        assertEquals(SpeechFit(1.0, 9000), playback.fit)
    }

    /** What #5460 does when the file's own lines answer: it ends all of it. */
    @Test fun aSourceThatGoesStopsTheReading() {
        sync(ahead = true)
        after(16)
        val part = reads.removeFirst()
        playback.speechSync = null
        main.idle()
        part.run()
        main.idle()
        readAll()
        assertFalse(film.open)
        assertTrue(film.opened.isEmpty())
        assertTrue(sent.isEmpty())
        assertNull(playback.fit)
    }

    @Test fun askedForAgainOnlyWhatPlaysFromThereCounts() {
        val sync = sync()
        answer = { FITTED }
        plays(0, 100)
        sync.reset(undo = false)
        main.idle()
        assertEquals(1, sent.size)
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
        plays(2000, 100)
        assertEquals(listOf(2_000_000L to 2_100_000L), sent.last().stretches())
        // Undone and wanted back, what was heard still says it.
        sync.reset(undo = true)
        assertNull(playback.fit)
        assertNull(playback.speech)
        sync.reset(undo = false)
        main.idle()
        assertEquals(3, sent.size)
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
    }

    /** The voice changes nothing of when the lines are said. */
    @Test fun anotherVoiceKeepsTheTime() {
        val sync = sync()
        answer = { FITTED }
        plays(0, 100)
        sync.select(tracks("a", audio = "3"))
        main.idle()
        assertEquals(SpeechFit(1.0, 3000), playback.fit)
        assertNull(playback.speech)
        assertEquals(1, sent.size)
    }

    private companion object {
        const val NOTHING = """{"alignment":null}"""
        const val FITTED = """{"alignment":{"ratio":1,"offset":3000},"confirmed":true}"""
    }
}
