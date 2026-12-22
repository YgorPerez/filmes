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

    @Test fun onlySignedCompatibleBytesBootAndAnUnconfirmedStartRollsBack() {
        val context = org.robolectric.RuntimeEnvironment.getApplication()
        val keys = java.security.KeyPairGenerator.getInstance("RSA").generateKeyPair()
        val code = BuildConfig.VERSION_CODE + 1
        val bytes = "hello".toByteArray()
        val digest = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        fun release(version: Int): org.json.JSONObject {
            val signed = java.security.Signature.getInstance("SHA256withRSA").run {
                initSign(keys.private)
                update("finder-v1:estavel:$version:runtime:$digest".toByteArray())
                android.util.Base64.encodeToString(sign(), android.util.Base64.NO_WRAP)
            }
            return org.json.JSONObject("""{"code":$version,"estavel":{"runtime":"runtime","sha256":"$digest","signature":"$signed"}}""")
        }
        fun startup(runtime: String = "runtime") = BundleUpdates(context, runtime, keys.public)
        val app = startup()
        assertFalse(startup("changed").accepts(release(code), "estavel"))
        assertFalse(app.accepts(release(code), "teste"))
        assertFalse(app.accepts(release(code).put("code", code + 1), "estavel"))
        assertFalse(app.stage(release(code), "estavel", "changed".byteInputStream()))
        assertNull(startup().launch(true))
        assertTrue(app.stage(release(code), "estavel", bytes.inputStream()))
        assertTrue(app.prepared(release(code), "estavel"))
        assertFalse(app.prepared(release(code), "teste"))
        assertNull(startup().launch(false))
        val trial = startup()
        assertEquals("hello", trial.launch(true)?.readText())
        trial.ready()
        assertTrue(trial.stage(release(code + 1), "estavel", bytes.inputStream()))
        val broken = startup()
        assertNotNull(broken.launch(true))
        assertEquals(code + 1, broken.version)
        val restored = startup()
        val fallback = requireNotNull(restored.launch(true))
        assertEquals(code, restored.version)
        assertFalse(restored.accepts(release(code + 1), "estavel"))
        assertNull(startup("changed").launch(true))
        fallback.writeText("tampered")
        assertNull(startup().launch(true))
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
