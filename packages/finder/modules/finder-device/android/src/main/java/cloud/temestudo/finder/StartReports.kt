package cloud.temestudo.finder

import android.content.Context
import android.provider.Settings
import cloud.temestudo.finder.device.BuildConfig
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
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

internal fun startReport(
    id: String, sample: String, mode: String, events: List<StartEvent>, version: Int = BuildConfig.VERSION_CODE,
): JSONObject = JSONObject()
    .put("id", id).put("sample", sample).put("version", version).put("mode", mode).put("events", JSONArray(events.map { it.json() }))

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

/** Only the kind of the failure. */
internal fun startNotTold(reason: String) { android.util.Log.w("Finder", "playback start not told: $reason") }

/**
 * The starts the server does not have yet, a file each, so that one outlives the app (#4327). The server counts an id
 * once however many times it comes. It holds no name, title or person. Any thread.
 *
 * Beside them, an empty file for each play with no end yet (#6308), named by its code and the [launch] it is in: written
 * once, as the play opens, and gone as it ends. One of another launch is of an app that closed with no time to say so,
 * since a single process runs the whole app, and the server is told that the play was cut off.
 */
internal class StartOutbox(private val folder: File, private val launch: String = LAUNCH) {
    constructor(context: Context, launch: String = LAUNCH) : this(File(context.noBackupFilesDir, "starts"), launch)

    private fun file(id: String) = File(folder, "$id.json")

    private fun marks() = folder.listFiles { it.extension == "open" }.orEmpty().sortedByDescending { it.lastModified() }

    private fun isCut(mark: File) = mark.name != "${playOf(mark)}.$launch.open"
    private fun playOf(mark: File) = mark.name.substringBefore('.')
    private fun cut(mark: File) = JSONObject().put("cut", JSONObject().put("id", playOf(mark)))

    private fun unmark(id: String) = marks().filter { playOf(it) == id }.forEach { if (!it.delete()) say("mark-delete") }

    /** After [report] said how far its play is. */
    private fun mark(report: JSONObject) {
        val id = report.getString("id")
        val entries = report.optJSONObject("timeline")?.optJSONArray("entries") ?: return
        val last = entries.optJSONObject(entries.length() - 1) ?: return
        if (last.getString("type") in PlaybackTimeline.ENDINGS) return unmark(id)
        val mark = File(folder, "$id.$launch.open")
        if (mark.exists()) return
        // Android may bring a play back in another launch.
        unmark(id)
        mark.createNewFile()
        marks().filter { it != mark }.drop(MOST - 1).forEach { it.delete() }
    }

    /** Nobody measures the play [id] any more, so nobody will know how it ends. */
    fun unwatched(id: String) = synchronized(lock) { unmark(id) }

    // Under lock no writer can be using a staging file. A crash can leave
    // a partial body here, so only the last atomic rename is authoritative.
    private fun cleanStaging() {
        folder.listFiles { it.name.endsWith(".json.new") }.orEmpty().forEach {
            if (!it.delete()) say("staging-delete")
        }
    }

    /** Kept before it is sent, unless the [login] it was played in is over. */
    fun keep(report: JSONObject, login: Int = StartOutbox.login) = synchronized(lock) {
        if (login != StartOutbox.login) return@synchronized
        attempt {
            folder.mkdirs()
            cleanStaging()
            val file = file(report.getString("id"))
            val next = File(folder, "${file.name}.new")
            val body = report.toString()
            if (body.length > 65536) throw IOException("size")
            next.writeText(body)
            if (!next.renameTo(file)) {
                // Windows, where the tests run, does not rename over a file.
                file.delete()
                if (!next.renameTo(file)) throw IOException("rename")
            }
            val others = folder.listFiles { it.extension == "json" && it != file }.orEmpty()
            others.sortedByDescending { it.lastModified() }.drop(MOST - 1).forEach { it.delete() }
        }
        // By itself: an end that could not be written is still one.
        attempt { mark(report) }
    }

    /** The login is over: nothing of it stays on this device, nor does what its player still says. What had its seven
     * days left is the caller's, to try once: the whole body of each. */
    fun take(now: Long = System.currentTimeMillis()): List<JSONObject> = synchronized(lock) {
        login++
        clear(now)
    }

