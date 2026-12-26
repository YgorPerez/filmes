package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LocalReadingTest {
    private val file = SubtitleFile(JSONObject().put("hash", "8e245d9679d31e12").put("size", 12909756).put("language", "pt-BR"), 0)
    private val url = "http://127.0.0.1:40000/abc/0"

    private fun reading(needs: List<String>, embedded: Embedded?, sent: MutableList<JSONObject>, asked: MutableList<String> = mutableListOf()) =
        FileReading(file, url, needs, { it.run() }, { false }, { sent += it }) { at, _, _ -> asked += at; embedded }

    @Test fun theEmbeddedTrackGoesAsTextUnderTheFilesQuery() {
        val sent = mutableListOf<JSONObject>()
        val asked = mutableListOf<String>()
        val playback = TitlePlayback(null)
        reading(listOf("embedded"), Embedded(EmbeddedTrack("en", "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n")), sent, asked).start(playback)
        assertEquals(listOf(url), asked)
        assertEquals("8e245d9679d31e12", sent.single().getString("hash"))
        assertEquals("en", sent.single().getJSONObject("embedded").getString("language"))
        assertNull(playback.speech)
    }

    @Test fun aFileWithNoTextTrackSaysSoAndOneThatCannotBeReadSaysNothing() {
        val sent = mutableListOf<JSONObject>()
        reading(listOf("embedded"), Embedded(null), sent).start(TitlePlayback(null))
        assertEquals(false, sent.single().get("embedded"))
        sent.clear()
        reading(listOf("embedded"), null, sent).start(TitlePlayback(null))
        assertTrue(sent.isEmpty())
    }

    private val source = WatchedFile()
    @Volatile private var wifi = true
    /** Several steps of the reading that found it still has to wait. */
    private val waited = CountDownLatch(3)
    private val sent = CompletableFuture<JSONObject>()
    private var working: Thread? = null

    /** Reads a real file as the app does, beside the film. */
    private fun beside() = FileReading(file, url, listOf("embedded"), { work -> working = thread { work.run() } }, { wifi }, { sent.complete(it) }) { _, cancelled, waits ->
        embeddedText(source, Uri.fromFile(File(javaClass.classLoader!!.getResource("embedded-en.mkv").toURI())), cancelled, Double.POSITIVE_INFINITY) {
            waits().also { if (it) waited.countDown() }
        }
    }

    private fun assertWaits() {
        assertTrue(waited.await(10, TimeUnit.SECONDS))
        assertTrue(source.opened.isEmpty())
        assertFalse(sent.isDone)
    }

    private fun assertSent() = assertEquals("en", sent.get(10, TimeUnit.SECONDS).getJSONObject("embedded").getString("language"))

    @Test fun onMobileDataNothingIsAskedAndTheReadingGoesOnOnWifi() {
        wifi = false
        beside().start(TitlePlayback(null).apply { loading = false })
        assertWaits()
        wifi = true
        assertSent()
    }

    /** A file the disk does not keep has no reading ahead. */
    @Test fun withNothingReadAheadItFollowsThePlayersLoading() {
        val playback = TitlePlayback(null)
        beside().start(playback)
        assertWaits()
        playback.loading = false
        assertSent()
    }

    @Test fun leavingTheFilmEndsAReadingThatWaitsAndNothingIsSent() {
        val playback = TitlePlayback(null)
        val read = beside()
        read.start(playback)
        assertWaits()
        read.stop(playback)
        working!!.join(10_000)
        assertFalse(working!!.isAlive)
        assertTrue(source.opened.isEmpty())
        assertFalse(sent.isDone)
    }

    /** On mobile data too: [reading] is never on Wi-Fi. */
    @Test fun theSpeechHeardIsSentWhenTheFileStops() {
        val sent = mutableListOf<JSONObject>()
        val playback = TitlePlayback(null)
        val read = reading(listOf("speech"), null, sent)
        read.start(playback)
        val speech = playback.speech!!
        speech.start(0, 1000)
        // Four minutes of faint hiss with a second of loud noise in each ten.
        var state = 3
        repeat(240_000) { i ->
            state = state * 1664525 + 1013904223
            val noise = state.toFloat() / Int.MAX_VALUE
            speech.feed(if (i % 10_000 in 5000 until 6000) 0.3f * noise else 0.0005f * noise)
        }
        read.stop(playback)
        assertNull(playback.speech)
        val spans = sent.single().getJSONArray("speech")
        assertEquals(24, spans.length())
        assertEquals(5_000L, spans.getJSONArray(0).getLong(0))
        assertEquals(15_000L, spans.getJSONArray(1).getLong(0))
    }
}
