package cloud.temestudo.finder

import android.app.Application
import android.media.MediaFormat
import android.net.Uri
import android.os.SystemClock
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.MediaExtractorCompat
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Android's JVM codec shadows copy packets verbatim. Decode the extractor's VP8 keyframes
 * with the host's FFmpeg instead. The Matroska soundtrack already holds 16-bit PCM. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DecodedWindowTest {
    @get:Rule val folder = TemporaryFolder()
    private val app get() = RuntimeEnvironment.getApplication()

    @After fun close() = VideoCache.release()

    private fun ffmpeg(vararg args: String) {
        val process = ProcessBuilder("ffmpeg", "-nostdin", "-loglevel", "error", "-y", *args)
            .directory(folder.root).redirectErrorStream(true).start()
        val log = process.inputStream.bufferedReader().readText()
        assertEquals(log, 0, process.waitFor())
    }

    private fun clip(height: Int, frequency: Int = 360): ByteArray {
        val width = height * 16 / 9
        File(folder.root, "chapters").writeText(";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1600\ntitle=First\n")
        ffmpeg("-f", "lavfi", "-i", "nullsrc=s=${width}x$height:r=10:d=1.6,geq=lum=32+N*8:cb=128:cr=128",
            "-f", "lavfi", "-i", "sine=frequency=$frequency:duration=1.6:sample_rate=48000",
            "-f", "ffmetadata", "-i", "chapters", "-map_metadata", "2", "-map_chapters", "2",
            "-metadata:s:a:0", "language=eng", "-c:v", "libvpx", "-g", "1", "-threads", "2",
            "-qmin", "4", "-qmax", "4", "-crf", "4", "-b:v", "10M", "-speed", "8", "-deadline", "realtime", "-c:a", "pcm_s16le", "-write_crc32", "0", "test.mkv")
        val bytes = File(folder.root, "test.mkv").readBytes()
        // Replace the optional EditionFlagDefault with EditionUID of equal length.
        val flag = bytes.toHexString().indexOf("45db8101")
        check(flag > 0)
        bytes[flag / 2 + 1] = 0xbc.toByte()
        checkNotNull(previewEdition(bytes))
        return bytes
    }

    private fun cache(key: String, bytes: ByteArray) {
        val source = VideoCache.checked(app, 16L shl 20, key)
            .setUpstreamDataSourceFactory { ByteArrayDataSource(bytes) }.createDataSource()
        try {
            source.open(DataSpec(Uri.parse("memory:///$key.mkv")))
            val block = ByteArray(8192)
            while (source.read(block, 0, block.size) > 0) Unit
        } finally {
            source.close()
        }
        assertEquals(bytes.size.toLong(), VideoCache.committed(key))
    }

    private inner class HostCodec(stop: RaceCancel, until: Long, wait: () -> Unit) : DecodedWindow(stop, until, wait) {
        override fun drain(extractor: MediaExtractorCompat, format: MediaFormat, video: Boolean, at: Long,
                           take: (Long, String?, ByteBuffer?, MediaFormat) -> Boolean) {
            val packet = ByteBuffer.allocate(256 * 1024)
            while (extractor.sampleTime >= 0) {
                val time = extractor.sampleTime
                packet.clear()
                val size = extractor.readSampleData(packet, 0)
                check(size > 0)
                packet.position(0)
                packet.limit(size)
                if (video) {
                    val width = format.getInteger(MediaFormat.KEY_WIDTH)
                    val height = format.getInteger(MediaFormat.KEY_HEIGHT)
                    val ivf = ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN)
                    ivf.put("DKIF".toByteArray()).putShort(0).putShort(32).put("VP80".toByteArray())
                        .putShort(width.toShort()).putShort(height.toShort()).putInt(10).putInt(1).putInt(1).putInt(0)
                        .putInt(size).putLong(0).put(packet)
                    File(folder.root, "frame.ivf").writeBytes(ivf.array())
                    ffmpeg("-i", "frame.ivf", "-f", "rawvideo", "-pix_fmt", "yuv420p", "frame.yuv")
                    val pixels = File(folder.root, "frame.yuv").readBytes()
                    if (take(time, luma(width, height) { x, y -> pixels[y * width + x] }, null, format)) return
                } else if (take(time, null, packet, format)) return
                extractor.advance()
            }
        }
    }

    @Test fun committedMatroskaWindowsMeetInBothDirectionsOnSeparateClocks() {
        assumeTrue("Needs host FFmpeg", System.getenv("PATH").orEmpty().split(File.pathSeparator).any { File(it, "ffmpeg").canExecute() })
        val place = PreviewPlace(788, 1, "eng", "wifi", 0)
        val hd = PreviewTracks("hd", "eng", "video/x-vnd.on2.vp8", "audio/raw", null, 720, 1600)
        val full = hd.copy(key = "full", height = 1080)
        cache(hd.key, clip(hd.height))
        val bytes = clip(full.height)
        val stop = RaceCancel()
        var waits = 0
        val codec = HostCodec(stop, SystemClock.elapsedRealtime() + 8_000) {
            check(++waits == 1) { "No usable evidence after both commits" }
            cache(full.key, bytes)
        }
        for ((first, second) in listOf(hd to full, full to hd)) {
            val pair = PreviewPair(first, second, place)
            val change = codec.compare(pair) { throw it }
            assertEquals(1, waits)
            var filmMs = 473L
            val pausedMs = place.atMs
            while (filmMs < pausedMs) filmMs += 13
            assertNotEquals(pausedMs, filmMs)
            assertEquals("aligned", change.present(pair, 1080, true, filmMs, pausedMs))
            assertEquals("renderer", change.present(pair, 1080, true, 805, 788))
            assertEquals("stale", change.present(pair.copy(place = place.copy(revision = 2)), 1080, true, 797, 788))
        }
        cache("different", clip(full.height, frequency = 480))
        val other = PreviewPair(hd, full.copy(key = "different"), place)
        assertEquals("audio", codec.compare(other) { throw it }.present(other, 1080, true, 797, 788))
        stop.cancel()
        assertEquals("unknown", codec.compare(other) { throw it }.present(other, 1080, true, 797, 788))
    }
}
