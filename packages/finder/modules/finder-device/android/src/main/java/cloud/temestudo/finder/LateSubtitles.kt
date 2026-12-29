package cloud.temestudo.finder

import android.os.Handler
import android.util.Log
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
    private val main: Handler, private val worker: Executor, private val read: (String, RaceCancel) -> ByteArray
) {
    private val groups = offers.map {
        TrackGroup(it.id, Format.Builder().setId(it.id).setLanguage(it.language)
            .setLabel(it.label).setSampleMimeType(MimeTypes.TEXT_VTT).build())
    }
    private var watching: Player.Listener? = null
    private var active: String? = null
    private var reading: RaceCancel? = null
    /** The subtitle [active] can show: its lines came. */
    private var shows = false
    /** What waits for the line on the screen to go (#5460). */
    private var waiting: (() -> Unit)? = null

    /** A file read before its turn (#5462), by its address. */
    private var ready: Pair<String, ByteArray>? = null

    /** Reads the file at [url], for the track that shows it next; [done] says whether it came. */
    fun prepare(url: String, done: (Boolean) -> Unit) = worker.execute {
        val bytes = runCatching { read(url, RaceCancel()) }.getOrElse { error ->
            Log.i(SUBTITLE_LOG, "another subtitle not read, ${error.kind()}, ${error.status() ?: "-"}")
            null
        }
        main.post {
            if (bytes != null) ready = url to bytes
            done(bytes != null)
        }
    }

    /** Whether the lines of the track [id] are here, which the server has too by then. */
    fun has(id: String?) = shows && id != null && active == id

    /** Runs [change] with no line cut short: now, or as the one on the screen goes. */
    fun betweenLines(change: () -> Unit) {
        if (shows) waiting = change else change()
    }

    fun has(format: Format) = groups.any { it.getFormat(0) == format }

    fun tracks(native: Tracks) = Tracks(native.groups + groups.map {
        Tracks.Group(it, false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(it.id == active))
    })

    fun select(format: Format?, reload: Boolean = false) {
        val selected = format?.takeIf(::has)
        val id = selected?.id
        if (id == active && !reload) return
        active = id
        watching?.let(player::removeListener)
        watching = null
        reading?.cancel()
        reading = null
        shows = false
        waiting = null
        playback.cues?.external(null)
        if (id == null) return
        val subtitle = playback.subtitleOf(id) ?: return
        val url = playback.addressOf(subtitle)
        val here = ready?.takeIf { it.first == url }?.second
        ready = null
        val mine = RaceCancel()
        reading = mine
        worker.execute {
            if (mine.cancelled) return@execute
            var reason = "subtitle_download"
            val loaded = runCatching {
                val bytes = here ?: read(url, mine)
                reason = "subtitle_parse"
                WebvttParser().parseToLegacySubtitle(bytes, 0, bytes.size).also { check(it.eventTimeCount > 0) }
            }
            main.post {
                if (mine.cancelled) return@post
                val text = loaded.getOrElse {
                    playback.rejectCaption(player, selected, it.status()?.let { status -> "http_$status" }
                        ?: if (reason == "subtitle_parse") reason else it.kind())
                    return@post
                }
                shows = true
                val full = !Caption(subtitle.language, label = subtitle.label).partial()
                var previous: Int? = null
                var dialogue = false
                var missingSince: Long? = null
                var lastPosition = 0L
                var delay = playback.subtitleDelayMs
                var fit = playback.fit
                watching = object : Player.Listener {
                    override fun onPositionDiscontinuity(old: Player.PositionInfo, next: Player.PositionInfo, reason: Int) {
                        missingSince = null
                    }
                    override fun onIsPlayingChanged(isPlaying: Boolean) {
                        missingSince = null
                    }
                }.also(player::addListener)
                fun startOf(at: Long) = (text.getNextEventTimeIndex(at).let { if (it < 0) text.eventTimeCount else it } - 1)
                    .takeIf { it >= 0 && text.getCues(at).isNotEmpty() }?.let(text::getEventTime)
                fun own(filmMs: Long) = playback.fit?.own(filmMs * 1000, ::startOf) ?: filmMs * 1000
                fun show() {
                    if (mine.cancelled) return
                    waiting?.let { change ->
                        val at = own(player.currentPosition - playback.subtitleDelayMs)
                        if (previous == null || text.getNextEventTimeIndex(at) != previous || text.getCues(at).isEmpty()) {
                            waiting = null
                            change()
                            // Another subtitle took its place.
                            if (mine.cancelled) return
                        }
                    }
                    val position = player.currentPosition
                    if (delay != playback.subtitleDelayMs || fit != playback.fit || position - lastPosition !in 0..350L)
                        missingSince = null
                    delay = playback.subtitleDelayMs
                    fit = playback.fit
                    lastPosition = position
                    val at = own(position - delay)
                    val next = text.getNextEventTimeIndex(at)
                    if (next != previous) {
                        try {
                            val cues = text.getCues(at)
                            missingSince = null
                            dialogue = full && cues.any { it.isDialogue() && !it.text.isNullOrBlank() }
                            playback.cues?.external(CueGroup(cues, at))
                        } catch (_: RuntimeException) {
                            playback.rejectCaption(player, selected, "subtitle_render")
                            return
                        }
                        previous = next
                    }
                    // Compare the adjusted WebVTT interval with what Media3 actually delivered.
                    // Never infer silence from the time since selection or the preceding line.
                    if (!dialogue || !player.isPlaying || playback.overlay != null || playback.sample ||
                        !player.isCommandAvailable(Player.COMMAND_GET_TEXT) ||
                        player.currentCues.cues.any { !it.text.isNullOrBlank() }) {
                        missingSince = null
                    } else {
                        val since = missingSince ?: position
                        missingSince = since
                        if (position - since >= 500) {
                            playback.rejectCaption(player, selected, "subtitle_missing")
                            if (mine.cancelled) return
                            dialogue = false
                        }
                    }
                    main.postDelayed(::show, 80)
                }
                show()
                playback.speechSync?.grew()
            }
        }
    }
}
