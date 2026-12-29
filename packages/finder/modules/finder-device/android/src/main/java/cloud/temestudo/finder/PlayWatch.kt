package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import java.io.IOException
import kotlin.math.abs
import org.json.JSONArray

/** Media3's own code of a failure, in a Relatório de falha's words: `media_decoder_init_failed`. */
internal fun mediaCode(error: PlaybackException) = "media_" + PlaybackException.getErrorCodeName(error.errorCode)
    .removePrefix("ERROR_CODE_").lowercase().replace(Regex("[^a-z0-9]+"), "_").trim('_')

/** Why the player left a file that may well play later: the connection dropped, or a limit of this device was over. */
internal fun lostMedia(code: String) =
    code in setOf("media_stalled", "media_io_network_connection_failed", "media_io_network_connection_timeout")

/** The HTTP status that came with it, if any. */
internal fun mediaStatus(error: Throwable?): Int? =
    generateSequence(error) { it.cause }.take(8).filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode

/**
 * What one source does wrong with no error (#2930, the web's packages/finder/play-watch.ts): no sound, a seek that
 * lands elsewhere, and an audio or a subtitle that is not the chosen one. It tells ([failed]) and changes nothing.
 * [audio] is the audio language this play asks for, and [promised] whether the file says it has it. Runs on the main thread.
 */
