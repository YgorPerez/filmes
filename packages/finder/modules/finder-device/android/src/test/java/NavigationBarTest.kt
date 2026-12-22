package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.view.View
import androidx.core.view.WindowCompat
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NavigationBarTest {
    @Test fun itsButtonsAreDarkOnALightPageAndLightOnADarkOne() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val root = activity.findViewById<View>(android.R.id.content)
        val bars = WindowCompat.getInsetsController(activity.window, root)
        activity.navigationBarFollowsPage(root)
        for (light in listOf(true, false)) {
            bars.isAppearanceLightStatusBars = light
            root.viewTreeObserver.dispatchOnPreDraw()
            assertEquals(light, bars.isAppearanceLightNavigationBars)
        }
        assertFalse(activity.window.isNavigationBarContrastEnforced)
    }
}
