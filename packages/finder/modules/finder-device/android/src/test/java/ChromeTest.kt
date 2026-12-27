import android.app.Application
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import cloud.temestudo.finder.CHROME
import cloud.temestudo.finder.openInChrome
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A page of the site in Chrome, by its name (#4030). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ChromeTest {
    private val url = "https://finder.temestudo.cloud/transmitir?titulo=tt9000101&ponto=50"
    private val app: Application = RuntimeEnvironment.getApplication()

    @Before fun onlyWhatIsInstalled() = shadowOf(app).checkActivities(true)

    /** Installs what opens any https page. */
    private fun install(browser: String) {
        val page = ComponentName(browser, "$browser.Main")
        shadowOf(app.packageManager).apply {
            addActivityIfNotPresent(page)
            addIntentFilterForActivity(page, IntentFilter(Intent.ACTION_VIEW).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                addCategory(Intent.CATEGORY_DEFAULT)
                addDataScheme("https")
            })
        }
    }

    @Test fun chromeOpensThePageWhateverElseWouldTakeIt() {
        install("org.mozilla.firefox")
        install(CHROME)
        assertTrue(app.openInChrome(url))
        val opened = shadowOf(app).nextStartedActivity
        assertEquals("com.android.chrome", opened.`package`)
        assertEquals(url, opened.dataString)
    }

    @Test fun noOtherBrowserTakesItsPlace() {
        install("org.mozilla.firefox")
        assertFalse(app.openInChrome(url))
        assertNull(shadowOf(app).nextStartedActivity)
    }
}
