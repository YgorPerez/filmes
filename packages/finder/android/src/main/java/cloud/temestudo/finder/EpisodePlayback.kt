package cloud.temestudo.finder

import android.media.MediaFormat
import android.media.MediaPlayer
import android.media.MediaPlayer.TrackInfo
import org.json.JSONObject
import java.util.Locale

/** The same selection survives every source attempt. Only the resolver uses ordinal numbers. */
class EpisodePlayback(private val session: JSONObject) {
    private val episode = session.getJSONObject("episode")
    private var reported = false
    val title get() = episode.getString("code") + " · " + episode.getString("title")

    fun resolve(from: Int) = JSONObject()
        .put("household", session.getString("household"))
        .put("attendees", session.getJSONArray("attendees"))
        .put("film", session.getString("film"))
        .put("season", episode.getInt("season"))
        .put("episode", episode.getInt("number"))
        .put("from", from)

    fun watched(position: Int, duration: Int, completed: Boolean = false): JSONObject? {
        if (reported || (!completed && (duration <= 0 || position * 10L < duration * 9L))) return null
        reported = true
        return JSONObject().put("show", session.getString("film"))
            .put("episode", episode.getString("episode"))
            .put("attendees", session.getJSONArray("attendees"))
    }

    fun prepare(media: MediaPlayer) {
        val plan = FinderPlaybackPlan.of(session.getJSONObject("playbackProfile"))
        val tracks = media.trackInfo
        val audio = tracks.indices.filter { tracks[it].trackType == TrackInfo.MEDIA_TRACK_TYPE_AUDIO }
        val captions = tracks.indices.filter { tracks[it].trackType == TrackInfo.MEDIA_TRACK_TYPE_SUBTITLE }
        val preferred = plan.audioIndex(audio.map { tracks[it].language })?.let { audio[it] }
        if (preferred != null) media.selectTrack(preferred)
        val actual = preferred ?: media.getSelectedTrack(TrackInfo.MEDIA_TRACK_TYPE_AUDIO)
        val forced = captions.indices.filter {
            val format = tracks[captions[it]].format
            val key = MediaFormat.KEY_IS_FORCED_SUBTITLE
            format != null && format.containsKey(key) && format.getInteger(key) == 1
        }.toSet()
        val selected = plan.subtitleIndex(tracks.getOrNull(actual)?.language.orEmpty(),
            captions.map { tracks[it].language }, forced)
        val previous = media.getSelectedTrack(TrackInfo.MEDIA_TRACK_TYPE_SUBTITLE)
        if (selected != null) media.selectTrack(captions[selected])
        else if (previous >= 0) media.deselectTrack(previous)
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
