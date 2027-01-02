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
data class Caption(val language: String, val origin: SubtitleOrigin = SubtitleOrigin.EMBEDDED, val forced: Boolean = false,
                   val label: String? = null, val synced: Boolean = false)

private val dialogue = Regex("""\b(full|dialogues?|di[aá]logos?|complet[ao]s?)\b""", RegexOption.IGNORE_CASE)
private val signs = Regex("""\b(forced|forçad[ao]|signs?|songs?|placas?|letreiros?|m[uú]sicas?|canções|s\s*&\s*s)\b""", RegexOption.IGNORE_CASE)
internal fun Caption.partial() = forced || (
    label != null && !dialogue.containsMatchIn(label) && signs.containsMatchIn(label))

private val brazilianTag = Regex("""(?:pt|por)[-_]br""", RegexOption.IGNORE_CASE)
internal fun brazilian(tag: String) = brazilianTag.matches(tag.trim())

/** The same tiers as subtitleRank in subtitles.ts. Ties retain release fit from the server. */
internal fun Caption.rank(requested: String): Int {
    val tier = SubtitleOrigin.entries.size
    return origin.ordinal + (if (partial()) 2 * tier else 0) +
        (if (brazilian(requested) && !brazilian(language)) tier else 0)
}

/**
 * A subtitle the server found for the file (#1942), side-loaded beside the video: who has it
 * ([provider]; `embedded` is the file's own track the server read), the [release] it was made
 * for, and the server's [note] ("traduzida", #1944). A [synced] one (#2048) is served aligned to
 * the file at [url], and with the timing it came with at [raw]. [sameRelease]: found by the title, and
 * made for the release that plays (#3549).
 */