    /** As [take], with no login to end. */
    fun clear(now: Long = System.currentTimeMillis()): List<JSONObject> = synchronized(lock) {
        cleanStaging()
        val reports = folder.listFiles { file -> file.extension == "json" }.orEmpty().sortedByDescending { it.lastModified() }.mapNotNull { file ->
            val report = attempt { file.readText() }?.let { runCatching { JSONObject(it) }.getOrNull() ?: null.also { say("invalid") } }
            val left = report?.takeUnless { expired(it, file, now) }
            if (!file.delete()) say("delete")
            left?.let { JSONObject().put("start", it) }
        }
        val cuts = marks().mapNotNull { mark ->
            val left = cut(mark).takeIf { isCut(mark) && !expired(mark, now) }
            if (!mark.delete()) say("mark-delete")
            left
        }
        reports + cuts
    }

    /** By the day it was played, however often it was tried. */
    private fun expired(report: JSONObject, file: File, now: Long): Boolean {
        val day = report.optJSONObject("timeline")?.optString("day") ?: return now - file.lastModified() > KEPT_MS
        return expired(day, now)
    }

    /** A mark is as old as its play. */
    private fun expired(mark: File, now: Long) = expired(utc().format(Date(mark.lastModified())), now)

    // API 24 and 25 have no java.time. Compare the seven canonical UTC
    // dates so malformed or future dates cannot enter the retry loop.
    private fun expired(day: String, now: Long) = utc().let { utc -> (0L..6L).none { utc.format(Date(now - it * 86_400_000L)) == day } }

    private fun utc() = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }

    /** Sends [id], or everything that waits, with [post], which answers the HTTP status. */
    fun send(id: String? = null, now: Long = System.currentTimeMillis(), post: (JSONObject) -> Int): Boolean {
        val waiting = synchronized(lock) {
            cleanStaging()
            folder.listFiles { file -> file.extension == "json" }
        }.orEmpty()
        var retry = false
        for (file in waiting.filter { id == null || it == file(id) }.sortedBy { it.lastModified() }) {
            if (!sent(file, now, post)) retry = true
        }
        // The server marks a play it has, so its report goes before.
        if (id == null) for (mark in synchronized(lock) { marks() }) if (!cutSent(mark, now, post)) retry = true
        if (retry) retryNeeded.set(true)
        return !retry
    }

    private fun sent(file: File, now: Long, post: (JSONObject) -> Int): Boolean {
        val said = synchronized(lock) { attempt { file.readText() } } ?: return true
        fun forget() = synchronized(lock) {
            if (attempt { file.readText() } == said) file.delete()
        }
        val report = runCatching { JSONObject(said) }.getOrNull()
        if (report == null) {
            say("invalid")
            forget()
            return true
        }
        if (expired(report, file, now)) {
            forget()
            return true
        }
        val status = attempt { post(JSONObject().put("start", report)) } ?: return false
        if (status !in 200..299) return false.also { say("HTTP $status") }
        forget()
        return true
    }

    /** False only when a try a minute from now may do: a server that does not know it answers 400 until it is updated. */
    private fun cutSent(mark: File, now: Long, post: (JSONObject) -> Int): Boolean {
        synchronized(lock) {
            if (!isCut(mark) || !mark.exists()) return true
            if (expired(mark, now)) {
                mark.delete()
                return true
            }
            if (file(playOf(mark)).exists()) return true
        }
        val status = attempt { post(cut(mark)) } ?: return false
        if (status in 200..299) synchronized(lock) { mark.delete() } else say("HTTP $status")
        return status < 500
    }

    private fun <T> attempt(what: () -> T): T? = try {
        what()
    } catch (error: IOException) {
        null.also { say(error.kind()) }
    } catch (error: RuntimeException) {
        // It only measures: the film goes on whatever happens here.
        null.also { say(error.kind()) }
    }

    private fun say(reason: String) = startNotTold(reason)

    companion object {
        /** The app's screens and its player share the folder. */
        private val lock = Any()
        /** Which login of this launch the device is in. A player keeps the one it opened in. */
        @Volatile var login = 0
            private set
        // Only a failed POST wakes the retry worker. An intent saved during
        // startup or offline viewing still waits for the normal handoff.
        val retryNeeded = java.util.concurrent.atomic.AtomicBoolean()
        private const val MOST = 16
        /** This process, and no other. */
        private val LAUNCH = newId()
        const val KEPT_MS = 47 * 3_600_000L
        fun newId() = java.util.UUID.randomUUID().toString()
    }
}
