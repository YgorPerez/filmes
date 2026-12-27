package cloud.temestudo.finder

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.OpenableColumns
import android.util.JsonReader
import android.util.JsonToken
import java.util.UUID
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executor
import javax.xml.parsers.SAXParserFactory
import okio.Buffer
import okio.GzipSource
import org.xml.sax.InputSource
import org.xml.sax.helpers.DefaultHandler
import org.json.JSONArray
import org.json.JSONObject

private const val MAX_BYTES = 20 * 1024 * 1024

internal class ImportRefusal(val code: String) : IllegalArgumentException(code)

// Never attach the original exception: XML and JSON parsers can quote the input.
private inline fun <T> parsed(code: String, read: () -> T): T = try {
    read()
} catch (error: ImportRefusal) {
    throw error
} catch (_: Exception) {
    throw ImportRefusal(code)
}

/** Worker-confined. Preview and apply use the very same bytes, even across an OAuth retry. */
internal class ImportFile {
    private var selected: Pair<String, ByteArray>? = null

    fun select(name: String, bytes: ByteArray): String {
        clear()
        val key = UUID.randomUUID().toString()
        require(bytes.size <= MAX_BYTES)
        if (bytes.size >= 2 && bytes[0] == 0x1f.toByte() && bytes[1] == 0x8b.toByte()) {
            val xml = parsed("anime_gzip") { inflate(bytes) }
            selected = key to parsed("anime_xml") { animeXml(xml) }
            return JSONObject().put("original", "lista.xml").put("selection", key).toString()
        }
        // ZIP backups stay binary. Inspect every other selection by content.
        if (bytes.size >= 4 && bytes[0].toInt() == 80 && bytes[1].toInt() == 75 &&
            bytes[2].toInt() == 3 && bytes[3].toInt() == 4) {
            selected = key to bytes
            return JSONObject().put("original", name).put("selection", key).toString()
        }
        require(bytes.none { it.toInt() in 0..8 || it.toInt() in 11..12 || it.toInt() in 14..31 })
        val text = try {
            bytes.decodeToString(throwOnInvalidSequence = true)
        } catch (_: java.nio.charset.CharacterCodingException) {
            // A single title column from Excel has no header delimiter.
            val csv = charset("windows-1252").newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString()
            val header = csv.lineSequence().first()
            if (header.none { it == ',' || it == ';' || it == '\t' }) {
                require(header.isNotBlank() && csv.lineSequence().drop(1).any { it.isNotBlank() })
            }
            require(csv.trimStart().firstOrNull() !in listOf('<', '[', '{'))
            csv
        }.trimStart { it.isWhitespace() || it == '\uFEFF' }
        require(text.isNotEmpty() && !text.contains('\uFFFD'))
        if (text.startsWith("<")) {
            selected = key to parsed("anime_xml") { animeXml(bytes) }
            return JSONObject().put("original", "lista.xml").put("selection", key).toString()
        }
        val marks = if (text.startsWith("{") || text.startsWith("[")) {
            parsed("anime_json") { jsonMarks(text) }
        } else {
            // Match the web picker even for quoted cells and multiline records.
            require(!Regex("""\{\s*\\?["']|<\s*(?:\?xml|myanimelist\b)""", RegexOption.IGNORE_CASE).containsMatchIn(text))
            require(text.any { it == ',' || it == ';' || it == '\t' || it == '\r' || it == '\n' })
            null
        }
        selected = key to (marks ?: bytes)
        return JSONObject().put("original", if (marks == null) name else "lista.json").put("selection", key).toString()
    }

    // GzipSource checks the trailer and rejects extra members or trailing bytes.
    // Only the validated XML can leave the picker, never the compressed envelope.
    private fun inflate(bytes: ByteArray): ByteArray {
        val output = Buffer()
        GzipSource(Buffer().write(bytes)).use { input ->
            while (input.read(output, 16384L) != -1L) if (output.size > MAX_BYTES) throw ImportRefusal("anime_large")
        }
        return output.readByteArray()
    }

