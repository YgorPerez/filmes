package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.AlertDialog
import android.content.DialogInterface
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UpdateTest {
    @Test fun testChannelIsOptInAndSurvivesRestart() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        assertEquals("estavel", updateChannel(activity))
        var selected = ""
        chooseChannel(activity) { selected = it }
        val dialog = ShadowAlertDialog.getLatestAlertDialog()
        val list = dialog.listView
        list.performItemClick(null, 1, 1)
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals("teste", selected)
        assertEquals("teste", updateChannel(Robolectric.buildActivity(Activity::class.java).setup().get()))
    }
    @Test fun installationNeedsAConfirmedNewerVersion() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        var requested = 0
        fun offer(code: Int) = offerUpdate(activity, "estavel",
            """[{"code":$code,"name":"1.3.0","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},{"code":1085,"name":"1.1"}]"""
        ) { requested = it.code }
        offer(BuildConfig.VERSION_CODE)
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        val next = BuildConfig.VERSION_CODE + 1
        offer(next)
        assertEquals(0, requested)
        val dialog = ShadowAlertDialog.getLatestAlertDialog() as AlertDialog
        dialog.getButton(DialogInterface.BUTTON_NEGATIVE).performClick()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals(0, requested)
        offer(next)
        ShadowAlertDialog.getLatestAlertDialog().getButton(DialogInterface.BUTTON_POSITIVE).performClick()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals(next, requested)
    }
}
