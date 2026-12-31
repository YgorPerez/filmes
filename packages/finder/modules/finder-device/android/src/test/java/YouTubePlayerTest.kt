package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.core.view.allViews
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

/** YouTube's player on the TV (#4521): what it is told, and what it says when the device cannot show it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class YouTubePlayerTest {
    @get:Rule val screens = Screens()
    private val heard = mutableListOf<String>()

    private lateinit var screen: ActivityController<Activity>
    private fun player(): YouTubePlayer {
        screen = screens.open(Activity::class.java, Intent())
        return YouTubePlayer(screen.get()) { heard += it }.also { screen.get().setContentView(it) }
    }
    /** Robolectric's window never says it went out of sight, so this does as `ViewRootImpl` does: the state, then the word. */
    private fun behindAnotherApp(player: YouTubePlayer) {
        val window = View::class.java.getDeclaredField("mAttachInfo").apply { isAccessible = true }.get(player)!!
        window.javaClass.getDeclaredField("mWindowVisibility").apply { isAccessible = true }.setInt(window, View.GONE)
        player.rootView.dispatchWindowVisibilityChanged(View.GONE)
        shadowOf(Looper.getMainLooper()).idle()
    }
    private val YouTubePlayer.web get() = allViews.filterIsInstance<WebView>().singleOrNull()

    @Test fun anOrderReachesThePageAsItIs() {
        val player = player()
        player.tell("early")
        player.show("<p>the page</p>")
        player.tell("""{"func":"seekTo","args":[20,true]}""")
        assertEquals("""tell("{\"func\":\"seekTo\",\"args\":[20,true]}")""", shadowOf(player.web).lastEvaluatedJavascript)
        player.close()
        assertNull(player.web)
        assertEquals(emptyList<String>(), heard)
    }

    @Test fun theRemoteIsTheScreensAndNotThePlayers() {
        val player = player()
        player.show("<p>the page</p>")
        assertFalse(player.requestFocus())
        assertFalse(player.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
    }

    @Config(shadows = [NoWebView::class])
    @Test fun aDeviceWithNoWebViewSaysSo() {
        val player = player()
        player.show("<p>the page</p>")
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertEquals(listOf("""{"event":"onError","info":"no_web_view"}"""), heard)
    }

    @Test fun aWebViewThatDiesSaysSoAndLeavesTheAppOpen() {
        val player = player()
        player.show("<p>the page</p>")
        val web = player.web!!
        assertTrue(shadowOf(web).webViewClient.onRenderProcessGone(web, null))
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertEquals(listOf("""{"event":"onError","info":"web_view_gone"}"""), heard)
    }

    @Test fun aTrailerEndsAsSheLeavesTheAppAndNotAsSheComesBack() {
        val player = player().apply { endsAway = true }
        player.show("<p>the page</p>")
        screen.pause()
        assertNotNull(player.web)
        behindAnotherApp(player)
        assertNull(player.web)
        assertEquals(listOf("""{"event":"onError","info":"left"}"""), heard)
    }

    @Test fun aVideoSheOpenedWaitsBehindAnotherApp() {
        val player = player()
        player.show("<p>the page</p>")
        screen.pause()
        behindAnotherApp(player)
        assertNotNull(player.web)
        assertEquals(emptyList<String>(), heard)
    }

    @Test fun aTrailerTakenOffThePageForAMomentPlaysOn() {
        val player = player().apply { endsAway = true }
        player.show("<p>the page</p>")
        val page = player.parent as ViewGroup
        page.removeView(player)
        page.addView(player)
        assertNotNull(player.web)
        assertEquals(emptyList<String>(), heard)
    }

    /** As Android's, when the web view is missing or being updated. */
    @Implements(WebView::class)
    class NoWebView : org.robolectric.shadows.ShadowWebView() {
        @Implementation fun __constructor__(context: Context) {
            throw android.util.AndroidRuntimeException("MissingWebViewPackageException")
        }
    }
}
