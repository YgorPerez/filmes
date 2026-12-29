package cloud.temestudo.finder

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.*
import org.json.JSONObject

/** Asked of the whole app: from Android 14 on, the system keeps whoever asks for this service until the app ends, and a
 * closed player stayed in memory with its files (failure 117). */
fun Context.isTelevision() =
    applicationContext.getSystemService(UiModeManager::class.java).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        packageManager.hasSystemFeature("amazon.hardware.fire_tv")

/** One connection at a time. Never replay a buffered command on a replacement socket. */
class LiveSocket(
    private val store: FinderStore,
    private val factory: WebSocket.Factory = http,
    /** Asks the site whether this device is still in its Casa, and takes it out only if the site says so (#3373). */
    private val confirm: (String) -> Unit = { FinderRequests(http, store).confirmAccess(it) },
    private val receive: (JSONObject) -> Unit
) {
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var socket: WebSocket? = null
    private var registration: AutoCloseable? = null
    @Volatile private var sent: Long? = null

    fun connect(token: String, hello: String): Unit = synchronized(DownloadStore.lock) {
        close()
        registration = store.monitor(token, JSONObject(hello)) {
            // Invalidate queued main-thread frames before posting the disconnect notification.
            close()
            main.post {
                if (socket == null) receive(JSONObject().put("type", "closed").put("revoked", true))
            }
        } ?: return
        val request = Request.Builder().url("$ORIGIN/api/tv/ao-vivo")
            .header("Authorization", "Bearer ${store.bearer(token)}").build()
        socket = factory.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                main.post { if (socket === webSocket) webSocket.send(hello) }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                // A frame can hold a PIN, and a failure to read one would quote it.
                val frame = runCatching { JSONObject(text) }.getOrNull() ?: return
                main.post { if (socket === webSocket) receive(frame) }
            }

            /**
             * `forgotten`: the TV removed this phone. `taken`: the phone took the TV on another connection. With none,
             * it may connect again and take the TV by itself.
             */
            private fun ended(webSocket: WebSocket, revoked: Boolean, code: Int? = null) {
                main.post {
                    if (socket === webSocket) {
                        close()
                        receive(JSONObject().put("type", "closed").put("revoked", revoked)
                            .put("forgotten", code == FORGOTTEN).put("taken", code == TAKEN))
                    }
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                // The server closes with this code for more than a device taken out: the site has the last word.
                if (code == REVOKED && socket === webSocket) confirm(token)
                ended(webSocket, code == REVOKED, code)
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val status = response?.code
                if (status != null) store.revokeIfRejected(token, status)
                ended(webSocket, status == 401 || status == 410)
            }
        })
    }

    /** Whether it sent something in the last minutes: the connection alone stays open for as long as the app does. */
    fun busy() = socket != null && sent?.let { SystemClock.elapsedRealtime() - it < LiveHost.BUSY_MS } == true

    fun send(message: String) {
        sent = SystemClock.elapsedRealtime()
        socket?.send(message)
    }
    fun close() = synchronized(DownloadStore.lock) {
        registration?.close()
        registration = null
        socket?.cancel()
        socket = null
    }

    companion object {
        /** The server's close codes for them (packages/finder/live.ts). */
        private const val REVOKED = 1008
        private const val FORGOTTEN = 4001
        private const val TAKEN = 4002
        val http = OkHttpClient.Builder().followRedirects(false).pingInterval(20, TimeUnit.SECONDS).build()
    }
}
