package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.view.View
import android.view.WindowManager
import java.io.File
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.util.ReflectionHelpers

/**
 * A film opened again plays at once, so its view asks for the screen when the window is there and nothing of it was laid
 * out yet (#5842). Android notes that request, and does not give it to the window.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ScreenStaysOnTest {
    private fun drawn() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(200))

    /** What the window tells the system, which its views only ask for. */
    private fun Activity.keptOn(): Boolean {
        val root = View::class.java.getMethod("getViewRootImpl").invoke(window.decorView)!!
        val told = ReflectionHelpers.getField<WindowManager.LayoutParams>(root, "mWindowAttributes")
        return told.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0
    }

    private fun <T : Activity> keepsOn(screen: Class<T>, intent: Intent) {
        val controller = Robolectric.buildActivity(screen, intent).create().start().postCreate(null).resume()
        val activity = controller.get()
        try {
            // As the system does it, without letting the first frame come.
            activity.window.attributes.type = WindowManager.LayoutParams.TYPE_BASE_APPLICATION
            ReflectionHelpers.setField(Activity::class.java, activity, "mDecor", activity.window.decorView)
            ReflectionHelpers.callInstanceMethod<Unit>(Activity::class.java, activity, "makeVisible")
            val view = View(activity)
            activity.findViewById<android.view.ViewGroup>(android.R.id.content).addView(view)
            view.keepScreenOn = true
            assertEquals(false, view.isAttachedToWindow)
            drawn()
            assertEquals(true, activity.keptOn())
            view.keepScreenOn = false
            drawn()
            assertEquals(false, activity.keptOn())
            view.keepScreenOn = true
            drawn()
            assertEquals(true, activity.keptOn())
        } finally {
            controller.pause().stop().destroy()
        }
    }

    @Config(shadows = [SilentTitle::class, PlayerEvents::class])
    @Test fun ofATitle() = keepsOn(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing",
        """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}"""))

    @Test fun ofAFileOfHers() = keepsOn(SuppliedActivity::class.java,
        Intent().setData(Uri.fromFile(File(RuntimeEnvironment.getApplication().cacheDir, "none.mp4"))))
}
