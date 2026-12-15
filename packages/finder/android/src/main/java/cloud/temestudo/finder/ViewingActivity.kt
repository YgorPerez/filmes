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
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import java.util.concurrent.Executors
import org.json.JSONObject

/** A viewing owns the approvals. Replacing the prepared media keeps that viewing. */
class ViewingActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val session by lazy { JSONObject(intent.getStringExtra("viewing")!!) }
    private val films by lazy { session.getJSONArray("films") }
    private val store by lazy { FinderStore(this) }
    private val token by lazy { store.deviceToken() }
    private val requests by lazy { FinderRequests(LiveSocket.http, store) }
    private val socket by lazy { LiveSocket(store, ::receive) }
    private val controllers = mutableMapOf<String, String>()
    private val pending = mutableMapOf<String, AlertDialog>()
    private lateinit var video: VideoView
    private var episodeView: PlayerView? = null
    private lateinit var status: TextView
    private lateinit var access: Button
    private var generation = 0
    private val ready = ReadyPlayer()
    private val controls = ViewingControls(::savePosition, ::report)
    private var connected = false
    private var episode: EpisodePlayback? = null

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
            val film = session.getString("film")
            if (!offline && session.has("episode")) {
                video = VideoView(this)
                setContentView(FrameLayout(this).apply {
                    setBackgroundColor(android.graphics.Color.BLACK)
                    addView(video)
                    addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
                })
                play(film)
                return
            }
            val phone = PhoneVideo(this, ::savePosition)
            video = phone
            val screen = phone.screen { choice ->
                if (!offline && choice != phone.resolution && phone.canSwitch) play(film, choice)
            }
            screen.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            setContentView(screen)
            if (offline) {
                val store = DownloadStore(this)
                val person = session.getString("person")
                var current = store.library(person).firstOrNull { it.id == film } ?: return finish()
                fun startLocal() {
                    val file = store.file(person, current.id) ?: return finish()
                    preparePhone(phone, JSONObject().put("url", file.absolutePath), 0)
                }
                if (current.show != null) phone.onCompleted = advance@{
                    current = store.library(person).firstOrNull {
                        it.show == current.show && it.season == current.season && it.number == current.number + 1
                    } ?: return@advance
                    startLocal()
                }
                startLocal()
            } else play(film, session.optInt("resolution"))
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
        val playPause = controls.playPauseButton(this)
        actions.addView(playPause)
        playPause.requestFocus()
        button("+10 s") { seek(10000) }
        button("Trocar filme") {
            val titles = Array(films.length()) { films.getJSONObject(it).getString("title") }
            AlertDialog.Builder(this).setTitle("Escolha outro filme").setItems(titles) { _, i ->
                play(films.getJSONObject(i).getString("id"))
            }.show()
        }
        val receiver = session.optBoolean("target")
        if (receiver) access = button("Controles") { disconnect() }
        button("Sair") { finish() }
        layout.addView(actions)
        setContentView(layout)
        if (session.has("film")) play(session.getString("film"))
        else status.text = "Escolha o filme no celular e peça para controlar esta TV."
        if (!receiver) return
        connect()
        main.post(object : Runnable {
            override fun run() {
                report()
                main.postDelayed(this, 2500)
            }
        })
    }

    private fun seek(delta: Int) {
        controls.player?.let { it.seekTo(it.currentPosition + delta) }
    }

    private fun connect() {
        if (isFinishing || isDestroyed) return
        val hello = JSONObject().put("type", "host").put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
        socket.connect(requireNotNull(token), hello.toString())
    }

    private fun report() {
        if (!connected) return
        val frame = if (generation == 0) ready.state() else controls.state()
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
            else -> controls.receive(frame)
        }
    }

    // Only the single worker reads and advances the server revision.
    private var checkpoint: PlaybackCheckpoint? = null
    private var restoring = false

    private fun savePosition(completed: Boolean = false) {
        if (!::video.isInitialized || session.optBoolean("offline")) return
        if (episode != null) {
            recordEpisode(completed)
            return
        }
        if (restoring && !completed) return
        val attendees = session.getJSONArray("attendees")
        val phone = video as? PhoneVideo
        val body = if (phone != null) {
            JSONObject().put("film", session.getString("film")).put("attendees", attendees)
                .put("position", phone.resultPosition ?: return)
        } else controls.player?.positionFor(attendees) ?: return
        worker.execute {
            val current = checkpoint ?: return@execute
            if (!current.save(body, completed) { requests.position(requireNotNull(token), it) }) main.post {
                if (!isDestroyed) Toast.makeText(this, "Não foi possível salvar a posição.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun recordEpisode(completed: Boolean = false) {
        val selection = episode ?: return
        val current = controls.player ?: return
        val body = selection.watched(current.currentPosition, current.duration, completed) ?: return

        worker.execute {
            var report = body
            do {
                val saved = runCatching {
                    requests.save("episodio-visto", requireNotNull(token), report)
                }.getOrDefault(false)
                val retry = selection.reportFinished(saved)
                if (saved) return@execute
                if (retry == null) break
                report = retry
            } while (true)
            main.post {
                if (!isDestroyed) Toast.makeText(this, "Não foi possível registrar o episódio.", Toast.LENGTH_LONG).show()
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
        savePosition()
        episode = if (session.has("episode") && id == session.optString("film")) EpisodePlayback(session) else null
        resolve(id, 0, choice)
    }

    private fun resolve(id: String, from: Int, choice: Int?) {
        val selection = episode
        val version = ++generation
        val phone = if (selection == null) video as? PhoneVideo else null
        val target = phone?.switchTarget
        val switching = target != null
        if (!switching) {
            controls.prepared = null
            releaseEpisode()
            video.stopPlayback()
            video.visibility = if (selection == null) View.VISIBLE else View.GONE
            report()
            status.visibility = View.VISIBLE
            status.text = selection?.title ?: "Preparando o filme…"
        }
        val body = selection?.resolve(from) ?: JSONObject().put("film", id).put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
        if (phone != null) {
            body.put("qualities", true)
            if (choice != null && choice > 0) body.put("resolution", choice)
        }
        worker.execute {
            var start = 0
            val source = runCatching {
                val resolved = requests.resolve(requireNotNull(token), body)
                // A rendition change belongs to the same viewing, including its original revisions.
                if (selection == null && !switching) {
                    val saved = requests.position(requireNotNull(token), body)
                    checkpoint = PlaybackCheckpoint(saved)
                    start = saved.getInt("position")
                }
                resolved
            }.getOrNull()
            main.post {
                if (isFinishing || isDestroyed || version != generation) return@post
                if (switching && phone.switchTarget != target) return@post
                val url = source?.optString("url")
                if (source == null || url.isNullOrBlank()) {
                    if (switching) {
                        Toast.makeText(this, "Qualidade indisponível.", Toast.LENGTH_SHORT).show()
                        return@post
                    }
                    if (choice != null && choice > 0) return@post play(id)
                    status.text = if (selection != null) "Episódio indisponível. Escolha outro episódio."
                        else "Filme indisponível. Escolha outro filme."
                    return@post
                }
                if (selection != null) {
                    playEpisode(selection, id, version, url) {
                        val next = source.optInt("next")
                        if (next > from) resolve(id, next, null)
                        else {
                            releaseEpisode()
                            status.visibility = View.VISIBLE
                            status.text = "Não foi possível reproduzir o episódio."
                            report()
                        }
                    }
                    return@post
                }
                if (phone != null) {
                    preparePhone(phone, source, start)
                    return@post
                }
                video.setOnErrorListener { _, _, _ ->
                    if (version != generation) return@setOnErrorListener true
                    controls.prepared = null
                    status.visibility = View.VISIBLE
                    status.text = "Não foi possível reproduzir o filme."
                    report()
                    true
                }
                video.setOnPreparedListener { media ->
                    if (version != generation) return@setOnPreparedListener
                    controls.prepared = LivePlayer(media, id, version)
                    status.text = (0 until films.length()).map { films.getJSONObject(it) }
                        .firstOrNull { it.getString("id") == id }?.getString("title") ?: id
                    restoring = start > 0
                    media.setOnSeekCompleteListener {
                        if (version != generation) return@setOnSeekCompleteListener
                        restoring = false
                        if (!video.isPlaying) savePosition()
                        report()
                    }
                    video.setOnCompletionListener {
                        if (version != generation) return@setOnCompletionListener
                        controls.complete()
                    }
                    if (restoring) video.seekTo(start)
                    video.start()
                    if (isTelevision()) {
                        (application as FinderApplication).reactNativeHost.reactInstanceManager
                            .currentReactContext?.emitDeviceEvent("FinderPlaying", id)
                    }
                    report()
                }
                video.setVideoPath(url)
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

    private fun releaseEpisode() {
        val view = episodeView ?: return
        episodeView = null
        val media = view.player
        view.player = null
        media?.release()
        (view.parent as FrameLayout).removeView(view)
    }

    private fun playEpisode(
        selection: EpisodePlayback, id: String, version: Int, url: String,
        fallback: () -> Unit
    ) {
        val view = selection.plan.episodeView(this)
        val media = view.createEpisodePlayer()
        episodeView = view
        (video.parent as FrameLayout).addView(view, 0, FrameLayout.LayoutParams(-1, -1))
        media.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                if (episodeView === view) selection.plan.selectTracks(media, tracks)
            }

            override fun onPlayerError(error: PlaybackException) {
                if (episodeView !== view) return
                controls.prepared = null
                selection.remember(media)
                fallback()
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (episodeView !== view) return
                if (state == Player.STATE_ENDED) {
                    controls.complete()
                } else if (state == Player.STATE_READY) {
                    val current = controls.episodeReady { LivePlayer(media, id, version) } ?: return
                    if (!isTelevision()) status.visibility = View.GONE
                    main.post(object : Runnable {
                        override fun run() {
                            if (controls.prepared !== current) return
                            recordEpisode()
                            main.postDelayed(this, 1000)
                        }
                    })
                    report()
                }
            }
        })
        selection.open(media, url)
        media.prepare()
    }

    override fun onPause() {
        savePosition()
        super.onPause()
    }

    override fun onStop() {
        // PiP can keep playing after onPause.
        if (::video.isInitialized && video is PhoneVideo) savePosition()
        super.onStop()
        finish()
    }

    override fun onDestroy() {
        ++generation
        main.removeCallbacksAndMessages(null)
        socket.close()
        clearAccess()
        controls.prepared = null
        worker.shutdown()
        releaseEpisode()
        if (::video.isInitialized) video.stopPlayback()
        super.onDestroy()
    }
}
