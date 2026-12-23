package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
import androidx.core.view.allViews
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The subtitle delay is kept per file on the server (#1943): restored when the file plays, saved on each step. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class SubtitleDelayTest {
    class Phone : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val delaySaver = java.util.concurrent.Executor { it.run() }
        val saved = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            answer = done
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?) = FoundSubtitles(
            emptyList(),
            SubtitleFile(JSONObject(body.toString()).put("language", language).put("hash", HASH).put("size", 300_000), 1200)
        )
        override fun saveSubtitleDelay(device: String, body: JSONObject) {
            saved += body
        }
    }

    @Test fun theFilesSavedDelayPlaysAndEachStepIsSavedForTheFile() {
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(Phone::class.java, intent).setup()
        val phone = controller.get()

        phone.answer(JSONObject().put("url", "https://download.test/film.mkv").put("next", 1).put("sources", JSONArray().put(1)))
        shadowOf(Looper.getMainLooper()).idle()

        val playback = openedPlayback!!
        assertEquals(1200L, playback.subtitleDelayMs)
        playback.shiftSubtitles(-100)
        playback.shiftSubtitles(-100)
        assertEquals(listOf(1100L, 1000L), phone.saved.map { it.getLong("delay") })
        val body = phone.saved.last()
        assertEquals(HASH, body.getString("hash"))
        assertEquals("tt9000102", body.getString("film"))
        assertEquals("pt-BR", body.getString("language"))
        // The nudge in the controls (#2642) saves to the same delay of the file.
        val nudge = phone.window.decorView.allViews.filterIsInstance<SubtitleNudge>().single()
        nudge.onNudge(500)
        assertEquals(1500L, playback.subtitleDelayMs)
        assertEquals(1500L, phone.saved.last().getLong("delay"))
        assertEquals(HASH, phone.saved.last().getString("hash"))
        controller.pause().stop().destroy()
    }

    @Test fun theServersAnswerGivesTheFileOnlyWithItsHashAndItsDelay() {
        val key = KeyGenerator.getInstance("AES").generateKey()
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }
        store.pair("fixture.grant")
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200)
                .message("OK").body("""{"subtitles":[],"delay":-300}""".toResponseBody()).build()
        }.build()
        val host = FileHost(ByteArray(70_000) { it.toByte() })
        val playback = JSONObject().put("film", "tt9000102").put("household", "home")
            .put("attendees", JSONArray().put("bruno"))

        val found = findSubtitles(FinderRequests(client, store), OkHttpClient(), "fixture.grant", playback,
            host.link, "pt-BR")

        assertEquals(-300L, found.file!!.delayMs)
        assertEquals(host.expected(), found.file!!.query.getString("hash"))
        assertEquals(-300L, SubtitleFile.of(found.file!!.json())!!.delayMs)
        assertNull(SubtitleFile.answered(JSONObject(), JSONObject().put("delay", 0)))
        store.signOut()
    }

    companion object {
        const val HASH = "8e245d9679d31e12"
    }
}
