package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeCastConnectTest {
    @get:Rule val screens = Screens()

    @Test fun theGoogleReceiverRegistersOnlyTheFinderNamespace() {
        val options = CastOptionsProvider().getOptions(RuntimeEnvironment.getApplication())
        assertEquals(listOf("urn:x-cast:cloud.temestudo.finder"), options.customNamespaces)
    }

    @Test fun theExportedLaunchOnAPhoneIgnoresEvenAPlaybackIntent() {
        val intent = Intent("com.google.android.gms.cast.tv.action.LAUNCH")
            .putExtra("viewing", """{"url":"https://invalid"}""")
        val receiver = screens.open(CastLaunchActivity::class.java, intent).get()
        assertTrue(receiver.isFinishing)
    }
}
