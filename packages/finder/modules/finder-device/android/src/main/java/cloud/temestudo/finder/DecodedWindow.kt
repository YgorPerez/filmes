package cloud.temestudo.finder

import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.net.Uri
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.MediaExtractorCompat
import androidx.media3.extractor.DefaultExtractorsFactory
import java.nio.ByteBuffer

/** Read only ranges already committed by the two players. Decode off the UI thread,
 * one software codec at a time, without an audio sink or a rendering surface. */
internal open class DecodedWindow(private val stop: RaceCancel, private val until: Long,
                                  private val waitForWrite: () -> Unit = { SystemClock.sleep(50) }) {
    private val uri = Uri.parse("memory:///preview.mkv")
    private fun active() = !stop.cancelled && SystemClock.elapsedRealtime() < until

    /** A rendered frame may precede the cache writer. Retry missing ranges only while this aim owns the player. */
    fun compare(pair: PreviewPair, failure: (Throwable) -> Unit): RenderedChange {
        fun evidence(file: PreviewTracks): PreviewEvidence? {
            var last = -1L
            var attempts = 0
            while (active() && attempts < 3) {
                val bytes = VideoCache.committed(file.key)
                if (bytes != last && bytes > 0) {
                    last = bytes
                    attempts++
                    val result = runCatching { read(file, pair.place.atMs) }.onFailure(failure).getOrNull()
                    if (result != null) return result
                }
                if (active()) waitForWrite()
            }
            return null
        }
        val first = evidence(pair.film)
        val second = if (first == null) null else evidence(pair.candidate)
        return RenderedChange(pair.place, first, second)
    }

    private fun read(file: PreviewTracks, at: Long): PreviewEvidence? {
        val cache = VideoCache.preview(file.key) ?: return null
        val source = cache.createDataSource()
        val edition = try {
            source.open(DataSpec(uri))
            val head = ByteArray(256 * 1024)
            var count = 0
            while (active() && count < head.size) {
                val size = source.read(head, count, head.size - count)
                if (size <= 0) break
                count += size
            }
            previewEdition(head.copyOf(count))
        } finally {
            source.close()
        } ?: return null
        val frames = java.util.TreeMap<Long, String>()
        decode(cache, file, true, at) { time, luma, _, _ ->
            val ms = time / 1000
            if (ms in at - 250..at + 250 && luma != null) frames[ms] = luma
            frames.tailMap(at).size >= 2
        }
        val center = frames.ceilingKey(at)?.takeIf { it - at <= 42 } ?: return null
        val times = listOf(frames.lowerKey(center) ?: return null, center, frames.higherKey(center) ?: return null)
        val sound = mutableMapOf<Long, String>()
        decode(cache, file, false, at) { time, _, pcm, format ->
            val buffer = checkNotNull(pcm)
            val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            val stride = 2 * format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            check(rate > 0 && stride in 2..32 && (!format.containsKey(MediaFormat.KEY_PCM_ENCODING) ||
                format.getInteger(MediaFormat.KEY_PCM_ENCODING) == C.ENCODING_PCM_16BIT))
            for (ms in times) {
                val us = ms * 1000 - time
                if (us !in 0..250_000) continue
                val offset = (us * rate / 1_000_000).toInt() * stride
                if (offset + 64 <= buffer.limit()) {
                    buffer.position(offset)
                    sound[ms] = ByteArray(64).also { buffer.get(it) }.toHexString()
                }
            }
            sound.size == times.size
        }
        return PreviewEvidence(edition, file.original, "original", file.captions, times.map { ms ->
            PreviewSample(ms, ms, frames.getValue(ms), sound[ms] ?: return null)
        })
    }

    private fun Image.luma(): String {
        val plane = planes.first()
        val crop = cropRect
        return luma(crop.width(), crop.height()) { x, y ->
            plane.buffer.get((crop.top + y) * plane.rowStride + (crop.left + x) * plane.pixelStride)
        }
    }

    protected fun luma(width: Int, height: Int, pixel: (Int, Int) -> Byte): String {
        val values = ByteArray(48)
        for (i in values.indices) {
            val x = (2 * (i % 8) + 1) * width / 16
            val y = (2 * (i / 8) + 1) * height / 12
            values[i] = pixel(x, y)
        }
        return values.toHexString()
    }

    private fun decode(cache: DataSource.Factory, file: PreviewTracks, video: Boolean, at: Long,
                       take: (Long, String?, ByteBuffer?, MediaFormat) -> Boolean) {
        if (!active()) return
        val extractor = MediaExtractorCompat(DefaultExtractorsFactory(), cache)
        try {
            extractor.setDataSource(uri, 0)
            val mime = if (video) file.video else file.audio
            val track = (0 until extractor.trackCount).singleOrNull {
                val format = extractor.getTrackFormat(it)
                format.getString(MediaFormat.KEY_MIME) == mime &&
                    (video || language(format.getString(MediaFormat.KEY_LANGUAGE).orEmpty()) == file.original)
            } ?: return
            extractor.selectTrack(track)
            extractor.seekTo((at - 250) * 1000, MediaExtractorCompat.SEEK_TO_PREVIOUS_SYNC)
            val format = extractor.getTrackFormat(track)
            drain(extractor, format, video, at, take)
        } finally {
            extractor.release()
        }
    }

    protected open fun drain(extractor: MediaExtractorCompat, format: MediaFormat, video: Boolean, at: Long,
                             take: (Long, String?, ByteBuffer?, MediaFormat) -> Boolean) {
        val mime = format.getString(MediaFormat.KEY_MIME) ?: return
        if (video) format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
        val decoder = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.firstOrNull {
            !it.isEncoder && (it.name.startsWith("c2.android.") || it.name.startsWith("OMX.google.")) &&
                mime in it.supportedTypes && it.getCapabilitiesForType(mime).isFormatSupported(format)
        } ?: return
        val codec = MediaCodec.createByCodecName(decoder.name)
        try {
            codec.configure(format, null, null, 0)
            codec.start()
            val info = MediaCodec.BufferInfo()
            while (active()) {
                val input = codec.dequeueInputBuffer(1000)
                if (input >= 0) {
                    val time = extractor.sampleTime
                    if (time < 0 || time > (at + 1500) * 1000) return
                    val size = extractor.readSampleData(checkNotNull(codec.getInputBuffer(input)), 0)
                    if (size <= 0) return
                    codec.queueInputBuffer(input, 0, size, time, 0)
                    extractor.advance()
                }
                val output = codec.dequeueOutputBuffer(info, 1000)
                if (output >= 0) {
                    try {
                        if (info.size > 0) {
                            val luma = if (video && info.presentationTimeUs / 1000 in at - 250..at + 250)
                                codec.getOutputImage(output)?.use { it.luma() } else null
                            val pcm = if (video) null else codec.getOutputBuffer(output)?.slice()
                            if (take(info.presentationTimeUs, luma, pcm, codec.outputFormat)) return
                        }
                    } finally {
                        codec.releaseOutputBuffer(output, false)
                    }
                }
            }
        } finally {
            codec.release()
        }
    }
}
