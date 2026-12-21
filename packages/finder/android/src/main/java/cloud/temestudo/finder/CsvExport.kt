package cloud.temestudo.finder

import android.app.Activity
import android.content.Intent
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.facebook.react.bridge.BaseActivityEventListener
import java.io.OutputStream
import java.util.concurrent.Executor
import org.json.JSONObject

internal class CsvExport(val person: String, val format: String) {
    fun save(fetch: () -> Pair<Int, String>, open: () -> OutputStream, remove: () -> Unit): String {
        val outcome = try {
            val (status, body) = fetch()
            val file = if (status == 200) JSONObject(body) else null
            when {
                status in 401..403 -> "denied"
                file == null -> "interrupted"
                file.opt("person") != person || file.opt("format") != format -> "denied"
                else -> {
                    val bytes = file.getString("content").toByteArray()
                    open().use { it.write(bytes) }
                    return "saved"
                }
            }
        } catch (_: SecurityException) {
            "unavailable"
        } catch (_: Exception) {
            "interrupted"
        }
        runCatching { remove() }
        return outcome
    }
}

internal class CsvPicker(private val worker: Executor) : BaseActivityEventListener() {
    private var pending: ((Intent?) -> Unit)? = null

    fun choose(activity: Activity?, export: CsvExport, resolve: (String) -> Unit, fetch: () -> Pair<Int, String>) {
        if (activity == null || pending != null) return resolve("unavailable")
        val resolver = activity.contentResolver
        val name = "filmes-${export.person}-${export.format}.csv"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("text/csv").putExtra(Intent.EXTRA_TITLE, name)
        pending = { result ->
            val uri = result?.data
            if (uri == null) resolve("cancelled")
            else if (uri.scheme != "content") resolve("unavailable")
            else worker.execute {
                val outcome = export.save(fetch, {
                    requireNotNull(resolver.openOutputStream(uri, "wt"))
                }, { DocumentsContract.deleteDocument(resolver, uri) })
                if (outcome != "saved") resolve(outcome)
                else {
                    val location = runCatching {
                        if (uri.authority == "com.android.externalstorage.documents") {
                            DocumentsContract.getDocumentId(uri).substringAfter(':')
                        } else {
                            val provider = activity.packageManager.resolveContentProvider(uri.authority.orEmpty(), 0)
                                ?.loadLabel(activity.packageManager)
                            val display = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                                if (it.moveToFirst()) it.getString(0) else null
                            }
                            listOfNotNull(provider, display ?: name).joinToString(" / ")
                        }
                    }.getOrNull() ?: name
                    resolve("saved:$location")
                }
            }
        }
        try {
            activity.startActivityForResult(intent, 2373)
        } catch (_: RuntimeException) {
            pending = null
            resolve("unavailable")
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != 2373) return
        val finish = pending ?: return
        pending = null
        finish(data.takeIf { resultCode == Activity.RESULT_OK })
    }
}
