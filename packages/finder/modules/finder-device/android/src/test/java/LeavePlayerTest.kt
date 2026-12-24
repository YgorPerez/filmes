package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import androidx.core.view.allViews
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config

/** Leaving the player while the title opens (#3327). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class])
class LeavePlayerTest {
    @get:Rule val screens = Screens()

    class Viewing : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
        companion object {
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private fun opened(tv: Boolean): ActivityController<Viewing> {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(Viewing::class.java, Intent().putExtra("viewing",
            """{"film":"tt9050703","household":"home","attendees":["bruno"]}"""))
    }

    private fun Viewing.films() = window.decorView.allViews.filterIsInstance<PlayerView>().toList()

    private fun playing(tv: Boolean) = opened(tv).also {
        it.get().answer(JSONObject("""{"url":"https://download.test/film.mkv","next":1,"sources":[1]}"""))
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun loadingAfterCancel(tv: Boolean): Boolean {
        val viewing = opened(tv).get()
        val loading = viewing.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<PlayerLoading>().single()
        assertTrue(loading.isShown)
        viewing.finish()
        return loading.isShown
    }

    @Test fun onTheTvTheLoadingStaysUntilThePageIsBehindIt() = assertTrue(loadingAfterCancel(true))
    @Test fun onTheTvAFilmStopsOnItsLastFrameUntilThePageIsOverIt() {
        val controller = playing(true)
        val viewing = controller.get()
        val player = viewing.films().single().player!!
        assertTrue(player.playWhenReady)
        viewing.finish()
        assertSame(player, viewing.films().single().player)
        assertFalse(player.playWhenReady)
        controller.pause().stop()
        assertEquals(emptyList<PlayerView>(), viewing.films())
    }
    @Test fun onThePhoneAFilmGoesAtOnce() {
        val viewing = playing(false).get()
        assertEquals(1, viewing.films().size)
        viewing.finish()
        assertNull(viewing.films().firstOrNull()?.player)
    }
    @Test fun onThePhoneItGoesAtOnce() = assertFalse(loadingAfterCancel(false))
}