internal class PlayWatch(
    private val player: ExoPlayer,
    private val playback: TitlePlayback,
    private val audio: () -> String?,
    private val promised: (String) -> Boolean,
    private val note: (step: String, reason: String, said: Array<out Pair<String, Any?>>) -> Unit,
    /** `audio` or `subtitle` is what she chose. */
    private val failed: (code: String, chosen: Pair<String, String>?) -> Unit,
) : AnalyticsListener {
    private fun note(step: String, reason: String, vararg said: Pair<String, Any?>) = note.invoke(step, reason, said)

    /** Where the player was sent; none when it went there. The opening counts as a seek to where the title is. */
    private var target: Long? = playback.positionMs
    private var sentAt = 0L
    private var whole = false
    private var opened = false
    /** How much of the source played, and where the last look saw it. */
    private var playedMs = 0L
    private var seen = C.TIME_UNSET
    private var silenceTold = false
    private var tracksRead = false
    private var spoken: String? = null
    private var written: String? = null
    private val subtitleErrors = mutableMapOf<String, Int>()

    init {
        playback.sounded = false
        player.addAnalyticsListener(this)
    }

    /** The next seek goes to the whole frame before its place, on purpose. */
    fun toWholeFrame() { whole = true }

    fun moved(to: Long, reason: Int) {
        if (reason != Player.DISCONTINUITY_REASON_SEEK) return
        seen = C.TIME_UNSET
        target = if (whole) null else to
        if (!whole) {
            sentAt = android.os.SystemClock.elapsedRealtime()
            note("seek", "asked", "position" to to / 1000)
        }
        whole = false
    }

    fun ready() {
        if (!opened) note("link", "opened")
        val asked = target ?: return Unit.also { opened = true }
        target = null
        val length = player.duration.takeIf { it > 0 }
        val at = player.currentPosition
        val elsewhere = abs(at - (if (length == null) asked else minOf(asked, length))) > FAR_MS
        if (opened) note("seek", if (elsewhere) "elsewhere" else "landed", "position" to at / 1000,
            "duration" to android.os.SystemClock.elapsedRealtime() - sentAt)
        else if (elsewhere) note("seek", "elsewhere", "position" to at / 1000)
        opened = true
        if (elsewhere) failed("seek_elsewhere", null)
    }

    /** The tracks in play changed, by her hand or by the player's. */
    fun tracks(tracks: Tracks) {
        if (tracks.groups.isEmpty()) return
        val audio = selected(tracks, C.TRACK_TYPE_AUDIO) ?: "off"
        val text = selected(playback.listed(tracks), C.TRACK_TYPE_TEXT) ?: "off"
        if (spoken != null && audio != spoken) note("track", "audio", "language" to audio)
        if (written != null && text != written) note("track", "subtitle", "language" to text)
        spoken = audio
        written = text
    }

    private fun selected(tracks: Tracks, type: Int) = tracks.groups.filter { it.type == type }.firstNotNullOfOrNull { group ->
        (0 until group.length).firstOrNull(group::isTrackSelected)?.let { group.getTrackFormat(it).language ?: "und" }
    }

    /** Every half second: once enough of it played, whether it was heard and what it turned to. */
    fun look() {
        val at = player.currentPosition
        val before = seen
        seen = at
        if (!player.isPlaying) return
        if (before != C.TIME_UNSET && at > before) playedMs += minOf(at - before, 1_000)
        if (playedMs <= ENOUGH_MS) return
        if (!silenceTold && !playback.sounded) {
            noteAudio(player.currentTracks)
            failed("media_silent", null)
        }
        silenceTold = true
        if (!tracksRead) readTracks(player.currentTracks)
        tracksRead = true
    }

    /** What a report of silence says of the file: the audio that is on, and each one it has. */
    private fun noteAudio(tracks: Tracks) {
        note("track", "audio", "language" to (selected(tracks, C.TRACK_TYPE_AUDIO) ?: "off"))
        tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }.flatMap { group -> (0 until group.length).map { group to it } }
            .take(MOST_TRACKS).forEach { (group, at) ->
                note("track", if (group.isTrackSupported(at)) "in_file" else "in_file_unsupported",
                    "language" to (group.getTrackFormat(at).language ?: "und"))
            }
    }

    private fun readTracks(tracks: Tracks) {
        val heard = selected(tracks, C.TRACK_TYPE_AUDIO)
        val wanted = audio()
        // A track she turned to by hand is right whatever it is, and what the file never promised is no failure.
        val has = wanted != null && (promised(wanted) || tracks.available(C.TRACK_TYPE_AUDIO).any { language(it.language) == language(wanted) })
        if (heard != null && heard != "und" && has && !playback.audioPicked && !speaksLanguage(JSONArray().put(heard), wanted!!)) {
            tracks.available(C.TRACK_TYPE_AUDIO).take(MOST_TRACKS).forEach {
                val first = it.format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0
                note("track", if (first) "in_file_default" else "in_file", "language" to it.language.ifBlank { "und" })
            }
            note("track", "audio", "language" to heard)
            failed("wrong_audio", "audio" to wanted)
        }
        val caption = playback.caption?.language ?: return
        val shown = selected(playback.listed(tracks), C.TRACK_TYPE_TEXT)
        if (shown == null || language(shown) != language(caption)) {
            note("track", "subtitle", "language" to (shown ?: "off"))
            failed("wrong_subtitle", "subtitle" to caption)
        }
    }

    override fun onLoadError(eventTime: AnalyticsListener.EventTime, load: LoadEventInfo, data: MediaLoadData,
                             error: IOException, wasCanceled: Boolean) {
        val url = load.dataSpec.uri.toString()
        val caption = playback.caption ?: return
        if (wasCanceled || playback.subtitleOf(caption.id)?.let(playback::addressOf) != url) return
        // Media3 asks three more times for what may pass.
        val times = (subtitleErrors[url] ?: 0) + 1
        subtitleErrors[url] = times
        if (error !is ParserException && times <= 3) return
        note("track", "subtitle_failed", "language" to caption.language, "status" to mediaStatus(error))
        failed("wrong_subtitle", caption.language?.let { "subtitle" to it })
    }

    private companion object {
        /** Between where a seek was to land and where it did. */
        const val FAR_MS = 5_000L
        const val ENOUGH_MS = 2_000L
        /** Audio tracks of the file that a report of the wrong one, or of silence, names. */
        const val MOST_TRACKS = 8
    }
}
