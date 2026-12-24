package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.graphics.Rect
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.View.MeasureSpec
import android.widget.Button
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.allViews
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowAlertDialog

/** Conectar celular over the player, laid out at a TV's size with the fonts measured for real. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w960dp-h540dp-land-television-night-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ConnectPhoneLayoutTest {
    @Test fun theLinkStartsFocusedAndShowsTheWholeCode() = theCodeIsSeen(1f)

    @Test fun theLinkStartsFocusedAndShowsTheWholeCodeWithLargeText() = theCodeIsSeen(2f)

    private fun theCodeIsSeen(fontScale: Float) {
        RuntimeEnvironment.setFontScale(fontScale)
        // A TV has no touch mode: the dialog gives its first focus.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        val controller = Robolectric.buildActivity(Activity::class.java).setup()
        val activity = controller.get()
        val connect = ConnectPhone(activity) {}
        shadowOf(Looper.getMainLooper()).idle()
        // Wide letters.
        val code = "MWQGMWQD"
        val invite = JSONObject("""{"code":"$code","url":"$ORIGIN/controle?codigo=$code","expiresIn":300}""")
        connect.show(requireNotNull(controlInvite(invite, activity)))
        val decor = ShadowAlertDialog.getLatestAlertDialog().window!!.decorView
        fun texts() = decor.allViews.filterIsInstance<TextView>()
        val link = texts().filterIsInstance<Button>().single { it.text == "Não consigo ler o QR" }
        fun linkWaits(moment: String) {
            shadowOf(Looper.getMainLooper()).idle()
            layOut(decor)
            assertTrue("The link has no focus $moment", link.isFocused)
            assertTrue("The link is out of view $moment", link.shows(0) && link.shows(link.text.length - 1))
        }
        linkWaits("at first")
        val help = texts().single { "Leia o QR" in it.text }
        assertEquals("The text is not as wide as on a TV", decor.dp(176), help.width)
        link.performClick()
        linkWaits("with the code open")

        val shown = texts().single { it.visibility == View.VISIBLE && code in it.text }
        val start = shown.text.indexOf(code)
        assertTrue("The code is out of view, under ${help.lineCount} lines of help", shown.shows(start) && shown.shows(start + code.length - 1))
        assertEquals("The code wraps", 1, shown.layout.lineCount)
        assertTrue("The code is cut", shown.layout.getLineWidth(0) <= shown.width)

        decor.allViews.filterIsInstance<ScrollView>().forEach { it.isSmoothScrollingEnabled = false }
        val down = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)
        val rest = texts().filter { it.visibility == View.VISIBLE && ("Controlar TV" in it.text || "Leia o QR" in it.text) }.toMutableSet()
        repeat(20) {
            rest.removeAll { it.shows(it.text.length - 1) }
            decor.dispatchKeyEvent(down)
        }
        assertTrue("Out of the D-pad's reach: ${rest.map { it.text }}", rest.isEmpty())
        link.requestFocus()
        link.performClick()
        linkWaits("with the code hidden again")
        connect.close()
        controller.pause().stop().destroy()
    }

    /** As Android sizes a dialog on a TV: 55% of the width, and no taller than the screen. */
    private fun layOut(decor: View) {
        val width = decor.dp(960) * 55 / 100
        decor.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(decor.dp(540), MeasureSpec.AT_MOST))
        decor.layout(0, 0, width, decor.measuredHeight)
    }

    /** Whether the line with the character at [offset] is whole inside every parent. */
    private fun TextView.shows(offset: Int): Boolean {
        val seen = Rect()
        if (!getLocalVisibleRect(seen)) return false
        val line = layout.getLineForOffset(offset)
        return seen.top <= totalPaddingTop + layout.getLineTop(line) && seen.bottom >= totalPaddingTop + layout.getLineBottom(line)
    }
}
