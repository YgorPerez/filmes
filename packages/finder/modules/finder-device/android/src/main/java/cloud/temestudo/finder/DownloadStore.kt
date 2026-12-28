package cloud.temestudo.finder

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.InputStream
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

data class Download(val person: String, val name: String, val id: String, val title: String, val quality: Int,
                    val show: String? = null, val season: Int = 0, val number: Int = 0, val successorCode: String = "",
                    /** The ids an Episódio went by before this one (#4137). */
                    val former: List<String> = emptyList(), val airDate: String = "") {
    constructor(data: JSONObject) : this(data.getString("person"), data.getString("name"),
        data.getString("id"), data.getString("title"), data.getInt("quality"),
        if (data.has("show")) data.getString("show") else null, data.optInt("season"), data.optInt("number"), data.optString("successorCode"),
        data.optJSONArray("former")?.everyString().orEmpty(), data.optString("airDate"))

    fun goesBy(id: String) = id == this.id || id in former

    /** The same Episódio, whichever of its ids each one says. */
    fun isSame(other: Download) = person == other.person && (goesBy(other.id) || other.goesBy(id))

    fun json() = JSONObject().put("person", person).put("name", name).put("id", id)
        .put("title", title).put("quality", quality).apply {
            if (airDate.isNotEmpty()) put("airDate", airDate)
            if (successorCode.isNotEmpty()) put("successorCode", successorCode)
            if (show != null) put("show", show).put("season", season).put("number", number)
            if (former.isNotEmpty()) put("former", JSONArray(former))
        }
}

private val CODE = Regex("T(\\d+)E(\\d+)")

/** The Episódio of [library] to offer after this one. The site said which one follows, past the fillers she skips
 * (#4206): one of those that is here too is not offered. */
internal fun Download.next(library: List<Download>): Download? {
    val order = compareBy<Download>({ it.season }, { it.number })
    val follows = CODE.matchEntire(successorCode)?.destructured
        ?.let { (season, number) -> copy(season = season.toInt(), number = number.toInt()) }
    return library.filter { it.show == show && order.compare(it, this) > 0 && (follows == null || order.compare(it, follows) >= 0) }
        .minWithOrNull(order)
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
        replace(queue, JSONArray(rows).toString())
    }

    private fun replace(file: AtomicFile, text: String) {
        val output = file.startWrite()
        try {
            output.write(text.toByteArray())
            file.finishWrite(output)
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
    }

    // Under the lock: a read of an AtomicFile throws away what another thread is writing in it.
    private fun entries() = synchronized(lock) {
        root.listFiles().orEmpty().mapNotNull { dir ->
            if (dir.name.endsWith(".part") || !File(dir, "video").isFile) null
            else runCatching { Download(JSONObject(String(AtomicFile(File(dir, "film")).readFully()))) to dir }.getOrNull()
        }
    }

    /**
     * Gives the Episódios of [moves] their new ids (#4137), an old one to what it is now: what is on the phone and what
     * waits in the queue. The video and where she stopped stay where they are. One she has under both ids stays as two.
     * Returns whose they are.
     */
    internal fun move(moves: Map<String, String>): Set<String> = synchronized(lock) {
        val people = mutableSetOf<String>()
        val kept = entries()
        val jobs = jobs()
        val all = kept.map { it.first } + jobs.map(::Download)
        fun moved(film: Download): Download? {
            val id = moves[film.id] ?: return null
            if (id == film.id || all.any { it.person == film.person && it.goesBy(id) && !it.goesBy(film.id) }) return null
            people.add(film.person)
            return film.copy(id = id, former = film.former + film.id)
        }
        for ((film, dir) in kept) moved(film)?.let { replace(AtomicFile(File(dir, "film")), it.json().toString()) }
        var waiting = false
        for (job in jobs) moved(Download(job))?.let {
            job.put("id", it.id).put("former", JSONArray(it.former))
            waiting = true
        }
        if (waiting) saveJobs(jobs)
        people
    }

    /** [film] by the id it goes by in the queue now: it may have changed while the video was on its way. */
    internal fun current(film: Download): Download = synchronized(lock) {
        val job = jobs().map(::Download).firstOrNull { it.isSame(film) } ?: return film
        film.copy(id = job.id, former = job.former)
    }

    fun library(person: String) = entries().map { it.first }.filter { it.person == person }
    fun profiles() = entries().map { it.first }.associate { it.person to it.name }

    private fun find(person: String, id: String): File? {
        val hers = entries().filter { it.first.person == person }
        return (hers.firstOrNull { it.first.id == id } ?: hers.firstOrNull { it.first.goesBy(id) })?.second
    }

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
            val now = current(film)
            File(staging, "film").writeText(now.json().toString())
            val previous = find(now.person, now.id)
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