    private fun animeXml(bytes: ByteArray): ByteArray {
        val text = bytes.decodeToString(throwOnInvalidSequence = true).removePrefix("\uFEFF")
        require(!text.contains("<!DOCTYPE", ignoreCase = true))
        val parser = SAXParserFactory.newInstance().newSAXParser()
        val clean = StringBuilder("<myanimelist>")
        val ids = mutableSetOf<Int>()
        var kitsu = false
        var rows = 0
        var room = 100000
        parser.parse(InputSource(text.reader()), object : DefaultHandler() {
            private var depth = 0
            private val fields = mutableMapOf<String, String>()
            private val value = StringBuilder()

            override fun startElement(uri: String?, local: String?, name: String, attributes: org.xml.sax.Attributes) {
                require(attributes.length == 0)
                if (depth == 0) require(name == "myanimelist")
                if (depth == 1) {
                    fields.clear()
                    if (name != "myinfo") {
                        require(name == "anime" || name == "manga")
                        require(++rows <= 20000)
                    }
                }
                value.setLength(0)
                require(++depth <= 3)
            }

            override fun characters(chars: CharArray, start: Int, length: Int) {
                if (depth < 3) require(String(chars, start, length).isBlank())
                require(value.length + length <= 65536)
                value.append(chars, start, length)
            }

            override fun endElement(uri: String?, local: String?, name: String) {
                if (depth == 3) {
                    require(fields.size < 128 && !fields.containsKey(name))
                    fields[name] = value.toString().trim()
                }
                if (depth == 2) when (name) {
                    "myinfo" -> kitsu = fields.keys == setOf("user_export_type")
                    "manga" -> clean.append("<manga/>")
                    "anime" -> {
                        room -= appendAnime(clean, fields, ids)
                        require(room >= 0)
                    }
                }
                depth--
            }
        })
        require(rows > 0)
        if (kitsu) clean.insert("<myanimelist>".length, "<myinfo><user_export_type>1</user_export_type></myinfo>")
        return clean.append("</myanimelist>").toString().toByteArray().also { require(it.size <= MAX_BYTES) }
    }

    // The native picker must reduce the export before either HTTP or TV transfer.
    // Match the engine's list fields, never echo arbitrary field values or names.
    private fun appendAnime(out: StringBuilder, fields: Map<String, String>, ids: MutableSet<Int>): Int {
        fun count(key: String, max: Int = 100000): Int {
            val raw = fields[key].orEmpty()
            if (raw.isEmpty()) return 0
            require(raw.all { it in '0'..'9' })
            return raw.toInt().also { require(it <= max) }
        }
        val id = count("series_animedb_id", Int.MAX_VALUE)
        require(id > 0 && ids.add(id))
        val status = when (fields["my_status"]?.lowercase()?.replace(" ", "")?.replace("-", "")) {
            "1", "watching" -> "Watching"
            "2", "completed" -> "Completed"
            "3", "onhold" -> "On-Hold"
            "4", "dropped" -> "Dropped"
            "6", "plantowatch" -> "Plan to Watch"
            else -> throw IllegalArgumentException("Invalid list status")
        }
        var progress = count("my_watched_episodes")
        if (progress == 0 && status == "Completed") progress = count("series_episodes")
        out.append("<anime><series_animedb_id>$id</series_animedb_id><my_status>$status</my_status>")
        fun number(key: String, n: Int) {
            if (n > 0) out.append("<$key>$n</$key>")
        }
        number("my_watched_episodes", progress)
        number("my_score", count("my_score", 10))
        number("my_rewatching", count("my_rewatching", 1))
        number("my_times_watched", count("my_times_watched"))
        for (key in listOf("my_start_date", "my_finish_date")) {
            val raw = fields[key].orEmpty()
            if (raw.isEmpty()) continue
            require(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(raw))
            val (year, month, day) = raw.split('-').map { it.toInt() }
            val date = java.util.GregorianCalendar(java.util.TimeZone.getTimeZone("UTC"))
            date.isLenient = false
            date.clear()
            date.set(if (year == 0) 2000 else year, maxOf(month, 1) - 1, maxOf(day, 1))
            // Force validation before keeping a complete date.
            date.timeInMillis
            if (year != 0 && month != 0 && day != 0) out.append("<$key>$raw</$key>")
        }
        out.append("</anime>")
        return progress
    }

