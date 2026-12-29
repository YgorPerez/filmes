package cloud.temestudo.finder

import org.json.JSONObject

/**
 * The file a source plays, as the server keys its subtitles (#1943): the `legendas` [query] that
 * found them, with the file's hash, and the subtitle delay saved for it. A delay moved here is
 * saved under the same query, so the TV and the browser that play the file show the same.
 */
internal data class SubtitleFile(val query: JSONObject, val delayMs: Long) {
    fun json(): JSONObject = JSONObject().put("query", query).put("delay", delayMs)

    /** The request that saves [delayMs] for this file. */
    fun saving(delayMs: Long): JSONObject = JSONObject(query.toString()).put("delay", delayMs)

    /** [question] about the time of a subtitle, which says what file it is of: the server keeps a sure answer for it (#5463). */
    fun naming(question: JSONObject): JSONObject = JSONObject(question.toString()).put("hash", query.get("hash")).put("size", query.get("size"))

    companion object {
        fun of(value: JSONObject?): SubtitleFile? {
            val query = value?.optJSONObject("query") ?: return null
            return if (query.has("hash") && value.has("delay")) SubtitleFile(query, value.getLong("delay")) else null
        }

        /** The file of a `legendas` answer: only when the device read the hash and the server keeps a delay for it. */
        fun answered(query: JSONObject, answer: JSONObject?): SubtitleFile? =
            if (answer != null && query.has("hash") && answer.has("delay")) SubtitleFile(query, answer.getLong("delay")) else null
    }
}

/**
 * What the server found for the file a source plays: its subtitles and, with its hash, its delay,
 * and what it asks this device to read of the file (#1945: `speech`, `embedded`).
 */
internal data class FoundSubtitles(
    val subtitles: List<ExternalSubtitle>, val file: SubtitleFile? = null, val needs: List<String> = emptyList(),
    val chapters: JSONObject? = null
)
