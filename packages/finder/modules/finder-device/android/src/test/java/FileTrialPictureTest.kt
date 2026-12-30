package cloud.temestudo.finder

import android.app.Application
import android.media.MediaCodecInfo.CodecProfileLevel
import android.net.Uri
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.datasource.HttpDataSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What the file tried beside the film says of itself, read by the real player from real files. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FileTrialPictureTest {
    private val app = RuntimeEnvironment.getApplication()
    private var said: Result<FileTrial.Ready>? = null

    @get:Rule val decoders = Decoders()

    /** Where the film in play is: each test moves it. */
    private var film: FilmPlace? = FilmPlace(0, moving = false)

    private fun trial(url: String, host: DataSource.Factory = FileDataSource.Factory()) =
        FileTrial(app, url, host, { film }, {}) { said = it }

    private fun pass(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (said == null && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(10))
            Thread.sleep(5)
        }
    }

    private fun resource(name: String) = checkNotNull(javaClass.classLoader!!.getResource(name))
    private fun file(name: String) = resource(name).toExternalForm()

    private fun answer(within: Long = 10_000): Result<FileTrial.Ready> {
        pass(within)
        return checkNotNull(said) { "The trial said nothing" }
    }

    private fun code(result: Result<FileTrial.Ready>) = (result.exceptionOrNull() as? PlaybackException)?.let(::mediaCode)

    @Test fun aPictureTheDeviceDecodesIsReady() {
        trial(file("keyframes.mkv"))
        assertTrue("${answer().exceptionOrNull()}", answer().isSuccess)
    }

    @Test fun aPictureNoDecoderReadsDoesNotOpen() {
        // Theora has no decoder at all; the others have one, that reads 8 bits alone.
        decoders.only("video/avc" to CodecProfileLevel.AVCProfileHigh, "video/hevc" to CodecProfileLevel.HEVCProfileMain)
        for (name in listOf("theora.mkv", "av1.mkv", "hi10.mkv", "main10.mkv")) {
            said = null
            trial(file(name))
            assertEquals(name, "media_decoding_format_unsupported", code(answer()))
        }
    }

    @Test fun aTenBitPictureIsReadyWhereADecoderReadsIt() {
        decoders.only("video/hevc" to CodecProfileLevel.HEVCProfileMain10)
        trial(file("main10.mkv"))
        assertTrue("${answer().exceptionOrNull()}", answer().isSuccess)
    }

    /** `dolby7.mkv` is `main10.mkv` with the Dolby Vision record of a 4K disc: an HDR10 picture and a second layer. */
    @Test fun aDiscsDolbyVisionIsReadByWhatTheDeviceHas() {
        val hevc = "video/hevc" to CodecProfileLevel.HEVCProfileMain10
        fun read(vararg has: Pair<String, Int>): String? {
            decoders.only(*has)
            said = null
            trial(file("dolby7.mkv"))
            return answer().fold({ ready -> ready.tracks.groups.first { it.type == C.TRACK_TYPE_VIDEO }.getTrackFormat(0).sampleMimeType },
                { (it as? PlaybackException)?.let(::mediaCode) })
        }
        assertEquals("video/hevc", read(hevc))
        assertEquals("video/hevc", read(hevc, "video/dolby-vision" to CodecProfileLevel.DolbyVisionProfileDvheSt))
        assertEquals("video/dolby-vision", read(hevc, "video/dolby-vision" to CodecProfileLevel.DolbyVisionProfileDvheDtb))
        assertEquals("media_decoding_format_unsupported", read("video/hevc" to CodecProfileLevel.HEVCProfileMain))
    }

    @Test fun aFileThatIsOnlySoundIsReady() {
        trial(file("sound.mkv"))
        assertTrue("${answer().exceptionOrNull()}", answer().isSuccess)
    }

    /** A host that answers [status], and how many times it was asked. */
    private inner class Refusing(val status: Int) : DataSource.Factory {
        var asked = 0
        override fun createDataSource() = object : BaseDataSource(true) {
            override fun open(spec: DataSpec): Long {
                asked++
                throw HttpDataSource.InvalidResponseCodeException(status, null, null, emptyMap(), spec, ByteArray(0))
            }
            override fun read(buffer: ByteArray, offset: Int, length: Int) = -1
            override fun getUri(): Uri? = null
            override fun close() = Unit
        }
    }

    @Test fun aLinkThatIsGoneIsAskedForOnce() {
        for (status in listOf(403, 404, 410)) {
            said = null
            val host = Refusing(status)
            trial("https://fixture.test/gone.mkv", host)
            assertEquals(status, mediaStatus(answer().exceptionOrNull()))
            assertEquals("$status", 1, host.asked)
        }
    }

    @Test fun aHostThatIsBusyOrBrokenIsAskedAgain() {
        for (status in listOf(429, 503)) {
            said = null
            val host = Refusing(status)
            trial("https://fixture.test/busy.mkv", host)
            assertEquals(status, mediaStatus(answer(20_000).exceptionOrNull()))
            assertTrue("$status", host.asked > 1)
        }
    }

    // keyframes.mkv has a whole picture each four seconds: a player that starts anywhere else decodes from the one before.

    @Test fun aNearbyWholePictureIsNotSkippedForOneFourSecondsLater() {
        film = FilmPlace(7_000, moving = true)
        trial(file("keyframes.mkv"))
        pass(1_000)
        assertNull("The film has not reached the picture yet", said)
        film = FilmPlace(7_950, moving = true)
        assertEquals(8_001L, answer(2_000).getOrThrow().at)
    }

    @Test fun aFilmThatPlaysIsJoinedWhereTheNewFileHasAWholePicture() {
        film = FilmPlace(5_000, moving = true)
        trial(file("keyframes.mkv"))
        pass(1_000)
        assertNull("Before the film is there", said)
        film = FilmPlace(7_950, moving = true)
        assertEquals(8_001L, answer().getOrThrow().at)
    }

    @Test fun aFilmThatRanPastItIsJoinedAtTheNextOne() {
        film = FilmPlace(5_000, moving = true)
        trial(file("keyframes.mkv"))
        pass(1_000)
        film = FilmPlace(13_000, moving = true)
        pass(1_000)
        assertNull("At the old place", said)
        film = FilmPlace(15_960, moving = true)
        assertEquals(16_001L, answer().getOrThrow().at)
    }

    /** Hide a Matroska element without changing file offsets or encoded frames. */
    private fun withoutElement(id: String): DataSource.Factory {
        val bytes = resource("keyframes.mkv").readBytes()
        val offset = bytes.toString(Charsets.ISO_8859_1).indexOf(id)
        require(offset >= 0)
        bytes[offset + id.lastIndex]++
        return DataSource.Factory { ByteArrayDataSource(bytes) }
    }

    @Test fun aFileWithoutDurationCannotReplaceTheFilmAtItsCurrentPosition() {
        film = FilmPlace(5_000, moving = true)
        trial("memory:///no-duration.mkv", withoutElement("\u0044\u0089"))
        assertTrue(answer().exceptionOrNull() is FileTrial.CannotResume)
    }

    @Test fun aFileWithoutASeekIndexCannotReplaceAPausedFilm() {
        film = FilmPlace(5_000, moving = false)
        // Hide the first Cues ID, the one in the SeekHead.
        trial("memory:///no-index.mkv", withoutElement("\u001c\u0053\u00bb\u006b"))
        assertTrue(answer().exceptionOrNull() is FileTrial.CannotResume)
    }

    @Test fun aPausedFilmIsJoinedWhereItStands() {
        film = FilmPlace(5_000, moving = false)
        trial(file("keyframes.mkv"))
        assertEquals(5_000L, answer().getOrThrow().at)
    }

    @Test fun aFilmPausedWhileTheFileWaitsIsJoinedWhereItStopped() {
        film = FilmPlace(5_000, moving = true)
        trial(file("keyframes.mkv"))
        pass(1_000)
        film = FilmPlace(6_400, moving = false)
        assertEquals(6_400L, answer().getOrThrow().at)
    }

    /** The file's host, which gives none of the [silent] bytes until it [goesOn]. */
    private inner class Slow(val silent: LongRange) : DataSource.Factory {
        @Volatile var goesOn = false
        override fun createDataSource() = object : BaseDataSource(true) {
            private val file = FileDataSource()
            private var at = 0L
            override fun open(spec: DataSpec) = file.open(spec).also { at = spec.position }
            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                while (at in silent && !goesOn) Thread.sleep(5)
                return file.read(buffer, offset, minOf(length, 256)).also { if (it > 0) at += it }
            }
            override fun getUri() = file.uri
            override fun close() = file.close()
        }
    }

    // The player that takes over plays what this one kept while the host opens a new connection to it.
    @Test fun aFileIsNotReadyWithAMomentOfPictureAlone() {
        // The first 2.4 seconds are in the first 4.4 KB.
        val host = Slow(4_400L..20_000L)
        trial(file("keyframes.mkv"), host)
        pass(3_000)
        assertNull("With 2 seconds", said)
        host.goesOn = true
        assertTrue("${answer().exceptionOrNull()}", answer().isSuccess)
    }

    @Test fun withNoFilmLeftTheFileDoesNotWait() {
        film = FilmPlace(5_000, moving = true)
        trial(file("keyframes.mkv"))
        pass(1_000)
        film = null
        assertNull(answer().getOrThrow().at)
    }
}
