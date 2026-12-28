package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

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
    return screen.put("qr", qrImage(url, context))
}

/** A QR of `url` as a PNG data URI, in the room's darkest and lightest tokens: a QR in the theme that still scans. */
internal fun qrImage(url: String, context: Context): String {
    val size = 512
    val dark = context.token(R.color.finder_canvas)
    val light = context.token(R.color.finder_fg)
    val matrix = QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, size, size)
    val pixels = IntArray(size * size) { if (matrix[it % size, it / size]) dark else light }
    val bitmap = Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
    val bytes = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
    return "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
}

/**
 * A Sessão's view (#2156) with its invite's QR, on the TV and the phone (#3039): only a Link da Sessão of this
 * Finder's own site, so a server answer can never make the device show a QR to somewhere else.
 */
internal fun sessionScreen(view: JSONObject, context: Context): JSONObject {
    val invite = view.optJSONObject("invite") ?: return view
    val url = invite.optString("url")
    if (!url.startsWith("$ORIGIN/participar?")) {
        view.remove("invite")
        return view
    }
    invite.put("qr", qrImage(url, context))
    return view
}

/** The code of "Conectar celular" with its QR (#3035); null unless it leads to this Finder's own site. */
internal fun controlInvite(frame: JSONObject, context: Context): JSONObject? {
    val code = frame.optString("code")
    val url = "$ORIGIN/controle?codigo=$code"
    if (!code.matches(Regex("[A-HJ-NP-Z]{8}")) || frame.optString("url") != url) return null
    return frame.put("qr", qrImage(url, context))
}

private val APPROVAL = Regex(
    "/casas/[a-z0-9-]+[?]aparelho=[0-9a-f]{16}&aprovar=(ADM-[0-9A-F]{10}|EU-[0-9A-F]{10}&perfil=[a-z0-9-]+)#tvs",
)

/**
 * The QR of an address the app made (`finder-qr.ts`, #3039): only the approval of an administration on this Finder's
 * own site, matched whole.
 */
internal fun finderQr(url: String, context: Context): JSONObject {
    require(url.startsWith("$ORIGIN/") && url.removePrefix(ORIGIN).matches(APPROVAL)) { "Unsupported QR" }
    return JSONObject().put("qr", qrImage(url, context))
}

/** The page of a connected service where she types the code on the TV (#4231), with it already there. */
private val SERVICE_CODE = Regex("https://simkl[.]com/pin[?]user_code=[A-Za-z0-9-]{4,16}")

/**
 * The code of a connected service on the TV (#4231) with its QR, for the service's own page only: the code and the
 * address typed by hand are enough without one.
 */
internal fun serviceCode(view: JSONObject, context: Context): JSONObject {
    val code = view.optJSONObject("code") ?: return view
    val link = code.optString("link")
    if (link.matches(SERVICE_CODE)) code.put("qr", qrImage(link, context))
    return view
}

internal fun membershipUrl(household: String, television: Boolean): String? =
    if (!television && household.matches(Regex("[a-z0-9-]+")))
        "$ORIGIN/casas/$household#membros"
    else null

/** Only the publisher's article addresses, never a signed-in link. */
private val HEADLINE = Regex("https://www[.]theguardian[.]com/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*/?")

/** A QR of one of the site's admin pages (#2173): the TV holds no person's sign-in, so the phone that reads it signs in
 * there with her own Google. Or of her Convite de amizade (#3201), which carries its code after the `#`. */
internal fun siteQr(path: String, context: Context): JSONObject {
    if (path.matches(HEADLINE))
        return JSONObject().put("url", path).put("qr", qrImage(path, context))
    require(path in SITE_PATHS || path.matches(Regex("/(u/[a-z0-9-]+/retrospectiva/[0-9]{4}[?]tipo=(tudo|filmes|series|anime)|u/[a-z0-9-]+#convite=[A-Za-z0-9_-]{43}[.][A-Za-z0-9_-]{43}|casas/[a-z0-9-]+/retrospectiva/[0-9]{4})")))
    val url = "$ORIGIN$path"
    return JSONObject().put("url", url).put("qr", qrImage(url, context))
}
