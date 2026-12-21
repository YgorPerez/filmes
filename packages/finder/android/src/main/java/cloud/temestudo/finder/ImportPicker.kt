package cloud.temestudo.finder

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.OpenableColumns
import android.util.Base64
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executor
import org.json.JSONObject

/** A one-time read grant. Never persist the URI or copy a private export to disk. */
internal class ImportPicker(private val context: ReactApplicationContext, private val worker: Executor) : BaseActivityEventListener() {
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
                        // Base64 plus the JSON envelope must fit the gateway's 25 MiB body limit.
                        require(bytes.size() + count <= 18 * 1024 * 1024)
                        bytes.write(buffer, 0, count)
                    }
                }
                require(bytes.size() > 0)
                val content = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                promise.resolve(JSONObject().put("original", name).put("content", content).toString())
            } catch (_: Exception) {
                promise.reject("file", "Unreadable export")
            }
        }
    }
}
