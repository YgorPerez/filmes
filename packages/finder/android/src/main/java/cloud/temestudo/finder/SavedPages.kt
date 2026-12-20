package cloud.temestudo.finder

import android.content.Context
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

/**
 * The pages she has seen (#2152), kept as the server sent them so the next launch shows them at once and offline:
 * one file per page, named by its key's hash, in storage that backups skip. Only the latest [limit] stay.
 */
internal class SavedPages(private val context: Context, private val limit: Int = 120) {
    private val folder = File(context.noBackupFilesDir, "pages")

    private fun file(key: String): File {
        val hash = MessageDigest.getInstance("SHA-256").digest(key.encodeToByteArray())
        return File(folder, hash.joinToString("") { "%02x".format(it) } + ".json")
    }

    private fun entries() = folder.listFiles().orEmpty().mapNotNull { file ->
        runCatching { file to JSONObject(file.readText()) }.getOrNull()
    }

    /** `{"savedAt", "page"}` as written, or null when this page was never kept. */
    @Synchronized fun read(key: String): String? = runCatching {
        val saved = JSONObject(file(key).readText())
        JSONObject().put("savedAt", saved.getString("savedAt")).put("page", saved.get("page")).toString()
    }.getOrNull()

    @Synchronized fun write(key: String, body: String) {
        if (VideoCache.pageBudget(context) <= 0) return
        val saved = JSONObject(body)
        folder.mkdirs()
        val target = file(key)
        target.writeText(JSONObject().put("key", key).put("savedAt", saved.getString("savedAt")).put("page", saved.get("page")).toString())
        // Only inspect file metadata on the hot path. Reading every title
        // and parsing all 120 JSON documents blocked subsequent cache hits.
        val timestamp = runCatching { java.time.Instant.parse(saved.getString("savedAt")).toEpochMilli() }.getOrNull()
        if (timestamp != null) target.setLastModified(timestamp)
        val budget = VideoCache.pageBudget(context)
        var used = 0L
        folder.listFiles().orEmpty().sortedWith(compareByDescending<File> { it == target }
            .thenByDescending { it.lastModified() }).forEachIndexed { index, entry ->
            val bytes = entry.length()
            if (index >= limit || used + bytes > budget) entry.delete() else used += bytes
        }
    }

    /** "Sair do perfil" (#2170): forgets every page read for [person], alone (`person`) or in a group (`attendees`). */
    @Synchronized fun forgetPerson(person: String) {
        entries().filter { (_, entry) -> readFor(entry.optString("key"), person) }.forEach { (file, _) -> file.delete() }
    }

    private fun readFor(key: String, person: String): Boolean {
        val body = runCatching { JSONObject(key.substringAfter(':')) }.getOrNull() ?: return false
        val attendees = body.optJSONArray("attendees")
        return body.optString("person") == person || (attendees != null && (0 until attendees.length()).any { attendees.optString(it) == person })
    }

    /** Forgets every page whose key starts with [prefix]; an empty one forgets them all. */
    @Synchronized fun clear(prefix: String) {
        if (prefix.isEmpty()) folder.deleteRecursively()
        else entries().filter { (_, entry) -> entry.optString("key").startsWith(prefix) }.forEach { (file, _) -> file.delete() }
    }
}
