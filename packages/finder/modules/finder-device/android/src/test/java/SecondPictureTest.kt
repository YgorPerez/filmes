package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.SurfaceTexture
import android.media.MediaCodecInfo.CodecProfileLevel
import android.os.Looper
import android.view.Surface
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import java.io.File
import java.time.Duration
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject

/** Opens the title's own file, paused. */
@Implements(TitlePlayback::class)
class PausedFile {
    @RealObject lateinit var real: TitlePlayback
    @Implementation fun open(media: Player, url: String, subtitles: List<ExternalSubtitle>) {
        real.adopt(url, subtitles)
        media.setMediaItem(MediaItem.fromUri(url), real.positionMs)
        media.playWhenReady = false
    }
}

/** On a device with room for two pictures, a quality she picks is on the screen with no wait (#4616). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedFile::class])
class SecondPictureTest {
    @get:Rule val screens = Screens()
    @get:Rule val decoders = Decoders()
    private val surfaces = mutableListOf<Surface>()

    private val file = File(checkNotNull(javaClass.classLoader!!.getResource("keyframes.mkv")).toURI()).readBytes()
    /** The same film with a picture 240 lines tall, as the second file is listed. */
    private val small = file.copyOf().also { bytes ->
        val size = listOf(0xb0, 0x81, 0x20, 0xba, 0x81, 0x20).map { it.toByte() }
        val at = (0..bytes.size - size.size).first { from -> size.indices.all { bytes[from + it] == size[it] } }
        bytes[at + size.lastIndex] = 0xf0.toByte()
    }
    /** The files' host, on this machine: it gives the film from the byte it is asked for. */
    private val host = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val file = if (request.path == "/2.mkv") small else file
                val from = request.getHeader("Range")?.removePrefix("bytes=")?.substringBefore('-')?.toIntOrNull() ?: 0
                return MockResponse().setResponseCode(206).setHeader("Accept-Ranges", "bytes")
                    .setHeader("Content-Range", "bytes $from-${file.size - 1}/${file.size}")
                    .setBody(Buffer().write(file, from, file.size - from))
            }
        }
    }
    @After fun close() = host.shutdown()

    private fun id(n: Int) = "$n".repeat(64)
    private fun source(n: Int) = JSONObject().put("url", host.url("/$n.mkv").toString()).put("next", n).put("fileId", id(n))
        .put("audio", JSONArray().put("de")).put("sources", JSONArray(listOf(1, 2)))
        .put("sourceDetails", JSONArray(listOf(1 to 1080, 2 to 240).map { (next, height) ->
            JSONObject().put("next", next).put("fileId", id(next)).put("resolution", height).put("audio", JSONArray().put("de"))
        }))

    private fun ViewingActivity.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun ViewingActivity.pictures() = screen().allViews.filterIsInstance<PlayerView>().toList()
    private fun ViewingActivity.quality() =
        screen().allViews.filterIsInstance<Button>().first { it.contentDescription?.startsWith("Qualidade: ") == true }

    /** The second file's quality, in the open panel. */
    private fun ViewingActivity.row() = screen().allViews.filterIsInstance<Button>()
        .first { (it.tag as? String)?.startsWith("quality:") == true && it.text.contains("240p") }

    /** Until [what], giving each player a surface as a screen would. */
    private fun ViewingActivity.until(step: String, what: () -> Boolean) {
        val given = mutableSetOf<Player>()
        val end = System.currentTimeMillis() + 10_000
        while (!what()) {
            assertTrue("$step: ${pictures().map { it.player?.playbackState to it.player?.playerError }}", System.currentTimeMillis() < end)
            pictures().mapNotNull { it.player }.filter(given::add).forEach {
                it.setVideoSurface(Surface(SurfaceTexture(0)).also(surfaces::add))
            }
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
            Thread.sleep(5)
        }
    }

    private fun changes(tv: Boolean) {
        decoders.have(true, 1920, 1080, "video/avc" to CodecProfileLevel.AVCProfileHigh)
        if (tv) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.answer(source(1))
        viewing.until("it opens") { viewing.pictures().singleOrNull()?.player?.playbackState == Player.STATE_READY }
        val film = viewing.pictures().single()
        film.player!!.seekTo(5_000)
        viewing.until("the film jumps") { film.player!!.playbackState == Player.STATE_READY }

        viewing.quality().performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(viewing.row().text.endsWith("a confirmar"))
        viewing.row().performClick()
        viewing.answer(source(2))
        shadowOf(Looper.getMainLooper()).idle()
        val (next) = viewing.pictures().filter { it !== film }
        assertEquals("Too small to see", FileBeside.SIDE, next.layoutParams.width)
        assertNotNull("The film goes on", film.player)

        viewing.until("the picture changes") { viewing.pictures() == listOf(next) }
        assertNull("The film's player is gone", film.player)
        assertEquals(ViewGroup.LayoutParams.MATCH_PARENT, next.layoutParams.width)
        assertEquals(Player.STATE_READY, next.player!!.playbackState)
        assertEquals(5_000L, next.player!!.currentPosition)
        // The picture it showed beside the film counts (#4672).
        viewing.quality().performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(viewing.row().text.toString(), viewing.row().text.endsWith("já tocou"))
        surfaces.forEach(Surface::release)
    }

    @Test fun theTvTurnsToThePictureThatIsReady() = changes(tv = true)
    @Test fun thePhoneTurnsToThePictureThatIsReady() = changes(tv = false)
}
