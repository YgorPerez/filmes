package cloud.temestudo.finder

import java.text.NumberFormat
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

private val portuguese = Locale.forLanguageTag("pt-BR")

/** Her Nota, else her Nota prevista, as "9" (#2050). */
internal data class Score(val predicted: Boolean, val text: String) {
    /** As the pause screen and Detalhes say it: "Sua nota: 9 de 10". */
    val line get() = (if (predicted) "Nota prevista: " else "Sua nota: ") + "$text de 10"
}

/**
 * The film as the pause screen and Detalhes tell it (#2050, #2055, #2057): the resolver's
 * `details` when the server sent them (`playerFilm` in frontend/src/content/player-details.ts),
 * else what the home's card knew.
 */
internal data class FilmFacts(
    val title: String,
    val year: Int? = null,
    /** "1h38", as the engine's `sessionDuration` writes it. */
    val duration: String? = null,
    val genres: List<String> = emptyList(),
    val synopsis: String? = null,
    val imdbRating: Double? = null,
    /** ClassInd's rating, else another country's on its scale: `L`, `10`... `18`. */
    val ageRating: String? = null,
    val directors: List<String> = emptyList(),
    /** The top-billed first. */
    val cast: List<String> = emptyList(),
    val score: Score? = null,
    /** Her strongest Evidência for the film (#2052). */
    val evidence: String? = null
) {
    /** Year and duration: "2015 · 1h38". */
    val facts get() = listOfNotNull(year?.toString(), duration).joinToString(" · ").ifBlank { null }

    /** "Sua nota: 9 de 10 · IMDb 7,9", the Nota first. */
    val ratings get() = listOfNotNull(score?.line, imdbRating?.let { "IMDb " + decimal(it) })

    companion object {
        /** The server's [details], else the home's [card] (with `runtimeMinutes`), titled [title]. */
        fun of(title: String, details: JSONObject?, card: JSONObject?): FilmFacts {
            val from = details ?: card ?: return FilmFacts(title)
            fun text(key: String) = from.optString(key).takeUnless { it.isBlank() || it == "null" || from.isNull(key) }
            fun names(key: String) = from.optJSONArray(key).objects().mapNotNull { it.optString("name").ifBlank { null } }
            val minutes = from.optInt("runtimeMinutes")
            return FilmFacts(
                title = title,
                year = from.optInt("year").takeIf { it > 0 },
                duration = text("duration") ?: minutes.takeIf { it > 0 }?.let(::durationLabel),
                genres = from.optJSONArray("genres").strings(),
                synopsis = text("synopsis"),
                imdbRating = from.optDouble("imdbRating").takeIf { it > 0 },
                ageRating = text("ageRating"),
                directors = names("directors"),
                cast = names("cast"),
                score = from.optJSONObject("score")?.let { Score(it.optBoolean("predicted"), it.optString("text")) },
                evidence = text("evidence")
            )
        }
    }
}

/** The engine's `sessionDuration`: "1h38", "45min". */
internal fun durationLabel(minutes: Int) =
    if (minutes >= 60) "${minutes / 60}h${(minutes % 60).toString().padStart(2, '0')}" else "${minutes}min"

private fun decimal(value: Double) = NumberFormat.getNumberInstance(portuguese).apply {
    minimumFractionDigits = 1
    maximumFractionDigits = 1
}.format(value)

private fun JSONArray?.objects() = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONArray?.strings() = if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).ifBlank { null } }

/** The source playing, as Detalhes tells it: its picture and size, who lists it, its release name and its audio. */
internal data class PlayingDetails(val picture: String, val provider: String? = null, val release: String? = null, val audio: String? = null)

private val ADDONS = mapOf("torrentio" to "Torrentio", "mediafusion" to "MediaFusion", "comet" to "Comet", "brazuca" to "Brazuca")

/** `playingDetails` in packages/finder/source-details.ts, from the resolver's `sourceDetails`. */
internal fun playingDetails(details: JSONArray?, playing: Int): PlayingDetails {
    val detail = details.objects().firstOrNull { it.optInt("next") == playing } ?: JSONObject()
    val size = detail.optLong("size").takeIf { detail.has("size") && it > 0 }
    val picture = listOfNotNull(
        detail.optInt("resolution").takeIf { it > 0 }?.let(::resolutionLabel),
        detail.optString("codec").ifBlank { null },
        *detail.optJSONArray("hdr").strings().toTypedArray(),
        size?.let(::sizeLabel)
    )
    val addons = detail.optJSONArray("addons").strings().joinToString(" + ") { ADDONS[it] ?: it }
    val provider = listOf(addons, detail.optString("site")).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { null }
    return PlayingDetails(
        picture = if (picture.isEmpty()) "Fonte $playing" else picture.joinToString(" · "),
        provider = provider,
        release = detail.optString("release").ifBlank { null },
        audio = audioLabel(detail.optJSONArray("audio").strings(), detail.optString("channels").ifBlank { null })
    )
}

private fun sizeLabel(bytes: Long): String {
    val gb = bytes / 1024.0 / 1024 / 1024
    val (amount, unit) = if (gb >= 1) gb to "GB" else bytes / 1024.0 / 1024 to "MB"
    return NumberFormat.getNumberInstance(portuguese).apply { maximumFractionDigits = if (unit == "GB") 1 else 0 }
        .format(amount) + " " + unit
}

private fun audioLabel(audio: List<String>, channels: String?): String? {
    val languages = if (audio.size > 3) "${audio.size} idiomas" else audio.joinToString(" · ") { it.uppercase() }
    return listOf(languages, channels.orEmpty()).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null }
}

/** One line of Detalhes: what it is ([label]), then its [notes]. */
internal class PanelFact(val value: String, val label: String? = null, val notes: List<String> = emptyList(),
                         val kind: Kind = Kind.BODY, val mark: IntRange? = null) {
    /** [mark] is the part of [value] in the mark's ink: a Nota prevista (DESIGN.md, Two Lights). */
    enum class Kind { TITLE, SUBTITLE, BODY, QUIET }
}

/** Detalhes' film part, as the web's `FilmFacts`: title, episode, facts, ratings, synopsis, who made it. */
internal fun filmFacts(film: FilmFacts, episode: String?): List<PanelFact> = listOfNotNull(
    PanelFact(film.title, kind = PanelFact.Kind.TITLE),
    episode?.let { PanelFact(it, kind = PanelFact.Kind.SUBTITLE) },
    (listOfNotNull(film.facts) + film.genres + listOfNotNull(film.ageRating?.let(::ageRatingLabel)))
        .joinToString(" · ").ifBlank { null }?.let { PanelFact(it, kind = PanelFact.Kind.QUIET) },
    film.ratings.takeIf { it.isNotEmpty() }?.let { ratings ->
        val predicted = film.score?.takeIf { it.predicted }?.line
        PanelFact(ratings.joinToString(" · "), mark = predicted?.let { 0 until it.length })
    },
    film.synopsis?.let { PanelFact(it, kind = PanelFact.Kind.QUIET) },
    film.directors.takeIf { it.isNotEmpty() }?.let { PanelFact(it.joinToString(", "), "Direção") },
    film.cast.takeIf { it.isNotEmpty() }?.let { PanelFact(it.take(5).joinToString(", "), "Elenco") }
)

/** `ageRatingLabel` of the web: "Livre", "Classificação indicativa: 14 anos". */
internal fun ageRatingLabel(rating: String) = if (rating == "L") "Livre" else "$rating anos"
