package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Throwaway: when the controls go away after a pick, on each base. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class], qualifiers = "w960dp-h540dp-land-mdpi")
class ControlsAfterPickTest {
    @get:Rule val screens = Screens()
    @After fun letGo() {
        PlayerEvents.held = null
        PlayerEvents.at = null
    }
    private fun later(seconds: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))

    private fun runs(tv: Boolean, step: String) {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(LoadingChoicesTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9000104","title":"Fronteira",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        val root = viewing.findViewById<ViewGroup>(android.R.id.content)
        val heights = JSONArray(listOf(1080, 480).mapIndexed { i, height ->
            JSONObject().put("next", i + 1).put("fileId", "${i + 1}".repeat(64)).put("resolution", height).put("audio", JSONArray("[\"en\"]"))
        })
        viewing.answer(JSONObject().put("url", "https://fixture.test/1").put("next", 1).put("sources", JSONArray("[1,2]"))
            .put("fileId", "1".repeat(64)).put("audio", JSONArray("[\"en\"]")).put("sourceDetails", heights)
            .put("details", JSONObject("""{"title":"Fronteira","ageRating":"14","brazilianRating":"14"}""")))
        later(0)
        PlayerEvents.held = PlayerEvents.Held(60_000)
        PlayerEvents.at = 1_000
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        PlayerEvents.listener.onRenderedFirstFrame()
        later(0)
        val controls = root.allViews.filterIsInstance<PlayerControls>().single()
        fun tap(what: (Button) -> Boolean) {
            val button = root.allViews.filterIsInstance<Button>().firstOrNull { it.isShown && what(it) }
            println("DIAG tv=$tv $step tap ${button?.contentDescription ?: button?.text}")
            button?.performClick()
            later(0)
        }
        if (step != "nothing") tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        if (step == "pick") tap { (it.tag as? String)?.startsWith("quality:") == true && it.text.contains("480p") }
        if (step == "close") {
            controls.panel.close()
            later(0)
        }
        for (second in 1..20) {
            PlayerEvents.at = PlayerEvents.at!! + 1_000
            later(1)
            val player = root.allViews.filterIsInstance<PlayerView>().singleOrNull()?.player
            println("DIAG tv=$tv $step s=$second shown=${controls.shown} panel=${controls.panel.isOpen} playing=${player?.isPlaying} rating=" +
                "${root.allViews.any { it.tag == "age-rating" && it.isShown }} notice=${root.allViews.filterIsInstance<PickNotice>().singleOrNull()?.text} " +
                "asked=${viewing.asked.size} focus=${(viewing.currentFocus as? Button)?.contentDescription ?: viewing.currentFocus?.javaClass?.simpleName}")
        }
    }

    @Test fun tvNothing() = runs(true, "nothing")
    @Test fun tvClose() = runs(true, "close")
    @Test fun tvPick() = runs(true, "pick")
    @Test fun phoneNothing() = runs(false, "nothing")
    @Test fun phoneClose() = runs(false, "close")
    @Test fun phonePick() = runs(false, "pick")
}
