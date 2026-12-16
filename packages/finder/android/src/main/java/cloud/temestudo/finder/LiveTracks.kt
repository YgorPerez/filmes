package cloud.temestudo.finder

import android.media.MediaPlayer
import android.media.MediaPlayer.TrackInfo
import androidx.media3.common.C
import androidx.media3.common.Player
import org.json.JSONArray
import org.json.JSONObject

/** One-based choices within a prepared source. Read the selection back from the decoder. */
internal class LiveTracks(private val read: (Boolean) -> List<Option>) {
    class Option(val selected: Boolean, val language: String?, val choose: (Boolean) -> Unit)

    constructor(media: MediaPlayer) : this({ audio ->
        val info = media.trackInfo
        val types = if (audio) listOf(TrackInfo.MEDIA_TRACK_TYPE_AUDIO)
            else listOf(TrackInfo.MEDIA_TRACK_TYPE_SUBTITLE, TrackInfo.MEDIA_TRACK_TYPE_TIMEDTEXT)
        info.indices.filter { info[it].trackType in types }.map { index ->
            Option(media.getSelectedTrack(info[index].trackType) == index, info[index].language) { enabled ->
                if (enabled) media.selectTrack(index) else media.deselectTrack(index)
            }
        }
    })

    constructor(media: Player) : this({ audio ->
        val type = if (audio) C.TRACK_TYPE_AUDIO else C.TRACK_TYPE_TEXT
        media.currentTracks.available(type).map { track ->
            Option(track.group.isTrackSelected(track.index), track.format.label ?: track.language) { enabled ->
                val settings = media.trackSelectionParameters.buildUpon()
                    .clearOverridesOfType(type).setTrackTypeDisabled(type, !enabled)
                if (enabled) settings.setOverrideForType(track.override())
                media.trackSelectionParameters = settings.build()
            }
        }
    })

    fun report(frame: JSONObject) {
        fun add(audio: Boolean, key: String, selection: String) {
            val choices = read(audio)
            if (choices.isEmpty()) return
            frame.put(key, JSONArray((1..choices.size).toList()))
                .put(selection, choices.indexOfFirst { it.selected } + 1)
        }
        runCatching {
            add(true, "audio", "selectedAudio")
            add(false, "subtitles", "selectedSubtitles")
        }
    }

    fun options(options: MutableList<Pair<String, () -> Unit>>, report: () -> Unit) {
        for (audio in listOf(true, false)) {
            val choices = runCatching { read(audio) }.getOrNull().orEmpty()
            if (choices.isEmpty()) continue
            if (!audio) {
                val label = if (choices.none { it.selected }) "✓ Sem legendas" else "Sem legendas"
                options.add(label to { choose(false, 0); report() })
            }
            choices.forEachIndexed { index, track ->
                val label = if (audio) "Áudio" else "Legenda"
                val code = track.language?.takeUnless { it.isBlank() || it == "und" }
                val name = code?.let { java.util.Locale.forLanguageTag(it).getDisplayLanguage(java.util.Locale.forLanguageTag("pt-BR")).ifBlank { it } }
                val mark = if (track.selected) "✓ " else ""
                options.add("$mark$label ${index + 1}" + (name?.let { " · $it" } ?: "") to { choose(audio, index + 1); report() })
            }
        }
    }

    fun choose(audio: Boolean, value: Int) {
        runCatching {
            val choices = read(audio)
            if (!audio && value == 0) choices.filter { it.selected }.forEach { it.choose(false) }
            else choices.getOrNull(value - 1)?.choose(true)
        }
    }
}
