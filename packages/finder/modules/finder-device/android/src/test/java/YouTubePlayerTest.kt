package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import androidx.core.view.allViews
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import java.time.Duration

/** YouTube's player on the TV (#4521): what it is told, and what it says when the device cannot show it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class YouTubePlayerTest {
    @get:Rule val screens = Screens()
    private val heard = mutableListOf<String>()

    private fun player() = screens.open(Activity::class.java, Intent()).get().let { screen ->
        YouTubePlayer(screen) { heard += it }.also { screen.setContentView(it) }
    }
    private val YouTubePlayer.web get() = allViews.filterIsInstance<WebView>().singleOrNull()

    private fun Activity.poster(id: String) = FrameLayout(this).apply {
        tag = "poster/1/$id"
        isFocusableInTouchMode = true
    }

    @Test fun aPendingTrailerWaitsForItsPosterToReturnFromTheSheet() {
        val screen = screens.open(Activity::class.java, Intent()).get()
        val poster = screen.poster("film")
        val player = YouTubePlayer(screen, { it.run() }) { heard += it }
        val sheet = FrameLayout(screen).apply { isFocusableInTouchMode = true }
        screen.setContentView(FrameLayout(screen).apply { addView(poster); addView(sheet) })
        assertTrue(poster.requestFocus())
        // Fabric can set the page before inserting the player into its parent.
        player.show("<p>trailer</p>")
        poster.addView(player)
        assertTrue(sheet.requestFocus())
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertTrue(heard.isEmpty())
        assertTrue(poster.requestFocus())
        shadowOf(Looper.getMainLooper()).idle()
        assertNotNull(player.web)
    }

    @Test fun theModalSheetLeavesTheSelectedPosterLoadingInItsOwnWindow() {
        val screen = screens.open(Activity::class.java, Intent()).get()
        val poster = screen.poster("film")
        val player = YouTubePlayer(screen, { it.run() }) { heard += it }
        screen.setContentView(poster)
        poster.addView(player)
        assertTrue(poster.requestFocus())
        player.show("<p>trailer</p>")
        // React Native Modal opens a separate dialog before the queued check.
        val action = Button(screen).apply { isFocusableInTouchMode = true }
        val sheet = Dialog(screen).apply { setContentView(action); show() }
        val started = try {
            assertTrue(action.requestFocus())
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue(action.hasFocus())
            assertTrue(poster.hasFocus())
            assertNotNull(player.web)
            val web = player.web
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(21))
            web
        } finally {
            sheet.dismiss()
        }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(poster.hasFocus())
        assertSame(started, player.web)
    }

    @Test fun aFetchedTrailerStartsOnTheFocusedPosterWithoutAnotherRest() {
        val screen = screens.open(Activity::class.java, Intent()).get()
        val poster = screen.poster("film")
        val player = YouTubePlayer(screen, { it.run() }) { heard += it }
        screen.setContentView(poster)
        poster.addView(player)
        assertTrue(poster.requestFocus())
        player.show("<p>fetched</p>")
        shadowOf(Looper.getMainLooper()).idle()
        assertNotNull(player.web)
    }

    @Test fun leavingDuringProviderStartupSkipsTheExpensivePlayer() {
        val screen = screens.open(Activity::class.java, Intent()).get()
        val first = screen.poster("first")
        val next = screen.poster("next")
        val work = ArrayDeque<Runnable>()
        val player = YouTubePlayer(screen, { work.add(it) }) { heard += it }
        screen.setContentView(FrameLayout(screen).apply { addView(first); addView(next) })
        first.addView(player)
        assertTrue(first.requestFocus())
        player.show("<p>first</p>")
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertTrue(next.requestFocus())
        work.removeFirst().run()
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertTrue(heard.isEmpty())
    }

    @Test fun anArrowCancelsThePendingTrailerEvenIfSheComesRightBack() {
        val screen = screens.open(Activity::class.java, Intent()).get()
        val first = screen.poster("first")
        val next = screen.poster("next")
        val player = YouTubePlayer(screen, { it.run() }) { heard += it }
        screen.setContentView(FrameLayout(screen).apply { addView(first); addView(next) })
        first.addView(player)
        assertTrue(first.requestFocus())
        player.show("<p>first</p>")
        assertTrue(next.requestFocus())
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
        assertTrue(first.requestFocus())
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(player.web)
    }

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

    /** As Android's, when the web view is missing or being updated. */
    @Implements(WebView::class)
    class NoWebView : org.robolectric.shadows.ShadowWebView() {
        @Implementation fun __constructor__(context: Context) {
            throw android.util.AndroidRuntimeException("MissingWebViewPackageException")
        }
    }
}
