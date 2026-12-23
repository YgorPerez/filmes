package cloud.temestudo.finder

import android.app.Application
import android.graphics.BitmapFactory
import android.util.Base64
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PairingTest {
    @Test fun membershipOpensOnlyInThePhoneBrowserWithoutTheDeviceGrant() {
        assertEquals("$ORIGIN/casas/casa-do-bruno#membros", membershipUrl("casa-do-bruno", false))
        assertNull(membershipUrl("casa-do-bruno", true))
        assertNull(membershipUrl("../tv?codigo=ABCDEFGH", false))
    }

    @Test fun annualReviewQrOnlyOpensTheRecipientsOwnView() {
        val context = RuntimeEnvironment.getApplication()
        for (path in listOf("/u/bruno/retrospectiva/2025?tipo=tudo", "/casas/casa-do-bruno/retrospectiva/1901")) {
            val screen = siteQr(path, context)
            assertEquals("$ORIGIN$path", screen.getString("url"))
            assertTrue(screen.getString("qr").startsWith("data:image/png;base64,"))
        }
        for (path in listOf("/pessoas/bruno/retrospectiva/2025", "/casas/sala/retrospectiva/2025?token=private")) {
            assertThrows(IllegalArgumentException::class.java) { siteQr(path, context) }
        }
    }

    @Test fun theTvCodeScansToThePublicApprovalPageWithoutThePollToken() {
        val url = "$ORIGIN/tv?codigo=ABCDEFGH"
        val response = JSONObject().put("url", url).put("code", "ABCDEFGH").put("pollToken", "secret")
        val screen = pairingScreen(response, television = true, RuntimeEnvironment.getApplication())
        assertFalse(screen.toString().contains("secret"))
        val bytes = Base64.decode(screen.getString("qr").substringAfter(','), Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        val source = RGBLuminanceSource(image.width, image.height, pixels)
        assertEquals(url, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
    }

    @Test fun conectarCelularScansToThisSiteAndNeverToAnother() {
        val app = RuntimeEnvironment.getApplication()
        val invite = { url: String -> JSONObject().put("code", "ABCDEFGH").put("url", url) }
        val url = "$ORIGIN/controle?codigo=ABCDEFGH"
        val bytes = Base64.decode(controlInvite(invite(url), app)!!.getString("qr").substringAfter(','), Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        val source = RGBLuminanceSource(image.width, image.height, pixels)
        assertEquals(url, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
        for (other in listOf("https://elsewhere.example/controle?codigo=ABCDEFGH", "$ORIGIN/controle?codigo=HGFEDCBA", "$ORIGIN/tv?codigo=ABCDEFGH"))
            assertNull(controlInvite(invite(other), app))
    }

    @Test fun aSessionInviteScansToItsLinkOnTheTvAndNeverToAnotherSite() {
        val url = "$ORIGIN/participar?sessao=2026-11-20-iara-teo&chave=abc"
        val view = { link: String -> JSONObject().put("invite", JSONObject().put("url", link).put("code", "QH63Z6")) }
        val app = RuntimeEnvironment.getApplication()
        val tv = sessionScreen(view(url), television = true, app).getJSONObject("invite")
        val bytes = Base64.decode(tv.getString("qr").substringAfter(','), Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        val source = RGBLuminanceSource(image.width, image.height, pixels)
        assertEquals(url, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
        assertFalse(sessionScreen(view(url), television = false, app).getJSONObject("invite").has("qr"))
        assertFalse(sessionScreen(view("https://elsewhere.example/participar?x"), true, app).has("invite"))
    }
}
