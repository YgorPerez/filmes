package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Looper
import android.view.WindowManager
import com.facebook.react.bridge.BridgeReactContext
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The pairing screen keeps the window on (#4635), whichever window the app has when it asks or later. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PairingKeepAwakeTest {
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private val screens = Screens(RuntimeEnvironment.getApplication())
    private val tv = DeviceModule(screens, { key }, OkHttpClient())

    /** React Native's context with none of its threads. */
    @Suppress("DEPRECATION")
    private class Screens(context: Context) : BridgeReactContext(context) {
        override fun runOnUiQueueThread(runnable: Runnable) = runnable.run()
    }

    @After fun close() = tv.invalidate()

    private fun window() = Robolectric.buildActivity(Activity::class.java).setup().get()

    private fun Activity.keptOn(): Boolean {
        shadowOf(Looper.getMainLooper()).idle()
        return window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0
    }

    @Test fun aCodeAskedBeforeTheWindowIsThereKeepsItOnOnceItIs() {
        tv.keepAwake(true)
        val first = window()
        screens.onHostResume(first)
        assertEquals(true, first.keptOn())
    }

    @Test fun aWindowMadeAgainWhileTheCodeShowsStaysOnUntilTheCodeGoes() {
        val first = window()
        screens.onHostResume(first)
        tv.keepAwake(true)
        assertEquals(true, first.keptOn())
        screens.onHostPause()
        val again = window()
        screens.onHostResume(again)
        assertEquals(true, again.keptOn())
        tv.keepAwake(false)
        assertEquals(false, again.keptOn())
        screens.onHostPause()
        val later = window()
        screens.onHostResume(later)
        assertEquals(false, later.keptOn())
    }
}
