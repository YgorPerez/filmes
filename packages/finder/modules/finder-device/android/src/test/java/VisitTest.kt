package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import com.facebook.react.ReactActivity
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

class Pages : ReactActivity()

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class VisitTest {
    private var closed = 0
    private val onScreen = OnScreen(closed = { closed++ }) {}

    @Test fun anActivityAndroidDestroyedForItsMemoryIsStillHers() {
        onScreen.onActivityDestroyed(Robolectric.buildActivity(Pages::class.java).get())
        assertEquals(0, closed)
    }

    @Test fun anAppSheClosedStartsOver() {
        val activity = Robolectric.buildActivity(Pages::class.java).get()
        activity.finish()
        onScreen.onActivityDestroyed(activity)
        assertEquals(1, closed)
    }

    @Test fun leavingThePlayerDoesNotCloseTheApp() {
        val player = Robolectric.buildActivity(Activity::class.java).get()
        player.finish()
        onScreen.onActivityDestroyed(player)
        assertEquals(0, closed)
    }
}
