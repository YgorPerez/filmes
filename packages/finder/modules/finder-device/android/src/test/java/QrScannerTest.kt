package cloud.temestudo.finder

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Looper
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class QrScannerTest {
    private val app = RuntimeEnvironment.getApplication()

    /** The screen without the camera behind it, which Robolectric does not have. */
    class Scanner : QrActivity() {
        var watching = false
        override fun watch() {
            watching = true
        }
    }

    class Host : Activity() {
        val started = mutableListOf<Pair<Intent, Int>>()
        override fun startActivityForResult(intent: Intent, requestCode: Int) {
            started += intent to requestCode
        }
    }

    private fun camera(there: Boolean) =
        shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_CAMERA_ANY, there)

    private fun scanner() = Robolectric.buildActivity(Scanner::class.java).setup().get()

    private fun Scanner.answers(vararg results: Int) =
        onRequestPermissionsResult(shadowOf(this).lastRequestedPermission.requestCode, arrayOf(Manifest.permission.CAMERA), results)

    private fun ended(screen: Activity): JSONObject {
        assertTrue(screen.isFinishing)
        return JSONObject(shadowOf(screen).resultIntent.getStringExtra(QrActivity.ENDING)!!)
    }

    /** A camera frame with the QR of [text], each row [padding] bytes longer than the picture. */
    private fun frame(text: String, padding: Int): ByteArray {
        val qr = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 640, 480)
        val stride = qr.width + padding
        return ByteArray(stride * qr.height) { at ->
            if (at % stride < qr.width && qr.get(at % stride, at / stride)) 0 else -1
        }
    }

    @Test fun aFrameWithAQrGivesItsText() {
        val link = "https://finder.temestudo.cloud/tv?codigo=ABCDEFGH"
        assertEquals(link, readQrFrame(frame(link, 0), 640, 640, 480))
        assertEquals(link, readQrFrame(frame(link, 32), 672, 640, 480))
        assertNull(readQrFrame(ByteArray(640 * 480) { -1 }, 640, 640, 480))
    }

    @Test fun aPhoneWithNoCameraIsNotAskedForIt() {
        camera(false)
        val screen = scanner()
        assertEquals("unavailable", ended(screen).getString("status"))
        assertNull(shadowOf(screen).lastRequestedPermission)
    }

    @Test fun theCameraStartsOnlyOnceSheAllowsIt() {
        camera(true)
        val screen = scanner()
        assertEquals(listOf(Manifest.permission.CAMERA), shadowOf(screen).lastRequestedPermission.requestedPermissions.toList())
        assertFalse(screen.watching)
        screen.answers(PackageManager.PERMISSION_GRANTED)
        assertTrue(screen.watching)
        assertFalse(screen.isFinishing)
        shadowOf(app).grantPermissions(Manifest.permission.CAMERA)
        val again = scanner()
        assertTrue(again.watching)
        assertNull(shadowOf(again).lastRequestedPermission)
    }

    @Test fun aRefusalSaysWhetherAndroidAsksAgain() {
        camera(true)
        fun refused(again: Boolean): String {
            shadowOf(app.packageManager).setShouldShowRequestPermissionRationale(Manifest.permission.CAMERA, again)
            return ended(scanner().apply { answers(PackageManager.PERMISSION_DENIED) }).getString("status")
        }
        assertEquals("denied", refused(again = true))
        assertEquals("blocked", refused(again = false))
        assertEquals("canceled", ended(scanner().apply { answers() }).getString("status"))
    }

    @Test fun theFirstEndingCounts() {
        camera(true)
        val screen = scanner()
        screen.end("read", "one")
        screen.end("read", "two")
        assertEquals("one", ended(screen).getString("text"))
    }

    private fun host() = Robolectric.buildActivity(Host::class.java).setup().get()

    @Test fun oneScannerOpensAtATimeAndAnswersOnce() {
        val host = host()
        val launcher = QrLauncher()
        val answers = mutableListOf<String>()
        fun open() {
            launcher.open(host) { answers += JSONObject(it).getString("status") }
            shadowOf(Looper.getMainLooper()).idle()
        }
        open()
        open()
        val (scan, code) = host.started.single()
        assertEquals(QrActivity::class.java.name, scan.component?.className)
        assertEquals(listOf("canceled"), answers)
        val read = Intent().putExtra(QrActivity.ENDING, "{\"status\":\"read\",\"text\":\"\"}")
        launcher.onActivityResult(host, code, Activity.RESULT_OK, read)
        launcher.onActivityResult(host, code, Activity.RESULT_OK, read)
        assertEquals(listOf("canceled", "read"), answers)
        // Leaving with Voltar brings no data.
        open()
        launcher.onActivityResult(host, code, Activity.RESULT_CANCELED, null)
        assertEquals(listOf("canceled", "read", "canceled"), answers)
    }

    @Test fun theTvOpensNoScanner() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val host = host()
        val answers = mutableListOf<String>()
        QrLauncher().open(host) { answers += it }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(host.started.isEmpty())
        assertEquals("canceled", JSONObject(answers.single()).getString("status"))
    }

    /** The APK is GPL-3.0: neither Play services nor ML Kit may come in with a dependency. */
    @Test fun noGooglePlayServicesComeWithTheModule() {
        for (name in listOf(
            "com.google.android.gms.common.GoogleApiAvailability",
            "com.google.android.gms.tasks.Task",
            "com.google.mlkit.common.MlKitException",
        )) assertThrows(name, ClassNotFoundException::class.java) { Class.forName(name) }
    }
}
