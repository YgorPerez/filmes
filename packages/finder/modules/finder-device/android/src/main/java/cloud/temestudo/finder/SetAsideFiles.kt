package cloud.temestudo.finder

import android.content.Context
import org.json.JSONObject

/**
 * The files whose tracks, read here, lack a language a play asked for (#4865): the next plays that ask for it leave them
 * for last. On the disk it is only the file's id and the language, the [KEPT] newest, and leaving the Casa deletes it.
 */
internal class SetAsideFiles(context: Context) {
    private val saved = context.getSharedPreferences("set_aside_files", Context.MODE_PRIVATE)
    private fun entries() = saved.getString(ENTRIES, null)?.lines().orEmpty()

    fun add(file: String, languages: List<String>) = synchronized(titles) {
        val found = languages.map { "$file ${language(it)}" }.distinct()
        val before = entries()
        // The newest last: the oldest leave first.
        if (!before.containsAll(found))
            saved.edit().putString(ENTRIES, (before - found.toSet() + found).takeLast(KEPT).joinToString("\n")).apply()
    }

    /** Those of [title] that lack [tag]. Only ids of the title are said: any other would tell the server that it failed. */
    fun of(title: String, tag: String): Set<String> = synchronized(titles) {
        val ending = " ${language(tag)}"
        val files = titles[title] ?: return emptySet()
        entries().filter { it.endsWith(ending) }.map { it.removeSuffix(ending) }.filter { it in files }.toSet()
    }

    /** Those of [title] that lack every one of [tags]. */
    fun ofAll(title: String, tags: List<String>): Set<String> =
        tags.map { of(title, it) }.reduceOrNull { files, others -> files intersect others }.orEmpty()

    /** The resolver's [answer] says which files [title] has. */
    fun listed(title: String, answer: JSONObject) = synchronized(titles) {
        val details = answer.optJSONArray("sourceDetails")
        val files = List(details?.length() ?: 0) { details?.optJSONObject(it)?.optString("fileId") } + answer.optString("fileId")
        val known = titles.remove(title).orEmpty()
        titles[title] = known + files.filterNotNull().filter { it.isNotBlank() }
        while (titles.size > TITLES) titles.remove(titles.keys.first())
    }

    fun forget() = saved.edit().clear().apply()

    private companion object {
        const val ENTRIES = "entries"
        const val KEPT = 300
        const val TITLES = 8
        /** Never saved: the page of a title asks for its list before the play does, also after a restart. */
        val titles = LinkedHashMap<String, Set<String>>()
    }
}
