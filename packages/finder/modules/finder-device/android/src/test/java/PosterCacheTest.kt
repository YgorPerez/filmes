package cloud.temestudo.finder

import android.app.Application
import android.app.UiModeManager
import android.content.res.Configuration
import com.bumptech.glide.load.engine.cache.DiskCache
import com.bumptech.glide.signature.ObjectKey
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/** The shelves' posters on the TV (#3480), which Glide keeps under the app's own limit. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PosterCacheTest {
    private val app get() = RuntimeEnvironment.getApplication()

    @Before fun aTv() {
        shadowOf(app.getSystemService(UiModeManager::class.java)).currentModeType = Configuration.UI_MODE_TYPE_TELEVISION
    }

    @After fun close() = VideoCache.clear(app)

    private fun DiskCache.keep(name: String, bytes: Int = 1) =
        put(ObjectKey(name), DiskCache.Writer { it.writeBytes(ByteArray(bytes) { 1 }); true })

    private fun DiskCache.has(name: String) = get(ObjectKey(name)) != null

    private fun configure(input: JSONObject) = VideoCache.configure(app, input)

    /** What the posters take on the disk, wherever Glide puts them. */
    private fun kept() = app.cacheDir.walk().filter(File::isFile).sumOf(File::length)

    @Test fun limparCacheEmptiesThePosters() {
        val posters = requireNotNull(VideoCache.posters(app))
        posters.keep("tt9000102", 100_000)
        assertTrue(posters.has("tt9000102"))
        assertTrue(kept() >= 100_000)
        configure(JSONObject().put("clear", true))
        assertFalse(posters.has("tt9000102"))
        assertTrue(kept() < 1_000)
        // And goes on keeping them.
        posters.keep("tt9000103")
        assertTrue(posters.has("tt9000103"))
    }

    @Test fun limparCacheEmptiesThePostersOfAnotherTimeTheAppWasOpen() {
        val left = File(app.cacheDir, "posters/left").apply { requireNotNull(parentFile).mkdirs(); writeText("poster") }
        configure(JSONObject().put("clear", true))
        assertFalse(left.exists())
    }

    @Test fun aLimitOfNoneKeepsNoPosterFromThenOn() {
        val posters = requireNotNull(VideoCache.posters(app))
        posters.keep("tt9000102")
        configure(JSONObject().put("limit", 0))
        assertFalse(posters.has("tt9000102"))
        posters.keep("tt9000103")
        assertFalse(posters.has("tt9000103"))
    }

    @Test fun thePostersStayWithinTheArtworksPart() {
        // The artwork has 64 MB at most, and Fresco the other half.
        assertTrue(VideoCache.posterBudget(app) in 1..32L * 1024 * 1024)
        configure(JSONObject().put("limit", 0))
        assertEquals(0L, VideoCache.posterBudget(app))
    }

    @Test fun aPosterThatDidNotDecodeIsWrittenAgain() {
        val posters = requireNotNull(VideoCache.posters(app))
        posters.keep("tt9000102", 1)
        posters.keep("tt9000102", 2)
        assertEquals(2L, posters.get(ObjectKey("tt9000102"))?.length())
    }

    @Test fun thePhoneKeepsNone() {
        shadowOf(app.getSystemService(UiModeManager::class.java)).currentModeType = Configuration.UI_MODE_TYPE_NORMAL
        assertNull(VideoCache.posters(app))
        assertEquals(0L, VideoCache.posterBudget(app))
    }
}
