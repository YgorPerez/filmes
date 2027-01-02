package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.content.res.Configuration
import android.os.Looper
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import java.time.Duration
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** "Em teste" in the guide (#4028): a title watched whole tells the server the kind of TV, and nothing else does. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, FailureReportTest.Played::class])
class WholePlayTest {
    @get:Rule val screens = Screens()

    class Screen : ViewingActivity() {
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val store by lazy { FinderStore(this) { FailureReportTest.Screen.key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        val told = mutableListOf<String>()
        override val requests by lazy {
            FinderRequests(okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val req = chain.request()
                val outcome = req.url.encodedPath.endsWith("/desfecho")
                if (outcome) told += okio.Buffer().also { req.body!!.writeTo(it) }.readUtf8()
                okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1).message("fixture")
                    .code(if (outcome) 204 else 503).body("".toResponseBody()).build()
            }.build(), store)
        }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            answer = done
        }
    }

    private fun fireTv() = shadowOf(RuntimeEnvironment.getApplication().packageManager)
        .setSystemFeature("amazon.hardware.fire_tv", true)

    private fun androidTv() = shadowOf(RuntimeEnvironment.getApplication().getSystemService(android.app.UiModeManager::class.java))
        .setCurrentModeType(Configuration.UI_MODE_TYPE_TELEVISION)

    @Before fun reset() {
        FailureReportTest.Played.position = 0
        FailureReportTest.Played.state = Player.STATE_IDLE
    }

    private var viewing = """{"film":"tt9000101","household":"home","attendees":["bruno"],"chooser":"bruno"}"""
    private val screen by lazy { screens.open(Screen::class.java, Intent().putExtra("viewing", viewing)).get() }

    private fun play(from: Long = 0) {
        screen.answer(JSONObject().put("url", "https://fixture.test/1").put("next", 1).put("fileId", "ab".repeat(32))
            .put("linkId", "link-1").put("sources", JSONArray("[1]")))
        openedPlayback!!.sounded = true
        FailureReportTest.Played.position = from
        FailureReportTest.Played.state = Player.STATE_READY
        FailureReportTest.Played.listener.onRenderedFirstFrame()
        FailureReportTest.Played.listener.onPlaybackStateChanged(Player.STATE_READY)
    }

    /** The hour of film plays on to [minute], nine seconds in each. */
    private fun until(minute: Int) {
        while (FailureReportTest.Played.position < minute * 60_000L) {
            FailureReportTest.Played.position += 9_000
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        }
    }

    /** What was told of the kind of TV. */
    private fun kinds(): List<String> {
        screen.worker.runAll()
        return screen.told.filter { JSONObject(it).has("finished") }
    }

    @Test fun aFilmWatchedWholeOnAFireTvProvesFireOsOnce() {
        fireTv()
        play()
        until(53)
        assertEquals(emptyList<String>(), kinds())
        until(59)
        assertEquals(listOf("""{"finished":"fire-os"}"""), kinds())
    }

    @Test fun anEpisodeProvesAndroidTvToo() {
        androidTv()
        viewing = """{"film":"tt9050701","household":"home","attendees":["bruno"],"chooser":"bruno",
            "episode":{"episode":"tt9050713","season":2,"number":1,"code":"T2E1","title":"O Farol"}}"""
        play()
        until(56)
        assertEquals(listOf("""{"finished":"android-tv"}"""), kinds())
    }

    @Test fun aPhoneProvesNothing() {
        play()
        until(56)
        assertEquals(emptyList<String>(), kinds())
    }

    @Test fun aResumedTitleProvesNothing() {
        fireTv()
        play(from = 300_000)
        until(56)
        assertEquals(emptyList<String>(), kinds())
    }

    @Test fun aTitleJumpedOverProvesNothing() {
        fireTv()
        play()
        until(10)
        FailureReportTest.Played.position = 40 * 60_000L
        until(56)
        assertEquals(emptyList<String>(), kinds())
    }

    @Test fun aFileThatBrokeAfterThePictureProvesNothing() {
        fireTv()
        play()
        until(10)
        val at = FailureReportTest.Played.position
        FailureReportTest.Played.listener.onPlayerError(PlaybackException("", null, PlaybackException.ERROR_CODE_DECODER_INIT_FAILED))
        shadowOf(Looper.getMainLooper()).idle()
        play(from = at)
        until(56)
        assertEquals(emptyList<String>(), kinds())
    }

    @Test fun onlyWhatFailsAfterThePictureCounts() {
        val hour = 3_600_000L
        val whole = WholePlay()
        whole.failed()
        whole.shown(0)
        assertFalse(whole.proves(hour / 2, hour, hour / 2))
        assertTrue(whole.proves(hour * 95 / 100, hour, hour * 90 / 100))
        assertFalse(whole.proves(hour, hour, hour))
        assertFalse(WholePlay().apply { shown(0); failed() }.proves(hour, hour, hour))
        assertFalse(WholePlay().apply { shown(61_000) }.proves(hour, hour, hour))
        assertFalse(WholePlay().proves(hour, hour, hour))
    }
}
