package cloud.temestudo.finder

import android.app.Activity
import android.os.Looper
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class QrScannerTest {
    private val host = Robolectric.buildActivity(Activity::class.java).setup().get()

    private fun answer(scanner: QrScanner): JSONObject {
        val answers = mutableListOf<String>()
        scanner.read(host, answers::add)
        shadowOf(Looper.getMainLooper()).idle()
        return JSONObject(answers.single())
    }

    private fun after(task: Task<String>) = answer(QrScanner({ true }) { task })

    @Test fun aPhoneWithoutPlayServicesNeverStartsTheScanner() {
        var started = false
        // The real check: Robolectric's device has no Play services.
        val said = answer(QrScanner(scan = { started = true; Tasks.forResult("") }))
        assertEquals("unavailable", said.getString("status"))
        assertFalse(started)
    }

    @Test fun theTextReadComesBackAsItIs() {
        val said = after(Tasks.forResult("https://finder.temestudo.cloud/tv?codigo=ABCDEFGH"))
        assertEquals("read", said.getString("status"))
        assertEquals("https://finder.temestudo.cloud/tv?codigo=ABCDEFGH", said.getString("text"))
    }

    @Test fun leavingTheScannerSaysNothingAndAFailureSaysWhy() {
        fun failed(code: Int) = after(Tasks.forException(MlKitException("Scan failed", code))).getString("status")
        assertEquals("canceled", after(Tasks.forCanceled()).getString("status"))
        assertEquals("canceled", failed(MlKitException.CODE_SCANNER_CANCELLED))
        assertEquals("canceled", failed(MlKitException.CODE_SCANNER_TASK_IN_PROGRESS))
        assertEquals("loading", failed(MlKitException.CODE_SCANNER_UNAVAILABLE))
        assertEquals("unavailable", failed(MlKitException.CODE_SCANNER_GOOGLE_PLAY_SERVICES_VERSION_TOO_OLD))
        assertEquals("unavailable", after(Tasks.forException(IllegalStateException())).getString("status"))
    }
}
