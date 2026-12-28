package cloud.temestudo.finder

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import okhttp3.WebSocket
import org.json.JSONArray
import org.json.JSONObject

/** A phone this TV remembers. */
internal data class Remote(val id: String, val name: String, val connected: Boolean) {
    companion object {
        fun list(frame: JSONObject): List<Remote> {
            val remotes = frame.optJSONArray("remotes") ?: return emptyList()
            return List(remotes.length()) { remotes.getJSONObject(it) }
                .map { Remote(it.getString("id"), it.getString("name"), it.optBoolean("connected")) }
        }
    }
}

/**
 * The TV's one connection to its phones (#3035), open while Finder is on the screen: in the app and in the player,
 * which borrows it as [Viewing]. The server remembers the phones, so a new connection finds them again. Main thread
 * only.
 */
internal class LiveHost(
    private val context: Context,
    store: () -> FinderStore = { FinderStore(context) },
    factory: WebSocket.Factory = LiveSocket.http,
    /** As in [LiveSocket]. */
    confirm: ((String) -> Unit)? = null,
    /** Hands the app's pages a frame about the phones. */
    private val tell: (JSONObject) -> Unit = { frame ->
        FinderHost.reactContext(context)?.emitDeviceEvent("FinderControl", frame.toString())
    },
    private val clock: () -> Long = SystemClock::elapsedRealtime,
    /** Hands the app's pages what a phone's remote asks of them. */
    page: (event: String, body: String?) -> Unit = { event, body ->
        FinderHost.reactContext(context)?.emitDeviceEvent(event, body)
    },
    private val addresses: () -> List<String> = ::ownAddresses,
) {
    /** The player on the screen: it takes what the phones send it, and what changes about them. */
    internal interface Viewing {
        val attendees: JSONArray
        /** It is on its way out, and takes nothing more. */
        val closing: Boolean get() = false
        fun receive(frame: JSONObject)
    }

    private val main = Handler(Looper.getMainLooper())
    private val store by lazy(store)
    private val socket by lazy { LiveSocket(this.store, factory, confirm ?: { FinderRequests(LiveSocket.http, this.store).confirmAccess(it) }, ::receive) }
    private val again = Runnable(::connect)
    private var wait = FIRST_WAIT
    /** Finder is on the screen. */
    var shown = false
        private set
    private var viewing: Viewing? = null
    private val remote by lazy { TvRemote(context, { if (open) send(it) }, page) }
    @Volatile private var commanded: Long? = null

    /** Someone is chosen in the app's pages, which are up. */
    private var chosen = false
    /** A title a phone sent while no one was (#4924): it starts once someone is, or goes. */
    private var waiting: JSONObject? = null
    private val tooLate = Runnable {
        waiting?.let { answer(it.getString("controller"), "nobody") }
        waiting = null
    }

    private fun dropWaiting(): JSONObject? {
        main.removeCallbacks(tooLate)
        return waiting.also { waiting = null }
    }

    /** The code a phone opened Finder here with (#4924), and until when it is worth giving back. */
    private var call: Pair<String, Long>? = null

    /** A phone's link opened Finder: the server hears its code from this TV, as soon as it listens. */
    fun called(code: String) {
        call = code to clock() + CALL_MS
        if (open) answerCall()
    }

    private fun answerCall() {
        val (code, until) = call ?: return
        call = null
        if (clock() < until) send(JSONObject().put("type", "called").put("code", code))
    }

    /** The server answered this connection. */
    var open = false
        private set
    var remotes: List<Remote> = emptyList()
        private set

    /** Finder came on the screen, or left it. */
    fun onScreen(shown: Boolean) {
        this.shown = shown
        wait = FIRST_WAIT
        if (shown) connect() else disconnect()
    }

    /** This TV entered a Casa. */
    fun signedIn() {
        wait = FIRST_WAIT
        connect()
    }

    private fun connect() {
        main.removeCallbacks(again)
        if (!shown) return
        val token = store.deviceToken() ?: return
        open = false
        // A grant starts with its Casa.
        val household = token.substringBefore('.')
        val hello = JSONObject().put("type", "open").put("household", household).put("accepts", JSONArray(ACCEPTS))
        addresses().ifEmpty { null }?.let { all -> hello.put("near", JSONArray(all.map { placeMark(household, it) })) }
        socket.connect(token, hello.toString())
    }

    private fun disconnect() {
        main.removeCallbacks(again)
        socket.close()
        left()
    }

    private fun left() {
        open = false
        // The phone that sent it takes the TV as gone, and its film goes on there.
        dropWaiting()
        remotes = remotes.map { it.copy(connected = false) }
        remote.phones(false)
    }

    /** [viewing] is on the screen, and its Presentes watch. */
    fun attach(viewing: Viewing) {
        this.viewing = viewing
        // Someone started another here.
        dropWaiting()?.let(::replaced)
        announce()
    }

    /** The player closed; one that took its place keeps the connection. */
    fun detach(viewing: Viewing) {
        if (this.viewing !== viewing) return
        this.viewing = null
        announce()
    }

    private fun announce() {
        if (open) send(JSONObject().put("type", "viewing").put("attendees", viewing?.attendees ?: JSONArray()))
    }

    /** What the player on the screen plays now. */
    fun report(viewing: Viewing, state: JSONObject) {
        if (open && this.viewing === viewing) send(state.fitting())
    }

    /** What a phone asked of the player on the screen, such as a panel (#3765). */
    fun say(viewing: Viewing, frame: JSONObject) {
        if (open && this.viewing === viewing) send(frame)
    }

    /** The server closes a connection over a longer frame: a title with dozens of tracks goes without their names. */
    private fun JSONObject.fitting() = apply { if (toString().length > FRAME_LIMIT) NAMES.forEach(::remove) }

    /** Asks for the code of "Conectar celular": the answer comes as an `invite`. */
    fun invite() = send(JSONObject().put("type", "invite"))

    fun forget(id: String) = send(JSONObject().put("type", "forget").put("remote", id))

    private fun send(message: JSONObject) = socket.send(message.toString())

    /** Says what this TV did with a phone's title (#3037). */
    fun answer(controller: String, answer: String) =
        send(JSONObject().put("type", "title").put("controller", controller).put("answer", answer))

    /** Says to the phone that sent [title] that another one took its place (#4921). */
    fun replaced(title: JSONObject) {
        val controller = title.optString("controller")
        if (controller.isEmpty()) return
        val gave = JSONObject().put("type", "replaced").put("controller", controller)
        for (key in listOf("film", "episodeId", "season", "episode")) if (title.has(key)) gave.put(key, title.get(key))
        send(gave)
    }

    /** Says to a phone that this TV plays its title no more (#3767): it keeps the place from here on. */
    fun letGo(controller: String) = send(JSONObject().put("type", "here").put("controller", controller))

    /** The pages of the app ask through the bridge: `open` for what is known now, `send` for these three only. */
    fun page(action: String, body: String) {
        if (action == "chosen") {
            chosen = body == "yes"
            if (chosen) dropWaiting()?.let(tell)
            return
        }
        if (action == "open") return tell(if (open) phones().put("type", "opened") else JSONObject().put("type", "closed"))
        if (action != "send") return
        val message = JSONObject(body)
        when (message.getString("type")) {
            "invite" -> invite()
            "forget" -> forget(message.getString("remote"))
            "title" -> answer(message.getString("controller"), message.getString("answer"))
        }
    }

    private fun phones() = JSONObject().put("type", "remotes").put("remotes", JSONArray(remotes.map {
        JSONObject().put("id", it.id).put("name", it.name).put("connected", it.connected)
    }))

    /** Whether a phone gave a command in the last minutes: an update waits, and an idle connection never holds one. */
    fun busy() = commanded?.let { clock() - it < BUSY_MS } == true

    private fun receive(frame: JSONObject) {
        when (frame.getString("type")) {
            "opened" -> {
                open = true
                wait = FIRST_WAIT
                remotes = Remote.list(frame)
                tell(frame)
                viewing?.receive(frame)
                // The server starts a connection with nobody watching.
                if (viewing != null) announce()
                remote.phones(remotes.any { it.connected })
                answerCall()
            }
            "remotes" -> {
                remotes = Remote.list(frame)
                // Its phone left, and nobody there waits for it any more.
                if (waiting?.getString("controller")?.let { id -> remotes.none { it.id == id && it.connected } } == true) dropWaiting()
                tell(frame)
                viewing?.receive(frame)
                remote.phones(remotes.any { it.connected })
            }
            "invite" -> controlInvite(frame, context)?.let {
                tell(it)
                viewing?.receive(it)
            }
            // Someone spent the code on the screen (#3035).
            "claimed" -> {
                tell(frame)
                viewing?.receive(frame)
            }
            "closed" -> {
                left()
                tell(frame)
                viewing?.receive(phones())
                // A TV without access connects again when it signs in. One closed with its access intact goes on.
                if (!shown || store.deviceToken() == null) return
                main.postDelayed(again, wait)
                wait = minOf(wait * 2, LAST_WAIT)
            }
            "key", "volume", "text", "submit" -> {
                commanded = clock()
                remote.receive(frame)
            }
            // The page knows who is chosen here, and opens the player. One already open takes another title only once
            // its sender said yes to replacing what is on, and so does the place of one that waits (#4921).
            "title" -> {
                commanded = clock()
                val player = viewing?.takeUnless { it.closing }
                val waits = frame.remove("wait") == true
                val again = waiting?.let { sameSent(it, frame) } == true
                if (waiting != null && !again && !frame.optBoolean("replace")) return answer(frame.getString("controller"), "busy")
                dropWaiting()?.let { if (!again) replaced(it) }
                if (player == null && waits && !chosen) {
                    waiting = frame
                    main.postDelayed(tooLate, WAIT_MS)
                    answer(frame.getString("controller"), "waiting")
                } else if (player == null) tell(frame)
                else if (frame.optBoolean("replace")) player.receive(frame)
                else answer(frame.getString("controller"), "busy")
            }
            // With no player open there is nothing to close.
            "here" -> {
                commanded = clock()
                viewing?.receive(frame) ?: letGo(frame.getString("controller"))
            }
            else -> {
                commanded = clock()
                if (frame.getString("type") == "left" && waiting?.getString("controller") == frame.getString("controller")) dropWaiting()
                viewing?.receive(frame)
            }
        }
    }

    /** The same title from the same phone. */
    private fun sameSent(a: JSONObject, b: JSONObject) =
        listOf("controller", "film", "episodeId").all { a.optString(it) == b.optString(it) }

    companion object {
        /**
         * What this TV takes beyond the first remote (`TV_ACCEPTS`, packages/finder/live.ts). `place`: a title with the
         * place to go on from, which it answers however it comes (#3768). `replace`: a title over whatever the player
         * has (#4921). `wait`: a title while no one is chosen here (#4924). `here`: Ver aqui, closing the
         * player once the phone shows the title (#3767). The others are the player's panels (#3765).
         */
        private val ACCEPTS = listOf("place", "replace", "wait", "here") + RemotePanels.NAMES
        private const val FIRST_WAIT = 3_000L
        private const val LAST_WAIT = 60_000L
        private const val FRAME_LIMIT = 2_000
        private val NAMES = listOf("sourceNames", "audioNames", "subtitleNames")
        /** As `CHOOSER_SECONDS` of `hand-to-tv.ts`, which waits a little longer. */
        private const val WAIT_MS = 2 * 60_000L
        /** As the server's `CALL_LIFETIME`. */
        private const val CALL_MS = 60_000L
        const val BUSY_MS = 5 * 60_000L
        @Volatile private var shared: LiveHost? = null

        /** The app's one connection; none on a phone. */
        fun of(context: Context): LiveHost? {
            if (!context.isTelevision()) return null
            return shared ?: LiveHost(context.applicationContext).also { shared = it }
        }
    }
}