data class ExternalSubtitle(
    val id: String, val url: String, val language: String, val origin: SubtitleOrigin, val note: String? = null,
    val provider: String? = null, val release: String? = null, val hearingImpaired: Boolean = false,
    val synced: Boolean = false, val raw: String? = null, val fps: Double? = null, val sameRelease: Boolean = false,
    /** Its time was confirmed for this file in another viewing (#5463). */ val kept: Boolean = false,
    /** The time this device confirmed for the lines at [url] in another play of the file (#5463). */
    val fit: SpeechFit? = null
) {
    /** Where it is as it was found, whatever moved it. */
    val found get() = raw ?: url

    /** More than one said so: there is nothing left to check. */
    val settled get() = kept && synced

    /** What it is (#2047), the web's `externalLabel` (packages/finder/subtitles.ts): "do título · Subdl · Film.720p". */
    val label: String get() {
        if (provider == "embedded") return "embutida"
        val match = when (origin) {
            SubtitleOrigin.HASH -> "deste arquivo"
            SubtitleOrigin.TRANSLATED -> "traduzida"
            else -> "do título"
        }
        // A translation always names DeepL, as the Créditos say it does (#2531).
        val by = provider ?: "DeepL".takeIf { origin == SubtitleOrigin.TRANSLATED }
        return listOfNotNull(match, by, release, "para surdos".takeIf { hearingImpaired }, note?.takeIf { it != match })
            .joinToString(" · ")
    }

    /** Found for the language she asked for in this viewing alone (#3466), beside the profile's. */
    val asked get() = id.endsWith(ASKED)
    fun asAsked() = if (asked) this else copy(id = id + ASKED)

    /** As the server sent it, to keep it with the source. */
    fun json(): JSONObject = JSONObject().put("url", url.removePrefix(ORIGIN)).put("language", language)
        .put("match", origin.name.lowercase()).put("note", note).put("provider", provider).put("release", release)
        .put("hearingImpaired", hearingImpaired).put("fps", fps).put("synced", synced).put("raw", raw?.removePrefix(ORIGIN))
        .put("sameRelease", sameRelease).put("kept", kept)
        .putOpt("fit", fit?.json())

    companion object {
        private const val ASKED = "-asked"

        /** The server's list; an entry it cannot read is skipped. */
        fun list(values: JSONArray?): List<ExternalSubtitle> = (0 until (values?.length() ?: 0)).mapNotNull { i ->
            val item = values!!.optJSONObject(i) ?: return@mapNotNull null
            val origin = when (item.optString("match")) {
                "hash" -> SubtitleOrigin.HASH
                "imdb" -> SubtitleOrigin.IMDB
                "translated" -> SubtitleOrigin.TRANSLATED
                else -> return@mapNotNull null
            }
            fun text(key: String) = item.optString(key).takeIf { item.has(key) && it.isNotBlank() && it != "null" }
            val url = item.optString("url")
            if (!url.startsWith("/api/legendas/")) return@mapNotNull null
            val raw = text("raw")?.takeIf { it.startsWith("/api/legendas/") }
            ExternalSubtitle("finder-${origin.name.lowercase()}-$i", ORIGIN + url, item.optString("language"), origin,
                text("note"), text("provider"), text("release"), item.optBoolean("hearingImpaired"),
                item.optBoolean("synced") && raw != null, raw?.let { ORIGIN + it },
                item.optDouble("fps").takeIf { it.isFinite() && it > 0 }, item.optBoolean("sameRelease"),
                item.optBoolean("kept"), runCatching { SpeechFit.of(item.optJSONObject("fit")) }.getOrNull())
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

/** The ISO 639-2 codes a file may write as in a library (`ger`), and the ones Java's locales give (`deu`). */
private val BIBLIOGRAPHIC = mapOf(
    "alb" to "sqi", "arm" to "hye", "baq" to "eus", "bur" to "mya", "chi" to "zho", "cze" to "ces", "dut" to "nld",
    "fre" to "fra", "geo" to "kat", "ger" to "deu", "gre" to "ell", "ice" to "isl", "mac" to "mkd", "mao" to "mri",
    "may" to "msa", "per" to "fas", "rum" to "ron", "slo" to "slk", "tib" to "bod", "wel" to "cym",
)

/**
 * What the system says of a language tag, asked once for each. The player's lists ask it of every track and source
 * several times as a film gets ready, which held a TV's main thread for up to two seconds (#5292).
 */
internal class OfTag<V : Any>(private val ask: (String) -> V) {
    private val said = java.util.concurrent.ConcurrentHashMap<String, V>()
    operator fun invoke(tag: String): V = said.getOrPut(tag) { ask(tag) }
}

private val codes = OfTag { tag ->
    val locale = Locale.forLanguageTag(tag.trim().replace('_', '-'))
    val code = runCatching { locale.isO3Language }.getOrDefault(locale.language)
    BIBLIOGRAPHIC[code] ?: code
}

/** The language of a tag, one code for all its forms: `de`, `de-AT`, `deu` and `ger` are the same. */
internal fun language(tag: String): String = codes(tag)

/**
 * Which subtitle starts showing, or none. With the audio in the subtitle language, only a forced
 * track, unless the profile asks for subtitles always. Otherwise, in the first of her languages
 * some track is in: the file's own >
 * external by the file's hash > external by the title's IMDb id > translated.
 */
fun FinderPlaybackPlan.subtitleIndex(audio: String, tracks: List<Caption>): Int? {
    val languages = lists.subtitles.map(::language)
    val primary = languages.firstOrNull() ?: return null
    val onlyForced = (animeAudio || subtitlesOnlyWhenAudioDiffers) && audio.isNotBlank() && language(audio) == primary
    fun firstLanguage(full: Boolean) = languages.firstOrNull { code ->
        tracks.any { (!full || !it.partial()) && language(it.language) == code }
    }
    val wanted = if (onlyForced) primary else firstLanguage(true) ?: (if (animeAudio) null else firstLanguage(false)) ?: return null
    val inLanguage = tracks.indices.filter { language(tracks[it].language) == wanted }
    val forced = inLanguage.firstOrNull { tracks[it].partial() }
    if (onlyForced) return forced
    return tracks.indexIn(lists.subtitles[languages.indexOf(wanted)])
}

/** The one of these tracks in the language [code]: the whole one before the forced, then the most trusted. */
internal fun List<Caption>.indexIn(code: String): Int? = indices.filter { language(this[it].language) == language(code) }
    .minWithOrNull(compareBy<Int> { this[it].rank(code) }.thenByDescending { this[it].synced })

private const val CHUNK = 65536L

/** The OpenSubtitles hash of the file at [url] and its size, from its first and last 64 KiB. */
internal fun fileHash(client: OkHttpClient, url: String, video: VideoCache.Phone? = null,
                      chapterFailed: (Exception) -> Unit = {}, reads: RaceCancel? = null, chapters: ((JSONObject?) -> Unit)? = null): Pair<String, Long> {
    fun inspect(first: ByteArray, length: Long, read: (Long, Long) -> ByteArray) {
        if (chapters == null) return
        try {
            chapters(chapterMarkers(first, length, read))
        } catch (error: Exception) {
            chapterFailed(error)
        }
    }
    reads?.checkActive()
    val length = video?.length?.invoke()
    if (video != null && length != null) {
        val count = minOf(CHUNK, length)
        fun read(start: Long, size: Long = count): ByteArray {
            reads?.checkActive()
            val source = video.createDataSource()
            try {
                source.open(androidx.media3.datasource.DataSpec(android.net.Uri.parse(url), start, size))
                return androidx.media3.datasource.DataSourceUtil.readToEnd(source).also { check(it.size.toLong() == size) }
            } finally {
                source.close()
            }
        }
        val first = read(0)
        inspect(first, length, ::read)
        return hashEnds(length, first, if (count == length) first else read(length - count))
    }
    fun range(from: Long, to: Long): Pair<String?, ByteArray> {
        val request = Request.Builder().url(url).header("Range", "bytes=$from-$to").build()
        reads?.checkActive()
        return client.newCall(request).also { reads?.onCancel(it::cancel) }.readRange(to - from + 1)
    }
    val (contentRange, head) = range(0, CHUNK - 1)
    val size = contentRange?.substringAfterLast('/')?.toLongOrNull() ?: error("size")
    check(size > 0)
    inspect(head, size) { start, count ->
        val (content, data) = range(start, start + count - 1)
        check(content?.startsWith("bytes $start-") == true)
        data
    }
    // A file under 64 KiB is read whole at both ends, as OpenSubtitles' own readers do.
    val chunk = minOf(CHUNK, size)
    val (_, tail) = range(size - chunk, size - 1)
    return hashEnds(size, head.copyOf(chunk.toInt()), tail)
}

/**
 * The `Content-Range` and the bytes of a range of [count], fewer at the end of the file. Real-Debrid's host goes on
 * past it to the end of the file (#3626): that is not read.
 */
internal fun okhttp3.Call.readRange(count: Long): Pair<String?, ByteArray> = execute().use {
    if (it.code != 206) throw NoRange(it.code)
    val body = it.body!!.source()
    body.request(count)
    val bytes = body.buffer.readByteArray(minOf(count, body.buffer.size))
    if (it.body!!.contentLength() !in 0..count) cancel()
    it.header("Content-Range") to bytes
}

/** A server that did not give the range asked for. */
internal class NoRange(val status: Int) : java.io.IOException("no range $status")

private fun hashEnds(size: Long, head: ByteArray, tail: ByteArray): Pair<String, Long> {
    var hash = size
    for (part in listOf(head, tail)) {
        val words = java.nio.ByteBuffer.wrap(part).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        while (words.remaining() >= 8) hash += words.long
    }
    return String.format("%016x", hash) to size
}

/**
 * What the lookup sends beside the playback [body]: her other subtitle languages, in order (#2047),
 * whether the server aligns the subtitles made for another release (#2048; on by default) and the
 * release name of the file the resolver's [source] plays, which ranks the ones found by the title (#2640).
 */
internal fun subtitleRequest(body: JSONObject, profile: JSONObject?, source: JSONObject? = null): JSONObject {
    val ask = JSONObject(body.toString())
    profile?.optJSONArray("subtitleFallbacks")?.let { ask.put("subtitleFallbacks", it) }
    source?.let { playingDetail(it.optJSONArray("sourceDetails"), it.optInt("next")) }?.let { detail ->
        detail.release?.let { ask.put("release", it) }
        detail.inlineSubtitles?.let { ask.put("inline", it) }
    }
    return ask.put("autosync", profile?.optBoolean("subtitleAutosync", true) ?: true)
}

/**
 * The external subtitles of what the player reads at [url], asked with the playback [body] the
 * source came from: by the file's hash when it answers ranges, else by the title, and, with the
 * hash, the subtitle delay saved for the file (#1943). None when the server cannot say in
 * [budgetMs]: the film plays without them.
 */
internal fun findSubtitles(
    requests: FinderRequests, client: OkHttpClient, token: String, body: JSONObject, url: String,
    language: String, budgetMs: Long = 4000, video: VideoCache.Phone? = null,
    reads: RaceCancel? = null, chapterFailed: (Exception) -> Unit = {}
): FoundSubtitles {
    val quick = client.newBuilder().callTimeout(budgetMs / 2, TimeUnit.MILLISECONDS).build()
    val query = JSONObject(body.toString()).put("language", language)
    var chapters: JSONObject? = null
    runCatching { fileHash(quick, url, video, chapterFailed, reads) { chapters = it } }
        .onSuccess { (hash, size) -> query.put("hash", hash).put("size", size) }
        .onFailure { LinkSource.say("subtitle hash, ${it.javaClass.simpleName},", 0, 0) }
    if (reads?.cancelled == true) return FoundSubtitles(emptyList())
    val answer = runCatching { requests.subtitles(token, query, reads) }
        .onFailure { LinkSource.say("subtitles, ${it.javaClass.simpleName},", 0, 0) }.getOrNull()
    val needs = answer?.optJSONArray("local")?.let { list -> List(list.length()) { list.optString(it) } }.orEmpty()
    return FoundSubtitles(ExternalSubtitle.list(answer?.optJSONArray("subtitles")), SubtitleFile.answered(query, answer), needs, chapters)
}
