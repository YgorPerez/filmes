package cloud.temestudo.finder

import android.app.Application
import android.util.DisplayMetrics
import com.facebook.react.uimanager.DisplayMetricsHolder
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WindowMetricsTest {
    @Test fun theWindowGoesBackToPortraitWhenTheLandscapePlayerCloses() {
        RuntimeEnvironment.setQualifiers("w891dp-h411dp-land")
        val context = RuntimeEnvironment.getApplication()
        DisplayMetricsHolder.setWindowDisplayMetrics(DisplayMetrics().apply { setTo(context.resources.displayMetrics) })
        RuntimeEnvironment.setQualifiers("w411dp-h891dp-port")
        assertTrue(refreshWindowMetrics(context))
        val held = DisplayMetricsHolder.getWindowDisplayMetrics()
        assertEquals(context.resources.displayMetrics.widthPixels, held.widthPixels)
        assertTrue(held.heightPixels > held.widthPixels)
        assertFalse(refreshWindowMetrics(context))
    }

    @Test fun nothingIsReadBeforeReactNativeStarts() {
        DisplayMetricsHolder.setWindowDisplayMetrics(null)
        assertFalse(refreshWindowMetrics(RuntimeEnvironment.getApplication()))
    }
}
