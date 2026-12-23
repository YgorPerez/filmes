package cloud.temestudo.finder

import android.app.Activity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject

/**
 * Ler QR (#3038): Google's code scanner, which Play services draw and run, so the app asks for no camera permission.
 * It answers what `scan-qr.ts` reads: `read` with the text, `canceled`, `loading` while Play services still fetch the
 * scanner, or `unavailable`. The text may hold a code: it goes to no log and no error.
 */
internal class QrScanner(
    private val available: (Activity) -> Boolean = { activity ->
        GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) == ConnectionResult.SUCCESS
    },
    private val scan: (Activity) -> Task<String> = ::googleScan,
) {
    fun read(activity: Activity, answer: (String) -> Unit) {
        fun end(status: String, text: String? = null) =
            answer(JSONObject().put("status", status).put("text", text).toString())
        if (!available(activity)) return end("unavailable")
        scan(activity)
            .addOnSuccessListener { end("read", it) }
            .addOnCanceledListener { end("canceled") }
            .addOnFailureListener { error ->
                end(
                    when ((error as? MlKitException)?.errorCode) {
                        MlKitException.CODE_SCANNER_CANCELLED, MlKitException.CODE_SCANNER_TASK_IN_PROGRESS -> "canceled"
                        MlKitException.CODE_SCANNER_UNAVAILABLE, MlKitException.UNAVAILABLE -> "loading"
                        else -> "unavailable"
                    },
                )
            }
    }
}

private fun googleScan(activity: Activity): Task<String> {
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
    val scanner = GmsBarcodeScanning.getClient(activity, options)
    // The APK does not come from the Play Store, which would fetch the scanner at install. An answer about the
    // download is not waited for: the scan itself says when the scanner is not here yet.
    ModuleInstall.getClient(activity).installModules(ModuleInstallRequest.newBuilder().addApi(scanner).build())
    return scanner.startScan().onSuccessTask { Tasks.forResult(it.rawValue.orEmpty()) }
}
