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

    @Test fun newsQrOpensOnlyThePublisher() {
        val app = RuntimeEnvironment.getApplication()
        val article = "https://www.theguardian.com/film/2026/dec/27/a-review"
        assertEquals(article, scanned(siteQr(article, app)))
        for (bad in listOf("https://www.theguardian.com.example.org/article", "https://www.theguardian.com@elsewhere.org/", "http://www.theguardian.com/film", "https://www.theguardian.com/../conta", "https://www.theguardian.com/film?token=x"))
            assertThrows(IllegalArgumentException::class.java) { siteQr(bad, app) }
    }

    @Test fun annualReviewQrOnlyOpensTheRecipientsOwnView() {
        val context = RuntimeEnvironment.getApplication()
        val kinds = listOf("tudo", "filmes", "series", "anime").map { "/u/bruno/retrospectiva/2025?tipo=$it" }
        for (path in kinds + "/casas/casa-do-bruno/retrospectiva/1901") {
            val screen = siteQr(path, context)
            assertEquals("$ORIGIN$path", screen.getString("url"))
            assertTrue(screen.getString("qr").startsWith("data:image/png;base64,"))
        }
        for (path in listOf("/pessoas/bruno/retrospectiva/2025", "/u/bruno/retrospectiva/2025?tipo=outro", "/u/bruno/retrospectiva/2025?tipo=filmes&token=private", "/casas/sala/retrospectiva/2025?token=private")) {
            assertThrows(IllegalArgumentException::class.java) { siteQr(path, context) }
        }
    }

    @Test fun theInviteQrScansToHerPerfilWithTheCodeAfterTheHash() {
        val context = RuntimeEnvironment.getApplication()
        val code = "a".repeat(43) + "." + "B-_4".repeat(10) + "xyz"
        val screen = siteQr("/u/ana#convite=$code", context)
        val bytes = Base64.decode(screen.getString("qr").substringAfter(','), Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        val source = RGBLuminanceSource(image.width, image.height, pixels)
        assertEquals("$ORIGIN/u/ana#convite=$code", QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
        for (path in listOf("/u/ana?convite=$code", "/u/ana#convite=short", "/u/ana/..#convite=$code"))
            assertThrows(IllegalArgumentException::class.java) { siteQr(path, context) }
    }

    @Test fun theCasasLinkScansToItsPageOnThisSiteOnly() {
        val context = RuntimeEnvironment.getApplication()
        val path = "/entrar-na-casa#" + "aB-_".repeat(10) + "xyz"
        val screen = householdLinkScreen(JSONObject().put("path", path).put("until", "27 nov 2026").put("proof", "secret"), context)
        assertEquals("$ORIGIN$path", screen.getString("url"))
        assertEquals("27 nov 2026", screen.getString("until"))
        assertEquals("$ORIGIN$path", scanned(screen))
        assertFalse(screen.has("proof"))
        for (other in listOf(".evil.example$path", "@evil.example$path", "/entrar-na-casa#short", "$path/x", "/entrar"))
            assertThrows(IllegalArgumentException::class.java) {
                householdLinkScreen(JSONObject().put("path", other).put("until", "27 nov 2026"), context)
            }
    }

    @Test fun theTvCodeScansToThePublicApprovalPageWithoutThePollToken() {
        val url = "$ORIGIN/tv?codigo=ABCDEFGH"
        val response = JSONObject().put("url", url).put("code", "ABCDEFGH").put("pollToken", "secret")
        val screen = pairingScreen(response, television = true, RuntimeEnvironment.getApplication())
        assertFalse(screen.toString().contains("secret"))
        assertEquals(url, scanned(screen))
    }

    @Test fun aSessionInviteScansToItsLinkAndNeverToAnotherSite() {
        val url = "$ORIGIN/participar?sessao=2026-11-20-iara-teo&chave=abc"
        val view = { link: String -> JSONObject().put("invite", JSONObject().put("url", link).put("code", "QH63Z6")) }
        val app = RuntimeEnvironment.getApplication()
        assertEquals(url, scanned(sessionScreen(view(url), app).getJSONObject("invite")))
        assertFalse(sessionScreen(view("https://elsewhere.example/participar?x"), app).has("invite"))
    }

    @Test fun anApprovalScansToItsPageAndNoOtherAddressGetsAQr() {
        val app = RuntimeEnvironment.getApplication()
        val casa = "$ORIGIN/casas/casa-do-bruno?aparelho=3f2a9c0d1e4b5a68&aprovar="
        for (url in listOf("${casa}ADM-0123ABCDEF#tvs", "${casa}EU-0123ABCDEF&perfil=iara#tvs"))
            assertEquals(url, scanned(finderQr(url, app)))
        for (url in listOf(
            "https://elsewhere.example/casas/casa-do-bruno?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs",
            "$ORIGIN.elsewhere.example/casas/casa-do-bruno?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs",
            "${casa}ADM-0123ABCDEF", "${casa}EU-0123ABCDEF#tvs", "${casa}ADM-0123ABCDEF&voltar=/conta#tvs", "$ORIGIN/casas",
        )) assertThrows(IllegalArgumentException::class.java) { finderQr(url, app) }
    }

    @Test fun conectarCelularScansToThisSiteAndNeverToAnother() {
        val app = RuntimeEnvironment.getApplication()
        val invite = { url: String -> JSONObject().put("code", "ABCDEFGH").put("url", url) }
        val url = "$ORIGIN/controle?codigo=ABCDEFGH"
        assertEquals(url, scanned(controlInvite(invite(url), app)!!))
        for (other in listOf("https://elsewhere.example/controle?codigo=ABCDEFGH", "$ORIGIN/controle?codigo=HGFEDCBA", "$ORIGIN/tv?codigo=ABCDEFGH"))
            assertNull(controlInvite(invite(other), app))
    }

    @Test fun aServicesCodeScansToItsOwnPageAndNoOtherAddressGetsAQr() {
        val app = RuntimeEnvironment.getApplication()
        val view = { link: String -> JSONObject().put("code", JSONObject().put("code", "BDWP-HQPK").put("link", link)) }
        val link = "https://simkl.com/pin?user_code=BDWP-HQPK"
        assertEquals(link, scanned(serviceCode(view(link), app).getJSONObject("code")))
        for (other in listOf(
            "https://elsewhere.example/pin?user_code=BDWP-HQPK", "https://simkl.com.elsewhere.example/pin?user_code=BDWP-HQPK",
            "https://simkl.com/pin?user_code=BDWP-HQPK&next=https://elsewhere.example", "http://simkl.com/pin?user_code=BDWP-HQPK", "",
        )) {
            val code = serviceCode(view(other), app).getJSONObject("code")
            assertFalse(code.has("qr"))
            assertEquals("BDWP-HQPK", code.getString("code"))
        }
        assertTrue(serviceCode(JSONObject().put("code", JSONObject.NULL), app).isNull("code"))
    }

    private fun scanned(screen: JSONObject): String {
        val bytes = Base64.decode(screen.getString("qr").substringAfter(','), Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        val source = RGBLuminanceSource(image.width, image.height, pixels)
        return QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text
    }
}
