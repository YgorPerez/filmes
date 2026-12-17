package cloud.temestudo.finder

import java.util.Locale
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

/** Where a subtitle comes from, the most trusted first (the web's order: packages/finder/subtitles.ts). */
enum class SubtitleOrigin { EMBEDDED, HASH, IMDB, TRANSLATED }

/** A subtitle track the player can show. A forced track has only a dubbed film's foreign lines. */
data class Caption(val language: String, val origin: SubtitleOrigin = SubtitleOrigin.EMBEDDED, val forced: Boolean = false)

/**
 * A subtitle the server found for the file (#1942), side-loaded beside the video. [note] is what
 * the server says after its name: "traduzida" (#1944), or when translation returns.
 */
data class ExternalSubtitle(
    val id: String, val url: String, val language: String, val origin: SubtitleOrigin, val note: String? = null
) {
    /** The track's name in the panel, as the web player gives it (packages/finder/subtitles.ts). */
    val label: String get() = when (origin) {
        SubtitleOrigin.HASH -> "Legenda deste arquivo"
        SubtitleOrigin.TRANSLATED -> "Legenda"
        else -> "Legenda do título"
    } + (note?.let { " · $it" } ?: "")

    companion object {
        /** The server's list; an entry it cannot read is skipped. */
        fun list(values: JSONArray?): List<ExternalSubtitle> = (0 until (values?.length() ?: 0)).mapNotNull { i ->
            val item = values!!.optJSONObject(i) ?: return@mapNotNull null
            val origin = when (item.optString("match")) {
                "hash" -> SubtitleOrigin.HASH
                "imdb" -> SubtitleOrigin.IMDB
                "translated" -> SubtitleOrigin.TRANSLATED
                else -> return@mapNotNull null
            }
            val url = item.optString("url")
            if (!url.startsWith("/api/legendas/")) return@mapNotNull null
            val note = item.optString("note").takeIf { it.isNotBlank() }
            ExternalSubtitle("finder-${origin.name.lowercase()}-$i", ORIGIN + url, item.optString("language"), origin, note)
        }

        /** Which track Media3 side-loaded from [ExternalSubtitle.id]; the file's own otherwise. */
        fun origin(formatId: String?): SubtitleOrigin = when {
            formatId == null -> SubtitleOrigin.EMBEDDED
            formatId.contains("finder-hash-") -> SubtitleOrigin.HASH
            formatId.contains("finder-imdb-") -> SubtitleOrigin.IMDB
            formatId.contains("finder-translated-") -> SubtitleOrigin.TRANSLATED
            else -> SubtitleOrigin.EMBEDDED
        }
    }
}

internal fun language(tag: String): String {
    val locale = Locale.forLanguageTag(tag)
    return runCatching { locale.isO3Language }.getOrDefault(locale.language)
}

/**
 * Which subtitle starts showing, or none. With the audio in the subtitle language, only a forced
 * track, unless the profile asks for subtitles always. Otherwise, in that language: the file's own >
 * external by the file's hash > external by the title's IMDb id > translated.
 */
fun FinderPlaybackPlan.subtitleIndex(audio: String, tracks: List<Caption>): Int? {
    val wanted = language(subtitleLanguage)
    val inLanguage = tracks.indices.filter { language(tracks[it].language) == wanted }
    val forced = inLanguage.firstOrNull { tracks[it].forced }
    if (subtitlesOnlyWhenAudioDiffers && audio.isNotBlank() && language(audio) == wanted) return forced
    return inLanguage.filter { !tracks[it].forced }.minByOrNull { tracks[it].origin.ordinal } ?: forced
}

private const val CHUNK = 65536L

/** The OpenSubtitles hash of the file at [url] and its size, from its first and last 64 KiB. */
internal fun fileHash(client: OkHttpClient, url: String): Pair<String, Long> {
    fun range(from: Long, to: Long): Pair<String?, ByteArray> {
        val request = Request.Builder().url(url).header("Range", "bytes=$from-$to").build()
        client.newCall(request).execute().use {
            check(it.code == 206) { "no range ${it.code}" }
            return it.header("Content-Range") to it.body!!.bytes()
        }
    }
    val (contentRange, head) = range(0, CHUNK - 1)
    val size = contentRange?.substringAfterLast('/')?.toLongOrNull() ?: error("size")
    check(size > 0)
    // A file under 64 KiB is read whole at both ends, as OpenSubtitles' own readers do.
    val chunk = minOf(CHUNK, size)
    val (_, tail) = range(size - chunk, size - 1)
    var hash = size
    for (part in listOf(head.copyOf(chunk.toInt()), tail)) {
        val words = java.nio.ByteBuffer.wrap(part).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        while (words.remaining() >= 8) hash += words.long
    }
    return String.format("%016x", hash) to size
}

/**
 * The external subtitles of what the player reads at [url], asked with the playback [body] the
 * source came from: by the file's hash when it answers ranges, else by the title, and, with the
 * hash, the subtitle delay saved for the file (#1943). None when the server cannot say in
 * [budgetMs]: the film plays without them.
 */
internal fun findSubtitles(
    requests: FinderRequests, client: OkHttpClient, token: String, body: JSONObject, url: String,
    language: String, budgetMs: Long = 4000
): FoundSubtitles {
    val quick = client.newBuilder().callTimeout(budgetMs / 2, TimeUnit.MILLISECONDS).build()
    val query = JSONObject(body.toString()).put("language", language)
    runCatching { fileHash(quick, url) }.onSuccess { (hash, size) -> query.put("hash", hash).put("size", size) }
    val answer = runCatching { requests.subtitles(token, query) }.getOrNull()
    val needs = answer?.optJSONArray("local")?.let { list -> List(list.length()) { list.optString(it) } }.orEmpty()
    return FoundSubtitles(ExternalSubtitle.list(answer?.optJSONArray("subtitles")), SubtitleFile.answered(query, answer), needs)
}
