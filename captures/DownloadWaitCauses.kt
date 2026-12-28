package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A file in her language that the debrid has to download is waited for, and no other language starts by itself (#4669). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class DownloadWaitCauses {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val audio: String = "de", val toFetch: Boolean = false) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }

    private val playing = File(1, 720)
    private val download = File(2, 1080, toFetch = true)
    private val other = File(3, 2160, toFetch = true)
    private val english = File(4, 1080, "en")
    private var files = listOf(playing, download, other, english)

    private fun JSONObject.listing() = put("sources", JSONArray(files.map { it.n })).put("sourceDetails", JSONArray(files.map {
        JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
            .apply { if (it.toFetch) put("toFetch", true) }
    }))
    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id)
        .put("audio", JSONArray().put(file.audio)).listing()
    /** The debrid downloads [file]: nothing comes before it. */
    private fun preparing(file: File, unsure: Boolean = false, unknown: Boolean = false) = JSONObject().listing()
        .put("advance", JSONObject().put("fileId", file.id).put("next", file.n).put("reason", "preparing").put("remaining", 0)
            .apply { if (unsure) put("unsure", true) }.apply { if (unknown) put("unknown", true) })
    private val lost get() = JSONObject().put("error", "network_timeout")
    private val nothing get() = JSONObject().put("error", "no_source")

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    /** Time goes by, and a film that plays with it. */
    private fun goesBy(ms: Long) = repeat((ms / 1_000).toInt()) {
        if (PlayerEvents.held != null) PlayerEvents.at = PlayerEvents.at!! + 1_000
        idle(1_000)
    }

    @After fun forget() {
        PlayerEvents.at = null
        PlayerEvents.held = null
    }

    private fun open(tv: Boolean = false): LanguageOrderTest.Viewing {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
    }
    /** The film is 17 s in, with its picture on the screen. */
    private fun watching(tv: Boolean = false, start: File = playing, plays: Boolean = false) = open(tv).apply {
        answers(source(start))
        ready()
        PlayerEvents.listener.onRenderedFirstFrame()
        player().seekTo(17_000)
        PlayerEvents.at = 17_000
        if (plays) PlayerEvents.held = PlayerEvents.Held(8_000)
        player().playWhenReady = plays
        idle()
    }

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun LanguageOrderTest.Viewing.says(text: String) =
        screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.toString() == text }
    private fun LanguageOrderTest.Viewing.button(text: String) =
        screen().allViews.filterIsInstance<Button>().firstOrNull { it.isShown && it.text.toString() == text }
    private fun LanguageOrderTest.Viewing.notice() = screen().allViews.filterIsInstance<PickNotice>().single()
        .takeIf { it.isShown }?.text?.toString().orEmpty()
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.quality(label: String) {
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun LanguageOrderTest.Viewing.answers(what: JSONObject) {
        answer(what)
        idle()
    }
    /** [times] looks that answer [what], and the time until each next one. */
    private fun LanguageOrderTest.Viewing.looks(times: Int, what: () -> JSONObject) = repeat(times) {
        val before = asked.size
        answers(what())
        assertEquals("nothing is asked before the time", before, asked.size)
        goesBy(LOOK_MS)
        assertEquals("the look after $it", before + 1, asked.size)
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun JSONObject.failed() = getJSONArray("failedFiles").let { list -> List(list.length()) { list.getString(it) } }


    private val LanguageOrderTest.Viewing.controls get() = screen().allViews.filterIsInstance<PlayerControls>().single()
    private fun LanguageOrderTest.Viewing.note(what: String) = println("CAUSE $what: controls shown=${controls.shown} notice='${notice()}' asked=${asked.size} finishing=$isFinishing players=${screen().allViews.filterIsInstance<PlayerView>().count()}")

    private fun nobody(name: String, wait: Long, touch: Boolean) {
        val viewing = watching()
        val film = viewing.player()
        viewing.quality("1080p")
        viewing.answers(preparing(download, unknown = true))
        assertEquals("$UNKNOWN_PREPARATION 1080p não abriu. Continua em 720p.", viewing.notice())
        val asked = viewing.asked.size
        idle(wait)
        assertEquals(asked, viewing.asked.size)
        assertSame(film, viewing.player())
        viewing.note("$name before the second pick")
        if (touch) viewing.controls.show()
        viewing.quality("1080p")
        assertEquals(asked + 1, viewing.asked.size)
        assertFalse(download.id in viewing.asked.last().failed())
    }
    @Test fun nobody1_asItWas() = nobody("nobody as it was", 60_000, touch = false)
    @Test fun nobody2_onlyATouch() = nobody("nobody, only a touch", 60_000, touch = true)
    @Test fun nobody3_onlyLessTime() = nobody("nobody, only less time", 3_000, touch = false)

    private fun cancels(name: String, looks: Int, touch: Boolean) {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.looks(looks) { preparing(download) }
        viewing.answers(preparing(download))
        val asked = viewing.asked.size
        viewing.note("$name before the tap on what plays")
        if (touch) viewing.controls.show()
        viewing.quality("720p")
        assertEquals("Continua em 720p.", viewing.notice())
        idle(60_000)
        assertEquals(asked, viewing.asked.count { !it.optBoolean("list") })
        assertEquals(playing.url, viewing.player().url)
    }
    @Test fun cancels1_asItWas() = cancels("cancels as it was", 2, touch = false)
    @Test fun cancels2_onlyATouch() = cancels("cancels, only a touch", 2, touch = true)
    @Test fun cancels3_onlyLessTime() = cancels("cancels, only less time", 0, touch = false)

    @Test fun minute_secondBySecond() {
        val viewing = watching()
        val film = viewing.player()
        viewing.quality("1080p")
        viewing.looks(12) { preparing(download) }
        viewing.looks(5) { preparing(download, unsure = true) }
        viewing.answers(preparing(download, unsure = true))
        val said = (1..30).map {
            idle(1_000)
            viewing.note("minute, ${50 + it} s that nobody told of")
            viewing.notice()
        }
        assertEquals((60..63).toList(), said.withIndex().filter { it.value == "1080p não abriu. Continua em 720p." }.map { 51 + it.index })
        assertSame(film, viewing.player())
    }
}
