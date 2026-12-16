package cloud.temestudo.finder

import android.content.Context
import android.graphics.Color
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackSelectionParameters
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
    val title get() = episode.getString("code") + " · " + episode.getString("title")

    private var positionMs = 0L
    private var playWhenReady = true

    fun restore(position: Int) {
        positionMs = position.toLong()
    }

    private var applied: TrackSelectionParameters? = null
    private var spoken: Format? = null
    private var written: Format? = null
    private var captionsOff = false

    fun remember(current: LivePlayer) {
        positionMs = current.currentPosition.toLong()
        playWhenReady = current.isPlaying
        val settings = current.media3?.trackSelectionParameters ?: return
        val previous = applied ?: return
        if (previous == settings) return
        // Keep a manual preference through a fallback that lacks that language.
        if (settings.choice(C.TRACK_TYPE_AUDIO) != previous.choice(C.TRACK_TYPE_AUDIO))
            spoken = settings.choice(C.TRACK_TYPE_AUDIO)
        val off = C.TRACK_TYPE_TEXT in settings.disabledTrackTypes
        if (off != (C.TRACK_TYPE_TEXT in previous.disabledTrackTypes) ||
            settings.choice(C.TRACK_TYPE_TEXT) != previous.choice(C.TRACK_TYPE_TEXT)) {
            captionsOff = off
            written = settings.choice(C.TRACK_TYPE_TEXT)
        }
        applied = settings
    }

    fun selectTracks(player: Player, tracks: Tracks) {
        val audio = tracks.available(C.TRACK_TYPE_AUDIO)
        val captions = tracks.available(C.TRACK_TYPE_TEXT)
        val preferred = audio.match(spoken) ?: plan.audioIndex(audio.map { it.language })?.let { audio[it] }
        val actual = preferred ?: audio.firstOrNull { it.group.isTrackSelected(it.index) }
        val forced = captions.indices.filter {
            captions[it].format.selectionFlags and C.SELECTION_FLAG_FORCED != 0
        }.toSet()
        val selected = if (captionsOff) null else captions.match(written)
            ?: plan.subtitleIndex(actual?.language.orEmpty(), captions.map { it.language }, forced)?.let { captions[it] }
        val settings = player.trackSelectionParameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, selected == null)
        if (preferred != null) settings.setOverrideForType(preferred.override())
        if (selected != null) settings.setOverrideForType(selected.override())
        val next = settings.build()
        applied = next
        if (player.trackSelectionParameters != next) player.trackSelectionParameters = next
    }

    fun open(media: Player, url: String) {
        media.setMediaItem(MediaItem.fromUri(url), positionMs)
        media.playWhenReady = playWhenReady
    }

    fun resolve(from: Int) = JSONObject()
        .put("household", session.getString("household"))
        .put("attendees", session.getJSONArray("attendees"))
        .put("film", session.getString("film"))
        .put("episodeId", episode.getString("episode"))
        .put("season", episode.getInt("season"))
        .put("episode", episode.getInt("number"))
        .put("from", from)

    fun report(frame: JSONObject) {
        frame.put("episodeId", episode.getString("episode")).put("season", episode.getInt("season"))
            .put("episode", episode.getInt("number"))
    }

    fun sample(position: Int) = resolve(0).put("position", position)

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
    view.setStyle(CaptionStyleCompat(context.token(subtitleColor), Color.TRANSPARENT, Color.TRANSPARENT,
        CaptionStyleCompat.EDGE_TYPE_OUTLINE, context.token(R.color.finder_subtitle_edge), null))
}

internal data class Track(val group: Tracks.Group, val index: Int) {
    val format get() = group.getTrackFormat(index)
    val language get() = format.language.orEmpty()
    fun override() = TrackSelectionOverride(group.mediaTrackGroup, index)
}

internal fun Tracks.available(type: Int) = groups.filter { it.type == type }.flatMap { group ->
    (0 until group.length).filter { group.isTrackSupported(it) }.map { Track(group, it) }
}

private fun TrackSelectionParameters.choice(type: Int): Format? {
    val choice = overrides.values.firstOrNull { it.type == type } ?: return null
    return choice.trackIndices.firstOrNull()?.let { choice.mediaTrackGroup.getFormat(it) }
}

private fun List<Track>.match(choice: Format?): Track? {
    if (choice == null) return null
    val tag = choice.language.orEmpty()
    return filter { track ->
        if (tag.isBlank() || tag == "und") track.format == choice ||
            (choice.label != null && choice.label == track.format.label && track.language == tag)
        else language(track.language) == language(tag)
    }.maxByOrNull { track ->
        val format = track.format
        (if (format.label == choice.label) 8 else 0) +
            (if (format.roleFlags == choice.roleFlags) 4 else 0) +
            (if (format.selectionFlags == choice.selectionFlags) 2 else 0) +
            (if (track.language == tag) 1 else 0)
    }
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
