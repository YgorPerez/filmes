package cloud.temestudo.finder

import android.app.Application
import android.net.Uri
import androidx.media3.datasource.FileDataSource
import java.io.File
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class EmbeddedTextTest {
    private fun fixture(name: String) = Uri.fromFile(File(javaClass.classLoader!!.getResource(name).toURI()))

    private fun read(name: String) = embeddedText(FileDataSource(), fixture(name), speed = Double.POSITIVE_INFINITY)

    @Test fun theFullEnglishTrackComesAsWebVtt() {
        // The file has a forced Portuguese track first, then the English one.
        val track = read("embedded-en.mkv")!!.track!!
        assertEquals("en", track.language)
        assertEquals(
            "WEBVTT\n\n00:00:00.500 --> 00:00:01.800\n<i>Hello</i> there\n\n00:00:02.000 --> 00:00:03.250\nSecond line\n",
            track.vtt
        )
    }

    @Test fun withoutEnglishAnSsaTrackInAnotherLanguage() {
        val track = read("embedded-ja.mkv")!!.track!!
        assertEquals("ja", track.language)
        assertEquals("WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nKonnichiwa\nminna\n", track.vtt)
    }

    @Test fun aFileThatIsNotMatroskaSaysNothing() {
        val file = File.createTempFile("film", ".mp4").apply { writeBytes(ByteArray(4096)) }
        assertNull(embeddedText(FileDataSource(), Uri.fromFile(file), speed = Double.POSITIVE_INFINITY))
    }

    /** #3694: a heavy film needs the whole network. */
    @Test(timeout = 20_000) fun theReadingStandsStillWhileThePlayerFetchesTheFilm() {
        var asked = 0
        assertNotNull(embeddedText(FileDataSource(), fixture("embedded-en.mkv"), speed = Double.POSITIVE_INFINITY, waits = { ++asked < 3 })!!.track)
        assertTrue(asked >= 3)
    }

    @Test fun aClosedViewingStopsTheReading() {
        assertNull(embeddedText(FileDataSource(), fixture("embedded-en.mkv"), cancelled = { true }))
    }
}
