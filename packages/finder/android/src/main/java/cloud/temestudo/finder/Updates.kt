package cloud.temestudo.finder

import android.app.Activity
import android.app.AlertDialog
import org.json.JSONArray
import java.io.InputStream

data class Update(val code: Int, val sha256: String)

fun offerUpdate(activity: Activity, channel: String, body: String, manual: Boolean = false, install: (Update) -> Unit) {
    val history = JSONArray(body)
    val latest = history.getJSONObject(0)
    val update = Update(latest.getInt("code"), latest.getString("sha256"))
    val newer = update.code > BuildConfig.VERSION_CODE
    if (!newer && !manual) return
    val versions = (0 until history.length()).joinToString("\n") {
        val entry = history.getJSONObject(it)
        "${entry.getString("name")} · ${entry.getInt("code")}"
    }
    val title = if (newer) "Atualizar para ${latest.getString("name")}?" else "Finder atualizado"
    val label = if (channel == "teste") "de teste" else "estável"
    val dialog = AlertDialog.Builder(activity)
        .setTitle(title)
        .setMessage("Versão instalada: ${BuildConfig.VERSION_NAME}\nCanal $label\n\nHistórico de versões\n$versions")
        .setNegativeButton(if (newer) "Agora não" else "Fechar", null)
    if (newer) dialog.setPositiveButton("Instalar") { _, _ -> install(update) }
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
    fetch: (Activity, String, Boolean, (InputStream) -> () -> Unit) -> Unit = ::fetch,
) {
    fetch(activity, "$channel/versions.json", manual) { body ->
        val json = body.bufferedReader().readText()
        return@fetch {
            if (updateChannel(activity) == channel) {
                offerUpdate(activity, channel, json, manual) { update ->
                    android.widget.Toast.makeText(activity, "Baixando atualização…", android.widget.Toast.LENGTH_LONG).show()
                    fetch(activity, "${update.code}/Finder.apk", true) download@{ apk ->
                        val intent = installer(activity, update, apk)
                        return@download {
                            if (updateChannel(activity) == channel) {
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
