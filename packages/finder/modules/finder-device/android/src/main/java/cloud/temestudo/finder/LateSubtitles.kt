package cloud.temestudo.finder

import android.os.Handler
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.common.text.CueGroup
import androidx.media3.extractor.text.webvtt.WebvttParser
import java.util.concurrent.Executor

/** Media3 only side-loads text when preparing the item. Publish late tracks to the
 * same picker, but feed their WebVTT to the existing cue output on the video clock.
 * Changing or abandoning a selection invalidates its pending read and clock. */
internal class LateSubtitles(
    val player: Player, private val playback: TitlePlayback, offers: List<ExternalSubtitle>,
    private val main: Handler, private val worker: Executor, private val read: (String) -> ByteArray
) {
    private val groups = offers.map {
        TrackGroup(it.id, Format.Builder().setId(it.id).setLanguage(it.language)
            .setLabel(it.label).setSampleMimeType(MimeTypes.TEXT_VTT).build())
    }
    private var active: String? = null
    private var turn = 0

    fun has(format: Format) = groups.any { it.getFormat(0) == format }

    fun tracks(native: Tracks) = Tracks(native.groups + groups.map {
        Tracks.Group(it, false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(it.id == active))
    })

    fun select(format: Format?, reload: Boolean = false) {
        val id = format?.takeIf(::has)?.id
        if (id == active && !reload) return
        active = id
        val mine = ++turn
        playback.cues?.external(null)
        if (id == null) return
        val subtitle = playback.subtitleOf(id) ?: return
        val url = playback.addressOf(subtitle)
        worker.execute {
            val loaded = runCatching {
                val bytes = read(url)
                WebvttParser().parseToLegacySubtitle(bytes, 0, bytes.size).also { check(it.eventTimeCount > 0) }
            }
            main.post {
                if (mine != turn) return@post
                val text = loaded.getOrElse {
                    playback.subtitleFailure(it.status()?.let { status -> "http_$status" } ?: it.kind())
                    return@post
                }
                var previous: Int? = null
                fun show() {
                    if (mine != turn) return
                    val delayed = player.currentPosition - playback.subtitleDelayMs
                    val at = playback.fit?.let { ((delayed - it.offset) * 1000 / it.ratio).toLong() } ?: delayed * 1000
                    val next = text.getNextEventTimeIndex(at)
                    if (next != previous) {
                        playback.cues?.external(CueGroup(text.getCues(at), at))
                        previous = next
                    }
                    main.postDelayed(::show, 80)
                }
                show()
            }
        }
    }
}
