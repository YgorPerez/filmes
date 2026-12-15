package cloud.temestudo.finder

import androidx.core.view.allViews
import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DownloadTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val film = Download("bruno", "Bruno", "tt9000102", "Sal e Ferrugem", 720)

    @Test fun anotherPairingCannotInheritThePreviousAccountsFiles() {
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        val device = FinderStore(app) { key }
        device.pair("first.grant")
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        assertThrows(IllegalStateException::class.java) { device.pair("another.grant") }
        assertEquals("first.grant", device.deviceToken())
        device.signOut()
        device.pair("another.grant")
        assertTrue(store.profiles().isEmpty())
    }

    @Test fun aYearLaterThePhoneStartsOnlyTheLocalFileWithNoGrant() {
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofDays(365))
        val intent = android.content.Intent(app, ViewingActivity::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102"}""")
        val activity = org.robolectric.Robolectric.buildActivity(ViewingActivity::class.java, intent).setup().get()
        assertFalse(activity.isFinishing)
        val content = activity.findViewById<android.view.ViewGroup>(android.R.id.content)
        val video = content.allViews.filterIsInstance<PhoneVideo>().single()
        assertEquals(store.file("bruno", film.id)!!.absolutePath, org.robolectric.Shadows.shadowOf(video).videoPath)
        assertTrue(video.isPlaying)
    }

    @Test fun onlyCompleteFilmsSurviveRestartForTheirProfile() {
        val store = DownloadStore(app)
        val progress = mutableListOf<Long>()
        store.save(film, "clip".byteInputStream(), 4) { progress.add(it) }
        assertEquals(4L, progress.last())
        assertThrows(IllegalStateException::class.java) {
            store.save(film, "short".byteInputStream(), 100) {}
        }
        val reopened = DownloadStore(app)
        assertEquals(listOf(film), reopened.library("bruno"))
        assertTrue(reopened.library("iara").isEmpty())
        assertNull(reopened.file("iara", film.id))
        assertEquals("clip", reopened.file("bruno", film.id)!!.readText())
        FinderStore(app).signOut()
        assertNull(reopened.file("bruno", film.id))
    }
}
