package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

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
    @Test fun launchDeletesTheOldUpdatersBundlesAndNothingElse() {
        val application = org.robolectric.RuntimeEnvironment.getApplication()
        val bundles = java.io.File(application.noBackupFilesDir, "bundles").apply { mkdirs() }
        java.io.File(bundles, "1086.bundle").writeText("old")
        val page = java.io.File(application.noBackupFilesDir, "pages/home").apply { parentFile!!.mkdirs(); writeText("page") }
        repeat(2) { FinderPackage().createApplicationLifecycleListeners(application).forEach { it.onCreate(application) } }
        assertFalse(bundles.exists())
        assertTrue(page.exists())
    }

    @Test fun updateNowChecksSafetyAgainAtConfirmation() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        var safe = true
        var applied = false
        val history = """[{"code":${BuildConfig.VERSION_CODE + 1},"name":"next","sha256":"fixture"}]"""
        fun offer() = offerUpdate(activity, "estavel", history, true, true, { safe }) { applied = true }
        fun confirm() {
            ShadowAlertDialog.getLatestAlertDialog().getButton(DialogInterface.BUTTON_POSITIVE).performClick()
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        }
        offer()
        safe = false
        confirm()
        assertFalse(applied)
        safe = true
        offer()
        confirm()
        assertTrue(applied)
    }

    @Test fun skippedReleasesShareOneDismissibleSummary() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val current = BuildConfig.VERSION_CODE
        val history = """[{"code":${current + 1},"name":"future"},{"code":$current,"name":"B","notes":"Busca mais rápida"},{"code":${current - 1},"name":"A","notes":"Melhorias no player"},{"code":${current - 2},"name":"old"}]"""
        activity.getSharedPreferences("finder_updates", 0).edit().putInt("seen", current - 2)
            .putString("history", history).commit()
        showNews(activity)
        val dialog = ShadowAlertDialog.getLatestAlertDialog()
        val message = dialog.findViewById<android.widget.TextView>(android.R.id.message).text.toString()
        assertTrue(message.contains("Busca mais rápida"))
        assertTrue(message.contains("Melhorias no player"))
        assertFalse(message.contains("future"))
        assertFalse(message.contains("old"))
        dialog.dismiss()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        showNews(activity)
        assertSame(dialog, ShadowAlertDialog.getLatestAlertDialog())
    }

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
