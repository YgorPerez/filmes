package cloud.temestudo.finder

import cloud.temestudo.finder.device.R
import cloud.temestudo.finder.device.BuildConfig

import android.widget.Toast
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/**
 * Opções › Baixar on the phone (#2973), bound to one playing title: the row starts the download and
 * then tells how it goes. The phone's queue outlives both this row and the activity.
 */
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
                    .put("title", listOf(title, episode.getString("code"), episode.getString("title")).filter { it.isNotBlank() }.joinToString(" · "))
                put("show", film).put("episodes", JSONArray().put(item))
            }
        }

    fun navigation(source: JSONObject) {
        val rows = source.optJSONArray("allEpisodes")
        val item = request.optJSONArray("episodes")?.optJSONObject(0) ?: return
        if (rows != null) for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            if (row.optBoolean("current")) {
                if (row.has("airDate")) item.put("airDate", row.getString("airDate"))
                break
            }
        }
        val next = source.optJSONObject("nextEpisode")
        val immediate = next?.optJSONObject("missing") ?: next ?: return
        item.put("successorCode", immediate.getString("code"))
    }

    /** Null before she asks for it, "" once saved; only the main thread touches it. */
    private var progress: String? = null
    private var closed = false
    private val subscription = queue.observe { event ->
        if (event.optString("person") == person) {
            if (event.has("films")) update(event.getJSONArray("films"))
            else if (event.optString("id") == id) status(event.optString("progress"))
        }
    }

    init {
        worker.execute { runCatching { queue.current(person, ::update) } }
    }

    private fun update(rows: JSONArray) {
        for (i in 0 until rows.length()) {
            val item = rows.getJSONObject(i)
            if (item.getString("id") == id) status(item.optString("progress"))
        }
    }

    private fun status(progress: String) {
        controls.post { if (!closed) render(progress) }
    }

    /** The row follows the download. One that stops while she watches also says so over the player. */
    private fun render(now: String) {
        val before = progress
        if (now == before) return
        progress = now
        controls.panel.renew(LABEL)
        if (before != null) trouble(now)?.let { Toast.makeText(controls.context, it, Toast.LENGTH_LONG).show() }
    }

    private fun trouble(progress: String) = when {
        progress == "failed" -> "Download interrompido. Tente de novo em Opções."
        progress == "unsupported" -> "Vídeo incompatível. Escolha outra qualidade para baixar em Opções."
        progress.startsWith("space:") -> "Download interrompido. " + progress.removePrefix("space:")
        else -> null
    }

    fun row(): MenuRow {
        val now = progress
        val value = when (now) {
            null -> null
            "wifi" -> BuildConfig.DOWNLOAD_WIFI
            "offline" -> BuildConfig.DOWNLOAD_OFFLINE
            "queued" -> BuildConfig.DOWNLOAD_QUEUED
            "failed" -> "Interrompido · Tentar novamente"
            "unsupported" -> "Vídeo incompatível · Tente outra qualidade"
            "" -> "Baixado"
            else -> now.removePrefix("space:")
        }
        return MenuRow(LABEL, R.drawable.player_download, value,
            act = if (now == null || trouble(now) != null) ::ask else null)
    }

    /** The first download asks for the quality and the network; one this phone cannot play, for another quality. */
    private fun ask() {
        if (progress == "unsupported" || queue.preferences() == null) return options()
        Toast.makeText(controls.context, destination(), Toast.LENGTH_LONG).show()
        start(null)
    }

    private fun destination(): String {
        val title = request.optJSONArray("episodes")?.getJSONObject(0)?.getString("title") ?: request.getString("title")
        return "$title · ${request.getString("name")} · Neste celular · ${storageSize(controls.context.filesDir.usableSpace)} livres"
    }

    private fun options() {
        val saved = queue.preferences()
        var quality = saved?.optInt("quality") ?: 0
        var cellular = saved?.optBoolean("cellular") ?: false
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
        closed = true
        subscription.close()
    }

    private companion object {
        val LABEL = PlayerOptions.label("download")
    }
}
