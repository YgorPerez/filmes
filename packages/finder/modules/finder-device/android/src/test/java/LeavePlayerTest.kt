package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.view.ViewGroup
import androidx.core.view.allViews
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Leaving the player while the title opens (#3327). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LeavePlayerTest {
    @get:Rule val screens = Screens()

    class Viewing : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {}
        companion object {
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private fun loadingAfterCancel(tv: Boolean): Boolean {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(Viewing::class.java, Intent().putExtra("viewing",
            """{"film":"tt9050703","household":"home","attendees":["bruno"]}""")).get()
        val loading = viewing.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<PlayerLoading>().single()
        assertTrue(loading.isShown)
        viewing.finish()
        return loading.isShown
    }

    @Test fun onTheTvTheLoadingStaysUntilThePageIsBehindIt() = assertTrue(loadingAfterCancel(true))
    @Test fun onThePhoneItGoesAtOnce() = assertFalse(loadingAfterCancel(false))
}
