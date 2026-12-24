package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.view.WindowManager.LayoutParams.FLAG_SECURE
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The Casa's password and link in Android's pictures of the app (#3206). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SecretScreenTest {
    class Screen : Activity() {
        var inRecents = true
        override fun setRecentsScreenshotEnabled(enabled: Boolean) { inRecents = enabled }
        val secure get() = window.attributes.flags and FLAG_SECURE != 0
    }

    private fun opened() = Robolectric.buildActivity(Screen::class.java).get().also {
        SecretScreen.onCreate(it, null)
        SecretScreen.onResume(it)
    }

    @After fun nothingShown() = opened().let { SecretScreen.show(it, password = false, link = false) }

    @Test fun thePasswordIsInNoPictureAndTheLinkOnlyOutOfRecents() {
        val screen = opened()
        SecretScreen.show(screen, password = true, link = false)
        assertEquals(true, screen.secure)
        SecretScreen.show(screen, password = false, link = true)
        // A Dono may still take a screenshot of the QR.
        assertEquals(false to false, screen.secure to screen.inRecents)
        SecretScreen.show(screen, password = false, link = false)
        assertEquals(false to true, screen.secure to screen.inRecents)
    }

    @Test fun whatIsHiddenAsTheAppLeavesTheScreenStaysOutOfThePictureUntilItComesBack() {
        val screen = opened()
        SecretScreen.show(screen, password = true, link = true)
        SecretScreen.onPause(screen)
        SecretScreen.show(screen, password = false, link = false)
        assertEquals(true to false, screen.secure to screen.inRecents)
        SecretScreen.onResume(screen)
        assertEquals(false to true, screen.secure to screen.inRecents)
    }

    @Test fun aNewWindowOfTheSameScreenIsCoveredToo() {
        SecretScreen.show(opened(), password = true, link = true)
        val turned = Robolectric.buildActivity(Screen::class.java).get()
        SecretScreen.onCreate(turned, null)
        assertEquals(true to false, turned.secure to turned.inRecents)
    }
}
