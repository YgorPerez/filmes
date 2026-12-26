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
    private val send: (JSONObject) -> Unit,
    private val read: (String, () -> Boolean, () -> Boolean) -> Embedded? = { at, cancelled, waits ->
        embeddedText(DefaultHttpDataSource.Factory().createDataSource(), Uri.parse(at), cancelled, waits = waits)
    },
) {
    @Volatile private var stopped = false

    /** The file starts playing in [playback]: the speech is heard from now on, the track read beside
     * it while the player has all the film it wants ahead: a heavy film needs the whole network (#3694). */
    fun start(playback: TitlePlayback) {
        if ("speech" in needs) playback.speech = HeardSpeech(file.query)
        if ("embedded" !in needs) return
        worker.execute {
            val embedded = runCatching { read(url, { stopped }, { playback.loading }) }.getOrNull() ?: return@execute
            if (stopped) return@execute
            val track = embedded.track?.let { JSONObject().put("language", it.language).put("vtt", it.vtt) }
            sendSafely(body().put("embedded", track ?: false))
        }
    }

    /** The file stops playing: the reading stops, and the speech heard so far is sent. */
    fun stop(playback: TitlePlayback) {
        stopped = true
        if ("speech" !in needs) return
        val speech = playback.speech ?: return
        playback.speech = null
        worker.execute { speech.upload()?.let { sendSafely(body().put("speech", it)) } }
    }

    private fun body() = JSONObject(file.query.toString())

    private fun sendSafely(body: JSONObject) {
        runCatching { send(body) }
    }
}
