package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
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

/** A play starts from the first good file, and the files of the addons that answer later join its list (#3239). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class LateSourcesTest {
    @get:Rule val screens = Screens()

    private fun file(n: Int) = "$n".repeat(64)
    private fun listing(vararg numbers: Int) = JSONObject().put("sources", JSONArray(numbers.toList()))
        .put("sourceDetails", JSONArray(numbers.map {
            JSONObject().put("next", it).put("fileId", file(it)).put("audio", JSONArray("[\"de\"]"))
        }))

    private fun playing(more: Boolean): LanguageOrderTest.Viewing {
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing",
            """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        viewing.answer(listing(1, 2).put("url", "https://fixture.test/1").put("next", 1).put("fileId", file(1))
            .put("audio", JSONArray("[\"de\"]")).put("remaining", 101).put("more", more))
        idle()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
        return viewing
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun ViewingActivity.sources() = state().getJSONArray("sources").toString()
    private fun ViewingActivity.player() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
        .let { it as ViewGroup }.allViews.filterIsInstance<PlayerView>().single().player!!

    @Test fun theLateFilesJoinTheListAndTheFilmPlaysOn() {
        val viewing = playing(more = true)
        val (request, answer) = viewing.beside.single()
        // The play's own question, for the list alone: the server numbers it alike.
        assertTrue(request.getBoolean("list"))
        assertEquals(viewing.asked.single().getString("attendees"), request.getString("attendees"))
        assertEquals(viewing.asked.single().getInt("maxResolution"), request.getInt("maxResolution"))
        assertEquals("[1,2]", viewing.sources())
        answer(listing(3, 1, 2))
        idle()
        assertEquals("[3,1,2]", viewing.sources())
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertEquals(1, viewing.beside.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun aFailedListLeavesThePlayAsItWas() {
        val viewing = playing(more = true)
        viewing.beside.single().second(JSONObject("""{"error":"network_error"}"""))
        idle()
        assertEquals("[1,2]", viewing.sources())
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    @Test fun aWholeListAsksNothingMore() = assertTrue(playing(more = false).beside.isEmpty())
}
