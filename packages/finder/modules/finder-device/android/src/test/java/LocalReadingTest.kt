package cloud.temestudo.finder

import android.app.Application
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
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
        FileReading(file, url, needs, { it.run() }, { false }, { sent += it }, { throw it }) { at, _, _ -> asked += at; embedded }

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

    @Test fun onMobileDataNothingIsAskedAndTheReadingGoesOnOnWifi() {
        val wifi = AtomicBoolean(false)
        val read = FixtureReading(wifi::get)
        read.file.start(TitlePlayback(null).apply { loading = false })
        read.assertWaits()
        wifi.set(true)
        read.assertSent()
    }

    /** A file the disk does not keep has no reading ahead. */
    @Test fun withNothingReadAheadItFollowsThePlayersLoading() {
        val playback = TitlePlayback(null)
        val read = FixtureReading()
        read.file.start(playback)
        read.assertWaits()
        playback.loading = false
        read.assertSent()
    }

    @Test fun leavingTheFilmEndsAReadingThatWaitsAndNothingIsSent() {
        val playback = TitlePlayback(null)
        val read = FixtureReading()
        read.file.start(playback)
        read.assertWaits()
        read.file.stop(playback)
        read.working.join(10_000)
        assertFalse(read.working.isAlive)
        assertTrue(read.source.opened.isEmpty())
        assertFalse(read.sent.isDone)
        assertTrue("leaving is no failure", read.reasons.isEmpty())
    }

    @Test fun aReadingThatFailsSaysWhyAndSendsNothing() {
        val sent = mutableListOf<JSONObject>()
        val told = mutableListOf<String>()
        FileReading(file, url, listOf("embedded"), { it.run() }, { true }, { sent += it }, { told += it.kind() }) { _, _, _ ->
            throw IOException("the source is gone")
        }.start(TitlePlayback(null))
        assertEquals(listOf("ioexception"), told)
        assertTrue(sent.isEmpty())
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
