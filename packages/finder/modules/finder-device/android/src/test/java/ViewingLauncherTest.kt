package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Looper
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ViewingLauncherTest {
    class Host : Activity() {
        val attempts = mutableListOf<String>()
        override fun startActivityForResult(intent: Intent, requestCode: Int) {
            assertSame(Looper.getMainLooper(), Looper.myLooper())
            val body = intent.getStringExtra("viewing")!!
            attempts.add(body)
            if (body == "failed") throw ActivityNotFoundException()
        }
    }

    @Test fun bridgeLaunchesRunOnMainAndOnlyFailureOrTheMatchingResultUnlocksPlayback() {
        val host = Robolectric.buildActivity(Host::class.java).setup().get()
        val launcher = ViewingLauncher {}
        fun launch(vararg requests: String) {
            Thread { requests.forEach { launcher.open(host, it) } }.apply { start(); join() }
            shadowOf(Looper.getMainLooper()).idle()
        }
        launch("failed", "first", "duplicate")
        launcher.onActivityResult(host, 42, Activity.RESULT_CANCELED, null)
        launch("still busy")
        launcher.onActivityResult(host, 1857, Activity.RESULT_CANCELED, null)
        launch("second")
        assertEquals(listOf("failed", "first", "second"), host.attempts)
    }
}
