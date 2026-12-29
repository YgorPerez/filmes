package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.datasource.DefaultHttpDataSource
import java.util.concurrent.Executor
import org.json.JSONObject

/**
 * What the server asked this device to read of the file it plays (#1945): the speech heard while
 * it plays (SpeechSpans.kt) and the embedded text track (EmbeddedText.kt). Each goes to the
 * server as text and timings under the file's `legendas` query, so the subtitles of the next open
 * of the file, on any device, come aligned by the audio, synced to the track or translated from it.
 */
internal class FileReading(
    private val file: SubtitleFile,
    private val url: String,
    private val needs: List<String>,
    private val worker: Executor,
    /** Whether it may use the network: on Wi-Fi or a cable, with no other file on its way. Asked many times a second,
     * from the reading's thread. */
    private val free: () -> Boolean,
    private val send: (JSONObject) -> Unit,
    /** Told why the embedded text could not be read, from the reading's thread. */
    private val failed: (Throwable) -> Unit,
    private val read: (String, () -> Boolean, () -> Boolean) -> Embedded? = { at, cancelled, waits ->
        embeddedText(DefaultHttpDataSource.Factory().createDataSource(), Uri.parse(at), cancelled, waits = waits)
    },
) {
    @Volatile private var stopped = false
    /** The file is being read for its text. */
    @Volatile var busy = false
        private set

    /** The file starts playing in [playback]: the speech is heard from now on. The track is read beside it on Wi-Fi
     * or a cable, while the film has all it wants ahead, in memory (#3694) and on the disk (#3917). */
    fun start(playback: TitlePlayback) {
        if ("speech" in needs) playback.speech = HeardSpeech()
        if ("embedded" !in needs) return
        busy = true
        worker.execute {
            val embedded = runCatching { read(url, { stopped }, { playback.wantsMore || !free() }) }
                .onFailure(failed).also { busy = false }.getOrNull() ?: return@execute
            if (stopped) return@execute
            val track = embedded.track?.let { JSONObject().put("language", it.language).put("vtt", it.vtt) }
            sendSafely(body().put("embedded", track ?: false))
        }
    }

    /** The file stops playing: the reading stops, and the speech heard so far is sent. */
    fun stop(playback: TitlePlayback) {
        stopped = true
        if ("speech" !in needs) return
        val speech = playback.speech as? HeardSpeech ?: return
        playback.speech = null
        worker.execute { speech.upload()?.let { sendSafely(body().put("speech", it)) } }
    }

    private fun body() = JSONObject(file.query.toString())

    private fun sendSafely(body: JSONObject) {
        runCatching { send(body) }
    }
}
