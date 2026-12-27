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
    private val send: (JSONObject) -> Unit,
    private val launch: (CastViewing) -> Unit,
    private val close: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var current: CastViewing? = null
    private var authorizing = false
    private var stopped = false
    val playing get() = current != null

    fun hello() {
        if (stopped) return
        send(CastChannel.options())
        send(JSONObject().put("type", "screen").put("at", "player"))
        current?.refresh() ?: send(JSONObject().put("type", "idle"))
    }

    fun hear(message: String) {
        if (stopped) return
        val frame = runCatching { JSONObject(message) }.getOrElse {
            Log.w("FinderCast", "Frame: ${it.kind()}")
            return
        }
        when (frame.optString("type")) {
            "hello" -> hello()
            "title" -> {
                if (authorizing) return answer("busy")
                authorizing = true
                worker.execute {
                    val grant = runCatching { CastGrant.open(client, frame) }
                        .onFailure { Log.w("FinderCast", "Trade: ${it.kind()}") }.getOrNull()
                    main.post { open(grant) }
                }
            }
            else -> current?.channel?.command(frame)
        }
    }

    private fun answer(answer: String) =
        send(JSONObject().put("type", "title").put("controller", "site").put("answer", answer))

    private fun open(grant: CastGrant?) {
        authorizing = false
        if (stopped) {
            if (grant != null) worker.execute(grant::leave)
            return
        }
        if (grant == null) return answer("declined")
        val previous = current
        lateinit var next: CastViewing
        next = CastViewing(grant, CastChannel { if (current === next) send(it) }) {
            if (current === next) {
                current = null
                close()
            }
        }
        current = next
        previous?.stop()
        launch(next)
        answer("opening")
    }

    fun transport(type: String, position: Long? = null) = current?.channel?.transport(type, position)

    fun stop() {
        stopped = true
        val last = current
        current = null
        last?.stop()
    }
}
