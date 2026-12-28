package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Pictures of Qualidade in the app's player (#4672), with the same steps before and after the change. It uses only what
 * both commits have, and says nothing of the words of a row. Never merged.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class QualityCaptures {
    @get:Rule val screens = Screens()

    /** The app's theme has no title bar. The module alone has no theme, and Android's own would put one over the player. */
    class Screen : LanguageOrderTest.Viewing() {
        override fun onCreate(savedInstanceState: android.os.Bundle?) {
            setTheme(android.R.style.Theme_Material_NoActionBar)
            super.onCreate(savedInstanceState)
        }
    }

    private class Copy(val n: Int, val height: Int, val gigabytes: Long) {
        val id = "$n".repeat(64)
    }

    private val best = Copy(1, 2160, 21)
    private val better = Copy(2, 1080, 8)
    private val playing = Copy(3, 720, 3)
    private val lower = Copy(4, 480, 1)
    private val copies = listOf(best, better, playing, lower)

    private fun source(copy: Copy) = JSONObject().put("title", "O Farol de Areia").put("subtitleNeeds", JSONArray())
        .put("subtitleFile", JSONObject("""{"query":{"hash":"8e245d9679d31e12","size":1812,"language":"pt-BR"},"delay":0}"""))
        .put("url", "https://fixture.test/${copy.n}").put("next", copy.n).put("fileId", copy.id)
        .put("audio", JSONArray().put("de")).put("sources", JSONArray(copies.map { it.n }))
        .put("sourceDetails", JSONArray(copies.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height)
                .put("size", it.gigabytes * 1024 * 1024 * 1024).put("audio", JSONArray().put("de"))
        }))

    /** The server did not open [copy], for [reason], and has others to try. */
    private fun advance(copy: Copy, reason: String) = source(playing).apply { remove("url") }
        .put("advance", JSONObject().put("fileId", copy.id).put("next", copy.n).put("reason", reason).put("remaining", 5))

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.panel() = tap { it.contentDescription?.startsWith("Qualidade: ") == true }
    private fun LanguageOrderTest.Viewing.rows() = screen().allViews.filterIsInstance<Button>()
        .filter { it.isShown && (it.tag as? String)?.startsWith("quality:") == true }.toList()
    private fun Button.name() = text.lines().first().removePrefix("✓  ")
    private fun LanguageOrderTest.Viewing.finds(what: JSONObject) {
        answer(what)
        idle()
    }

    /** She picks [copy]'s quality, no copy of it opens for [reason], and the film goes on in 720p. */
    private fun LanguageOrderTest.Viewing.misses(copy: Copy, label: String, reason: String) {
        panel()
        tap { it is Button && it in rows() && it.name() == label }
        finds(advance(copy, reason))
        finds(source(playing))
        // What the player says of it goes away by itself.
        idle(10_000)
    }

    private fun picture(viewing: LanguageOrderTest.Viewing, name: String, tv: Boolean) {
        // The controls hide by themselves: a key or a touch brings them back.
        if (viewing.screen().allViews.none { it.isShown && it.contentDescription?.startsWith("Qualidade: ") == true }) {
            viewing.screen().allViews.filterIsInstance<PlayerControls>().single().show()
            idle(500)
        }
        viewing.panel()
        idle(1_000)
        println("CAPTURE $name: " + viewing.rows().map { it.text.toString().replace("\n", " | ") })
        assertTrue(viewing.rows().size >= 3)
        if (tv) assertTrue("nothing has the focus", viewing.screen().findFocus()?.let { it.isShown && it.isFocused } == true)
        val decor = viewing.window.decorView
        val drawn = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        decor.draw(Canvas(drawn))
        val pixels = IntArray(drawn.width * drawn.height).also { drawn.getPixels(it, 0, drawn.width, 0, 0, drawn.width, drawn.height) }
        assertTrue("$name is blank", pixels.toHashSet().size > 50)
        val file = java.io.File(checkNotNull(System.getenv("CAPTURES")), "$name.png")
        file.outputStream().use { assertTrue(drawn.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        viewing.screen().allViews.filterIsInstance<PlayerPanel>().single().close()
        idle(500)
    }

    private fun capture(device: String, tv: Boolean) {
        InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(Screen::class.java, Intent().putExtra("viewing", """{"film":"tt9050701",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.finds(source(playing))
        ready()
        picture(viewing, "$device-1-start", tv)
        viewing.misses(better, "1080p", "preparing")
        picture(viewing, "$device-2-1080p-preparing", tv)
        viewing.misses(lower, "480p", "file_restricted")
        picture(viewing, "$device-3-480p-refused", tv)
        assertEquals("https://fixture.test/3", openedPlayback?.let { viewing.playing() })
    }
    private fun LanguageOrderTest.Viewing.playing() =
        screen().allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!.url

    @Test @Config(qualifiers = "w411dp-h891dp-port-xhdpi") fun phoneUpright() = capture("phone-upright", false)
    @Test @Config(qualifiers = "w800dp-h360dp-land-xhdpi") fun phoneSideways() = capture("phone-sideways", false)
    @Test @Config(qualifiers = "w960dp-h540dp-land-television-xhdpi") fun tv() = capture("tv", true)
}
