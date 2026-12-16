package cloud.temestudo.finder

import android.app.Activity
import android.net.ConnectivityManager
import android.net.Network
import android.app.AlertDialog
import android.media.MediaPlayer
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.widget.*
import android.view.View
import android.view.ViewGroup
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import com.facebook.react.bridge.Arguments
import java.util.concurrent.Executors
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject

/** A viewing owns the approvals. Replacing the prepared media keeps that viewing. */
open class ViewingActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    internal open val worker = Executors.newSingleThreadExecutor()
    private val session by lazy { JSONObject(intent.getStringExtra("viewing")!!) }
    private val chooser by lazy { session.optString("chooser", session.getJSONArray("attendees").getString(0)) }
    private val films by lazy { session.optJSONArray("films") ?: org.json.JSONArray() }
    internal open val store by lazy { FinderStore(this) }
    private val token: String? by lazy { store.deviceToken() }
    internal open val requests by lazy { FinderRequests(LiveSocket.http, store) }
    private val socket by lazy { LiveSocket(store, receive = ::receive) }
    private val controllers = mutableMapOf<String, String>()
    private val pending = mutableMapOf<String, AlertDialog>()
    private lateinit var video: VideoView
    private var episodeView: PlayerView? = null
    private lateinit var status: TextView
    private var receiverCode: String? = null
    private data class Source(val data: JSONObject, val url: String, val next: Int, val choices: List<Int>) {
        /** The torrent the app's engine plays for this source; none for a link. */
        val torrent: String? get() = data.optJSONObject("torrent")?.optString("infoHash")?.lowercase()
    }
    /** The engine that plays torrents without debrid; none in a build without it. */
    internal open val torrentEngine: TorrentEngine? by lazy { TorrentEngine.of(this, LiveSocket.http) }
    // Never shut down: a torrent opened after the viewing ended still has to close.
    internal open val torrentWorker: java.util.concurrent.Executor = Executors.newCachedThreadPool()
    /** The torrents this viewing opened and has not closed. */
    private val heldTorrents = mutableSetOf<String>()
    private var prepared: Source? = null
    private val successor get() = prepared?.data?.optJSONObject("nextEpisode")
    private var monitoring: AutoCloseable? = null
    @Volatile private var revoked = false
    private val ended get() = revoked || isFinishing || isDestroyed
    private var resolution = 0
    private var generation = 0
    private val ready = ReadyPlayer()
    private val nextEpisode = NextEpisode(this, main, ::report)
    private val controls = ViewingControls(::savePosition) {
        remember()
        refreshControls()
        report()
    }
    private var connected = false
    private var episode: EpisodePlayback? = null
    private lateinit var sourceButton: Button
    private var chrome: PlaybackChrome? = null
    private var transport: View? = null
    private val hideTransport = Runnable {
        if (sidebar == null && controls.player?.isPlaying == true && !nextEpisode.offered) {
            transport?.visibility = View.INVISIBLE
            status.visibility = View.INVISIBLE
        }
    }
    private fun refreshControls() {
        val panel = chrome ?: return
        controls.prepared?.let { panel.update(it, controls.player != null) }
    }

    private fun showTransport() {
        val panel = transport ?: return
        refreshControls()
        panel.visibility = View.VISIBLE
        status.visibility = View.VISIBLE
        main.removeCallbacks(hideTransport)
        main.postDelayed(hideTransport, 4000)
    }
    private var offlineTracks: LiveTracks? = null
    private var choices = emptyList<Int>()
    private var active = 0
    private var position = 0
    private var playing = true
    private var titleId = ""
    private var filmTitle: String? = null
    private val plan by lazy { session.optJSONObject("playbackProfile")?.let { FinderPlaybackPlan.of(it) } }

    private fun chooseSource() {
        if (replacing) return
        val version = generation
        val alternatives = choices.filter { it != active }
        if (alternatives.isEmpty()) return resolve(titleId, 0)
        AlertDialog.Builder(this).setTitle("Trocar fonte")
            .setItems(alternatives.map { "Fonte $it" }.toTypedArray()) { _, index ->
                if (!replacing && generation == version) resolve(titleId, alternatives[index] - 1)
            }.show().styleOptions()
    }

    private fun remember() {
        val current = controls.player ?: return
        val selection = episode
        if (selection != null) selection.remember(current)
        else {
            if (!restoring) position = current.currentPosition
            playing = current.isPlaying
        }
    }

    private var download: Download? = null
    private var completion: Long? = null
    private var lastPosition: Int? = null
    private var ratePrevious: Button? = null

    private fun saveDownload(phone: PhoneVideo, done: Boolean) {
        val item = download ?: return
        val ms = phone.resultPosition ?: return
        if (done || (phone.duration > 0 && ms * 10L >= phone.duration * 9L)) {
            if (completion != null) return
            val at = System.currentTimeMillis()
            lastPosition = null
            completion = at
            store.record(item, 0, true, at = at)
        } else if (phone.canSwitch && ms != lastPosition) {
            completion = null
            lastPosition = ms
            store.record(item, ms)
        }
    }

    private fun offerDownload(phone: PhoneVideo, person: String, current: Download) {
        val library = store.libraryIfUnlocked(person) ?: return finish()
        val next = library.filter { it.show == current.show &&
            (it.season > current.season || it.season == current.season && it.number > current.number) }
            .minWithOrNull(compareBy({ it.season }, { it.number })) ?: return
        nextEpisode.show("T${next.season}E${next.number}", !paused && store.autoplay(person)) {
            if (!ended) playDownload(phone, person, next.id)
        }
    }

    private fun playDownload(phone: PhoneVideo, person: String, film: String) {
        val current = store.libraryIfUnlocked(person)?.firstOrNull { it.id == film } ?: return finish()
        val file = store.localFile(person, current.id) ?: return finish()
        status.visibility = View.GONE
        sidebar?.dismiss()
        phone.title.text = current.title
        download = current
        lastPosition = null
        completion = null
        phone.prepare(JSONObject().put("url", file.absolutePath), 0, ready = { _, media ->
            offlineTracks = LiveTracks(media)
            runCatching { store.localPlan(person)?.applyTo(media) }
        }, complete = {
            saveDownload(phone, true)
            val at = completion
            if (!ended && current.show != null) offerDownload(phone, person, current)
            if (at != null && !ended && store.deviceToken() != null && store.member(person)) {
                fun rate() {
                    AlertDialog.Builder(this).setTitle("Sua nota · ${current.title}")
                        .setItems(Array(10) { "Nota ${it + 1}" }) { _, i ->
                            store.record(current, 0, true, i + 1, at)
                            ratePrevious?.visibility = View.GONE
                        }
                        .setNegativeButton("Sem nota", null).show().styleOptions()
                }
                if (!nextEpisode.offered) rate()
                else {
                    val button = ratePrevious ?: Button(this).also {
                        ratePrevious = it
                        phone.addSourceButton(it)
                    }
                    button.text = "Avaliar episódio anterior"
                    button.isAllCaps = false
                    button.visibility = View.VISIBLE
                    button.setOnClickListener { nextEpisode.cancelCountdown(); phone.pause(); rate() }
                }
            }
        }) {
            status.text = "Não foi possível reproduzir o filme baixado."
            status.visibility = View.VISIBLE
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val offline = !isTelevision() && session.optBoolean("offline")
        if (!offline) {
            // Source replacements share the same viewers and grant for the entire activity.
            monitoring = store.monitor(token ?: return finish(), session) {
                revoked = true
                runOnUiThread { if (!isDestroyed && !isFinishing) finish() }
            } ?: return finish()
            getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(network)
        }
        status = TextView(this).apply { textToken(R.dimen.finder_text_title_m); setTextColor(token(R.color.finder_mark)) }
        if (!isTelevision()) {
            if (!session.has("film")) return finish()
            WindowCompat.getInsetsController(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
            val film = session.getString("film")
            val phone = PhoneVideo(this, episode = { episodeView }, allowed = { offline || !ended }, changed = { phone ->
                if (offline && phone.isPlaying) nextEpisode.clear()
                if (controls.prepared != null) {
                    if (phone.isPlaying) controls.replay()
                    position = phone.resultPosition ?: position
                    playing = phone.isPlaying
                }
            }, save = ::savePosition)
            phone.showTracks = ::showTracks
            phone.showDetails = ::showDetails
            video = phone
            val layout = phone.screen(online = !offline) { choice ->
                if (controls.player != null && !replacing && choice != prepared?.data?.optInt("resolution"))
                    resolve(titleId, 0, choice)
            }
            layout.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            setContentView(layout)
            if (offline) {
                playDownload(phone, session.getString("person"), film)
                return
            }
            sourceButton = Button(this).apply {
                isAllCaps = false
                setOnClickListener { chooseSource() }
            }
            phone.addSourceButton(sourceButton)
            play(film)
            return
        }
        val layout = FrameLayout(this).apply { setBackgroundColor(token(R.color.finder_canvas)) }
        video = VideoView(this)
        layout.addView(video, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        val panel = PlaybackChrome(this, status) { value ->
            if (!replacing && !restoring) controls.player?.seekTo(value)
        }
        panel.tools.playbackTools(::showTracks, ::showDetails)
        chrome = panel
        transport = panel
        val actions = panel.actions
        fun button(label: String, action: () -> Unit) = Button(this).apply {
            text = label
            isAllCaps = false
            setOnClickListener { action() }
            actions.addView(this)
        }
        button("−10 s") { seek(-10000) }.skipButton(false)
        val playPause = controls.playPauseButton(this, nextEpisode::clear) { !replacing }
        panel.attachToggle(playPause)
        actions.addView(playPause)
        playPause.requestFocus()
        button("+10 s") { seek(10000) }.skipButton(true)
        actions.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        sourceButton = button("Fonte") { chooseSource() }.apply { visibility = View.GONE }
        button("Opções") { playbackOptions() }
        val receiver = session.optBoolean("target")
        for (i in 4 until actions.childCount) (actions.getChildAt(i) as Button).cinemaStyle()
        layout.addView(panel, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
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

    private var sidebar: android.app.Dialog? = null

    private fun showTracks() {
        if (ended || replacing) return
        val player = controls.player
        val tracks = offlineTracks
        val options = mutableListOf<Pair<String, () -> Unit>>()
        player?.trackOptions(options, ::report)
        tracks?.options(options) {}
        val title = "Áudio e legendas"
        if (options.isEmpty()) return present(detailsPanel(title, "", null, "Esta fonte não oferece outras faixas de áudio ou legendas."))
        val dialog = AlertDialog.Builder(this).setTitle(title)
        dialog.setItems(options.map { it.first }.toTypedArray()) { _, index ->
            if (!ended && player === controls.player && tracks === offlineTracks && !replacing) options[index].second()
        }
        present(dialog.show().also { it.styleOptions() })
    }

    private fun present(dialog: android.app.Dialog) {
        sidebar?.dismiss()
        sidebar = dialog
        dialog.setOnDismissListener {
            if (sidebar === dialog) {
                sidebar = null
                if (!ended) {
                    showTransport()
                    (video as? PhoneVideo)?.showBar()
                }
            }
        }
    }

    private fun showDetails() {
        val local = download
        val original = titleId == session.optString("film") && local == null
        val card = (if (original) session.optJSONObject("details") else null)
            ?: (0 until films.length()).asSequence().map { films.getJSONObject(it) }.firstOrNull { it.optString("id") == titleId }
        val title = local?.title ?: filmTitle ?: card?.optString("title")?.takeIf { it.isNotBlank() }
            ?: (if (original) session.optString("title") else "").ifBlank { episode?.title ?: status.text.toString() }
        val subtitle = if (local?.show != null) "T${local.season}E${local.number}" else episode?.title?.takeUnless { it == title }
        val genres = card?.optJSONArray("genres")
        val facts = listOfNotNull(
            card?.optInt("year")?.takeIf { it > 0 }?.toString(),
            card?.optInt("runtimeMinutes")?.takeIf { it > 0 }?.let { "$it min" },
            card?.optDouble("imdbRating")?.takeIf { it > 0 }?.let { "IMDb $it" },
            (local?.quality ?: prepared?.data?.optInt("resolution"))?.takeIf { it > 0 }?.let { "${it}p" },
            if (local != null) "Offline" else active.takeIf { it > 0 }?.let { "Fonte $it" },
            genres?.let { (0 until it.length()).joinToString(" · ") { i -> genres.getString(i) } }
        ).joinToString(" · ")
        present(detailsPanel(title, facts, subtitle, card?.optString("synopsis")?.takeUnless { it == "null" }))
    }

    private fun playbackOptions() {
        val player = controls.prepared
        if (replacing || restoring) return
        val options = mutableListOf<Pair<String, () -> Unit>>()
        val code = receiverCode
        if (code != null) options.add("Controles conectados · TV $code" to ::disconnect)
        if (player != null && successor != null) options.add("Próximo episódio" to { play(titleId, successor) })
        if (player != null && choices.size > 1) options.add("Fonte $active · Trocar" to ::chooseSource)
        val data = prepared?.data
        val qualities = if (player == null) null else data?.optJSONArray("qualities")
        if (qualities != null) for (index in 0 until qualities.length()) {
            val value = qualities.optInt(index)
            if (value > 0 && value != data?.optInt("resolution"))
                options.add("Qualidade · ${value}p" to { resolve(titleId, 0, value) })
        }
        if (options.isEmpty()) {
            val message = if (session.optBoolean("target")) "TV sem conexão com os controles." else "Sem outras opções nesta fonte."
            return Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        }
        AlertDialog.Builder(this).setTitle("Opções de reprodução")
            .setItems(options.map { it.first }.toTypedArray()) { _, index ->
                if (controls.prepared === player && !replacing) options[index].second()
            }.show().styleOptions()
    }

    private fun seek(delta: Int) {
        if (replacing) return
        controls.player?.let { it.seekTo(it.currentPosition + delta) }
    }

    private fun connect() {
        if (ended) return
        val hello = JSONObject().put("type", "host").put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
        socket.connect(requireNotNull(token), hello.toString())
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
            if (transport != null && !nextEpisode.offered && event.keyCode in listOf(
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT,
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
                val hidden = transport?.visibility != View.VISIBLE
                showTransport()
                if (hidden) {
                    transport?.findViewWithTag<Button>("toggle")?.requestFocus()
                    return true
                }
            }
            if (event.keyCode == KeyEvent.KEYCODE_MEDIA_NEXT && nextEpisode.offered) {
                nextEpisode.start()
                return true
            }
            if (event.keyCode == KeyEvent.KEYCODE_BACK && nextEpisode.counting) {
                nextEpisode.cancelCountdown()
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private var exhausted = false
    private val acceptsStart get() = generation == 0 || (isTelevision() && controls.player == null &&
        (exhausted || (controls.prepared != null && successor == null)))

    internal fun state(): JSONObject =
        when {
            acceptsStart -> ready.state(generation)
            replacing || restoring -> JSONObject().put("type", "idle")
            nextEpisode.offered && controls.prepared != null ->
                requireNotNull(controls.prepared).state().put("playing", false).put("countdown", nextEpisode.counting)
                    .also { episode?.report(it) }
            else -> controls.state().also {
                if (controls.player != null) {
                    it.put("sources", org.json.JSONArray(choices))
                    episode?.report(it)
                    episodeView?.player?.let { media -> it.put("playing", media.isPlaying) }
                    if (successor != null) it.put("hasNext", true)
                }
            }
        }

    internal open fun report() {
        if (!ended && connected) socket.send(state().toString())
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
            .setItems(entries.map { it.second }.toTypedArray()) { _, i -> decision(entries[i].first, false) }.show().styleOptions()
    }

    private fun clearAccess() {
        connected = false
        receiverCode = null
        pending.values.forEach { it.dismiss() }
        pending.clear()
        controllers.clear()
    }

    internal fun receive(frame: JSONObject) {
        if (ended) return
        val id = frame.optString("controller")
        when (frame.getString("type")) {
            "hosting" -> {
                connected = true
                receiverCode = frame.getString("id").takeLast(4).uppercase()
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
                    }.setOnCancelListener { pending.remove(id); decision(id, false) }.show().cinemaDialog()
            }
            "start" -> if (acceptsStart) ready.accept(frame, generation)?.let { play(it, castEpisode(frame)) }
            "source" -> {
                val player = controls.player ?: return
                val choice = frame.optInt("value")
                if (!replacing && choice in choices && player.consume(frame)) {
                    if (choice != active) resolve(titleId, choice - 1) else report()
                }
            }
            "next", "cancel", "replace" -> {
                val player = controls.prepared ?: return
                if (replacing || restoring || !player.consume(frame)) return
                when (frame.getString("type")) {
                    "replace" -> play(frame.getString("film"), castEpisode(frame))
                    "cancel" -> if (nextEpisode.counting) nextEpisode.cancelCountdown()
                    "next" -> if (nextEpisode.offered) nextEpisode.start()
                        else if (controls.player != null) play(titleId, successor ?: return)
                }
            }
            "left" -> { pending.remove(id)?.dismiss(); controllers.remove(id) }
            "closed" -> {
                clearAccess()
                if (!frame.optBoolean("revoked")) main.postDelayed(::connect, 3000)
            }
            else -> if (!replacing) controls.receive(frame)
        }
    }

    private val retries = PlaybackRetries()
    private var checkpoint: PlaybackCheckpoint? = null
    private var restoring = false
    private var replacing = false

    private fun savePosition(completed: Boolean = false) = checkpointPosition(completed, null)

    private fun checkpointPosition(completed: Boolean, after: ((Boolean) -> Unit)?) {
        if (revoked || !::video.isInitialized) return
        if (session.optBoolean("offline")) return saveDownload(video as PhoneVideo, completed)
        if (monitoring == null) return
        if (restoring && !completed) return
        val attendees = session.getJSONArray("attendees")
        val phone = video as? PhoneVideo
        val selection = episode
        val body = if (selection != null) {
            selection.sample(controls.player?.currentPosition ?: return)
        } else if (phone != null) {
            JSONObject().put("film", session.getString("film")).put("attendees", attendees)
                .put("position", phone.resultPosition ?: return)
        } else controls.player?.positionFor(attendees) ?: return
        val current = checkpoint ?: return
        body.put("chooser", chooser)
        val done = completed || reachedCredits()
        worker.execute {
            if (revoked) return@execute
            val saved = current.save(body, done) { requests.position(requireNotNull(token), it) }
            if (!saved || after != null) main.post {
                if (!ended) after?.invoke(saved)
                if (!saved && !ended) Toast.makeText(this, "Não foi possível salvar a posição.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun reachedCredits(): Boolean {
        val current = controls.player ?: return false
        return episode != null && current.duration > 0 && current.currentPosition * 10L >= current.duration * 9L
    }

    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            main.post {
                if (ended) return@post
                if (!replacing && episode != null && controls.player != null) savePosition()
                worker.execute { retryPositions() }
            }
        }
    }

    private fun retryPositions() {
        if (!revoked) retries.retry(history = {
            !revoked && requests.save("episodio-visto", requireNotNull(token), it)
        }) {
            check(!revoked)
            requests.position(requireNotNull(token), it)
        }
    }

    private fun replace(current: LivePlayer, film: String, item: JSONObject?) {
        if (checkpoint == null || restoring || replacing) return
        val request = ++resolution
        replacing = true
        val resume = current.isPlaying
        if (resume) current.pause()
        report()
        checkpointPosition(false) { saved ->
            if (request != resolution || controls.player !== current) return@checkpointPosition
            replacing = false
            if (saved) beginTitle(film, item)
            else {
                if (resume) current.start()
                report()
            }
        }
    }

    private fun castEpisode(frame: JSONObject): JSONObject? {
        if (!frame.has("episodeId")) return null
        val season = frame.getInt("season")
        val number = frame.getInt("episode")
        return JSONObject().put("episode", frame.getString("episodeId")).put("season", season)
            .put("number", number).put("title", frame.optString("episodeTitle", frame.getString("film")))
            .put("code", "T${season}E$number")
    }

    private fun play(id: String, item: JSONObject? = session.optJSONObject("episode")?.takeIf { id == session.optString("film") }) {
        if (ended || replacing) return
        val current = controls.player
        if (current != null) return replace(current, id, item)
        beginTitle(id, item)
    }

    private fun beginTitle(id: String, item: JSONObject?) {
        replacing = false
        checkpoint?.let { previous ->
            worker.execute {
                if (revoked) return@execute
                previous.flush { requests.position(requireNotNull(token), it) }
                retries.retire(previous)
            }
        }
        sidebar?.dismiss()
        titleId = id
        chrome?.reset()
        filmTitle = if (item == null && isTelevision()) {
            (0 until films.length()).asSequence().map { films.getJSONObject(it) }
                .firstOrNull { it.getString("id") == id }?.getString("title")
        } else null
        controls.prepared = null
        checkpoint = null
        position = 0
        playing = true
        active = 0
        choices = emptyList()
        episode = item?.let {
            EpisodePlayback(JSONObject(session.toString()).put("film", id).put("episode", it))
        }
        (video as? PhoneVideo)?.title?.text = episode?.title ?: session.optString("title")
        resolve(id, 0, session.optInt("resolution").takeIf { it > 0 })
    }

    private fun resolve(id: String, from: Int, choice: Int? = null) {
        if (ended) return
        nextEpisode.clear()
        val request = ++resolution
        val phone = video as? PhoneVideo
        val target = phone?.switchTarget
        sourceButton.visibility = View.GONE
        if (controls.prepared == null) {
            showTransport()
            stopSource()
            status.visibility = View.VISIBLE
            status.text = episode?.title ?: "Preparando o filme…"
        }
        val body = episode?.resolve(from) ?: JSONObject().put("film", id).put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
            .put("from", from)
        body.put("chooser", chooser).put("sources", true)
        if (episode != null) body.put("successor", true)
        else if (phone == null && filmTitle == null) body.put("title", true)
        body.put("qualities", true)
        if (choice != null) body.put("resolution", choice)
        if (torrentEngine != null) body.put("torrents", true)
        fun accept(response: JSONObject?) {
            val source = response?.let { runCatching { parseSource(it) }.getOrNull() }
                ?.takeIf { it.next > from }
            if (source != null) {
                remember()
                load(id, source, if (controls.prepared != null) prepared else null)
            } else {
                if (controls.prepared == null) {
                    if (choice != null) return resolve(id, 0)
                    active = 0
                    exhausted = true
                    report()
                    status.text = when (response?.optString("error")) {
                        "torrent_only" -> "Sem Real-Debrid na Casa, este título toca por torrent, e esta versão do app não reproduz torrents."
                        "preparing" -> "O Real-Debrid está preparando o arquivo. Tente novamente em instantes."
                        "invalid_key" -> "A chave do Real-Debrid foi recusada. Atualize a chave na Casa."
                        "provider_denied" -> "O Real-Debrid recusou o acesso da conta ou da rede."
                        "provider_unavailable" -> "O Real-Debrid não respondeu. Tente novamente."
                        "addon_unavailable" -> "As fontes de torrent não responderam. Tente novamente."
                        "engine_unavailable" -> "Não foi possível iniciar o torrent neste aparelho."
                        "no_source" -> "Nenhuma fonte disponível para este título."
                        "age_rating" -> "Este título passa da classificação do perfil infantil."
                        else -> if (episode == null) "Não foi possível reproduzir o filme." else "Não foi possível reproduzir o episódio."
                    }
                    sourceButton.text = if (choices.size > 1) "Trocar fonte" else "Tentar novamente"
                } else unavailable()
                sourceButton.visibility = if (controls.prepared == null || choices.size > 1) View.VISIBLE else View.GONE
            }
        }
        requestSource(body) { response ->
            if (ended || request != resolution) return@requestSource
            if (target != null && phone.switchTarget != target) return@requestSource
            val torrent = response?.optJSONObject("torrent")
            if (torrent == null || response.has("url")) return@requestSource accept(response)
            openTorrent(response, torrent) { opened ->
                if (ended || request != resolution) return@openTorrent false
                if (target != null && phone.switchTarget != target) return@openTorrent false
                when (opened) {
                    is JSONObject -> accept(opened)
                    is EngineUnavailable -> accept(JSONObject().put("error", "engine_unavailable"))
                    // A dead torrent: the next source may have peers.
                    else -> resolve(id, response.getInt("next"))
                }
                opened is JSONObject
            }
        }
    }

    /**
     * Opens the torrent in the app's engine, off the main thread (metadata can take a while), and
     * hands [done] the response with the local URL the player reads, or the failure. [done] says
     * whether the viewing still wants this torrent; when it does not, the torrent closes.
     */
    private fun openTorrent(response: JSONObject, torrent: JSONObject, done: (Any) -> Boolean) {
        val engine = torrentEngine
        if (engine == null) {
            done(EngineUnavailable())
            return
        }
        if (controls.prepared == null) {
            status.visibility = View.VISIBLE
            status.text = "Conectando ao torrent…"
        }
        torrentWorker.execute {
            val url = runCatching { engine.open(torrent) }
            main.post {
                if (url.isSuccess) heldTorrents += torrent.getString("infoHash").lowercase()
                val opened: Any = url.map { JSONObject(response.toString()).put("url", it) }.getOrElse { it }
                if (!done(opened) && url.isSuccess) releaseTorrents(keep = prepared?.torrent)
            }
        }
    }

    /** Closes every torrent this viewing holds except [keep], the one on screen. */
    private fun releaseTorrents(keep: String?) {
        val engine = torrentEngine ?: return
        val closing = heldTorrents.filter { it != keep }
        if (closing.isEmpty()) return
        heldTorrents.removeAll(closing.toSet())
        torrentWorker.execute { closing.forEach(engine::close) }
    }

    private fun parseSource(response: JSONObject): Source {
        val url = response.getString("url")
        val next = response.getInt("next")
        val values = if (response.has("sources")) response.getJSONArray("sources") else null
        val numbers = if (values == null) listOf(next) else List(values.length()) { values.getInt(it) }
        require(url.toHttpUrlOrNull() != null && next in numbers && numbers.all { it > 0 })
        return Source(response, url, next, numbers)
    }

    private fun unavailable() {
        Toast.makeText(this, "Fonte indisponível.", Toast.LENGTH_SHORT).show()
    }

    private fun completePlayback() {
        if (replacing) return
        // A pending source choice belongs to this run, not to a later replay.
        ++resolution
        position = 0
        playing = true
        if (!isTelevision() && choices.size > 1) sourceButton.visibility = View.VISIBLE
        // The offer reports the same episode immediately. An interim idle would dismiss the sender confirmation.
        showTransport()
        controls.complete(reportIdle = episode == null || successor == null)
        refreshControls()
    }

    private fun stopSource() {
        exhausted = false
        ++generation
        replacing = false
        restoring = false
        controls.prepared = null
        prepared = null
        releaseEpisode()
        video.stopPlayback()
        video.visibility = if (episode == null) View.VISIBLE else View.GONE
        report()
    }

    private fun load(id: String, source: Source, previous: Source?) {
        val phone = (video as? PhoneVideo)?.takeIf { episode == null }
        if (controls.prepared != null) {
            if (phone == null) stopSource()
            else {
                ++generation
                controls.prepared = null
            }
        }
        val version = generation
        val next = source.next
        choices = source.choices
        // Prepared media can still fail before rendering a single frame.
        var rollback = previous.takeIf { phone == null }
        fun failed() {
            if (ended || version != generation || replacing) return
            ++resolution
            val restore = rollback
            controls.prepared = null
            prepared = null
            releaseTorrents(keep = restore?.torrent)
            report()
            main.post {
                if (version != generation || ended) return@post
                if (restore == null && source.data.optBoolean("manualFallback")) {
                    stopSource()
                    active = next
                    status.visibility = View.VISIBLE
                    status.text = "Não foi possível abrir este arquivo. Escolha outra fonte ou tente novamente."
                    sourceButton.visibility = View.VISIBLE
                    sourceButton.text = if (choices.size > 1) "Trocar fonte" else "Tentar novamente"
                    showTransport()
                } else if (restore == null) resolve(id, next)
                else {
                    unavailable()
                    stopSource()
                    load(id, restore, null)
                }
            }
        }
        fun ready(current: LivePlayer, actual: Source = source) {
            prepared = actual
            releaseTorrents(keep = actual.torrent)
            active = actual.next
            sourceButton.text = "Fonte $active · Trocar"
            sourceButton.visibility = if (!isTelevision() && choices.size > 1) View.VISIBLE else View.GONE
            controls.prepared = current
            showTransport()
            if (!isTelevision()) status.visibility = View.GONE
            var credits = false
            main.postDelayed(object : Runnable {
                override fun run() {
                    if (ended || controls.prepared !== current) return
                    chrome?.update(current, controls.player != null)
                    remember()
                    val reached = reachedCredits()
                    if (reached && !credits) savePosition()
                    credits = reached
                    main.postDelayed(this, 1000)
                }
            }, 1000)
        }
        val selection = episode
        if (selection != null) {
            playEpisode(selection, id, version, source, { ready(it) }, ::failed) { rollback = null }
            return
        }
        if (phone != null) {
            phone.prepare(source.data, position, playing, { data, media ->
                if (ended || version != generation) return@prepare
                val actual = parseSource(data)
                choices = actual.choices
                runCatching { plan?.applyTo(media) }
                ready(LivePlayer(media, id, version, actual.next), actual)
            }, ::completePlayback, {
                ++resolution
                controls.prepared = null
                sourceButton.visibility = View.GONE
            }, ::failed)
            return
        }
        video.setOnErrorListener { _, _, _ ->
            failed()
            true
        }
        video.setOnPreparedListener { media ->
            if (ended || version != generation) return@setOnPreparedListener
            runCatching { plan?.applyTo(media) }
            media.setOnInfoListener { _, what, _ ->
                if (!ended && version == generation && what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) rollback = null
                false
            }
            ready(LivePlayer(media, id, version, next))
            if (filmTitle == null) filmTitle = source.data.optString("title").takeIf { it.isNotBlank() }
            status.text = filmTitle ?: id
            (application as? FinderApplication)?.reactNativeHost?.reactInstanceManager
                ?.currentReactContext?.emitDeviceEvent("FinderPlaying", Arguments.createMap().apply {
                    putString("id", id)
                    putString("title", filmTitle)
                })
            restoring = position > 0
            media.setOnSeekCompleteListener {
                if (ended || version != generation) return@setOnSeekCompleteListener
                restoring = false
                remember()
                if (controls.player?.isPlaying == false) savePosition()
                report()
            }
            video.setOnCompletionListener {
                if (!ended && version == generation) completePlayback()
            }
            if (position == 0) report()
        }
        video.setVideoPath(source.url)
        if (position > 0) video.seekTo(position)
        if (playing) video.start()
    }

    internal open fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
        val request = resolution
        val restore = checkpoint == null
        worker.execute {
            if (revoked) return@execute
            var saved: JSONObject? = null
            val source = runCatching {
                val resolved = requests.resolve(requireNotNull(token), body)
                if (restore) retryPositions()
                if (restore && !revoked) saved = requests.position(requireNotNull(token), body)
                resolved
            }.getOrElse { if (it is PlaybackFailure) JSONObject().put("error", it.reason) else null }
            main.post {
                if (ended || request != resolution) return@post
                saved?.let {
                    position = it.getInt("position")
                    episode?.restore(position)
                    checkpoint = PlaybackCheckpoint(it, retries)
                }
                done(source)
            }
        }
    }

    override fun onPictureInPictureModeChanged(active: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(active, config)
        if (::video.isInitialized) (video as? PhoneVideo)?.pictureMode(active)
    }

    override fun finish() {
        if (isFinishing) return
        val phone = if (::video.isInitialized) video as? PhoneVideo else null
        phone?.takeUnless { revoked || session.optBoolean("offline") }?.resultPosition?.let { position ->
            val state = JSONObject().put("film", session.getString("film"))
                .put("person", chooser)
                .put("position", position)
            if (phone.resolution > 0) state.put("resolution", phone.resolution)
            setResult(RESULT_OK, Intent().putExtra("playback", state.toString()))
        }
        if (download != null && !paused) savePosition()
        if (monitoring != null) {
            if (!paused) savePosition()
            monitoring?.close()
            monitoring = null
            ++resolution
            if (::video.isInitialized) {
                stopSource()
                (video.parent as? ViewGroup)?.removeView(video)
            }
        }
        super.finish()
    }

    private fun releaseEpisode() {
        val view = episodeView ?: return
        episodeView = null
        (video as? PhoneVideo)?.qualities(emptyList(), 0)
        val media = view.player
        view.player = null
        media?.release()
        (view.parent as FrameLayout).removeView(view)
    }

    private fun playEpisode(
        selection: EpisodePlayback, id: String, version: Int, source: Source, ready: (LivePlayer) -> Unit,
        fallback: () -> Unit, rendered: () -> Unit
    ) {
        val view = selection.plan.episodeView(this)
        val media = view.createEpisodePlayer()
        episodeView = view
        val phone = video as? PhoneVideo
        if (phone != null) view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener {
            if (it == View.VISIBLE) phone.showBar()
        })
        (video.parent as FrameLayout).addView(view, 0, FrameLayout.LayoutParams(-1, -1))
        var initialized = false
        media.addListener(object : Player.Listener {
            override fun onRenderedFirstFrame() {
                if (!ended && episodeView === view) rendered()
            }

            override fun onTracksChanged(tracks: Tracks) {
                if (ended || episodeView !== view) return
                if (!initialized && tracks.groups.isNotEmpty()) {
                    initialized = true
                    selection.selectTracks(media, tracks)
                }
                report()
            }

            override fun onPlayerError(error: PlaybackException) {
                if (ended || episodeView !== view) return
                remember()
                fallback()
            }

            override fun onEvents(player: Player, events: Player.Events) {
                if (ended || episodeView !== view || replacing) return
                if (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED)) phone?.refreshAction()
                if (events.contains(Player.EVENT_IS_PLAYING_CHANGED) ||
                    events.contains(Player.EVENT_POSITION_DISCONTINUITY)) report()
                if (player.playbackState == Player.STATE_READY && !player.playWhenReady &&
                    (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED) || events.contains(Player.EVENT_POSITION_DISCONTINUITY) ||
                        events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED))) savePosition()
            }

            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                if (!ended && episodeView === view && reason == Player.DISCONTINUITY_REASON_SEEK)
                    nextEpisode.clear()
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (ended || episodeView !== view) return
                if (state == Player.STATE_BUFFERING) nextEpisode.clear()
                if (state == Player.STATE_ENDED) {
                    if (controls.player == null || replacing) return
                    completePlayback()
                    val next = source.data.optJSONObject("nextEpisode") ?: return
                    val autoplay = !paused && session.getJSONObject("playbackProfile").optBoolean("autoplay", true)
                    nextEpisode.show(next.getString("code"), autoplay) {
                        if (!ended && episodeView === view) {
                            play(id, next)
                        }
                    }
                } else if (state == Player.STATE_READY) {
                    nextEpisode.clear()
                    val current = controls.episodeReady { LivePlayer(media, id, version, source.next) } ?: return
                    ready(current)
                    phone?.qualities(source.data)
                    phone?.refreshAction()
                    if (reachedCredits()) savePosition()
                    report()
                }
            }
        })
        selection.open(media, source.url)
        media.prepare()
    }

    private var paused = false

    override fun onResume() {
        super.onResume()
        paused = false
    }

    override fun onPause() {
        paused = true
        if (nextEpisode.counting) nextEpisode.cancelCountdown()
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
        sidebar?.dismiss()
        nextEpisode.clear()
        monitoring?.close()
        ++generation
        main.removeCallbacksAndMessages(null)
        runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(network) }
        socket.close()
        clearAccess()
        controls.prepared = null
        worker.shutdown()
        releaseEpisode()
        if (::video.isInitialized) video.stopPlayback()
        releaseTorrents(keep = null)
        super.onDestroy()
    }
}
