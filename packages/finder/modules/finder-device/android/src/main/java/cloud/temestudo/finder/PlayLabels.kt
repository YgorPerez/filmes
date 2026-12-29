package cloud.temestudo.finder

import java.util.Locale

// What the player says of the audio track it plays and of each switch (#2097, map #2090): the port
// of packages/finder/play-labels.ts. PlayLabelsTest reads the web's examples, play-labels-golden.json.

private val portuguese = Locale.forLanguageTag("pt-BR")

/** What a track says when the file does not name its language. */
internal const val UNKNOWN_LANGUAGE = "idioma não informado"

/** `estéreo`, `5.1`...: an audio track's channels. */
internal fun channelsLabel(count: Int?): String? = when {
    count == null || count < 1 -> null
    count == 1 -> "mono"
    count == 2 -> "estéreo"
    count == 6 -> "5.1"
    count == 8 -> "7.1"
    else -> "$count canais"
}

private val CODECS = mapOf(
    "audio/ac3" to "AC-3", "audio/eac3" to "E-AC-3", "audio/eac3-joc" to "E-AC-3 Atmos", "audio/ac4" to "AC-4",
    "audio/mp4a-latm" to "AAC", "audio/aac" to "AAC", "audio/vnd.dts" to "DTS", "audio/vnd.dts.hd" to "DTS-HD",
    "audio/vnd.dts.uhd" to "DTS:X", "audio/true-hd" to "TrueHD", "audio/opus" to "Opus", "audio/flac" to "FLAC",
    "audio/mpeg" to "MP3", "audio/vorbis" to "Vorbis", "audio/raw" to "PCM"
)

/** An audio codec by the name people know (`AC-3`), from its MIME type; a name that is not a MIME type stays. */
internal fun codecName(codec: String?): String? = when {
    codec.isNullOrBlank() -> null
    '/' in codec -> CODECS[codec.lowercase()]
    else -> codec
}

/** A language tag by its name in Portuguese, with its region: `Português (Brasil)`. */
private fun languageWithRegion(code: String): String {
    val name = Locale.forLanguageTag(code).getDisplayName(portuguese)
    return if (name.isBlank()) code else name.replaceFirstChar { it.titlecase(portuguese) }
}

/** `Faixa 2 · Inglês · 5.1 · AC-3`: the track's number, language, channels and codec, then its own name. */
internal fun audioTrackLabel(position: Int, language: String? = null, label: String? = null,
                             channels: Int? = null, codec: String? = null): String {
    val code = language?.takeUnless { it.isBlank() || it == "und" || it == "mul" || it == "zxx" }
    val name = code?.let(::languageWithRegion) ?: UNKNOWN_LANGUAGE
    val own = label?.trim()?.takeUnless { it.isEmpty() || it.equals(name, ignoreCase = true) }
    return listOfNotNull("Faixa $position", name, channelsLabel(channels), codecName(codec), own).joinToString(" · ")
}

/** A switch the player tells in a short notice: which source, audio or subtitle took over. */
internal sealed class Switch {
    data class Source(val label: String, val previous: PlaybackRecovery.LeftSource? = null) : Switch()
    /** No file of the quality [from] kept up, and one of the lower quality [to] plays (#5000). */
    data class SlowQuality(val from: Int, val to: Int) : Switch()
    data class Audio(val label: String) : Switch()
    /** [label] null: the subtitles went off. */
    data class Subtitle(val label: String?) : Switch()
    /** The subtitle was put in the time of the film (#5460). */
    data object Synced : Switch()
    /** Another subtitle took the place of one that could not be put in time (#5462). */
    data object AnotherSubtitle : Switch()
    /** The time of the subtitle is not known, and no other is better: the delay is hers to set. */
    data object SubtitleOffTime : Switch()
}

/** The notice after a switch, made by her or by the player (a source that did not open, or that stopped). */
internal fun switchNotice(change: Switch): String = when (change) {
    is Switch.Source -> when (change.previous) {
        PlaybackRecovery.LeftSource.UNOPENED -> "A fonte anterior não abriu. "
        PlaybackRecovery.LeftSource.STOPPED -> "A fonte anterior parou de carregar. "
        PlaybackRecovery.LeftSource.SLOW -> "A fonte anterior estava lenta. "
        null -> ""
    } + "Tocando: " + change.label
    is Switch.SlowQuality -> "A fonte de ${resolutionLabel(change.from)} estava lenta. Tocando em ${resolutionLabel(change.to)}."
    is Switch.Audio -> "Áudio: " + change.label
    is Switch.Subtitle -> change.label?.let { "Legenda: $it" } ?: "Legendas desligadas"
    Switch.Synced -> "Legenda sincronizada automaticamente"
    Switch.AnotherSubtitle -> "A legenda estava fora de tempo e foi trocada por outra. Para voltar, abra Legenda."
    Switch.SubtitleOffTime -> "Ainda não deu para acertar o tempo da legenda. Você pode ajustar em Legenda."
}
