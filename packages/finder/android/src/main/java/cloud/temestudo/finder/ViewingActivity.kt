package cloud.temestudo.finder

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.widget.*
import android.view.View
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.concurrent.Executors
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** A viewing owns the approvals. Replacing the prepared media keeps that viewing. */
open class ViewingActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val session by lazy { JSONObject(intent.getStringExtra("viewing")!!) }
    private val films by lazy { session.getJSONArray("films") }
    internal open val token: String? by lazy { FinderStore(this).deviceToken() }
    private val socket = LiveSocket(::receive)
    private val controllers = mutableMapOf<String, String>()
    private val pending = mutableMapOf<String, AlertDialog>()
    private lateinit var video: VideoView
    private lateinit var status: TextView
    private lateinit var access: Button
    private data class Source(val url: String, val next: Int, val choices: List<Int>)
    private var prepared: Source? = null
    private var resolution = 0
    private var generation = 0
    private val ready = ReadyPlayer()
    private var player: LivePlayer? = null
    private var connected = false
    private lateinit var sourceButton: Button
    private var choices = emptyList<Int>()
    private var active = 0
    private var position = 0
    private var playing = true
    private var titleId = ""
    private val plan by lazy { session.optJSONObject("playbackProfile")?.let { FinderPlaybackPlan.of(it) } }

    private fun chooseSource() {
        val alternatives = choices.filter { it != active }
        if (alternatives.isEmpty()) return resolve(titleId, 0)
        AlertDialog.Builder(this).setTitle("Trocar fonte")
            .setItems(alternatives.map { "Fonte $it" }.toTypedArray()) { _, index ->
                resolve(titleId, alternatives[index] - 1)
            }.show()
    }

    private fun remember() {
        if (player == null) return
        position = video.currentPosition.coerceAtLeast(0)
        playing = video.isPlaying
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val offline = !isTelevision() && session.optBoolean("offline")
        if (!offline && token == null) return finish()
        status = TextView(this).apply { textSize = 20f; setTextColor(0xffffcb6b.toInt()) }
        if (!isTelevision()) {
            if (!session.has("film")) return finish()
            WindowCompat.getInsetsController(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
            video = PhoneVideo(this, ::remember)
            val layout = FrameLayout(this).apply {
                setBackgroundColor(android.graphics.Color.BLACK)
                addView(video, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
                addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            }
            setContentView(layout)
            val film = session.getString("film")
            if (offline) {
                val file = DownloadStore(this).file(session.getString("person"), film) ?: return finish()
                status.visibility = View.GONE
                video.setOnErrorListener { _, _, _ ->
                    status.text = "Não foi possível reproduzir o filme baixado."
                    status.visibility = View.VISIBLE
                    true
                }
                video.setVideoPath(file.absolutePath)
                video.start()
                return
            }
            sourceButton = Button(this).apply {
                isAllCaps = false
                setOnClickListener { chooseSource() }
            }
            layout.addView(sourceButton, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START))
            play(film)
            return
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xff130c10.toInt())
            setPadding(40, 20, 40, 24)
        }
        layout.addView(status)
        video = VideoView(this)
        layout.addView(FrameLayout(this).apply {
            addView(video, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        }, LinearLayout.LayoutParams(-1, 0, 1f))
        val actions = LinearLayout(this).apply { gravity = Gravity.CENTER }
        fun button(label: String, action: () -> Unit) = Button(this).apply {
            text = label
            isAllCaps = false
            setOnClickListener { action() }
            actions.addView(this)
        }
        button("−10 s") { seek(-10000) }
        button("Reproduzir / pausar") {
            if (video.isPlaying) {
                video.pause()
                savePosition()
            } else video.start()
            remember()
            report()
        }.requestFocus()
        button("+10 s") { seek(10000) }
        sourceButton = button("Fonte") { chooseSource() }.apply { visibility = View.GONE }
        button("Trocar filme") {
            val titles = Array(films.length()) { films.getJSONObject(it).getString("title") }
            AlertDialog.Builder(this).setTitle("Escolha outro filme").setItems(titles) { _, i ->
                play(films.getJSONObject(i).getString("id"))
            }.show()
        }
        access = button("Controles") { disconnect() }
        button("Sair") { finish() }
        layout.addView(actions)
        setContentView(layout)
        if (session.has("film")) play(session.getString("film"))
        else status.text = "Escolha o filme no celular e peça para controlar esta TV."
        connect()
        main.post(object : Runnable {
            override fun run() {
                report()
                main.postDelayed(this, 2500)
            }
        })
    }

    private fun seek(delta: Int) {
        if (player != null) video.seekTo((video.currentPosition + delta).coerceIn(0, video.duration.coerceAtLeast(0)))
    }

    private fun connect() {
        if (isFinishing || isDestroyed) return
        val hello = JSONObject().put("type", "host").put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
        socket.connect(requireNotNull(token), hello.toString())
    }

    internal fun state(): JSONObject =
        if (generation == 0) ready.state() else player?.state() ?: JSONObject().put("type", "idle")

    private fun report() {
        if (connected) socket.send(state().toString())
    }

    private fun decision(id: String, approve: Boolean) {
        socket.send(JSONObject().put("type", if (approve) "approve" else "disconnect")
            .put("controller", id).toString())
    }

    private fun disconnect() {
        val entries = controllers.toList()
        if (entries.isEmpty()) {
            Toast.makeText(this, "Nenhum controle conectado", Toast.LENGTH_SHORT).show()
            return
        }
        AlertDialog.Builder(this).setTitle("Desconectar controle")
            .setItems(entries.map { it.second }.toTypedArray()) { _, i -> decision(entries[i].first, false) }.show()
    }

    private fun clearAccess() {
        connected = false
        pending.values.forEach { it.dismiss() }
        pending.clear()
        controllers.clear()
    }

    internal fun receive(frame: JSONObject) {
        val id = frame.optString("controller")
        when (frame.getString("type")) {
            "hosting" -> {
                connected = true
                access.text = "TV " + frame.getString("id").takeLast(4).uppercase() + " · Controles"
                report()
            }
            "request" -> {
                val label = frame.getString("label") + " · " + id.takeLast(4).uppercase()
                pending[id] = AlertDialog.Builder(this).setTitle("Permitir controle da TV?")
                    .setMessage("$label\nConfira o código no aparelho. O acesso continua ao trocar de filme.")
                    .setNegativeButton("Recusar") { _, _ -> pending.remove(id); decision(id, false) }
                    .setPositiveButton("Permitir") { _, _ ->
                        pending.remove(id)
                        controllers[id] = label
                        decision(id, true)
                    }.setOnCancelListener { pending.remove(id); decision(id, false) }.show()
            }
            "start" -> if (generation == 0) ready.accept(frame)?.let(::play)
            "left" -> { pending.remove(id)?.dismiss(); controllers.remove(id) }
            "closed" -> {
                clearAccess()
                access.text = "Sem conexão"
                if (!frame.optBoolean("revoked")) main.postDelayed(::connect, 3000)
            }
            else -> {
                player?.applyCommand(frame) { at, running ->
                    position = at
                    playing = running
                    if (!running) savePosition()
                }
                report()
            }
        }
    }

    private fun savePosition(completed: Boolean = false) {
        // The position endpoint accepts only a paired TV receiver until #1858.
        if (!isTelevision()) return
        val body = player?.positionFor(session.getJSONArray("attendees").getString(0)) ?: return
        if (completed) body.put("position", 0)
        worker.execute {
            val saved = runCatching {
                val request = Request.Builder().url("$ORIGIN/api/tv/posicao")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody("application/json".toMediaType())).build()
                LiveSocket.http.newCall(request).execute().use { it.isSuccessful }
            }.getOrDefault(false)
            if (!saved) main.post {
                if (!isDestroyed) Toast.makeText(this, "Não foi possível salvar a posição.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun play(id: String) {
        savePosition()
        titleId = id
        player = null
        position = 0
        playing = true
        active = 0
        choices = emptyList()
        resolve(id, 0)
    }

    private fun resolve(id: String, from: Int) {
        val request = ++resolution
        sourceButton.visibility = View.GONE
        if (player == null) {
            stopSource()
            status.visibility = View.VISIBLE
            status.text = "Preparando o filme…"
        }
        val body = JSONObject().put("film", id).put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
            .put("sources", true).put("from", from)
        requestSource(body) { response ->
            if (isFinishing || isDestroyed || request != resolution) return@requestSource
            val source = response?.let { runCatching { parseSource(it) }.getOrNull() }
            if (source != null) {
                remember()
                load(id, source, if (player != null) prepared else null)
            } else {
                if (player == null) {
                    active = 0
                    status.text = "Não foi possível reproduzir o filme."
                    sourceButton.text = if (choices.size > 1) "Trocar fonte" else "Tentar novamente"
                } else unavailable()
                sourceButton.visibility = View.VISIBLE
            }
        }
    }

    private fun parseSource(response: JSONObject): Source {
        val url = response.getString("url")
        val next = response.getInt("next")
        val values = if (response.has("sources")) response.getJSONArray("sources") else null
        val numbers = if (values == null) listOf(next) else List(values.length()) { values.getInt(it) }
        require(url.toHttpUrlOrNull() != null && next in numbers && numbers.all { it > 0 })
        return Source(url, next, numbers)
    }

    private fun unavailable() {
        Toast.makeText(this, "Fonte indisponível.", Toast.LENGTH_SHORT).show()
    }

    private fun stopSource() {
        ++generation
        player = null
        prepared = null
        video.stopPlayback()
        report()
    }

    private fun load(id: String, source: Source, previous: Source?) {
        if (player != null) stopSource()
        val version = generation
        val next = source.next
        choices = source.choices
        video.setOnErrorListener { _, _, _ ->
            if (version == generation) {
                val restore = if (prepared == null) previous else null
                player = null
                main.post {
                    if (version == generation && !isFinishing && !isDestroyed) {
                        if (restore == null) resolve(id, next)
                        else {
                            unavailable()
                            stopSource()
                            load(id, restore, null)
                        }
                    }
                }
            }
            true
        }
        video.setOnPreparedListener { media ->
            if (version != generation) return@setOnPreparedListener
            runCatching { plan?.applyTo(media) }
            prepared = source
            active = next
            sourceButton.text = "Fonte $next · Trocar"
            if (choices.size > 1) sourceButton.visibility = View.VISIBLE
            player = LivePlayer(media, id, version, next)
            if (!isTelevision()) status.visibility = View.GONE
            else status.text = (0 until films.length()).map { films.getJSONObject(it) }
                .firstOrNull { it.getString("id") == id }?.getString("title") ?: id
            media.setOnSeekCompleteListener {
                if (version != generation) return@setOnSeekCompleteListener
                remember()
                if (!video.isPlaying) savePosition()
                report()
            }
            video.setOnCompletionListener {
                savePosition(completed = true)
                player = null
                report()
            }
            if (position == 0) report()
            main.postDelayed(object : Runnable {
                override fun run() {
                    if (version != generation || player == null) return
                    remember()
                    main.postDelayed(this, 1000)
                }
            }, 1000)
        }
        video.replaceSource(source.url, position, playing)
    }

    internal open fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
        worker.execute {
            val source = runCatching {
                val request = Request.Builder().url("$ORIGIN/api/tv/resolver")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody("application/json".toMediaType())).build()
                LiveSocket.http.newCall(request).execute().use {
                    if (it.isSuccessful) JSONObject(it.body!!.string()) else null
                }
            }.getOrNull()
            main.post { done(source) }
        }
    }

    override fun onPause() {
        savePosition()
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        finish()
    }

    override fun onDestroy() {
        ++generation
        main.removeCallbacksAndMessages(null)
        socket.close()
        clearAccess()
        worker.shutdown()
        if (::video.isInitialized) video.stopPlayback()
        super.onDestroy()
    }
}
