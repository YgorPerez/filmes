package cloud.temestudo.finder

import android.content.Context
import java.io.File
import java.io.InputStream
import java.util.UUID
import org.json.JSONObject

data class Download(val person: String, val name: String, val id: String, val title: String, val quality: Int) {
    constructor(data: JSONObject) : this(data.getString("person"), data.getString("name"),
        data.getString("id"), data.getString("title"), data.getInt("quality"))

    fun json() = JSONObject().put("person", person).put("name", name).put("id", id)
        .put("title", title).put("quality", quality)
}

class DownloadStore(context: Context) {
    private val root = File(context.filesDir, "downloads")

    private fun entries() = root.listFiles().orEmpty().mapNotNull { dir ->
        if (dir.name.endsWith(".part") || !File(dir, "video").isFile) null
        else runCatching { Download(JSONObject(File(dir, "film").readText())) to dir }.getOrNull()
    }

    fun library(person: String) = entries().map { it.first }.filter { it.person == person }
    fun profiles() = entries().map { it.first }.associate { it.person to it.name }

    private fun find(person: String, id: String) =
        entries().firstOrNull { it.first.person == person && it.first.id == id }?.second

    fun file(person: String, id: String) = find(person, id)?.let { File(it, "video") }

    fun save(film: Download, input: InputStream, length: Long, progress: (Long) -> Unit) {
        val id = UUID.randomUUID().toString()
        val staging = File(root, "$id.part")
        check(staging.mkdirs())
        try {
            val buffer = ByteArray(65536)
            var size = 0L
            File(staging, "video").outputStream().use { out ->
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    out.write(buffer, 0, count)
                    size += count
                    progress(size)
                }
            }
            check(size > 0 && (length < 0 || size == length))
            File(staging, "film").writeText(film.json().toString())
            val previous = find(film.person, film.id)
            check(staging.renameTo(File(root, id)))
            previous?.deleteRecursively()
        } finally {
            staging.deleteRecursively()
        }
    }

    fun discardInterrupted() {
        root.listFiles().orEmpty().filter { it.name.endsWith(".part") }.forEach { it.deleteRecursively() }
    }

    fun clear() { check(root.deleteRecursively()) }
}
