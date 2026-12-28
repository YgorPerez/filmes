package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.content.Context
import android.content.Intent
import okio.buffer
import okio.source
import com.facebook.react.bridge.Promise
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

data class Update(val code: Int, val sha256: String)

private const val STABLE = "estavel"
private const val TEST = "teste"

private val downloads = OkHttpClient.Builder().followRedirects(false).build()

/** Reads a file of the site's `/android/`; [read] gets its bytes, or what failed, off the UI thread. */
private fun fetchRelease(path: String, read: (Result<InputStream>) -> Unit) {
    val request = Request.Builder().url("$ORIGIN/android/$path").build()
    downloads.newCall(request).enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = read(Result.failure(e))
        override fun onResponse(call: Call, response: Response) = response.use {
            val body = it.body
            read(if (it.isSuccessful && body != null) Result.success(body.byteStream()) else Result.failure(IOException("${it.code}")))
        }
    })
}

/**
 * The APK side of Sobre o Finder (#2945): the version this phone or TV runs, the newer one its channel has, and its
 * installation. The page draws it all; the JavaScript's own updates are expo-updates' (#2757). [safe] says whether
 * nothing would be lost by leaving the app now.
 */
internal class AppUpdates(
    context: Context,
    private val safe: () -> Boolean,
    private val fetch: (String, (Result<InputStream>) -> Unit) -> Unit = ::fetchRelease,
) {
    private val kept = context.getSharedPreferences("finder_updates", 0)

    private fun channel() = kept.getString("channel", null) ?: STABLE

    /** The version its channel had at the last check, when this one is older. */
    private fun waiting(): JSONObject? {
        val latest = JSONObject(kept.getString("latest", null) ?: return null)
        return latest.takeIf { it.getInt("code") > BuildConfig.VERSION_CODE }
    }

    fun status(): JSONObject = JSONObject().put("code", BuildConfig.VERSION_CODE).put("name", BuildConfig.VERSION_NAME)
        .put("test", channel() == TEST).put("safe", safe()).put("waiting", waiting()?.getString("name") ?: JSONObject.NULL)

    /** `estado`, `verificar`, `canal` or `instalar`; refused with `busy` while leaving the app would lose something. */
    fun act(input: JSONObject, activity: Activity?, promise: Promise) {
        when (input.getString("action")) {
            "verificar" -> check(promise)
            "canal" -> {
                // What the other channel had is not this one's.
                kept.edit().putString("channel", if (input.getBoolean("test")) TEST else STABLE).remove("latest").apply()
                check(promise)
            }
            "instalar" -> install(activity, promise)
            else -> promise.resolve(status().toString())
        }
    }

    private fun check(promise: Promise) {
        val asked = channel()
        fetch("$asked/versions.json") { answer ->
            answer.mapCatching { body ->
                val latest = JSONArray(body.bufferedReader().readText()).getJSONObject(0)
                val update = JSONObject().put("code", latest.getInt("code")).put("name", latest.getString("name"))
                    .put("sha256", latest.getString("sha256")).put("profiles", latest.optJSONObject("profiles"))
                if (channel() == asked) kept.edit().putString("latest", update.toString()).apply()
                status().toString()
            }.onSuccess { promise.resolve(it) }.onFailure { promise.reject("offline", "Unable to check for updates") }
        }
    }

    private fun install(activity: Activity?, promise: Promise) {
        val asked = channel()
        val latest = waiting()
        if (activity == null || latest == null) return promise.reject("missing", "No update to install")
        if (!safe()) return promise.reject("busy", "Finder is in use")
        val update = Update(latest.getInt("code"), latest.getString("sha256"))
        fetch("${update.code}/Finder.apk") { answer ->
            answer.mapCatching { installer(activity, update, it) }
                .onFailure {
                    updateFailure(it)
                    promise.reject("offline", "Unable to download the update")
                }
                .onSuccess { apk ->
                    prepare(activity, latest, apk) { session ->
                        activity.runOnUiThread { launch(activity, asked, apk, session, promise) }
                    }
                }
        }
    }

    private fun launch(activity: Activity, asked: String, apk: Intent, session: ProfileInstall?, promise: Promise) {
        if (!safe() || channel() != asked || activity.isFinishing || activity.isDestroyed) {
            session?.abandon()
            activity.contentResolver.delete(requireNotNull(apk.data), null, null)
            return promise.reject("busy", "Finder is in use")
        }
        runCatching {
            if (session == null) activity.startActivity(apk) else session.launch()
        }.onSuccess { promise.resolve("{}") }.onFailure {
            updateFailure(it)
            promise.reject("offline", "Unable to open installer")
        }
    }

    private fun prepare(activity: Activity, latest: JSONObject, apk: Intent, ready: (ProfileInstall?) -> Unit) {
        val name = profileName() ?: return ready(null)
        val hash = latest.optJSONObject("profiles")?.optString(name)
        if (hash.isNullOrEmpty()) return ready(null)
        fetch("${latest.getInt("code")}/$name") { answer ->
            val session = answer.mapCatching { input ->
                // A broken download must not exhaust the heap before we can offer the APK.
                val source = input.source().buffer()
                require(!source.request(1024L * 1024 + 1))
                val profile = source.readByteArray()
                val digest = MessageDigest.getInstance("SHA-256").digest(profile)
                require(digest.joinToString("") { "%02x".format(it) } == hash)
                ProfileInstall(activity, apk).also { install ->
                    try {
                        install.stage(profile)
                    } catch (failure: Throwable) {
                        install.abandon()
                        throw failure
                    }
                }
            }.onFailure { updateFailure(it) }.getOrNull()
            ready(session)
        }
    }
}
