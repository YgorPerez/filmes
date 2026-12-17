package cloud.temestudo.finder

import android.content.Context
import android.graphics.Bitmap
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.io.ByteArrayOutputStream
import org.json.JSONObject

/** Only the public challenge crosses the bridge. React Native Image needs a bitmap. */
fun pairingScreen(response: JSONObject, television: Boolean, context: Context): JSONObject {
    val code = response.getString("code")
    require(code.matches(Regex("[A-HJ-NP-Z]{8}")))
    val url = "$ORIGIN/tv?codigo=$code" + if (television) "" else "&celular=sim"
    require(response.getString("url") == url)
    val screen = JSONObject().put("code", code).put("url", url)
    if (!television) return screen
    val size = 512
    // The room's darkest and lightest tokens: a QR in the theme that still scans.
    val dark = context.token(R.color.finder_canvas)
    val light = context.token(R.color.finder_fg)
    val matrix = QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, size, size)
    val pixels = IntArray(size * size) { if (matrix[it % size, it / size]) dark else light }
    val bitmap = Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
    val bytes = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
    return screen.put("qr", "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
}

internal fun membershipUrl(household: String, television: Boolean): String? =
    if (!television && household.matches(Regex("[a-z0-9-]+")))
        "$ORIGIN/casas/$household#membros"
    else null
