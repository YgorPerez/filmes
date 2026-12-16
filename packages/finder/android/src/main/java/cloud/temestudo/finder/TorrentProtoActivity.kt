// Throwaway prototype (#1936): rivulet-engine (stremio-server-go) inside the Finder APK,
// streamed progressively to Media3. Never merges.
package cloud.temestudo.finder

import android.app.Activity
import android.os.Bundle
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.ui.PlayerView
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

object TorrentEngine {
    init {
        System.loadLibrary("rivulet-engine")
        System.loadLibrary("engine-jni")
    }
    @JvmStatic external fun start(logPath: String, envJson: String): Int
    @JvmStatic external fun stop(): Int
    @JvmStatic external fun version(): String
}

class TorrentProtoActivity : Activity() {
    private val tag = "T1936"
    private val port = 11470
    private val main = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null
    private val t0 = SystemClock.elapsedRealtime()
    private var phase = "start"
    private var seekAt = 0L
    private var seekTarget = 0L
    private var firstFrames = 0

    private fun log(msg: String) = Log.i(tag, "+${SystemClock.elapsedRealtime() - t0}ms $msg")

    private fun http(path: String, body: String? = null): String {
        val c = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        c.connectTimeout = 2000; c.readTimeout = 120000
        if (body != null) {
            c.requestMethod = "POST"; c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        return c.inputStream.use { it.readBytes().decodeToString() }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val ih = intent.getStringExtra("ih") ?: "08ada5a7a6183aae1e09d831df6748d566095a10"
        val idx = intent.getIntExtra("idx", 5)
        val ramBytes = intent.getLongExtra("ram", 64L shl 20) // 0 = disk cache
        val diskBytes = intent.getLongExtra("disk", 100L shl 20)
        val view = PlayerView(this); setContentView(view)
        val app = File(filesDir, "engine"); app.mkdirs()
        val cache = File(cacheDir, "torrents")
        log("abi=${android.os.Build.SUPPORTED_ABIS.joinToString()} is64=${android.os.Process.is64Bit()} ram=$ramBytes disk=$diskBytes")
        Thread(null, {
            val env = JSONObject(mapOf(
                "APP_PATH" to app.path, "RIVULET_CACHE_ROOT" to cache.path,
                "BIND_ADDRESS" to "127.0.0.1", "HTTP_PORT" to "$port", "HTTPS_PORT" to "0",
                "RIVULET_MEMORY_CACHE_SIZE" to "$ramBytes", "RIVULET_LOG_LEVEL" to "info",
            )).toString()
            log("engine thread start version=${TorrentEngine.version()}")
            val r = TorrentEngine.start(File(app, "engine.log").path, env)
            log("engine returned $r")
        }, "engine", intent.getLongExtra("stack", 32L shl 20)).start() // big stack: armeabi-v7a under ndk_translation overflowed the default
        Thread {
            while (runCatching { http("/settings") }.isFailure) Thread.sleep(50)
            log("engine ready")
            if (ramBytes == 0L) log("cacheSize -> ${runCatching { http("/settings", "{\"cacheSize\":$diskBytes}") }.map { "ok" }.getOrElse { it.toString() }}")
            val created = JSONObject(http("/$ih/create"))
            log("created name=${created.optString("name")} files=${created.optJSONArray("files")?.length()}")
            main.post { play(view, "http://127.0.0.1:$port/$ih/$idx") }
        }.start()
        val stats = object : Runnable {
            override fun run() {
                Thread {
                    val s = runCatching { JSONObject(http("/$ih/stats.json")) }.getOrNull()
                    val disk = cache.walkTopDown().filter { it.isFile }.sumOf { it.length() }
                    log("STAT phase=$phase pssKB=${Debug.getPss()} nativeHeapKB=${Debug.getNativeHeapAllocatedSize() / 1024} " +
                        "diskCacheKB=${disk / 1024} peers=${s?.optInt("peers")} dl=${s?.optLong("downloaded")} speed=${s?.optLong("downloadSpeed")} " +
                        "pos=${posMs} buf=${bufMs}")
                }.start()
                main.postDelayed(this, 3000)
            }
        }
        main.post(stats)
    }

    @Volatile private var posMs = 0L
    @Volatile private var bufMs = 0L

    private fun play(view: PlayerView, url: String) {
        val p = ExoPlayer.Builder(this).build(); player = p; view.player = p
        p.addAnalyticsListener(object : AnalyticsListener {
            override fun onRenderedFirstFrame(e: AnalyticsListener.EventTime, output: Any, renderTimeMs: Long) {
                firstFrames++
                log(if (seekAt == 0L) "FIRST_FRAME" else "FRAME_AFTER_SEEK ${SystemClock.elapsedRealtime() - seekAt}ms")
                if (firstFrames == 1) main.postDelayed({ seek(0.7) }, 15000)
            }
            override fun onPlayerError(e: AnalyticsListener.EventTime, error: androidx.media3.common.PlaybackException) { log("ERROR $error") }
            override fun onVideoDecoderInitialized(e: AnalyticsListener.EventTime, name: String, initMs: Long, durMs: Long) { log("decoder $name") }
        })
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(s: Int) { log("state=$s phase=$phase") }
        })
        p.setMediaItem(MediaItem.fromUri(url)); p.prepare(); p.playWhenReady = true
        log("prepare $url"); phase = "start"
        val watch = object : Runnable {
            override fun run() {
                posMs = p.currentPosition; bufMs = p.bufferedPosition
                if (seekAt != 0L && p.isPlaying && p.currentPosition > seekTarget + 300) {
                    log("RESUMED_AFTER_SEEK phase=$phase ${SystemClock.elapsedRealtime() - seekAt}ms"); seekAt = 0L
                    if (phase == "seek70") main.postDelayed({ seek(0.1) }, 15000)
                    else if (phase == "seek10") main.postDelayed({ phase = "steady"; log("STEADY") }, 1000)
                }
                main.postDelayed(this, 100)
            }
        }
        main.post(watch)
    }

    private fun seek(fraction: Double) {
        val p = player ?: return
        phase = if (fraction > 0.5) "seek70" else "seek10"
        seekTarget = (p.duration * fraction).toLong(); seekAt = SystemClock.elapsedRealtime()
        log("SEEK to ${seekTarget}ms of ${p.duration}ms"); p.seekTo(seekTarget)
    }

    override fun onDestroy() { player?.release(); super.onDestroy() }
}
