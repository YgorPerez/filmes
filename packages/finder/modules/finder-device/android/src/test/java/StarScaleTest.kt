package cloud.temestudo.finder

import android.app.Activity
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.view.allViews
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The scale of a Nota in stars of the native player (#2967). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class StarScaleTest {
    private val given = mutableListOf<Int>()
    init {
        // A remote, not a finger: Android gives a view no focus in touch mode.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
    }
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val scale = StarScale(activity) { given.add(it) }.also {
        activity.setContentView(it, FrameLayout.LayoutParams(-2, -2))
        it.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED)
        it.layout(0, 0, it.measuredWidth, it.measuredHeight)
    }

    private fun half(rating: Int) = scale.allViews.single { it.contentDescription == starsLabel(rating) }
    private fun shows(text: String) = scale.allViews.filterIsInstance<TextView>().any { it.text.toString() == text }

    @Test fun theRemoteWalksTheHalvesAndOnlyOkGivesTheNota() {
        scale.land()
        assertTrue(half(6).hasFocus())
        assertTrue(shows("3"))
        assertTrue(half(6).focusSearch(View.FOCUS_RIGHT).requestFocus())
        assertTrue(half(7).hasFocus())
        assertTrue(shows("3,5"))
        assertEquals(emptyList<Int>(), given)
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
            half(7).dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        assertEquals(listOf(7), given)
    }

    // Android 7 lacks what the stars asked of their focus: the dialog closed the app there.
    @Test @Config(sdk = [25, 35])
    fun theDialogOpensWithTheRemoteOnThreeStars() {
        shadowOf(activity.getSystemService(android.app.UiModeManager::class.java)).currentModeType =
            android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        val dialog = activity.askNota("Cais 2") { given.add(it) }
        shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals("3 de 5 estrelas", dialog.currentFocus?.contentDescription)
        dialog.currentFocus!!.performClick()
        assertEquals(listOf(6), given)
        assertFalse(dialog.isShowing)
    }

    @Test fun aDragGivesTheHalfTheFingerLeavesOn() {
        val row = half(1).parent as View
        val at = SystemClock.uptimeMillis()
        fun touch(action: Int, stars: Float) = row.dispatchTouchEvent(
            MotionEvent.obtain(at, at, action, row.width * stars / 5, row.height / 2f, 0))
        touch(MotionEvent.ACTION_DOWN, .3f)
        touch(MotionEvent.ACTION_MOVE, 2f)
        touch(MotionEvent.ACTION_MOVE, 4.3f)
        assertTrue(shows("4,5"))
        assertEquals(emptyList<Int>(), given)
        touch(MotionEvent.ACTION_UP, 4.3f)
        assertEquals(listOf(9), given)
    }
}
