package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Application
import android.util.Base64
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UpgradeTest {
    @get:Rule val decoders = Decoders()

    /** [DeviceRecord] is the only way into the records, so no feature can take a number outside this list. */
    @Test fun noTwoFeaturesKeepTheirDataInTheSameRecord() {
        val shared = DeviceRecord.entries.groupBy { it.number }.filterValues { it.size > 1 }
        assertTrue("One number for more than one record: $shared", shared.isEmpty())
    }

    @Test fun theProfileCanOnlyLowerTheDeviceLimit() {
        val device = FinderQualityPreference(maxResolution = 1080)
        assertEquals(720, device.limit(720))
        assertEquals(1080, device.limit(2160))
        assertEquals(1080, device.limit(0))
    }

    @Test fun theDeviceKeepsOnlyAnOfferedMaximumQualityAndTheRestOfItsSetting() {
        val app = RuntimeEnvironment.getApplication()
        val key = KeyGenerator.getInstance("AES").generateKey()
        fun open() = FinderStore(app) { key }
        assertEquals(2160, open().quality().maxResolution)
        open().saveMaxResolution(720)
        assertEquals(FinderQualityPreference(720, true, 0.0), open().quality())
        open().saveMaxResolution(999)
        assertEquals(720, open().quality().maxResolution)
    }

    /** What someone set stays, above what the device starts with (#4094). */
    @Test fun aDeviceThatReadsOnlyFullHdStartsThereAndCanBeSetHigher() {
        decoders.have(true, 1920, 1088, "video/hevc" to android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10)
        val settings = FinderQualitySettings(RuntimeEnvironment.getApplication())
        assertEquals(1080, settings.read().maxResolution)
        settings.write(settings.read().copy(maxResolution = 2160))
        assertEquals(2160, settings.read().maxResolution)
    }

    @Test fun signInKeepsTheGrantAcrossRestartsAndOutOfTheBridgeResponse() {
        val app = RuntimeEnvironment.getApplication()
        val key = KeyGenerator.getInstance("AES").generateKey()
        fun open() = FinderStore(app) { key }
        val result = org.json.JSONObject("""{"deviceToken":"fixture.secret","id":"abcd"}""")
        assertEquals("{}", open().acceptGrant(result))
        assertEquals("fixture.secret", open().deviceToken())
        assertThrows(IllegalStateException::class.java) {
            open().acceptGrant(result.put("deviceToken", "other.secret"))
        }
        val sent = mutableListOf<String>()
        open().logout { sent.add(it); throw java.io.IOException("offline") }
        assertEquals(listOf("fixture.secret"), sent)
        assertNull(open().deviceToken())
        open().pair("fixture.new")
        open().revoke("fixture.secret")
        assertEquals("fixture.new", open().deviceToken())
        open().revoke("fixture.new")
        assertNull(open().deviceToken())
    }

    @Test fun resumesTheOldInstallationAfterAnOfflineRetryAndRestart() {
        val app = RuntimeEnvironment.getApplication()
        val key = KeyGenerator.getInstance("AES").generateKey()
        val alias = if (BuildConfig.APPLICATION_ID == "cloud.temestudo.finder.fixture")
            "finder_device_http://localhost:5182" else "finder_device_https://finder.temestudo.cloud"
        val token = "fixture.grant"
        val pairing = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        // The 1085 writer, independent of the new reader. Only AndroidKeyStore is replaced.
        fun seed(slot: Int, data: String) {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key)
            cipher.updateAAD("$alias:profile.$slot".toByteArray())
            fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
            val value = encode(cipher.iv) + "." + encode(cipher.doFinal(data.toByteArray()))
            app.getSharedPreferences("finder_device", 0).edit().putString("profile.$slot", value).commit()
        }
        seed(0, token)
        seed(1, """{"pairing":"$pairing","entries":[{"film":"tt9000102","viewers":[{"person":"bruno"}],"day":"2026-11-20"},{"film":"tt9000102","viewers":[{"person":"bruno","rating":9}],"day":"2026-11-20"}]}""")
        app.getSharedPreferences("finder_quality", 0).edit().putInt("max_resolution",720)
            .putBoolean("hdr",false).putFloat("max_size_gb",2.5f).commit()
        fun open() = FinderStore(app) { requested -> assertEquals(alias, requested); key }
        val store = open()
        assertEquals(token, store.deviceToken())
        assertEquals(FinderQualityPreference(720, false, 2.5), store.quality())
        val sent = mutableListOf<Int>()
        store.drain(token) { _ ->
            if (sent.isEmpty()) { sent.add(0); 200 } else 503
        }
        repeat(2) {
            open().drain(token) { entry ->
                assertEquals("2026-11-20", entry.getString("day"))
                sent.add(entry.getJSONArray("viewers").getJSONObject(0).getInt("rating"))
                200
            }
        }
        assertEquals(listOf(0,9), sent)
        store.signOut()
        assertNull(open().deviceToken())
    }
}
