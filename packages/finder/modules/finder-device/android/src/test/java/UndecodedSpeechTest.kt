package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.exoplayer.audio.AudioSink
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** An output that takes everything. */
internal fun silentSink() = Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, method, _ ->
    when (method.returnType) {
        java.lang.Boolean.TYPE -> true
        java.lang.Long.TYPE -> 0L
        Integer.TYPE -> 0
        java.lang.Float.TYPE -> 0f
        else -> null
    }
} as AudioSink

/** Its access units say the ms they are from and for how long: it makes sound at 1 kHz that speaks from 500 to 900 of every 1400. */
internal class FakeSpeechDecoder(private val most: Int = 8, private val fails: Boolean = false) : SpeechDecoder {
    private val waiting = ArrayDeque<Triple<Int, Int, Long>>()
    var stuck = false
    var breaks = false
    var released = false

    override fun queue(data: ByteBuffer, timeUs: Long): Boolean {
        if (fails) throw IllegalStateException("never told")
        if (waiting.size == most) return false
        waiting += Triple(data.getInt(), data.getInt(), timeUs)
        return true
    }

    override fun take(each: (ByteBuffer, Int, Int, Long) -> Unit) {
        if (breaks) throw IllegalStateException("never told")
        if (stuck) return
        while (waiting.isNotEmpty()) {
            val (from, count, timeUs) = waiting.removeFirst()
            val sound = ByteBuffer.allocateDirect(count * 2).order(ByteOrder.nativeOrder())
            for (ms in from until from + count) sound.putShort(if (ms % 1400 in 500..900) ((ms % 3 - 1) * 9000).toShort() else 0)
            sound.flip()
            each(sound, 1, 1000, timeUs)
        }
    }

    override fun flush() = waiting.clear()
    override fun release() { released = true }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UndecodedSpeechTest {
    private val spans = mutableListOf<List<LongArray>>()
    private var heard: HeardSpeech? = HeardSpeech(JSONObject()) { _, _, now -> spans += now }
    private val made = mutableListOf<FakeSpeechDecoder>()
    private val offset = 1_000_000_000_000L

    private fun sink(decoder: () -> FakeSpeechDecoder = { FakeSpeechDecoder() }) =
        HeardAudioSink(silentSink(), { decoder().also { made += it } }) { heard }.also {
            it.setOutputStreamOffsetUs(offset)
            it.configure(format("audio/true-hd"), 0, null)
        }

    private fun format(mime: String) = Format.Builder().setSampleMimeType(mime).setChannelCount(8).setSampleRate(48000).build()

    /** The film's sound from [from] ms on, in access units of 100 ms. */
    private fun HeardAudioSink.play(from: Int, count: Int) {
        for (at in from until from + count step 100) {
            val unit = ByteBuffer.allocateDirect(8).putInt(at).putInt(100).flip() as ByteBuffer
            assertTrue(handleBuffer(unit, offset + at * 1000L, 1))
            // The output has it whole.
            assertEquals(8, unit.remaining())
        }
    }

    private fun logs() = ShadowLog.getLogsForTag("FinderSubtitle").map { it.msg }

    @Test fun speechOfASoundPassedOnIsHeardWhereItIsInTheFile() {
        val sink = sink()
        sink.play(0, 30_000)
        assertEquals(20, spans.single().size)
        spans.single().forEachIndexed { i, span ->
            assertTrue("${span.toList()}", span[0] in i * 1400 + 480L..i * 1400 + 520L && span[1] in i * 1400 + 880L..i * 1400 + 940L)
        }
    }

    @Test fun aJumpHearsFromThere() {
        val sink = sink()
        sink.play(0, 20_000)
        sink.flush()
        sink.play(1_400_000, 30_000)
        assertEquals(1_400_500L, spans.single()[0][0])
        assertEquals(1, made.size)
    }

    @Test fun aDecoderThatFallsBehindIsLeftAndTheFilmGoesOn() {
        val sink = sink { FakeSpeechDecoder().also { it.stuck = true } }
        sink.play(0, 30_000)
        assertEquals(1, made.size)
        assertTrue(made.single().released)
        assertEquals(listOf("no sound to hear, audio/true-hd, the decoder is too slow"), logs())
    }

    @Test fun aSoundThatCannotBeDecodedSaysSoOnce() {
        val sink = sink { FakeSpeechDecoder(fails = true) }
        sink.play(0, 30_000)
        assertEquals(1, made.size)
        assertTrue(made.single().released)
        assertEquals(listOf("no sound to hear, audio/true-hd, illegal_state_exception"), logs())
        // Another sound gets its own try.
        sink.configure(format("audio/vnd.dts.hd"), 0, null)
        sink.play(0, 1000)
        assertEquals(2, made.size)
    }

    @Test fun nothingIsDecodedWhenNoSubtitleWaitsForIt() {
        val target = heard
        heard = null
        val sink = sink()
        sink.play(0, 5000)
        assertTrue(made.isEmpty())
        heard = target
        sink.play(5000, 5000)
        heard = null
        sink.play(10_000, 1000)
        assertTrue(made.single().released)
        heard = target
        sink.play(11_000, 1000)
        sink.reset()
        assertEquals(2, made.size)
        assertTrue(made.last().released)
    }

    @Test fun aDecoderThatBreaksAsItsSoundIsTakenSaysSoOnce() {
        val sink = sink()
        sink.play(0, 1000)
        // The output takes it in two goes: the second only takes what was decoded.
        val unit = ByteBuffer.allocateDirect(8).putInt(1000).putInt(100).flip() as ByteBuffer
        sink.handleBuffer(unit, offset + 1_000_000L, 1)
        made.single().breaks = true
        repeat(2) { sink.handleBuffer(unit, offset + 1_000_000L, 1) }
        assertTrue(made.single().released)
        sink.play(1100, 1000)
        assertEquals(1, made.size)
        assertEquals(listOf("no sound to hear, audio/true-hd, illegal_state_exception"), logs())
    }

    @Test fun aFilmIsDecodedForItsSpeechOnlySoLong() {
        val sink = sink()
        sink.play(0, 30 * 60_000 + 1000)
        assertTrue(made.single().released)
        sink.play(30 * 60_000 + 1000, 60_000)
        assertEquals(1, made.size)
        assertEquals(listOf("no more sound is heard, 30 min were"), logs())
        // A jump listens again.
        heard = HeardSpeech(JSONObject()) { _, _, now -> spans += now }
        sink.play(60 * 60_000, 1000)
        assertEquals(2, made.size)
    }
}
