package cloud.temestudo.finder

import android.content.Context
import android.icu.util.ULocale
import android.os.CancellationSignal
import android.view.translation.TranslationCapability
import android.view.translation.TranslationContext
import android.view.translation.TranslationManager
import android.view.translation.TranslationRequest
import android.view.translation.TranslationRequestValue
import android.view.translation.TranslationResponse
import android.view.translation.TranslationResponseValue
import android.view.translation.TranslationSpec.DATA_FORMAT_TEXT
import android.view.translation.Translator
import com.facebook.react.bridge.Promise
import java.util.concurrent.Executors
import org.json.JSONObject

/** API 31+. One translator per open review. Capability discovery can block on
 * the system service, so keep it off both the UI and the bridge threads. */
internal class ReviewTranslator(private val context: Context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val sessions = mutableMapOf<Int, Session>()

    fun call(input: JSONObject, promise: Promise) {
        worker.execute {
            val id = input.optInt("id")
            try {
                when {
                    input.has("close") -> {
                        sessions.remove(id)?.close()
                        promise.resolve("{}")
                    }
                    input.has("text") -> sessions.getValue(id).translate(input.getString("text"), promise)
                    else -> open(input.getString("language"), id, promise)
                }
            } catch (_: Exception) {
                sessions[id]?.pending?.remove(promise)
                promise.reject("provider", "Translation unavailable")
            }
        }
    }

    private fun open(language: String, id: Int, promise: Promise) {
        val manager = context.getSystemService(TranslationManager::class.java)
        val source = ULocale.forLanguageTag(language)
        val pair = manager?.getOnDeviceTranslationCapabilities(DATA_FORMAT_TEXT, DATA_FORMAT_TEXT)
            ?.firstOrNull {
                val from = it.sourceSpec.locale
                val to = it.targetSpec.locale
                it.state == TranslationCapability.STATE_ON_DEVICE && source.language != "pt" &&
                    (from == source || from.toLanguageTag() == source.language) &&
                    to.toLanguageTag() in listOf("pt", "pt-BR")
            }
        if (id == 0) {
            promise.resolve(if (pair == null) "unavailable" else "available")
            return
        }
        requireNotNull(pair)
        val request = TranslationContext.Builder(pair.sourceSpec, pair.targetSpec).build()
        val session = Session()
        sessions[id] = session
        session.pending[promise] = CancellationSignal()
        manager.createOnDeviceTranslator(request, worker) { translator ->
            if (session.pending.remove(promise) == null) {
                // The page went away while the provider was starting.
                runCatching { translator?.destroy() }
            } else if (translator == null) {
                promise.reject("provider", "No translator")
            } else {
                session.translator = translator
                promise.resolve("{}")
            }
        }
    }

    private inner class Session {
        var translator: Translator? = null
        val pending = mutableMapOf<Promise, CancellationSignal>()

        fun translate(text: String, promise: Promise) {
            val request = TranslationRequest.Builder()
                .setTranslationRequestValues(listOf(TranslationRequestValue.forText(text))).build()
            val signal = CancellationSignal()
            pending[promise] = signal
            requireNotNull(translator).translate(request, signal, worker) answer@{ response ->
                if (pending.remove(promise) == null) return@answer
                val words = runCatching {
                    check(response.translationStatus == TranslationResponse.TRANSLATION_STATUS_SUCCESS)
                    val value = response.translationResponseValues[0]
                    check(value.statusCode == TranslationResponseValue.STATUS_SUCCESS)
                    value.text?.toString()?.takeIf { it.isNotBlank() }
                }.getOrNull()
                if (words == null) promise.reject("provider", "No translation")
                else promise.resolve(words)
            }
        }

        fun close() {
            pending.forEach { (promise, signal) ->
                promise.reject("cancelled", "Translation cancelled")
                runCatching { signal.cancel() }
            }
            pending.clear()
            // A dead provider may refuse cleanup. The request is already cancelled locally.
            runCatching { translator?.destroy() }
        }
    }

    fun shutdown() {
        worker.execute {
            sessions.values.forEach { it.close() }
            sessions.clear()
        }
        worker.shutdown()
    }
}
