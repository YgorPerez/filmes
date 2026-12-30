package cloud.temestudo.finder

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.provider.Settings
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [25, 35], application = Application::class)
class ChangingMarkTest {
    /** How many turns the mark asks for as it is drawn once. */
    private fun turns(): Int {
        var asked = 0
        val mark = ChangingMark(RuntimeEnvironment.getApplication())
        mark.setBounds(0, 0, 48, 48)
        mark.callback = object : Drawable.Callback {
            override fun invalidateDrawable(who: Drawable) = Unit
            override fun scheduleDrawable(who: Drawable, what: Runnable, at: Long) { asked++ }
            override fun unscheduleDrawable(who: Drawable, what: Runnable) = Unit
        }
        mark.draw(Canvas(Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888)))
        return asked
    }

    /** A pick over the film closed the app on Android 7 (Falha 137). */
    @Test fun theMarkTurnsOnEveryAndroidTheAppRunsOn() = assertEquals(1, turns())

    @Test @Config(sdk = [25])
    fun onAndroid7TheMarkIsStillWhenTheDeviceWantsNoAnimation() {
        Settings.Global.putFloat(RuntimeEnvironment.getApplication().contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        assertEquals(0, turns())
    }
}
