package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class VideoCacheTest {
    @Test fun onlyTheSameTorrentFileSurvivesAPortChange() {
        val hash = "a".repeat(40)
        val key = VideoCache.identity("http://127.0.0.1:1000/$hash/2")
        assertEquals("$hash/2", key)
        assertEquals(key, VideoCache.identity("http://127.0.0.1:1234/$hash/2"))
        assertNotEquals(key, VideoCache.identity("http://127.0.0.1:1234/$hash/3"))
        assertNull(VideoCache.identity("https://example.com/$hash/2"))
        assertNull(VideoCache.identity("http://127.0.0.1:1234/relay/link"))
    }

    @Test fun adaptiveBudgetRespectsFreeSpaceAndManualLimit() {
        val mb = 1024L * 1024
        assertEquals(100 * mb, VideoCache.budget(1000 * mb, 4096))
        assertEquals(4096 * mb, VideoCache.budget(90000 * mb, 4096))
        assertEquals(512 * mb, VideoCache.budget(90000 * mb, 512))
        assertEquals(0L, VideoCache.budget(90000 * mb, 0))
    }

    @Test fun theTvKeepsAWidePictureInMemoryPastInicioPosters() {
        val app = RuntimeEnvironment.getApplication()
        fun room() = VideoCache.images(app).frescoConfig!!.bitmapMemoryCacheParamsSupplier.get()
        val phone = room()
        assertNotEquals(VideoCache.tvPictures.maxCacheSize, phone.maxCacheSize)
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val wide = 1280 * 720 * 4
        // Measured on a Fire Stick, three rows down.
        val posters = 38 * 1024 * 1024
        assertTrue(room().maxCacheSize >= posters + wide)
        assertTrue(room().maxEvictionQueueSize >= 3 * wide)
    }
}
