package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.icu.util.ULocale
import android.os.CancellationSignal
import android.view.translation.TranslationCapability
import android.view.translation.TranslationContext
import android.view.translation.TranslationManager
import android.view.translation.TranslationRequest
import android.view.translation.TranslationResponse
import android.view.translation.TranslationResponseValue
import android.view.translation.TranslationSpec
import android.view.translation.Translator
import com.facebook.react.bridge.BridgeReactContext
import java.util.concurrent.Executor
import java.util.function.Consumer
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
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadow.api.Shadow

/** Local and external review translation (#3847, #4360), by the call the title's page makes. */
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

    @Config(sdk = [28])
    @Test fun beforeAndroid12TheSystemTranslationApiIsNeverNeeded() {
        val result = Answer()
        phone.call("traducao", """{"language":"en"}""", result)
        assertEquals("unavailable", result.await().value)
        assertNull(shadowOf(activity).nextStartedActivity)
    }

    @Test fun onlyACapableChromeGetsThePublicTitleInACustomTab() {
        val packages = shadowOf(app.packageManager)
        val owner = "com.chrome.beta"
        val service = ComponentName(owner, "$owner.Tabs")
        packages.addServiceIfNotPresent(service)
        val info = app.packageManager.getPackageInfo(owner, 0)
        fun chrome(version: String) {
            info.versionName = version
            packages.installPackage(info)
            packages.addServiceIfNotPresent(service)
            packages.addIntentFilterForService(service, IntentFilter("android.support.customtabs.action.CustomTabsService"))
        }
        fun askChrome(body: String?) = Answer().also { phone.call("resenhasChrome", body, it) }.await()
        chrome("160.1")
        assertEquals("false", askChrome(null).value)
        chrome("161.0")
        assertEquals("true", askChrome(null).value)
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals("missing", askChrome("""{"film":"tt12?private"}""").refused)
        assertEquals("{}", askChrome("""{"film":"tt9000101","show":true}""").value)
        val tab = shadowOf(activity).nextStartedActivity
        assertEquals(owner, tab.`package`)
        assertEquals("$ORIGIN/serie/tt9000101#resenhas-trakt", tab.dataString)
        assertEquals(setOf("android.support.customtabs.extra.SESSION"), tab.extras!!.keySet())
        assertEquals(0, tab.flags and Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    @Implements(TranslationManager::class)
    class Languages {
        @Implementation
        fun createOnDeviceTranslator(context: TranslationContext, executor: Executor, receiver: Consumer<Translator>) {
            executor.execute { receiver.accept(Shadow.newInstanceOf(Translator::class.java)) }
        }

        @Implementation
        fun getOnDeviceTranslationCapabilities(source: Int, target: Int): Set<TranslationCapability> {
            val build = TranslationCapability::class.java.constructors.first { it.parameterCount == 5 }
            fun pair(language: String, state: Int) = build.newInstance(state,
                TranslationSpec(ULocale(language), source), TranslationSpec(ULocale("pt"), target), false, 0) as TranslationCapability
            return setOf(pair("en", TranslationCapability.STATE_ON_DEVICE),
                pair("fr", TranslationCapability.STATE_AVAILABLE_TO_DOWNLOAD))
        }
    }

    @Implements(Translator::class)
    class Offline {
        @Implementation
        fun translate(request: TranslationRequest, signal: CancellationSignal, executor: Executor,
            receiver: Consumer<TranslationResponse>) {
            val text = request.translationRequestValues.single().text.toString()
            if (text == "No answer") return
            val value = TranslationResponseValue.Builder(TranslationResponseValue.STATUS_SUCCESS)
                .setText(if (text == "The light") "A luz" else "").build()
            executor.execute {
                receiver.accept(TranslationResponse.Builder(TranslationResponse.TRANSLATION_STATUS_SUCCESS)
                    .setTranslationResponseValue(0, value).build())
            }
        }

        @Implementation fun destroy() = Unit
    }

    @Config(shadows = [Languages::class, Offline::class])
    @Test fun thePageCanTranslateAndCancelWorkWithoutLeavingTheApp() {
        shadowOf(app).setSystemService(app.getSystemServiceName(TranslationManager::class.java), Shadow.newInstanceOf(TranslationManager::class.java))
        fun local(body: String) = Answer().also { phone.call("traducao", body, it) }
        assertEquals("{}", local("""{"id":1,"language":"en"}""").await().value)
        assertEquals("A luz", local("""{"id":1,"text":"The light"}""").await().value)
        assertEquals("provider", local("""{"id":1,"text":"No words"}""").await().refused)
        val pending = local("""{"id":1,"text":"No answer"}""")
        assertEquals("{}", local("""{"id":1,"close":true}""").await().value)
        assertEquals("cancelled", pending.await().refused)
        assertNull(shadowOf(activity).nextStartedActivity)
    }

    @Config(shadows = [Languages::class])
    @Test fun onlyInstalledPairsAreOffered() {
        shadowOf(app).setSystemService(app.getSystemServiceName(TranslationManager::class.java), Shadow.newInstanceOf(TranslationManager::class.java))
        fun available(language: String) = Answer().also {
            phone.call("traducao", """{"language":"$language"}""", it)
        }.await().value
        assertEquals("available", available("en"))
        assertEquals("unavailable", available("fr"))
        assertEquals("unavailable", available("de"))
    }
}
