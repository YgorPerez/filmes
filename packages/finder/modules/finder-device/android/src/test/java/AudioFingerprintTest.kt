package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.audio.AudioSink
import java.io.File
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class AudioFingerprintTest {
    /** The points of packages/finder/fingerprint-golden.json, which the PC service also gives. */
    private val golden: IntArray by lazy {
        val file = listOf("../../../fingerprint-golden.json", "packages/finder/fingerprint-golden.json").map(::File).first { it.exists() }
        val points = JSONObject(file.readText()).getJSONArray("points")
        IntArray(points.length()) { points.getLong(it).toInt() }
    }

    /** The golden signal at [rate] Hz: silence for 1 s, then three sines whose pitches change every 2756/11025 s. */
    private fun signal(rate: Int): ShortArray = ShortArray(20 * rate) { i ->
        if (i < rate) return@ShortArray 0
        val k = (i.toLong() * 11025 / rate / 2756).toInt()
        val f1 = (300 + (k * 137) % 1500).toDouble()
        val f2 = (400 + (k * 311) % 1400).toDouble()
        val f3 = (500 + (k * 97) % 1300).toDouble()
        val x = i.toDouble()
        val v = 6000 * sin(2 * PI * f1 * x / rate) + 4000 * sin(2 * PI * f2 * x / rate) + 3000 * sin(2 * PI * f3 * x / rate)
        Math.round(v).coerceIn(-32768, 32767).toInt().toShort()
    }

    private fun differingBits(a: List<Int>, b: IntArray) = a.indices.sumOf { Integer.bitCount(a[it] xor b[it]) }

    @Test fun thePointsAreTheOnesThePcServiceAndTheReferenceGive() {
        val fp = Fingerprinter()
        fp.feed(signal(11025))
        assertEquals(golden.size, fp.points.size)
        for (i in golden.indices) assertEquals("silence at $i", golden[i] == 0, fp.points[i] == 0)
        assertTrue(differingBits(fp.points, golden) <= golden.size * 32 / 100)
    }

    @Test fun audioDecodedAtAnotherRateGivesNearlyTheSamePoints() {
        val fp = Fingerprinter()
        val resampler = Resampler(48000, fp::feed)
        signal(48000).forEach { resampler.feed(it / 32768f) }
        val compared = minOf(fp.points.size, golden.size) - 2
        assertTrue(compared > golden.size - 4)
        val differ = differingBits(fp.points.subList(0, compared), golden)
        // A few bits a point at most: the server takes up to 6 as the same sound.
        assertTrue("$differ bits differ", differ <= compared * 4)
    }

    /** A sink that takes every buffer, or refuses the next one when [busy]. */
    private class Speaker {
        var busy = false
        val sink = Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, method, _ ->
            when (method.returnType) {
                java.lang.Boolean.TYPE -> if (method.name == "handleBuffer") !busy.also { busy = false } else true
                java.lang.Long.TYPE -> 0L
                Integer.TYPE -> 0
                java.lang.Float.TYPE -> 0f
                else -> null
            }
        } as AudioSink
    }

    /** [seconds] of the golden signal at 48 kHz stereo 16-bit, from [from] s, in buffers of 100 ms. */
    private fun play(sink: AudioSink, from: Double, seconds: Double, offsetUs: Long, speaker: Speaker? = null) {
        val all = signal(48000)
        val start = (from * 48000).roundToInt()
        val end = minOf(all.size, start + (seconds * 48000).roundToInt())
        var at = start
        while (at < end) {
            val n = minOf(4800, end - at)
            val buffer = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder())
            for (i in at until at + n) buffer.putShort(all[i]).putShort(all[i])
            buffer.flip()
            val time = offsetUs + at * 1_000_000L / 48000
            if (speaker != null && at == start) {
                speaker.busy = true
                assertFalse(sink.handleBuffer(buffer, time, 1))
            }
            assertTrue(sink.handleBuffer(buffer, time, 1))
            at += n
        }
    }

    @Config(sdk = [25, 35])
    @Test fun theAudioPlayedFeedsThePointsWhereItIsInTheFileAndASeekLeavesAGap() {
        val heard = HeardAudio("0123456789abcdef0123456789abcdef01234567/2")
        val speaker = Speaker()
        val sink = HeardAudioSink(speaker.sink) { heard }
        val offset = 1_000_000_000_000L
        sink.setOutputStreamOffsetUs(offset)
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
            .setChannelCount(2).setSampleRate(48000).build(), 0, null)
        // Played from 12 s on, the sink refusing the first buffer once: it is heard once.
        play(sink, 12.0, 8.0, offset, speaker)
        sink.flush()
        // Then a seek back to the start, for 4 s.
        play(sink, 0.0, 4.0, offset)

        val points = heard.points()!!
        val at = { s: Double -> (s * Fingerprinter.PER_SECOND).roundToInt() }
        // Where both were heard, the points are those of the whole signal.
        val late = (at(13.0) until at(19.0)).toList()
        assertTrue(late.sumOf { Integer.bitCount(points[it] xor golden[it]) } <= late.size * 4)
        // Between 4 s and 12 s nothing was heard.
        assertTrue((at(4.5) until at(11.5)).all { points[it] == 0 })
        assertTrue((at(1.5) until at(3.0)).any { points[it] != 0 })
        val bytes = points.flatMap { point -> List(4) { (point ushr (8 * it)).toByte() } }.toByteArray()
        assertEquals(java.util.Base64.getEncoder().encodeToString(bytes), heard.upload())
    }

    @Test fun speechFollowsBufferTimestampsAcrossAGapWithoutAFlush() {
        var start = -1L
        val heard = HeardSpeech(JSONObject()) { _, _, spans -> start = spans.first()[0] }
        val sink = HeardAudioSink(Speaker().sink) { heard }
        val offset = 1_000_000_000_000L
        sink.setOutputStreamOffsetUs(offset)
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
            .setChannelCount(1).setSampleRate(1000).build(), 0, null)
        fun play(at: Long) {
            val data = ByteBuffer.allocateDirect(2800).order(ByteOrder.nativeOrder())
            repeat(1400) { data.putShort(if (it in 500..900) ((it % 3 - 1) * 9000).toShort() else 0) }
            data.flip()
            sink.handleBuffer(data, offset + at * 1000, 1)
        }
        play(0)
        repeat(20) { play(267_000L + it * 1400) }
        assertEquals(267_500L, start)
    }

    /** A mix of [channels] at 8 kHz, cycling every 12 s: lines spoken where [lines] says, music
     * swelling where [swells] says, in buffers of 100 ms; [voice] and [music] say which channels
     * carry each, the others a faint hiss. */
    private fun mix(sink: AudioSink, channels: Int, voice: Set<Int>, music: Set<Int>, seconds: Int) {
        val rate = 8000
        var state = 11
        var at = 0
        while (at < seconds * rate) {
            val buffer = ByteBuffer.allocateDirect(800 * channels * 2).order(ByteOrder.nativeOrder())
            for (i in at until at + 800) {
                state = state * 1664525 + 1013904223
                val noise = state.toDouble() / Int.MAX_VALUE
                val ms = (i.toLong() * 1000 / rate) % 12_000
                val talking = lines.any { (from, to) -> ms >= from && ms < to }
                val swelling = swells.any { (from, to) -> ms >= from && ms < to }
                val said = if (talking) 6000 * noise + 4000 * sin(2 * PI * 220 * i / rate) else 0.0
                val played = if (swelling) 9000 * sin(2 * PI * 110 * i / rate) + 3000 * noise else 0.0
                repeat(channels) { c ->
                    val v = (if (c in voice) said else 0.0) + (if (c in music) played else 0.0) + 20 * noise
                    buffer.putShort(Math.round(v).coerceIn(-32768, 32767).toInt().toShort())
                }
            }
            buffer.flip()
            sink.handleBuffer(buffer, at * 1_000_000L / rate, 1)
            at += 800
        }
    }

    private val lines = listOf(1000 to 2500, 4000 to 6000, 9000 to 11000)
    private val swells = listOf(6800 to 8200)

    /** What [HeardSpeech] heard of the 11th of 16 cycles of a [channels] mix, in ms within it. */
    private fun speechOf(channels: Int, voice: Set<Int>, music: Set<Int>): List<Pair<Long, Long>> {
        val heard = HeardSpeech(JSONObject())
        val sink = HeardAudioSink(Speaker().sink) { heard }
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
            .setChannelCount(channels).setSampleRate(8000).build(), 0, null)
        mix(sink, channels, voice, music, 16 * 12)
        val spans = heard.upload()!!
        // One cycle well past the start, where the detector has settled.
        return List(spans.length()) { spans.getJSONArray(it).getLong(0) to spans.getJSONArray(it).getLong(1) }
            .filter { it.first in 120_000L until 132_000L }.map { it.first - 120_000 to it.second - 120_000 }
    }

    private fun assertLines(spans: List<Pair<Long, Long>>) {
        assertEquals(lines.size, spans.size)
        spans.zip(lines).forEach { (got, want) ->
            assertTrue("$got vs $want", abs(got.first - want.first) <= 40 && abs(got.second - want.second) <= 40)
        }
    }

    @Test fun inA51MixTheSpeechIsTheDialogueNotTheMusic() {
        // 5.1 as Android orders it: FL FR FC LFE BL BR. The dialogue is the centre's.
        assertLines(speechOf(6, voice = setOf(2), music = setOf(0, 1, 3, 4, 5)))
        // 7.1 too.
        assertLines(speechOf(8, voice = setOf(2), music = setOf(0, 1, 3, 4, 5, 6, 7)))
    }

    @Test fun inStereoTheSpeechIsBothChannels() {
        assertLines(speechOf(2, voice = setOf(1), music = emptySet()))
    }

    @Test fun nothingHeardUploadsNothing() {
        val heard = HeardAudio("link:/d/X/Show.S01E02.mkv")
        val sink = HeardAudioSink(Speaker().sink) { heard }
        // Passthrough audio (an encoded track) is not PCM: nothing to hear.
        sink.configure(Format.Builder().setSampleMimeType(MimeTypes.AUDIO_AC3).setChannelCount(6).setSampleRate(48000).build(), 0, null)
        sink.handleBuffer(ByteBuffer.allocateDirect(1024), 0, 1)
        assertNull(heard.points())
        assertNull(heard.upload())
    }

    /**
     * Android 7 has no `java.util.Base64` (API 26): leaving a film there closed the app (Falha 138). Robolectric runs on
     * the PC's Java, which has it, so only the source shows the use.
     */
    @Test fun noCodeAsksForTheBase64Android7Lacks() {
        val sources = listOf("src/main/java", "packages/finder/modules/finder-device/android/src/main/java").map(::File).first { it.exists() }
            .walk().filter { it.extension == "kt" }.toList()
        assertTrue(sources.isNotEmpty())
        assertEquals(emptyList<String>(), sources.filter { "java.util.Base64" in it.readText() }.map { it.name })
    }
}
