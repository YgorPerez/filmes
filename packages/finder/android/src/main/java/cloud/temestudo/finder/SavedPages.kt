package cloud.temestudo.finder

import android.content.Context
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

/**
 * The pages she has seen (#2152), kept as the server sent them so the next launch shows them at once and offline:
 * one file per page, named by its key's hash, in storage that backups skip. Only the latest [limit] stay.
 */
internal class SavedPages(private val context: Context, private val phone: Boolean = false, private val limit: Int = if (phone) 50 else 120, private val now: () -> Long = System::currentTimeMillis) {
    private val folder = File(context.noBackupFilesDir, "pages")

    private fun digest(key: String): String {
        val hash = MessageDigest.getInstance("SHA-256").digest(key.encodeToByteArray())
        return hash.joinToString("") { "%02x".format(it) }
    }

    // Group files without parsing every saved page on each write.
    private fun file(key: String): File {
        val name = digest(key) + ".json"
        if (!phone) return File(folder, name)
        val body = JSONObject(key.substringAfter(':'))
        val reader = if (body.has("account")) "account:" + body.getString("account")
            else "profile:" + body.optString("person", body.optJSONArray("attendees")?.optString(0) ?: "")
        val target = File(folder, digest(reader) + "-" + name)
        val legacy = File(folder, name)
        if (!target.exists() && legacy.exists()) legacy.renameTo(target)
        return target
    }

    private fun expired(entry: File): Boolean {
        return phone && now() - entry.lastModified() >= 7 * 86400000L
    }

    private fun entries() = folder.listFiles().orEmpty().mapNotNull { file ->
        runCatching { file to JSONObject(file.readText()) }.getOrNull()
    }

    /** `{"savedAt", "page"}` as written, or null when this page was never kept. */
    @Synchronized fun read(key: String): String? = runCatching {
        val entry = file(key)
        if (expired(entry)) {
            entry.delete()
            return null
        }
        val saved = JSONObject(entry.readText())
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
        val counts = mutableMapOf<String, Int>()
        folder.listFiles().orEmpty().sortedWith(compareByDescending<File> { it == target }
            .thenByDescending { it.lastModified() }).forEach { entry ->
            val reader = if (phone) entry.name.substringBefore('-', "") else ""
            val index = counts[reader] ?: 0
            val bytes = entry.length()
            if (expired(entry) || index >= limit || used + bytes > budget) entry.delete()
            else {
                counts[reader] = index + 1
                used += bytes
            }
        }
    }

    /** "Sair do perfil" (#2170): forgets every page read for [person], alone (`person`) or in a group (`attendees`). */
    @Synchronized fun forgetPerson(person: String) {
        entries().filter { (_, entry) -> readFor(entry.optString("key"), person) }.forEach { (file, _) -> file.delete() }
    }

    private fun readFor(key: String, person: String): Boolean {
        val body = runCatching { JSONObject(key.substringAfter(':')) }.getOrNull() ?: return false
        val attendees = body.optJSONArray("attendees")
        return body.optString("person") == person ||
            body.optJSONObject("filters")?.optString("grupo")?.split(',')?.contains(person) == true ||
            (attendees != null && (0 until attendees.length()).any { attendees.optString(it) == person })
    }

    /** Forgets every page whose key starts with [prefix]; an empty one forgets them all. */
    @Synchronized fun clear(prefix: String) {
        if (prefix.isEmpty()) folder.deleteRecursively()
        else entries().filter { (_, entry) -> entry.optString("key").startsWith(prefix) }.forEach { (file, _) -> file.delete() }
    }
}
