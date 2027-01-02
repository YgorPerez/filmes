package cloud.temestudo.finder

import android.os.Handler
import android.os.Looper
import android.util.Log
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.util.concurrent.Executor

/** Sender disconnects do not own playback. A returning browser hears the live player; session stop cancels even a pending trade. */
internal class CastReceiver(
    private val client: OkHttpClient,
    private val worker: Executor,
    private val sendTo: (String, JSONObject) -> Unit,
    private val launch: (CastViewing) -> Unit,
    private val close: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var current: CastViewing? = null
    private var pending: JSONObject? = null
    private var detached = false
    private var resume: String? = null
    private var stopped = false
    val playing get() = current != null

    var sender: String? = null
        private set

    fun hello() {
        if (!detached) sender?.let { hello(it) }
    }

    private fun hello(id: String, pendingResume: String? = null) {
        sendTo(id, CastChannel.options())
        sendTo(id, JSONObject().put("type", "screen").put("at", "player"))
        // A launch may have committed just before its answer was lost.
        // A trade still in flight will send its own answer.
        if (pendingResume != null && pending == null) {
            answer(if (playing && pendingResume == resume) "opening" else "declined", to = id)
        }
        current?.refresh() ?: sendTo(id, JSONObject().put("type", "idle"))
    }

    fun disconnected(id: String) {
        if (sender != id) return
        pending = null
        detached = playing
        if (!playing) sender = null
    }

    fun hear(id: String, message: String) {
        if (stopped || id.isBlank()) return
        val frame = runCatching { JSONObject(message) }.getOrElse {
            Log.w("FinderCast", "Frame: ${it.kind()}")
            return
        }
        // Only the page holding this viewing's private return token can
        // migrate to a new Cast sender id. Never trade another grant here.
        val pendingResume = frame.opt("pendingResume") as? String
        if (detached) {
            if (frame.optString("type") != "hello") return
            if (resume != null && resume != frame.optString("resume") && resume != pendingResume) return
            if (resume == null && sender != id) return
            sender = id
            detached = false
            current?.channel?.reconnect()
        }
        if (sender != null && sender != id) return
        when (frame.optString("type")) {
            "hello" -> hello(id, pendingResume)
            "title" -> {
                sender = id
                if (pending != null || (playing && frame.opt("replace") != true)) return answer("busy")
                val token = frame.optString("resume").takeIf { it.matches(Regex("[a-f0-9]{32}")) }
                if (playing && resume != null && (token == null || token == resume)) return answer("declined")
                pending = frame
                worker.execute {
                    val grant = runCatching { CastGrant.open(client, frame) }
                        .onFailure { Log.w("FinderCast", "Trade: ${it.kind()}") }.getOrNull()
                    main.post { open(frame, grant, token) }
                }
            }
            else -> current?.channel?.command(frame)
        }
    }

    private fun send(frame: JSONObject) {
        if (!detached) sender?.let { sendTo(it, frame) }
    }

    private fun answer(answer: String, launchFailed: Boolean = false, to: String? = sender) {
        val frame = JSONObject().put("type", "title").put("controller", "site").put("answer", answer)
        if (launchFailed) frame.put("launchFailed", true)
        if (!detached && to != null) sendTo(to, frame)
    }

    private fun open(frame: JSONObject, grant: CastGrant?, token: String?) {
        // The same sender may already have returned with another request.
        if (pending !== frame) {
            if (grant != null) worker.execute(grant::leave)
            return
        }
        pending = null
        if (grant == null) {
            Log.w("FinderCast", "Trade refused")
            answer("declined")
            if (!playing) sender = null
            return
        }
        val previous = current
        lateinit var next: CastViewing
        next = CastViewing(grant, CastChannel { if (current === next) send(it) }) {
            if (current === next) {
                current = null
                close()
            }
        }
        next.channel.previousCode = frame.optJSONObject("start")?.optString("id")?.takeIf { it.matches(Regex("[a-f0-9]{32}")) }
        try {
            launch(next)
        } catch (failure: RuntimeException) {
            Log.w("FinderCast", "Launch: ${failure.kind()}")
            next.stop()
            answer("declined", launchFailed = previous == null)
            if (previous == null) close()
            return
        }
        resume = token
        current = next
        previous?.stop()
        answer("opening")
    }

    fun transport(type: String, position: Long? = null) = current?.channel?.transport(type, position)

    fun stop() {
        stopped = true
        pending = null
        sender = null
        val last = current
        current = null
        last?.stop()
    }
}
