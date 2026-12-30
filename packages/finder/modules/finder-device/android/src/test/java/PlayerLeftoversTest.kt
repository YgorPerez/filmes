package cloud.temestudo.finder

import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Looper
import androidx.core.view.allViews
import androidx.media3.ui.PlayerView
import javax.crypto.KeyGenerator
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class PlayerLeftoversTest {
    class Screen : ViewingActivity() {
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val requests by lazy { offline(store) }
        override val torrentEngine: TorrentEngine? = null
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        /** Who asked this screen for the service that never lets go of it. */
        val askers = mutableListOf<String>()
        override fun getSystemService(name: String): Any? {
            if (name == Context.UI_MODE_SERVICE) askers.add(
                Throwable().stackTrace.drop(1).first { it.className != Context::class.java.name }.toString())
            return super.getSystemService(name)
        }
    }

    /**
     * Failure 117: from Android 14 on, the system keeps the context that asked for the UiModeManager until the app
     * ends. Each closed player stayed in memory with what it had read of its files, and the TV ran out in seven films.
     */
    @Test fun thePlayerNeverHandsItselfToTheServiceThatKeepsIt() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val controller = Robolectric.buildActivity(Screen::class.java, Intent().putExtra("viewing", """{"film":"tt9000102",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}"""))
        val screen = controller.setup().get()
        screen.answer(JSONObject("""{"url":"https://fixture.test/movie","next":1,"sources":[1]}"""))
        shadowOf(Looper.getMainLooper()).idle()
        screen.window.decorView.allViews.filterIsInstance<PlayerView>().single().player!!.settle()
        controller.pause().stop().destroy()
        assertEquals(emptyList<String>(), screen.askers.distinct())
    }
}
