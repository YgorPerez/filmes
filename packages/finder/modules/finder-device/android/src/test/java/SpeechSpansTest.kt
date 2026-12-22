package cloud.temestudo.finder

import android.app.Application
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SpeechSpansTest {
    /** The spans of packages/finder/speech-golden.json, which the PC service also finds. */
    private val golden: List<LongArray> by lazy {
        val file = listOf("../../../speech-golden.json", "packages/finder/speech-golden.json").map(::File).first { it.exists() }
        val spans = JSONObject(file.readText()).getJSONArray("spans")
        List(spans.length()) { longArrayOf(spans.getJSONArray(it).getLong(0), spans.getJSONArray(it).getLong(1)) }
    }

    private val talks = listOf(1000 to 2500, 4000 to 4300, 4400 to 6000, 8000 to 8100, 9000 to 11200)

    /** The PC service's speechSignal (listen_test.go): faint hiss, loud bursts where [talks] talks. */
    private fun signal(rate: Int = 11025): ShortArray {
        var state = 7
        return ShortArray(12 * rate) { i ->
            state = state * 1664525 + 1013904223
            val noise = state.toDouble() / Int.MAX_VALUE
            val ms = i.toLong() * 1000 / rate
            val loud = talks.any { (from, to) -> ms >= from && ms < to }
            val v = if (loud) 6000 * noise + 4000 * sin(2 * PI * 220 * i / rate) else 20 * noise
            Math.round(v).toInt().toShort()
        }
    }

    @Test fun findsTheSpansThePcServiceFinds() {
        val detector = SpeechDetector(11025)
        signal().forEach { detector.feed(it / 32768f) }
        val spans = detector.finish()
        assertEquals(golden.size, spans.size)
        spans.zip(golden).forEach { (got, want) ->
            assertTrue("${got.toList()} vs ${want.toList()}", abs(got[0] - want[0]) <= 20 && abs(got[1] - want[1]) <= 20)
        }
    }

    @Test fun speechHeardAfterASeekKeepsItsPlaceInTheFile() {
        val heard = HeardSpeech(JSONObject())
        val samples = signal(44100)
        // Three minutes of hiss first: under that, there is too little to align by.
        heard.start(0, 44100)
        repeat(3 * 60) { repeat(44100) { heard.feed(0.0005f * ((it % 7) - 3)) } }
        assertNull(heard.upload())
        heard.start(600_000_000L, 44100)
        samples.forEach { heard.feed(it / 32768f) }
        heard.stop()
        val spans = heard.upload()!!
        assertEquals(3, spans.length())
        assertEquals(601_000L, spans.getJSONArray(0).getLong(0), 40.0)
    }

    private fun assertEquals(expected: Long, actual: Long, delta: Double) = assertEquals(expected.toDouble(), actual.toDouble(), delta)
}
