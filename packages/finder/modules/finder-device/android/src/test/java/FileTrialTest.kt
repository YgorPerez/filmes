package cloud.temestudo.finder

import android.app.Application
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.ui.PlayerView
import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** A disk that keeps nothing of a torrent's file does not stop it, and says why. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class])
class FileTrialTest {
    private val app = RuntimeEnvironment.getApplication()
    private val url = "http://127.0.0.1:40000/${"a".repeat(40)}/0"
    private val told = mutableListOf<String>()
    /** Another cache holds the folder, so the app's own does not open. */
    private lateinit var other: SimpleCache

    @Before fun hold() {
        VideoCache.release()
        other = SimpleCache(File(app.cacheDir, "video"), NoOpCacheEvictor(), StandaloneDatabaseProvider(app))
    }
    @After fun release() = other.release()

    @Test fun theFileTriedBesideTheFilmSaysWhyItIsNotKept() {
        FileTrial(app, url, null, { null }, { told += it.kind() }) {}.cancel()
        assertEquals(listOf("illegal_state_exception"), told)
    }

    @Test fun theFilmSaysWhyItIsNotKept() {
        val playback = TitlePlayback(null).apply { unread = { told += it.kind() } }
        PlayerView(app).createTitlePlayer(playback, url).release()
        assertEquals(listOf("illegal_state_exception"), told)
    }
}
