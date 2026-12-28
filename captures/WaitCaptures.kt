package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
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
 * Pictures of the app's player while the debrid downloads the file in her language (#4669), with the same answers of the
 * server before and after the change. It uses only what both commits have. Never merged.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WaitCaptures {
    @get:Rule val screens = Screens()

    /** The app's theme has no title bar. The module alone has no theme, and Android's own would put one over the player. */
    class Screen : LanguageOrderTest.Viewing() {
        override fun onCreate(savedInstanceState: android.os.Bundle?) {
            setTheme(android.R.style.Theme_Material_NoActionBar)
            super.onCreate(savedInstanceState)
        }
    }

    private class Copy(val n: Int, val height: Int, val audio: String, val toFetch: Boolean = false) {
        val id = "$n".repeat(64)
    }

    private val playing = Copy(1, 720, "de")
    private val download = Copy(2, 1080, "de", toFetch = true)
    private val copies = listOf(playing, download, Copy(3, 1080, "en"))

    private fun listing() = JSONObject().put("title", "O Farol de Areia").put("sources", JSONArray(copies.map { it.n }))
        .put("sourceDetails", JSONArray(copies.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height)
                .put("audio", JSONArray().put(it.audio)).apply { if (it.toFetch) put("toFetch", true) }
        }))
    private fun source(copy: Copy) = listing().put("url", "https://fixture.test/${copy.n}").put("next", copy.n)
        .put("fileId", copy.id).put("audio", JSONArray().put(copy.audio))
    private fun preparing(unknown: Boolean = false) = listing().put("advance", JSONObject().put("fileId", download.id)
        .put("next", download.n).put("reason", "preparing").put("remaining", 0).apply { if (unknown) put("unknown", true) })

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    @After fun forget() {
        PlayerEvents.at = null
        PlayerEvents.held = null
    }

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.finds(what: JSONObject) {
        answer(what)
        idle(200)
    }
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }

    private fun draw(viewing: LanguageOrderTest.Viewing, name: String) {
        println("CAPTURE $name: " + viewing.screen().allViews.filterIsInstance<TextView>()
            .filter { it.isShown && it.text.isNotBlank() }.map { it.text.toString().replace("\n", " | ") }.toList())
        val decor = viewing.window.decorView
        val drawn = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        decor.draw(Canvas(drawn))
        val pixels = IntArray(drawn.width * drawn.height).also { drawn.getPixels(it, 0, drawn.width, 0, 0, drawn.width, drawn.height) }
        assertTrue("$name is blank", pixels.toHashSet().size > 20)
        val file = java.io.File(checkNotNull(System.getenv("CAPTURES")), "$name.png")
        file.outputStream().use { assertTrue(drawn.compress(Bitmap.CompressFormat.PNG, 100, it)) }
    }

    private fun open(tv: Boolean, episode: Boolean = false): LanguageOrderTest.Viewing {
        InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val said = JSONObject("""{"film":"tt9050701","title":"O Farol de Areia",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")
        if (episode) said.put("episode", JSONObject("""{"episode":"tt9050713","season":1,"number":2,"code":"T1E2","title":"A volta"}"""))
        return screens.open(Screen::class.java, Intent().putExtra("viewing", said.toString())).get()
    }

    private fun capture(device: String, tv: Boolean) {
        val start = open(tv)
        start.finds(preparing())
        draw(start, "$device-1-first-start")
        if (!start.isFinishing) {
            // Before the change the first answer ends the play: "Tentar novamente" asks once more.
            idle(10_000)
            start.finds(preparing(unknown = true))
            draw(start, "$device-2-nobody-can-tell")
        }
        screens.close(start)
        val episode = open(tv, episode = true)
        episode.finds(preparing())
        draw(episode, "$device-3-episode")
        screens.close(episode)
        for (plays in listOf(true, false)) {
            val viewing = open(tv)
            viewing.finds(source(playing))
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            idle()
            PlayerEvents.listener.onRenderedFirstFrame()
            val player = viewing.screen().allViews.filterIsInstance<PlayerView>().single().player!!
            PlayerEvents.at = 17_000
            if (plays) PlayerEvents.held = PlayerEvents.Held(8_000)
            player.playWhenReady = plays
            idle(500)
            viewing.tap { it.contentDescription?.startsWith("Qualidade: ") == true }
            viewing.tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == "1080p" }
            viewing.finds(preparing())
            draw(viewing, "$device-${if (plays) "4-over-a-playing-film" else "5-over-a-paused-film"}")
            if (!plays) {
                idle(10_000)
                viewing.finds(preparing(unknown = true))
                draw(viewing, "$device-6-over-a-film-nobody-can-tell")
            }
            forget()
            screens.close(viewing)
        }
    }

    @Test @Config(qualifiers = "w411dp-h891dp-port-xhdpi") fun phoneUpright() = capture("phone-upright", false)
    @Test @Config(qualifiers = "w800dp-h360dp-land-xhdpi") fun phoneSideways() = capture("phone-sideways", false)
    @Test @Config(qualifiers = "w960dp-h540dp-land-television-xhdpi") fun tv() = capture("tv", true)
}
