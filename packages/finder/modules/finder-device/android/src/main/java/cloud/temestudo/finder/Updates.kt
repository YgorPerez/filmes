package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.app.AlertDialog
import org.json.JSONArray
import java.io.InputStream

data class Update(val code: Int, val sha256: String)

private val Activity.bundles get() = FinderHost.updates
private val Activity.running get() = bundles?.version ?: BuildConfig.VERSION_CODE
private val Activity.preferences get() = getSharedPreferences("finder_updates", 0)

private fun JSONArray.summary(from: Int, through: Int) = (0 until length()).mapNotNull {
    val entry = optJSONObject(it) ?: return@mapNotNull null
    val code = entry.optInt("code")
    if (code <= from || code > through) return@mapNotNull null
    if (!entry.has("name")) return@mapNotNull null
    val notes = entry.optString("notes")
    "${entry.getString("name")} · $code" + if (notes.isBlank()) "" else "\n$notes"
}.joinToString("\n\n")

internal fun showNews(activity: Activity) {
    val prefs = activity.preferences
    val code = activity.running
    if (!prefs.contains("seen")) prefs.edit().putInt("seen", code).apply()
    val from = prefs.getInt("seen", code)
    if (from >= code || activity.isDestroyed || activity.isFinishing) return
    val news = JSONArray(prefs.getString("history", null) ?: return).summary(from, code)
    if (news.isBlank()) return
    AlertDialog.Builder(activity).setTitle("Novidades do Finder").setMessage(news)
        .setPositiveButton("Entendi", null)
        .setOnDismissListener { prefs.edit().putInt("seen", code).apply() }
        .show().cinemaDialog()
}

fun offerUpdate(
    activity: Activity, channel: String, body: String, manual: Boolean = false,
    prepared: Boolean = false, safe: () -> Boolean = { true }, install: (Update) -> Unit,
) {
    val history = JSONArray(body)
    val latest = history.getJSONObject(0)
    val update = Update(latest.getInt("code"), latest.getString("sha256"))
    val newer = update.code > activity.running
    if (!manual && (!newer || prepared || !safe())) return
    val title = when {
        !newer -> "Finder atualizado"
        prepared -> "Atualização pronta"
        else -> "Instalar APK ${latest.getString("name")}?"
    }
    val status = when {
        !newer -> ""
        !safe() -> "\n\nTermine a atividade em andamento antes de atualizar."
        prepared -> "\n\nO Finder vai atualizar na próxima abertura ou agora, se preferir."
        else -> ""
    }
    val label = if (channel == "teste") "de teste" else "estável"
    val versions = history.summary(0, Int.MAX_VALUE)
    val dialog = AlertDialog.Builder(activity)
        .setTitle(title)
        .setMessage("APK ${BuildConfig.VERSION_NAME} · Finder ${activity.running}\nCanal $label$status\n\nHistórico de versões\n$versions")
        .setNegativeButton(if (newer) "Agora não" else "Fechar", null)
    if (newer && safe()) dialog.setPositiveButton(if (prepared) "Atualizar agora" else "Instalar") { _, _ ->
        if (safe() && updateChannel(activity) == channel) install(update)
    }
    dialog.show().cinemaDialog()
}

private val downloads = okhttp3.OkHttpClient.Builder().followRedirects(false).build()

private fun fetch(activity: Activity, path: String, reportFailure: Boolean, read: (InputStream) -> () -> Unit) {
    fun deliver(action: () -> Unit) = activity.runOnUiThread {
        if (!activity.isFinishing && !activity.isDestroyed) {
            runCatching(action).onFailure { if (reportFailure) failure(activity) }
        }
    }
    val request = okhttp3.Request.Builder().url("$ORIGIN/android/$path").build()
    downloads.newCall(request).enqueue(object : okhttp3.Callback {
        override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {
            if (reportFailure) deliver { failure(activity) }
        }
        override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) {
            runCatching {
                response.use {
                    check(it.isSuccessful)
                    read(requireNotNull(it.body).byteStream())
                }
            }.onSuccess { deliver(it) }.onFailure { if (reportFailure) deliver { failure(activity) } }
        }
    })
}

private fun failure(activity: Activity) {
    AlertDialog.Builder(activity).setMessage("Não foi possível atualizar o Finder. Tente novamente mais tarde.")
        .setPositiveButton("Fechar", null).show().cinemaDialog()
}

fun checkUpdates(
    activity: Activity,
    channel: String,
    manual: Boolean,
    safe: () -> Boolean = { true },
    fetch: (Activity, String, Boolean, (InputStream) -> () -> Unit) -> Unit = ::fetch,
) {
    fetch(activity, "$channel/versions.json", manual) { body ->
        val json = body.bufferedReader().readText()
        return@fetch {
            if (updateChannel(activity) == channel) {
                val latest = JSONArray(json).getJSONObject(0)
                activity.preferences.edit().putString("history", json).apply()
                val bundles = activity.bundles
                if (bundles != null && bundles.accepts(latest, channel)) {
                    fun offerPrepared() {
                        if (updateChannel(activity) == channel) {
                            offerUpdate(activity, channel, json, manual, true, safe) {
                                FinderHost.applyUpdate(activity)
                            }
                        }
                    }
                    if (bundles.prepared(latest, channel)) {
                        offerPrepared()
                        return@fetch
                    }
                    fetch(activity, "${latest.getInt("code")}/index.android.bundle", manual) bundle@{ input ->
                        check(bundles.stage(latest, channel, input))
                        return@bundle { offerPrepared() }
                    }
                    return@fetch
                }
                offerUpdate(activity, channel, json, manual, safe = safe) { update ->
                    android.widget.Toast.makeText(activity, "Baixando atualização…", android.widget.Toast.LENGTH_LONG).show()
                    fetch(activity, "${update.code}/Finder.apk", true) download@{ apk ->
                        val intent = installer(activity, update, apk)
                        return@download {
                            if (safe() && updateChannel(activity) == channel) {
                                activity.startActivity(intent)
                            } else {
                                activity.contentResolver.delete(requireNotNull(intent.data), null, null)
                            }
                        }
                    }
                }
            }
        }
    }
}

fun updateChannel(activity: Activity) =
    activity.getSharedPreferences("finder_updates", 0).getString("channel", null) ?: "estavel"

fun chooseChannel(activity: Activity, check: (String) -> Unit) {
    val options = listOf("estavel", "teste")
    AlertDialog.Builder(activity)
        .setTitle("Canal de atualizações")
        .setSingleChoiceItems(arrayOf("Estável", "Teste"), options.indexOf(updateChannel(activity))) { dialog, index ->
            val channel = options[index]
            activity.getSharedPreferences("finder_updates", 0).edit().putString("channel", channel).apply()
            dialog.dismiss()
            check(channel)
        }
        .setNegativeButton("Cancelar", null)
        .show().styleOptions()
}
