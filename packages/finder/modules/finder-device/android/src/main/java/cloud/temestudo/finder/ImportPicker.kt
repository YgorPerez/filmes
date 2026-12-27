package cloud.temestudo.finder

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.OpenableColumns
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

/** Worker-confined. Preview and apply use the very same bytes, even across an OAuth retry. */
internal class ImportFile {
    private var selected: Pair<String, ByteArray>? = null

    fun select(name: String, bytes: ByteArray): String {
        clear()
        val key = UUID.randomUUID().toString()
        require(bytes.size <= MAX_BYTES)
        if (bytes.size >= 2 && bytes[0] == 0x1f.toByte() && bytes[1] == 0x8b.toByte()) {
            selected = key to animeXml(bytes)
            return JSONObject().put("original", "lista.xml").put("selection", key).toString()
        }
        val marks = aniListMarks(bytes)
        selected = key to (marks ?: bytes)
        return JSONObject().put("original", if (marks == null) name else "lista.json").put("selection", key).toString()
    }

    // GzipSource checks the trailer and rejects extra members or trailing bytes.
    // Only the validated XML can leave the picker, never the compressed envelope.
    private fun animeXml(bytes: ByteArray): ByteArray {
        val output = Buffer()
        GzipSource(Buffer().write(bytes)).use { input ->
            while (input.read(output, 16384L) != -1L) require(output.size <= MAX_BYTES)
        }
        val xml = output.readByteArray()
        val text = xml.decodeToString(throwOnInvalidSequence = true).removePrefix("\uFEFF")
        require(!text.contains("<!DOCTYPE", ignoreCase = true))
        val parser = SAXParserFactory.newInstance().newSAXParser()
        var rows = 0
        parser.parse(InputSource(text.reader()), object : DefaultHandler() {
            private var depth = 0
            override fun startElement(uri: String?, local: String?, name: String, attributes: org.xml.sax.Attributes) {
                require(attributes.length == 0)
                if (depth == 0) require(name == "myanimelist")
                if (depth == 1 && name != "myinfo") {
                    require(name == "anime" || name == "manga")
                    require(++rows <= 20000)
                }
                require(++depth <= 3)
            }
            override fun characters(chars: CharArray, start: Int, length: Int) {
                if (depth < 3) require(String(chars, start, length).isBlank())
            }
            override fun endElement(uri: String?, local: String?, name: String) { depth-- }
        })
        require(rows > 0)
        return xml
    }

    // The native picker owns the bytes. Strip the GDPR download here,
    // before either preview or a transfer to the TV can send it.
    private fun aniListMarks(bytes: ByteArray): ByteArray? {
        if (bytes.firstOrNull()?.toInt() !in listOf(123, -17, 32, 9, 10, 13)) return null
        val text = bytes.toString(Charsets.UTF_8).removePrefix("\uFEFF").trimStart()
        if (!text.startsWith("{")) return null
        val data = JSONObject(text)
        if (!data.has("lists")) {
            require(listOf("user", "messages", "activity", "activities", "favourites", "favorites").none(data::has))
            return null
        }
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
            } catch (_: Exception) {
                file.clear()
                promise.reject("file", "Unreadable export")
            }
        }
    }
}
