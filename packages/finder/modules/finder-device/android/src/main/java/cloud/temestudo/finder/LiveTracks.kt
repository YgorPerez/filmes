package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Player
import org.json.JSONArray
import org.json.JSONObject

/** One-based choices within a prepared source. Read the selection back from the decoder. */
internal class LiveTracks(private val read: (Boolean) -> List<Option>) {
    class Option(val selected: Boolean, val language: String?, val choose: (Boolean) -> Unit) {
        /** The language by its name, or what the file calls the track. */
        val name: String? get() = language?.takeUnless { it.isBlank() || it == "und" }
            ?.let { java.util.Locale.forLanguageTag(it).getDisplayLanguage(java.util.Locale.forLanguageTag("pt-BR")).ifBlank { it } }
    }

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
        fun add(audio: Boolean, key: String, selection: String, names: String) {
            val choices = read(audio)
            if (choices.isEmpty()) return
            frame.put(key, JSONArray((1..choices.size).toList()))
                .put(selection, choices.indexOfFirst { it.selected } + 1)
            // For the remote's lists (#3036): the choices keep their numbers.
            if (choices.any { it.name != null }) frame.put(names, JSONArray(choices.map { it.name ?: "" }))
        }
        runCatching {
            add(true, "audio", "selectedAudio", "audioNames")
            add(false, "subtitles", "selectedSubtitles", "subtitleNames")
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
                val mark = if (track.selected) "✓ " else ""
                options.add("$mark$label ${index + 1}" + (track.name?.let { " · $it" } ?: "") to { choose(audio, index + 1); report() })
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
