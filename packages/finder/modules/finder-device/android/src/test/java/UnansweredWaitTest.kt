package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.test.platform.app.InstrumentationRegistry
import java.net.SocketTimeoutException
import java.time.Duration
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/** The wait for a download while Finder does not answer (#4669), by the requests that the player really sends and with
 * the time that each of them takes: 2 minutes after the last answer she is asked, once the look under way is over. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class UnansweredWaitTest {
    @get:Rule val screens = Screens()

    class Asking : ViewingActivity() {
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy {
            FinderStore(this) { LanguageOrderTest.Viewing.key }.also { if (it.deviceToken() == null) it.pair("fixture") }
        }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        /** What each request to the resolver gets: with none, nobody answers and all of its time goes by. */
        val answers = ArrayDeque<String>()
        val asked = mutableListOf<JSONObject>()
        override val requests by lazy {
            FinderRequests(OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request()
                val body = JSONObject(okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8())
                val said = if (request.url.pathSegments.last() != "resolver") """{"position":0,"revisions":[1]}""" else {
                    asked += body
                    answers.removeFirstOrNull() ?: run {
                        ShadowSystemClock.advanceBy(Duration.ofMillis(PlaybackRecovery.RESOLVER_TIMEOUT_MS))
                        throw SocketTimeoutException()
                    }
                }
                Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(said.toResponseBody()).build()
            }.build(), store)
        }
    }

    private val file = "b".repeat(64)
    private fun preparing(more: String = "") =
        """{"advance":{"fileId":"$file","next":1,"reason":"preparing","remaining":0$more}}"""

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    /** What the player sent has its answer. */
    private fun Asking.settle() = repeat(3) {
        worker.runAll()
        idle()
    }
    private fun Asking.second() {
        idle(1_000)
        settle()
    }
    private fun open(tv: Boolean): Asking {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(Asking::class.java, Intent().putExtra("viewing", """{"film":"tt9050790","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get().apply {
            answers += preparing()
            settle()
            assertTrue(says(preparingNote(WaitsOver.STARTS)))
            assertEquals(1, asked.size)
        }
    }
    private fun Asking.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun Asking.says(text: String) =
        screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.toString() == text }
    private fun Asking.press(text: String) =
        screen().allViews.filterIsInstance<Button>().first { it.isShown && it.text.toString() == text }.performClick()

    /** How many seconds it took until she was asked: a request takes a few milliseconds more on this clock. */
    private fun Asking.untilAsked(): Long {
        val began = SystemClock.elapsedRealtime()
        while (!says(UNKNOWN_PREPARATION)) {
            second()
            assertTrue("she is never asked", SystemClock.elapsedRealtime() - began < 60 * 60_000)
        }
        return (SystemClock.elapsedRealtime() - began) / 1_000
    }
    /** The seconds of a look with all of its time, and of what goes before it. */
    private val look = (LOOK_MS + PlaybackRecovery.RESOLVER_TIMEOUT_MS) / 1_000

    @Test fun onThePhoneSheIsAskedOnceNobodyAnswersFor2Minutes() = asks(false)
    @Test fun onTheTvSheIsAskedOnceNobodyAnswersFor2Minutes() = asks(true)

    private fun asks(tv: Boolean) {
        val viewing = open(tv)
        assertEquals(2 * look, viewing.untilAsked())
        // Each look was sent once: the wait asks again by itself.
        assertEquals(3, viewing.asked.size)
        repeat(600) { viewing.second() }
        assertEquals("no look goes on by itself", 3, viewing.asked.size)
        // "Tentar novamente" looks at once, and has the same 2 minutes from there.
        viewing.press(PREPARATION_AGAIN)
        viewing.settle()
        assertEquals(4, viewing.asked.size)
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertEquals(look, viewing.untilAsked())
        assertEquals(5, viewing.asked.size)
    }

    @Test fun anAnswerNowAndThenLeavesTheQuestionToTheServer() {
        val viewing = open(false)
        repeat(20) {
            // One look that nobody answers, and one that the server does.
            repeat(10) { viewing.second() }
            viewing.answers += preparing(""","unsure":true""")
            repeat(10) { viewing.second() }
            assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        }
        assertEquals(41, viewing.asked.size)
        viewing.answers += preparing(""","unknown":true""")
        repeat(10) { viewing.second() }
        assertTrue(viewing.says(UNKNOWN_PREPARATION))
        // The server asked: her press has the 2 minutes too, however late it comes.
        repeat(300) { viewing.second() }
        viewing.press(PREPARATION_AGAIN)
        viewing.settle()
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertEquals(look, viewing.untilAsked())
    }

    private fun Asking.lit() = screen().allViews.any { it.keepScreenOn && it.isShown }

    /** Time goes by until she is asked, on a screen that stays on; then it may turn off, and nothing holds it again. */
    private fun Asking.staysOnUntilAsked() {
        while (!says(UNKNOWN_PREPARATION)) {
            assertTrue("held while she waits", lit())
            second()
        }
        repeat(60) {
            assertTrue(screen().allViews.none { it.keepScreenOn })
            second()
        }
    }

    @Test fun onThePhoneTheScreenStaysOnWhileNobodyAnswersAndGoesWithTheChoices() = goesWithTheChoices(false)
    @Test fun onTheTvTheScreenStaysOnWhileNobodyAnswersAndGoesWithTheChoices() = goesWithTheChoices(true)

    private fun goesWithTheChoices(tv: Boolean) {
        val viewing = open(tv)
        viewing.staysOnUntilAsked()
        // Of the wait that she starts again nothing is confirmed yet.
        viewing.press(PREPARATION_AGAIN)
        while (!viewing.says(UNKNOWN_PREPARATION)) {
            assertFalse(viewing.lit())
            viewing.second()
        }
    }

    @Test fun onThePhoneMixedSilenceEndsInTheChoicesAndTheScreenGoes() = mixedSilence(false)
    @Test fun onTheTvMixedSilenceEndsInTheChoicesAndTheScreenGoes() = mixedSilence(true)

    /** A look that nobody answers, and one whose answer says nothing: the server ends it, or the player once no more answers come. */
    private fun mixedSilence(tv: Boolean) {
        for (server in listOf(true, false)) {
            val viewing = open(tv)
            repeat(4) {
                repeat(20) { second ->
                    if (second == 10) viewing.answers += preparing(""","unsure":true""")
                    assertTrue(viewing.lit())
                    viewing.second()
                }
            }
            assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
            if (server) viewing.answers += preparing(""","unknown":true""")
            viewing.staysOnUntilAsked()
            screens.close(viewing)
        }
    }

    @Test fun onThePhoneCancelarDuringALookStartsNothing() = cancels(false)
    @Test fun onTheTvCancelarDuringALookStartsNothing() = cancels(true)

    private fun cancels(tv: Boolean) {
        val viewing = open(tv)
        // The look is on its way, and the file is there by the time it is answered.
        idle(LOOK_MS)
        viewing.press("Cancelar")
        viewing.answers += """{"url":"https://fixture.test/late","next":1,"fileId":"$file"}"""
        repeat(120) { viewing.second() }
        assertTrue(viewing.isFinishing)
        assertEquals("nothing more is asked", 1, viewing.asked.size)
        assertFalse(viewing.says(UNKNOWN_PREPARATION))
    }
}
