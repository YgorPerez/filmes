package cloud.temestudo.finder

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.InputStream
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

data class Download(val person: String, val name: String, val id: String, val title: String, val quality: Int,
                    val show: String? = null, val season: Int = 0, val number: Int = 0, val successorCode: String = "") {
    constructor(data: JSONObject) : this(data.getString("person"), data.getString("name"),
        data.getString("id"), data.getString("title"), data.getInt("quality"),
        if (data.has("show")) data.getString("show") else null, data.optInt("season"), data.optInt("number"), data.optString("successorCode"))

    fun json() = JSONObject().put("person", person).put("name", name).put("id", id)
        .put("title", title).put("quality", quality).apply {
            if (successorCode.isNotEmpty()) put("successorCode", successorCode)
            if (show != null) put("show", show).put("season", season).put("number", number)
        }
}

internal fun storageSize(bytes: Long) = if (bytes < 1_000_000) "$bytes B" else
    java.lang.String.format(java.util.Locale.forLanguageTag("pt-BR"), "%.1f MB", bytes / 1_000_000.0)

internal class DownloadCapacity(required: Long, available: Long) : java.io.IOException(
    "Libere espaço e tente novamente. Vídeo de ${storageSize(required)} · ${storageSize(available)} livres."
)

class DownloadStore(context: Context) {
    // All stores in the app share one directory. Only short filesystem operations
    // and pairing changes take this lock, never network reads.
    companion object {
        internal val lock = Any()
    }

    private val root = File(context.filesDir, "downloads")

    private val queue = AtomicFile(File(root, "queue"))

    // The caller holds lock across read, deduplication and atomic replacement.
    internal fun jobs(): MutableList<JSONObject> {
        val data = try { queue.readFully() } catch (_: java.io.FileNotFoundException) { return mutableListOf() }
        val rows = JSONArray(String(data, Charsets.UTF_8))
        return MutableList(rows.length()) { rows.getJSONObject(it) }
    }

    internal fun saveJobs(rows: List<JSONObject>) {
        if (rows.isEmpty()) return queue.delete()
        val output = queue.startWrite()
        try {
            output.write(JSONArray(rows).toString().toByteArray())
            queue.finishWrite(output)
        } catch (error: Exception) {
            queue.failWrite(output)
            throw error
        }
    }

    private fun entries() = root.listFiles().orEmpty().mapNotNull { dir ->
        if (dir.name.endsWith(".part") || !File(dir, "video").isFile) null
        else runCatching { Download(JSONObject(File(dir, "film").readText())) to dir }.getOrNull()
    }

    fun library(person: String) = entries().map { it.first }.filter { it.person == person }
    fun profiles() = entries().map { it.first }.associate { it.person to it.name }

    private fun find(person: String, id: String) =
        entries().firstOrNull { it.first.person == person && it.first.id == id }?.second

    fun file(person: String, id: String) = find(person, id)?.let { File(it, "video") }

    /** Where the player left the file, in ms: 0 once it was seen to the end, null when it never played (#2918). */
    fun place(person: String, id: String): Int? = synchronized(lock) {
        find(person, id)?.let { File(it, "place") }?.takeIf(File::isFile)?.let { file ->
            runCatching { String(AtomicFile(file).readFully()).toInt() }.getOrNull()
        }
    }

    fun savePlace(person: String, id: String, ms: Int): Unit = synchronized(lock) {
        val file = AtomicFile(File(find(person, id) ?: return, "place"))
        // The place is a convenience: a full disk must not stop the film.
        val output = runCatching { file.startWrite() }.getOrNull() ?: return
        runCatching { output.write(ms.toString().toByteArray()) }
            .onSuccess { file.finishWrite(output) }.onFailure { file.failWrite(output) }
    }

    internal fun remove(person: String, id: String) = synchronized(lock) {
        find(person, id)?.let { check(it.deleteRecursively()) }
    }

    inner class Pending internal constructor(
        private val film: Download,
        private val stillPaired: () -> Boolean
    ) : AutoCloseable {
        private val id = UUID.randomUUID().toString()
        private val staging = File(root, "$id.part")
        private var complete = false

        init {
            synchronized(lock) {
                check(stillPaired())
                check(staging.mkdirs())
            }
        }

        fun copy(input: InputStream, length: Long, progress: (Long) -> Unit) {
            check(!complete && length > 0)
            // Leave room for metadata and the atomic queue replacement.
            fun checkSpace(written: Long) {
                val free = staging.usableSpace
                if (length - written > free - 1_048_576) throw DownloadCapacity(length, free)
            }
            checkSpace(0)
            val buffer = ByteArray(65536)
            var size = 0L
            synchronized(lock) { File(staging, "video").outputStream() }.use { out ->
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    if (size > 0) checkSpace(size)
                    size += count
                    check(size <= length)
                    out.write(buffer, 0, count)
                    progress(size)
                }
            }
            check(size == length)
            complete = true
        }

        internal fun playable(test: (File) -> Boolean) = complete && test(File(staging, "video"))

        fun publish(): Unit = synchronized(lock) {
            // Pairing changes remove the staging directory. Never recreate it.
            check(complete && stillPaired() && staging.isDirectory)
            File(staging, "film").writeText(film.json().toString())
            val previous = find(film.person, film.id)
            check(staging.renameTo(File(root, id)))
            previous?.deleteRecursively()
        }

        override fun close() {
            synchronized(lock) { staging.deleteRecursively() }
        }
    }

    fun discardInterrupted() = synchronized(lock) {
        val files = root.listFiles() ?: return@synchronized !root.exists()
        files.filter { it.name.endsWith(".part") }.all { it.deleteRecursively() }
    }

    fun clear() = synchronized(lock) { check(root.deleteRecursively()) }
}
