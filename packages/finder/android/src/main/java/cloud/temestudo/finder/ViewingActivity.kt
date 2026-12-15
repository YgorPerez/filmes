package cloud.temestudo.finder

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.res.Configuration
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
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** A viewing owns the approvals. Replacing the prepared media keeps that viewing. */
class ViewingActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val session by lazy { JSONObject(intent.getStringExtra("viewing")!!) }
    private val films by lazy { session.getJSONArray("films") }
    private val token by lazy { FinderStore(this).deviceToken() }
    private val socket = LiveSocket(::receive)
    private val controllers = mutableMapOf<String, String>()
    private val pending = mutableMapOf<String, AlertDialog>()
    private lateinit var video: VideoView
    private lateinit var status: TextView
    private lateinit var access: Button
    private var generation = 0
    private val ready = ReadyPlayer()
    private var player: LivePlayer? = null
    private var connected = false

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
            val phone = PhoneVideo(this)
            video = phone
            val film = session.getString("film")
            val screen = phone.screen { choice ->
                if (choice != phone.resolution && phone.canSwitch) play(film, choice)
            }
            screen.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            setContentView(screen)
            if (offline) {
                val file = DownloadStore(this).file(session.getString("person"), film) ?: return finish()
                preparePhone(phone, JSONObject().put("url", file.absolutePath), 0)
            } else play(film, session.optJSONObject("resume")?.optInt("resolution"))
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
            report()
        }.requestFocus()
        button("+10 s") { seek(10000) }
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

    private fun report() {
        if (!connected) return
        val frame = if (generation == 0) ready.state() else player?.state() ?: JSONObject().put("type", "idle")
        socket.send(frame.toString())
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

    private fun receive(frame: JSONObject) {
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
                player?.applyCommand(frame)
                if (frame.optString("type") == "pause" && !video.isPlaying) savePosition()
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

    private fun preparePhone(phone: PhoneVideo, source: JSONObject, position: Int) {
        status.visibility = View.GONE
        phone.prepare(source, position) {
            status.visibility = View.VISIBLE
            status.text = "Não foi possível reproduzir o filme."
        }
    }

    private fun play(id: String, choice: Int? = null) {
        val phone = video as? PhoneVideo
        val target = phone?.switchTarget
        val switching = target != null
        savePosition()
        val version = ++generation
        if (!switching) {
            player = null
            video.stopPlayback()
            report()
        }
        status.text = "Preparando o filme…"
        val body = JSONObject().put("film", id).put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
        if (phone != null) {
            body.put("qualities", true)
            if (choice != null && choice > 0) body.put("resolution", choice)
        }
        worker.execute {
            val source = runCatching {
                val request = Request.Builder().url("$ORIGIN/api/tv/resolver")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody("application/json".toMediaType())).build()
                LiveSocket.http.newCall(request).execute().use {
                    if (it.isSuccessful) JSONObject(it.body!!.string()).takeIf { data -> data.optString("url").isNotBlank() } else null
                }
            }.getOrNull()
            main.post {
                if (isFinishing || isDestroyed || version != generation) return@post
                if (switching && phone?.switchTarget != target) return@post
                if (source == null) {
                    if (switching) {
                        Toast.makeText(this, "Qualidade indisponível.", Toast.LENGTH_SHORT).show()
                        return@post
                    }
                    if (choice != null && choice > 0) return@post play(id)
                    status.text = "Filme indisponível. Escolha outro filme."
                    return@post
                }
                if (phone != null) {
                    preparePhone(phone, source, session.optJSONObject("resume")?.optInt("position") ?: 0)
                    return@post
                }
                video.setOnErrorListener { _, _, _ ->
                    player = null
                    status.visibility = View.VISIBLE
                    status.text = "Não foi possível reproduzir o filme."
                    report()
                    true
                }
                video.setOnPreparedListener { media ->
                    player = LivePlayer(media, id, version)
                    status.text = (0 until films.length()).map { films.getJSONObject(it) }
                        .firstOrNull { it.getString("id") == id }?.getString("title") ?: id
                    media.setOnSeekCompleteListener {
                        if (!video.isPlaying) savePosition()
                        report()
                    }
                    video.setOnCompletionListener {
                        savePosition(completed = true)
                        player = null
                        report()
                    }
                    video.start()
                    report()
                }
                video.setVideoPath(source.getString("url"))
            }
        }
    }

    override fun onPictureInPictureModeChanged(active: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(active, config)
        if (::video.isInitialized) (video as? PhoneVideo)?.pictureMode(active)
    }

    override fun finish() {
        val phone = if (::video.isInitialized) video as? PhoneVideo else null
        phone?.takeUnless { session.optBoolean("offline") }?.resultPosition?.let { position ->
            val state = JSONObject().put("film", session.getString("film"))
                .put("person", session.getJSONArray("attendees").getString(0))
                .put("position", position)
            if (phone.resolution > 0) state.put("resolution", phone.resolution)
            setResult(RESULT_OK, Intent().putExtra("playback", state.toString()))
        }
        super.finish()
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
