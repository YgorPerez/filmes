package cloud.temestudo.finder

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.*
import org.json.JSONObject

fun Context.isTelevision() =
    getSystemService(UiModeManager::class.java).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        packageManager.hasSystemFeature("amazon.hardware.fire_tv")

/** One connection at a time. Never replay a buffered command on a replacement socket. */
class LiveSocket(
    private val store: FinderStore,
    private val factory: WebSocket.Factory = http,
    private val receive: (JSONObject) -> Unit
) {
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var socket: WebSocket? = null
    private var registration: AutoCloseable? = null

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
                main.post { if (socket === webSocket) receive(JSONObject(text)) }
            }

            private fun ended(webSocket: WebSocket, revoked: Boolean) {
                main.post {
                    if (socket === webSocket) {
                        close()
                        receive(JSONObject().put("type", "closed").put("revoked", revoked))
                    }
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = ended(webSocket, code == 1008)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val status = response?.code
                if (status != null) store.revokeIfRejected(token, status)
                ended(webSocket, status == 401 || status == 410)
            }
        })
    }

    fun connected() = socket != null

    fun send(message: String) { socket?.send(message) }
    fun close() = synchronized(DownloadStore.lock) {
        registration?.close()
        registration = null
        socket?.cancel()
        socket = null
    }

    companion object {
        val http = OkHttpClient.Builder().followRedirects(false).pingInterval(20, TimeUnit.SECONDS).build()
    }
}
