package cloud.temestudo.finder

import android.content.Context
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

/**
 * The pages she has seen (#2152), kept as the server sent them so the next launch shows them at once and offline:
 * one file per page, named by its key's hash, in storage that backups skip. Only the latest [limit] stay.
 */
internal class SavedPages(context: Context, private val limit: Int = 120) {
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
        val saved = JSONObject(body)
        folder.mkdirs()
        file(key).writeText(JSONObject().put("key", key).put("savedAt", saved.getString("savedAt")).put("page", saved.get("page")).toString())
        entries().sortedByDescending { (_, entry) -> entry.optString("savedAt") }.drop(limit).forEach { (file, _) -> file.delete() }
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
