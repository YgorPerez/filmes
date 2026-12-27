package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import com.facebook.react.bridge.BridgeReactContext
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A review opened in Google Tradutor (#3847), by the call the title's page makes. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class GoogleTranslateTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val phone = DeviceModule(Screens(app).apply { onHostResume(activity) }, { key }, OkHttpClient())

    /** React Native's context with none of its threads. */
    @Suppress("DEPRECATION")
    private class Screens(context: Context) : BridgeReactContext(context) {
        override fun runOnUiQueueThread(runnable: Runnable) = runnable.run()
    }

    @After fun close() = phone.invalidate()

    /** An app that takes a text from Android's text menu. */
    private fun install(owner: String) = ComponentName(owner, "$owner.Pop").also {
        val packages = shadowOf(app.packageManager)
        packages.addActivityIfNotPresent(it)
        packages.addIntentFilterForActivity(it, IntentFilter(Intent.ACTION_PROCESS_TEXT).apply {
            addCategory(Intent.CATEGORY_DEFAULT)
            addDataType("text/plain")
        })
    }

    private fun ask(body: String?) = Answer().also { phone.call("tradutor", body, it) }.await()

    @Test fun theTextOpensInGoogleTradutorAndNoOtherApp() {
        install("com.other.notes")
        val translate = install("com.google.android.apps.translate")
        assertEquals("true", ask(null).value)
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals("{}", ask("""{"text":"A slow film."}""").value)
        val opened = shadowOf(activity).nextStartedActivity
        assertEquals(translate, opened.component)
        assertEquals(Intent.ACTION_PROCESS_TEXT, opened.action)
        assertEquals("A slow film.", opened.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT))
        assertTrue(opened.getBooleanExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, false))
        // The text and nothing else of hers.
        assertEquals(2, opened.extras!!.size())
        assertNull(opened.data)
    }

    @Test fun aPhoneWithoutItOffersNothingAndSendsTheTextNowhere() {
        install("com.other.notes")
        assertEquals("false", ask(null).value)
        assertEquals("missing", ask("""{"text":"A slow film."}""").refused)
        assertNull(shadowOf(activity).nextStartedActivity)
    }
}
