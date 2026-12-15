package cloud.temestudo.finder

import android.content.Context
import android.graphics.Color
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import org.json.JSONObject
import java.util.Locale

/** The same selection survives every source attempt. Only the resolver uses ordinal numbers. */
class EpisodePlayback(private val session: JSONObject) {
    private val episode = session.getJSONObject("episode")
    private enum class History { NEW, PENDING, COMPLETED_PENDING, FAILED, FINAL_PENDING, ACKNOWLEDGED, EXHAUSTED }
    private var history = History.NEW
    val title get() = episode.getString("code") + " · " + episode.getString("title")

    private var positionMs = 0L
    private var playWhenReady = true

    fun remember(media: Player) {
        positionMs = media.currentPosition.coerceAtLeast(0)
        playWhenReady = media.playWhenReady
    }

    fun open(media: Player, url: String) {
        media.setMediaItem(MediaItem.fromUri(url), positionMs)
        media.playWhenReady = playWhenReady
    }

    fun resolve(from: Int) = JSONObject()
        .put("household", session.getString("household"))
        .put("attendees", session.getJSONArray("attendees"))
        .put("film", session.getString("film"))
        .put("season", episode.getInt("season"))
        .put("episode", episode.getInt("number"))
        .put("from", from)

    @Synchronized fun watched(position: Int, duration: Int, completed: Boolean = false): JSONObject? {
        if (completed && history == History.PENDING) history = History.COMPLETED_PENDING
        if (history != History.NEW && history != History.FAILED) return null
        if (!completed && (history == History.FAILED || duration <= 0 || position * 10L < duration * 9L)) return null
        history = if (completed) History.FINAL_PENDING else History.PENDING
        return JSONObject().put("show", session.getString("film"))
            .put("episode", episode.getString("episode"))
            .put("attendees", session.getJSONArray("attendees"))
    }

    @Synchronized fun reportFinished(saved: Boolean): JSONObject? {
        val retry = !saved && history == History.COMPLETED_PENDING
        history = when {
            saved -> History.ACKNOWLEDGED
            history == History.FINAL_PENDING -> History.EXHAUSTED
            else -> History.FAILED
        }
        return if (retry) watched(0, 0, completed = true) else null
    }

    val plan by lazy { FinderPlaybackPlan.of(session.getJSONObject("playbackProfile")) }
}

fun PlayerView.createEpisodePlayer(): ExoPlayer {
    val media = ExoPlayer.Builder(context)
        .setAudioAttributes(AudioAttributes.DEFAULT, true)
        .build()
    player = media
    media.addListener(object : Player.Listener {
        override fun onEvents(source: Player, events: Player.Events) {
            if (player !== source) return
            keepScreenOn = source.playWhenReady &&
                source.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE &&
                (source.playbackState == Player.STATE_READY || source.playbackState == Player.STATE_BUFFERING)
        }
    })
    return media
}

fun FinderPlaybackPlan.episodeView(context: Context) = PlayerView(context).apply {
    useController = !context.isTelevision()
    val view = requireNotNull(subtitleView)
    view.setApplyEmbeddedStyles(false)
    view.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * subtitleSizePercent / 100f)
    view.setStyle(CaptionStyleCompat(subtitleTextColor, Color.TRANSPARENT, Color.TRANSPARENT,
        CaptionStyleCompat.EDGE_TYPE_OUTLINE, Color.BLACK, null))
}

private data class Track(val group: Tracks.Group, val index: Int) {
    val format get() = group.getTrackFormat(index)
    val language get() = format.language.orEmpty()
    fun override() = TrackSelectionOverride(group.mediaTrackGroup, index)
}

fun FinderPlaybackPlan.selectTracks(player: Player, tracks: Tracks) {
    fun available(type: Int) = tracks.groups.filter { it.type == type }.flatMap { group ->
        (0 until group.length).filter { group.isTrackSupported(it) }.map { Track(group, it) }
    }
    val audio = available(C.TRACK_TYPE_AUDIO)
    val captions = available(C.TRACK_TYPE_TEXT)
    val preferred = audioIndex(audio.map { it.language })?.let { audio[it] }
    val actual = preferred ?: audio.firstOrNull { it.group.isTrackSelected(it.index) }
    val forced = captions.indices.filter {
        captions[it].format.selectionFlags and C.SELECTION_FLAG_FORCED != 0
    }.toSet()
    val selected = subtitleIndex(actual?.language.orEmpty(), captions.map { it.language }, forced)
    val settings = player.trackSelectionParameters.buildUpon()
        .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
        .clearOverridesOfType(C.TRACK_TYPE_TEXT)
        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, selected == null)
    if (preferred != null) settings.setOverrideForType(preferred.override())
    if (selected != null) settings.setOverrideForType(captions[selected].override())
    val next = settings.build()
    if (player.trackSelectionParameters != next) player.trackSelectionParameters = next
}

private fun language(tag: String): String {
    val locale = Locale.forLanguageTag(tag)
    return runCatching { locale.isO3Language }.getOrDefault(locale.language)
}

fun FinderPlaybackPlan.audioIndex(tracks: List<String>): Int? {
    for (choice in listOfNotNull(audioLanguage, secondaryAudioLanguage)) {
        val exact = tracks.indexOfFirst { it.equals(choice, ignoreCase = true) }
        if (exact >= 0) return exact
        tracks.indices.firstOrNull { language(tracks[it]) == language(choice) }?.let { return it }
    }
    return null
}

fun FinderPlaybackPlan.subtitleIndex(audio: String, tracks: List<String>, forced: Set<Int>): Int? {
    val onlyForced = subtitlesOnlyWhenAudioDiffers && language(audio) == language(subtitleLanguage)
    val matches = tracks.indices.filter { language(tracks[it]) == language(subtitleLanguage) }
    return matches.firstOrNull { (it in forced) == onlyForced }
        ?: matches.firstOrNull { it in forced }
}
