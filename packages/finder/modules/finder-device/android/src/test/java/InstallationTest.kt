package cloud.temestudo.finder

import android.app.Application
import android.provider.Settings
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class InstallationTest {
    private val app get() = RuntimeEnvironment.getApplication()

    /** What a request to [url] says of the device, from an app just opened on the one Android calls [device]. */
    private fun said(url: String, device: String?, entersCasa: Boolean = false): String? {
        Settings.Secure.putString(app.contentResolver, Settings.Secure.ANDROID_ID, device)
        var sent: String? = null
        OkHttpClient.Builder().addInterceptor(Installation(app)).addInterceptor { chain ->
            sent = chain.request().header("X-Finder-Installation")
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("")
                .body("".toResponseBody()).build()
        }.build().newCall(Request.Builder().url(url).apply { if (entersCasa) tag(EntersCasa::class.java, EntersCasa) }.build()).execute().close()
        return sent
    }

    @Test fun theSameDeviceSaysTheSameHashWhereItEntersAndOpensAndNowhereElse() {
        val first = said("$ORIGIN/api/tv/codigo", "abc123")!!
        assertTrue(first.matches(Regex("[a-f0-9]{64}")))
        assertFalse(first.contains("abc123"))
        assertEquals(first, said("$ORIGIN/api/tv/entrar", "abc123"))
        assertEquals(first, said("$ORIGIN/api/tv/casa-entrar", "abc123"))
        assertNull(said("$ORIGIN/api/tv/casa-convite", "abc123"))
        assertEquals(first, said("$ORIGIN/api/tv/perfis", "abc123"))
        assertNotEquals(first, said("$ORIGIN/api/tv/codigo", "def456"))
        assertNull(said("$ORIGIN/api/tv/resolver", "abc123"))
        assertNull(said("https://media.example/api/tv/perfis", "abc123"))
        assertNull(said("$ORIGIN/api/tv/codigo", null))
        // The Conta's own tokens say nothing of the device, but for the trade that connects it to her Casa (#3199).
        assertEquals(first, said("$ORIGIN/oauth/token", "abc123", entersCasa = true))
        assertNull(said("$ORIGIN/oauth/token", "abc123"))
        assertNull(said("https://media.example/oauth/token", "abc123", entersCasa = true))
    }
}