    // The native picker owns the bytes. Strip the GDPR download here,
    // before either preview or a transfer to the TV can send it.
    private fun jsonMarks(text: String): ByteArray? {
        // Android JSONObject alone permits trailing data. Consume the complete
        // document and inspect nested keys before preserving any backup bytes.
        val accountKeys = setOf("user", "messages", "activity", "activities", "favourites", "favorites", "lists")
        var account = false
        var hasLists = false
        var simkl = false
        var tvTime = false
        JsonReader(text.reader()).use { reader ->
            val array = reader.peek() == JsonToken.BEGIN_ARRAY
            var depth = 0
            var inId = false
            while (true) {
                when (reader.peek()) {
                    JsonToken.BEGIN_ARRAY -> { reader.beginArray(); depth++ }
                    JsonToken.BEGIN_OBJECT -> { reader.beginObject(); depth++ }
                    JsonToken.END_ARRAY -> { reader.endArray(); depth-- }
                    JsonToken.END_OBJECT -> { reader.endObject(); depth-- }
                    JsonToken.NAME -> {
                        val name = reader.nextName()
                        if (name in accountKeys) account = true
                        if (depth == 1 && name == "lists") hasLists = true
                        if (depth == 1 && name in listOf("movies", "shows", "anime") && reader.peek() == JsonToken.BEGIN_ARRAY)
                            simkl = true
                        if (array && depth == 2) inId = name == "id" && reader.peek() == JsonToken.BEGIN_OBJECT
                        if (inId && depth == 3 && name == "tvdb") tvTime = true
                    }
                    JsonToken.END_DOCUMENT -> break
                    else -> reader.skipValue()
                }
                require(depth <= 64)
            }
        }
        if (!hasLists) {
            require(!account && (simkl || tvTime))
            return null
        }
        val data = JSONObject(text)
        val rows = data.getJSONArray("lists")
        require(rows.length() <= 20000)
        val lists = JSONArray()
        val fields = listOf("series_id", "series_type", "status", "progress", "repeat", "score", "started_on", "finished_on")
        val numeric = Regex("""\d+(?:\.\d+)?""")
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            val marks = JSONObject()
            for (field in fields) {
                if (row.isNull(field)) continue
                val value = row.get(field)
                require(
                    value is Number && value.toDouble().isFinite() ||
                        field == "score" && value is String && numeric.matches(value) && value.toDouble().isFinite()
                )
                marks.put(field, value)
            }
            lists.put(marks)
        }
        val scale = data.optJSONObject("user")?.opt("score_type") as? Number
        require(scale == null || scale.toDouble().isFinite())
        return JSONObject().put("user", JSONObject().put("score_type", scale))
            .put("lists", lists).toString().toByteArray()
    }

    fun clear() { selected = null }

    fun upload(metadata: JSONObject): MultipartBody? {
        if (!metadata.has("selection")) return null
        val (key, bytes) = requireNotNull(selected)
        require(metadata.getString("selection") == key)
        return MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("metadata", metadata.toString())
            .addFormDataPart("file", "export", bytes.toRequestBody("application/octet-stream".toMediaType()))
            .build()
    }
}

/** A one-time read grant. Never persist the URI or copy a private export to disk. */
internal class ImportPicker(private val context: ReactApplicationContext, private val worker: Executor, private val file: ImportFile) : BaseActivityEventListener() {
    private var pending: Promise? = null

    fun open(promise: Promise) = context.runOnUiQueueThread {
        val activity = context.currentActivity
        if (activity == null || pending != null) {
            promise.reject("picker", "Picker unavailable")
            return@runOnUiQueueThread
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        pending = promise
        try {
            try {
                activity.startActivityForResult(intent, 2372)
            } catch (_: ActivityNotFoundException) {
                activity.startActivityForResult(intent.setAction(Intent.ACTION_GET_CONTENT), 2372)
            }
        } catch (_: RuntimeException) {
            pending = null
            promise.reject("picker", "Picker unavailable")
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != 2372) return
        val promise = pending ?: return
        pending = null
        if (resultCode == Activity.RESULT_CANCELED) {
            promise.resolve(null)
            return
        }
        worker.execute {
            try {
                val uri = requireNotNull(data?.data)
                require(resultCode == Activity.RESULT_OK && uri.scheme == "content")
                val resolver = context.contentResolver
                val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: "export"
                val bytes = ByteArrayOutputStream()
                requireNotNull(resolver.openInputStream(uri)).use { input ->
                    val buffer = ByteArray(16384)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break

                        require(bytes.size() + count <= MAX_BYTES)
                        bytes.write(buffer, 0, count)
                    }
                }
                require(bytes.size() > 0)
                promise.resolve(file.select(name, bytes.toByteArray()))
            } catch (error: ImportRefusal) {
                file.clear()
                promise.reject(error.code, "Invalid export")
            } catch (_: Exception) {
                file.clear()
                promise.reject("file", "Unreadable export")
            }
        }
    }
}
