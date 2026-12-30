package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.datasource.DataSource
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.SubtitleParser
import java.io.EOFException
import java.io.IOException
import java.nio.ByteBuffer

/**
 * The speech of parts of the film that did not play yet (#5438), so that the time of a subtitle is known in its first
 * minutes. It reads the file at [uri] a second time, a minute here and there, and hears the sound of the track [audio].
 * The film comes first: while it [waits] nothing is asked of [source] (#3917). It never reads more than [mostBytes], nor
 * for longer than [mostMs]. A Matroska file with an index only: the tables of an MP4 would take too much of a TV's memory.
 *
 * Off the main thread, one call at a time.
 */
internal class SpeechAhead(
    source: DataSource, uri: Uri, private val audio: String,
    private val decoders: (Format) -> SpeechDecoder,
    cancelled: () -> Boolean, waits: () -> Boolean,
    private val clock: ReadingClock = ReadingClock(),
    private val mostBytes: Long = MOST_BYTES, private val mostMs: Long = MOST_MS,
) {
    private var until = Long.MAX_VALUE
    @Volatile private var waitsSince = Long.MAX_VALUE
    private val reader = YieldingReader(source, uri, Pacer(Double.POSITIVE_INFINITY, clock, { cancelled() || late() }) {
        waits().also { if (!it) waitsSince = Long.MAX_VALUE else if (waitsSince == Long.MAX_VALUE) waitsSince = clock.nowMs() }
    })
    private val extractor = IndexedFile(PictureIndex(SubtitleParser.Factory.UNSUPPORTED, MatroskaExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA))
    private val sound = Sound()
    private val holder = PositionHolder()
    private lateinit var input: ExtractorInput
    private var index: SeekMap? = null
    private val places = ArrayDeque(PLACES)
    private var read = 0

    /** Why it reads no more; null while it may. */
    var over: String? = null
        private set

    /** The film, or a connection it may not use, has kept it waiting. */
    val stands get() = waitsSince.let { it != Long.MAX_VALUE && clock.nowMs() - it >= STANDS_MS }

    private fun late() = clock.nowMs() >= until

    /** The next part, with [playingMs] in the film: none when there is no more to read, and [over] says why. */
    fun next(playingMs: Long): List<SpokenStretch> {
        if (over != null) return emptyList()
        if (until == Long.MAX_VALUE) until = clock.nowMs() + mostMs
        try {
            val index = index ?: open() ?: return end("no index")
            while (true) {
                val place = places.removeFirstOrNull() ?: return end("$read parts were read")
                val from = (place * (index.durationUs / 1000 - PART_MS)).toLong()
                // What is about to play is heard as it does.
                if (from < 0 || from in playingMs - PART_MS..playingMs + SOON_MS) continue
                val length = affordable(index, from)
                if (length < LEAST_MS) return end("its limit of bytes")
                return hear(index, from, from + length)
            }
        } catch (error: Throwable) {
            // Whatever breaks here, even for lack of memory, the film goes on: the log says what.
            return end(if (late()) "its limit of time" else error.kind())
        }
    }

    private fun end(why: String): List<SpokenStretch> {
        over = why
        close()
        return emptyList()
    }

    fun close() {
        if (over == null) over = "it was left"
        reader.close()
        sound.close()
    }

    /** What it cost, for the log. */
    val cost get() = "$read parts, ${reader.count / 1_000_000} MB"

    private fun at(position: Long) {
        input = DefaultExtractorInput(reader, position, reader.open(position))
    }

    private fun step(): Boolean {
        val result = extractor.read(input, holder)
        if (result == Extractor.RESULT_SEEK) at(holder.position)
        return result != Extractor.RESULT_END_OF_INPUT
    }

    private fun open(): SeekMap? {
        at(0)
        if (!extractor.sniff(input)) throw NotMatroska()
        input.resetPeekPosition()
        extractor.init(object : ExtractorOutput {
            override fun track(id: Int, type: Int) = if (type == C.TRACK_TYPE_AUDIO) Track(id.toString() == audio) else Track(false)
            override fun endTracks() = Unit
            override fun seekMap(map: SeekMap) {
                index = map
            }
        })
        while (index == null && step()) Unit
        return index?.takeIf { it.isSeekable && it.durationUs > 0 }
    }

    /** How much from [from] ms on may still be read: the index says what it takes. */
    private fun affordable(index: SeekMap, from: Long): Long {
        val bytes = index.getSeekPoints((from + PART_MS) * 1000).second.position - index.getSeekPoints(from * 1000).first.position
        val left = mostBytes - reader.count
        return if (bytes <= left) PART_MS else PART_MS * left / bytes
    }

    private fun hear(index: SeekMap, from: Long, to: Long): List<SpokenStretch> {
        val position = index.getSeekPoints(from * 1000).first.position
        extractor.seek(position, from * 1000)
        sound.begin()
        at(position)
        while (sound.atUs < to * 1000 && reader.count < mostBytes && step()) Unit
        // Nothing of the file is read while its sound is heard to the end, nor before the next part.
        reader.close()
        read++
        return sound.finish()
    }

    /** The sound, given to the decoder, and what is heard in it. */
    private inner class Sound {
        private var decoder: SpeechDecoder? = null
        private var heard = Stretches()
        private var ear = Ear("ahead")
        private var heardUs = -1L
        /** Until where it was read. */
        var atUs = -1L
            private set

        fun begin() {
            decoder?.flush()
            heard = Stretches()
            ear = Ear("ahead")
            atUs = -1
            heardUs = -1
        }

        private fun take() = decoder!!.take { data, channels, rate, timeUs ->
            ear.hear(heard, data, C.ENCODING_PCM_16BIT, channels, rate, timeUs)
            heardUs = timeUs
        }

        fun sample(format: Format, data: ByteBuffer, timeUs: Long) {
            val to = decoder ?: decoders(format).also { decoder = it }
            atUs = timeUs
            while (!to.queue(data.duplicate(), timeUs)) {
                take()
                clock.sleep(DECODING_MS)
                if (late()) throw IOException("late")
            }
            take()
        }

        fun finish(): List<SpokenStretch> {
            if (decoder == null) throw IOException("no sound")
            var waited = 0L
            while (heardUs < atUs && waited < DRAINING_MS) {
                take()
                clock.sleep(DECODING_MS)
                waited += DECODING_MS
            }
            ear.stop()
            return heard.all
        }

        fun close() {
            decoder?.release()
            decoder = null
        }
    }

    /** Where the extractor writes a track: only the sound is kept, until its sample is whole. */
    private inner class Track(private val hears: Boolean) : TrackOutput {
        private lateinit var format: Format
        private var held = ByteArray(SCRATCH)
        private var count = 0

        override fun format(format: Format) {
            this.format = format
        }

        private fun room(more: Int) {
            if (!hears) count = 0
            if (count + more > held.size) held = held.copyOf(maxOf(count + more, held.size * 2))
        }

        override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
            val part = minOf(length, SCRATCH)
            room(part)
            val read = input.read(held, count, part)
            if (read == C.RESULT_END_OF_INPUT) {
                if (allowEndOfInput) return read
                throw EOFException()
            }
            count += read
            return read
        }

        override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) {
            if (!hears) return data.skipBytes(length)
            room(length)
            data.readBytes(held, count, length)
            count += length
        }

        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
            if (!hears) return
            val end = count - offset
            if (size > 0 && end >= size) sound.sample(format, ByteBuffer.wrap(held, end - size, size).slice(), timeUs)
            // What came after it is of the next one.
            held.copyInto(held, 0, end, count)
            count = offset
        }
    }

    /** What was heard of a part: more than one stretch when some of its sound is missing. */
    private class Stretches : Heard {
        val all = ArrayList<SpokenStretch>()
        private var now: SpeechDetector? = null
        override fun start(mediaUs: Long, rate: Int) {
            now = SpeechDetector(rate, mediaUs / 1000)
        }
        override fun feed(mono: Float) {
            now?.feed(mono)
        }
        override fun feed(frame: FloatArray, channels: Int) = feed(dialogue(frame, channels))
        override fun stop() {
            now?.let {
                it.finish()
                MeasureProbe.stretch("ahead", it.stretch())
                all += it.stretch()
            }
            now = null
        }
    }

    private class NotMatroska : IOException()

    companion object {
        /** Where to hear, as a share of the film, the ones that tell most first: far apart, they show an error of rate. */
        private val PLACES = listOf(.5, .85, .15, .68, .32, .95)
        private const val PART_MS = 60_000L
        /** Less than this is not worth a connection. */
        private const val LEAST_MS = 20_000L
        private const val SOON_MS = 180_000L
        /** Six minutes of a film of 13 Mb/s, and a minute and a half of one of 50. */
        const val MOST_BYTES = 600_000_000L
        const val MOST_MS = 10 * 60_000L
        private const val STANDS_MS = 5_000L
        private const val SCRATCH = 16 * 1024
        private const val DECODING_MS = 5L
        private const val DRAINING_MS = 2_000L
    }
}
