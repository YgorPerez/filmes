// Media3 keeps the extension's decoder to its own package.
package androidx.media3.decoder.ffmpeg

import androidx.media3.common.Format
import cloud.temestudo.finder.SpeechDecoder
import java.nio.ByteBuffer

/**
 * FFmpeg over the sound that goes to the TV undecoded (#5438), only to hear the speech in it. It works in a thread of its
 * own. A buffer takes memory once it is first needed: what waits is a copy of what the audio output took ahead, under
 * 1 MB for the largest one (TrueHD's), and the four of samples take 64 KB each.
 */
internal class SpeechFfmpeg(format: Format) : SpeechDecoder {
    private val decoder = FfmpegAudioDecoder(format, WAITING, 4, 0, false)

    override fun queue(data: ByteBuffer, timeUs: Long): Boolean {
        val input = decoder.dequeueInputBuffer() ?: return false
        input.timeUs = timeUs
        input.ensureSpaceForWrite((data.remaining() + ROUND - 1) / ROUND * ROUND)
        input.data!!.put(data)
        input.flip()
        decoder.queueInputBuffer(input)
        return true
    }

    override fun take(each: (ByteBuffer, Int, Int, Long) -> Unit) {
        while (true) {
            val output = decoder.dequeueOutputBuffer() ?: return
            val data = output.data
            if (data != null && !output.shouldBeSkipped) each(data, decoder.channelCount, decoder.sampleRate, output.timeUs)
            output.release()
        }
    }

    override fun flush() = decoder.flush()
    override fun release() = decoder.release()

    private companion object {
        /** Three seconds of TrueHD, which comes in the smallest pieces. */
        const val WAITING = 256
        const val ROUND = 4096
    }
}
