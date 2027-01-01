package cloud.temestudo.finder

import android.content.Context
import android.provider.Settings
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

// What the server is told of a playback start (#4327): `StartReport` of packages/finder/playback-start.ts, whole each
// time, by the `desfecho` the player already has.

/** Where the film plays: a tablet is a phone, and a TV that runs Fire OS a Fire TV. */
internal fun Context.startMode() = when (tvKind()) {
    null -> "phone"
    "fire-os" -> "fire-tv"
    else -> "android-tv"
}

/**
 * A test run never counts among real starts: a build for debugging, or a device told so with
 * `adb shell settings put global finder_controlled_starts 1`.
 */
internal fun Context.controlledStarts() =
    applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0 ||
        // A device that does not let the app read it was not told anything either.
        runCatching { Settings.Global.getInt(contentResolver, "finder_controlled_starts", 0) == 1 }.getOrDefault(false)

internal fun StartEvent.json(): JSONObject {
    val said = JSONObject().put("at", at)
    return when (this) {
        is StartEvent.Started -> said.put("type", "started").put("trigger", trigger.key)
        is StartEvent.Stage -> said.put("type", "stage").put("from", from).put("stage", stage.key)
        is StartEvent.FirstByte -> said.put("type", "firstByte")
        is StartEvent.DecoderReady -> said.put("type", "decoderReady")
        is StartEvent.Retry -> said.put("type", "retry")
        is StartEvent.Picture -> said.put("type", "picture").put("moving", moving)
        is StartEvent.Sound -> said.put("type", "sound").put("state", state.key)
        is StartEvent.Interrupted -> said.put("type", how.key)
        is StartEvent.Left -> said.put("type", "left")
        is StartEvent.Failed -> said.put("type", "failed").put("why", why.key)
        is StartEvent.Lost -> said.put("type", "lost")
        is StartEvent.Seen -> said.put("type", "seen")
    }
}

/** What [json] wrote. */
internal fun startEvent(said: JSONObject): StartEvent {
    val at = said.getLong("at")
    fun word(name: String) = said.getString(name)
    return when (val type = word("type")) {
        "started" -> StartEvent.Started(at, StartTrigger.entries.first { it.key == word("trigger") })
        "stage" -> StartEvent.Stage(at, said.getLong("from"), StartStage.entries.first { it.key == word("stage") })
        "firstByte" -> StartEvent.FirstByte(at)
        "decoderReady" -> StartEvent.DecoderReady(at)
        "retry" -> StartEvent.Retry(at)
        "picture" -> StartEvent.Picture(at, said.getBoolean("moving"))
        "sound" -> StartEvent.Sound(at, StartSound.entries.first { it.key == word("state") })
        "left" -> StartEvent.Left(at)
        "failed" -> StartEvent.Failed(at, StartFailure.entries.first { it.key == word("why") })
        "lost" -> StartEvent.Lost(at)
        "seen" -> StartEvent.Seen(at)
        else -> StartEvent.Interrupted(at, StartInterruption.entries.first { it.key == type })
    }
}

internal fun startReport(id: String, sample: String, mode: String, events: List<StartEvent>): JSONObject = JSONObject()
    .put("id", id).put("sample", sample).put("mode", mode).put("events", JSONArray(events.map { it.json() }))

/** Why the search for a file ended, from the server's [error]; [broke]: the last file it had did not play. */
internal fun startFailure(error: String?, broke: Boolean): StartFailure = when (PlaybackRecovery.kind(error)) {
    "none", "preparing" -> if (broke) StartFailure.MEDIA else StartFailure.NO_SOURCE
    "account", "rules", "session", "profile", "playback" -> StartFailure.REFUSED
    else -> when (error) {
        "forbidden" -> StartFailure.REFUSED
        "not_found", "torrent_only", "engine_unavailable" -> StartFailure.NO_SOURCE
        else -> StartFailure.NETWORK
    }
}

/**
 * The starts the server does not have yet, a file each, so that one outlives the app (#4327). The server counts an id
 * once however many times it comes. It holds no name, title or person. Any thread.
 */
internal class StartOutbox(private val folder: File) {
    constructor(context: Context) : this(File(context.noBackupFilesDir, "starts"))

    private fun file(id: String) = File(folder, "$id.json")

    /** Kept before it is sent. */
    fun keep(report: JSONObject) = synchronized(lock) {
        attempt {
            folder.mkdirs()
            val file = file(report.getString("id"))
            val next = File(folder, "${file.name}.new")
            next.writeText(report.toString())
            if (!next.renameTo(file)) {
                // Windows, where the tests run, does not rename over a file.
                file.delete()
                if (!next.renameTo(file)) throw IOException("rename")
            }
        }
    }

    fun forget(id: String) = synchronized(lock) { file(id).delete() }

    /** Sends [id], or everything that waits, with [post], which answers the HTTP status. */
    fun send(id: String? = null, now: Long = System.currentTimeMillis(), post: (JSONObject) -> Int) {
        val waiting = synchronized(lock) { folder.listFiles { file -> file.extension == "json" } }.orEmpty()
        for (file in waiting.filter { id == null || it == file(id) }.sortedBy { it.lastModified() }) {
            // The server knows an id for two days: later, it would count the start again.
            if (now - file.lastModified() > KEPT_MS) synchronized(lock) { file.delete() }
            else if (!sent(file, post)) return
        }
    }

    /** Whether the next one may be tried. */
    private fun sent(file: File, post: (JSONObject) -> Int): Boolean {
        val said = synchronized(lock) { runCatching { file.readText() }.getOrNull() } ?: return true
        // Cut short as the device lost its power.
        val report = runCatching { JSONObject(said) }.getOrNull() ?: return synchronized(lock) { file.delete() }.let { true }
        val status = attempt { post(JSONObject().put("start", report)) } ?: return false
        // 400: this site does not take it, now or later.
        if (status !in 200..299 && status != 400) return false.also { say("HTTP $status") }
        if (status == 400) say("HTTP 400")
        // More was told meanwhile.
        synchronized(lock) { if (runCatching { file.readText() }.getOrNull() == said) file.delete() }
        return true
    }

    private fun <T> attempt(what: () -> T): T? = try {
        what()
    } catch (error: IOException) {
        null.also { say(error.kind()) }
    } catch (error: RuntimeException) {
        // It only measures: the film goes on whatever happens here.
        null.also { say(error.kind()) }
    }

    /** Only the kind of the failure. */
    private fun say(reason: String) = android.util.Log.w("Finder", "playback start not told: $reason")

    companion object {
        /** The app's screens and its player share the folder. */
        private val lock = Any()
        const val KEPT_MS = 47 * 3_600_000L
        fun newId() = java.util.UUID.randomUUID().toString()
    }
}
