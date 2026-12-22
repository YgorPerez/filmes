package cloud.temestudo.finder

import cloud.temestudo.finder.device.R
import cloud.temestudo.finder.device.BuildConfig

import android.view.ViewGroup
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/** Bound to one playing title. The phone's queue outlives both this button and the activity. */
internal class PlayerDownload(
    private val controls: PlayerControls,
    private val queue: PhoneDownloads,
    private val worker: Executor,
    private val token: String,
    session: JSONObject,
    film: String,
    episode: JSONObject?
) : AutoCloseable {
    private val person = session.getJSONArray("attendees").getString(0)
    private val id = episode?.getString("episode") ?: film
    private val request = JSONObject().put("person", person).put("name", session.optString("downloadName", person))
        .put("household", session.getString("household")).apply {
            val title = session.optString("title", film)
            if (episode == null) put("id", film).put("title", title)
            else {
                val item = JSONObject().put("id", id).put("season", episode.getInt("season"))
                    .put("number", episode.getInt("number"))
                    .put("title", "$title · ${episode.getString("code")} · ${episode.getString("title")}")
                put("show", film).put("episodes", JSONArray().put(item))
            }
        }

    fun successor(next: JSONObject?) {
        val immediate = next?.optJSONObject("missing") ?: next ?: return
        request.optJSONArray("episodes")?.optJSONObject(0)?.put("successorCode", immediate.getString("code"))
    }

    private val button = controls.downloadAction()
    private val subscription = queue.observe { event ->
        if (event.optString("person") == person) {
            if (event.has("films")) update(event.getJSONArray("films"))
            else if (event.optString("id") == id) status(event.optString("progress"))
        }
    }

    init {
        button.setOnClickListener {
            if (queue.preferences() == null) options() else {
                android.widget.Toast.makeText(button.context, destination(), android.widget.Toast.LENGTH_LONG).show()
                start(null)
            }
        }
        render(null)
        worker.execute { runCatching { queue.current(person, ::update) } }
    }

    private fun update(rows: JSONArray) {
        for (i in 0 until rows.length()) {
            val item = rows.getJSONObject(i)
            if (item.getString("id") == id) status(item.optString("progress"))
        }
    }

    private fun status(progress: String) {
        button.post { render(progress) }
    }

    private fun render(progress: String?) {
        val label = when (progress) {
            null -> "Baixar"
            "wifi" -> BuildConfig.DOWNLOAD_WIFI
            "offline" -> BuildConfig.DOWNLOAD_OFFLINE
            "queued" -> BuildConfig.DOWNLOAD_QUEUED
            "failed" -> "Tentar novamente"
            "unsupported" -> "Vídeo incompatível · Tente outra qualidade"
            "" -> "Baixado"
            else -> progress.removePrefix("space:")
        }
        button.text = if ('%' in label) label.split(" · ").first { '%' in it } else label
        button.contentDescription = label
        button.isEnabled = progress == null || progress in listOf("failed", "unsupported") || progress.startsWith("space:")
    }

    private fun destination(): String {
        val title = request.optJSONArray("episodes")?.getJSONObject(0)?.getString("title") ?: request.getString("title")
        return "$title · ${request.getString("name")} · Neste celular · ${storageSize(button.context.filesDir.usableSpace)} livres"
    }

    private fun options() {
        var quality = 0
        var cellular = false
        controls.openMenu(destination(), rows = {
            val qualities = PanelSection("quality", "Qualidade", BuildConfig.DOWNLOAD_QUALITIES.map { value ->
                PanelChoice(if (value == 0) "Padrão" else "${value}p", quality == value) {
                    quality = value
                    controls.panel.back()
                }
            })
            val networks = PanelSection("network", "Rede", listOf(
                PanelChoice("Só Wi-Fi", !cellular) {
                    cellular = false
                    controls.panel.back()
                },
                PanelChoice("Wi-Fi ou dados móveis", cellular) {
                    cellular = true
                    controls.panel.back()
                }
            ), note = "Os downloads podem consumir seu pacote de dados.")
            listOf(
                MenuRow("Qualidade", R.drawable.player_quality, qualities.chosen(), qualities),
                MenuRow("Rede", R.drawable.player_network, networks.chosen(), networks),
                MenuRow("Salvar e baixar", R.drawable.player_download, act = {
                    start(JSONObject().put("quality", quality).put("cellular", cellular))
                })
            )
        })
    }

    private fun start(options: JSONObject?) {
        render("queued")
        worker.execute {
            runCatching {
                if (options != null) queue.configure(options)
                queue.enqueue(request, token)
                queue.current(person, ::update)
            }.onFailure { status("failed") }
        }
    }

    override fun close() {
        subscription.close()
        (button.parent as ViewGroup).removeView(button)
    }
}
