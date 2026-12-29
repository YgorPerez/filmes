package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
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

/** An anime has a voice of its own (#4203), and its file is waited for as any other in her language (#4669): the dub she
 * has at hand does not start in the place of the original, nor the original in the place of the dub. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class AnimeWaitTest {
    @get:Rule val screens = Screens()

    private val hers = "2".repeat(64)
    private val other = "1".repeat(64)

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    private fun open(mode: String, tv: Boolean): LanguageOrderTest.Viewing {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        // Films stay in Spanish.
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050703",
            "household":"home","attendees":["bruno"],"details":{"title":"Anime","anime":true},
            "episode":{"episode":"tt9050731","season":1,"number":1,"title":"Um","code":"T1E1"},
            "playbackProfile":{"preferredAudioLanguage":"es","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "animeAudio":"$mode","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
    }

    private fun file(next: Int, id: String, audio: String) =
        JSONObject().put("next", next).put("fileId", id).put("resolution", 1080).put("audio", JSONArray().put(audio))
    /** The list: the voice she has at hand, and [voice], which has to be downloaded. */
    private fun JSONObject.listing(voice: String, ready: String) = put("sources", JSONArray("[1,2]")).put("originalAudio", JSONArray().put("ja"))
        .put("sourceDetails", JSONArray().put(file(1, other, ready)).put(file(2, hers, voice).put("toFetch", true)))

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player
    private fun LanguageOrderTest.Viewing.answers(what: JSONObject) {
        answer(what)
        idle()
    }

    @Test fun onThePhoneADubIsWaitedForAndSoIsTheNextEpisode() = waits("dubbed", "pt-BR", "pt-BR", "ja", false)
    @Test fun onTheTvADubIsWaitedForAndSoIsTheNextEpisode() = waits("dubbed", "pt-BR", "pt-BR", "ja", true)
    @Test fun onThePhoneTheOriginalIsWaitedForAndSoIsTheNextEpisode() = waits("subtitled", "original", "ja", "pt-BR", false)
    @Test fun onTheTvTheOriginalIsWaitedForAndSoIsTheNextEpisode() = waits("subtitled", "original", "ja", "pt-BR", true)

    private fun waits(mode: String, audio: String, voice: String, ready: String, tv: Boolean) {
        val viewing = open(mode, tv)
        fun waited(episode: String) {
            val before = viewing.asked.size
            repeat(6) {
                viewing.answers(JSONObject().listing(voice, ready).put("advance", JSONObject().put("fileId", hers).put("next", 2)
                    .put("reason", "preparing").put("remaining", 0)))
                assertTrue(viewing.screen().allViews.filterIsInstance<TextView>()
                    .any { it.isShown && it.text.toString() == preparingNote(WaitsOver.STARTS, episode = true) })
                idle(LOOK_MS)
            }
            assertEquals(6, viewing.asked.size - before)
            val looks = viewing.asked.drop(before - 1)
            assertEquals(setOf(audio), looks.map { it.getString("audio") }.toSet())
            assertEquals(setOf(episode), looks.map { it.getString("episodeId") }.toSet())
            // The voice at hand is not opened beside it either.
            assertEquals(emptyList<JSONObject>(), viewing.beside)
        }
        waited("tt9050731")
        // While the download waits there may be no video surface yet.
        assertTrue(viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
        viewing.answers(file(2, hers, voice).put("url", "https://fixture.test/1").listing(voice, ready).put("nextEpisode",
            JSONObject("""{"episode":"tt9050732","season":1,"number":2,"title":"Dois","code":"T1E2"}""")))
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        assertEquals("https://fixture.test/1", viewing.player()!!.url)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        idle(11_000)
        waited("tt9050732")
        viewing.answers(file(2, hers, voice).put("url", "https://fixture.test/2").listing(voice, ready))
        assertEquals("https://fixture.test/2", viewing.player()!!.url)
    }
}
