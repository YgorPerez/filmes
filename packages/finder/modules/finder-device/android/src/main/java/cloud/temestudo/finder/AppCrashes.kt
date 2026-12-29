package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import cloud.temestudo.finder.device.BuildConfig
import java.io.File
import java.io.InputStream
import org.json.JSONArray
import org.json.JSONObject

/**
 * What closed the app, for the next opening to report (#2935): an error of ours no code caught, one of the screens'
 * JavaScript, and, from Android 11 on, a crash of a native library or an app that stopped answering, which only the
 * system saw. A crash writes one small file: the kind of the error and where it was. Never what the error said, which
 * may quote a title, a name or a link.
 */
internal object AppCrashes {
    private const val OURS = "cloud.temestudo.finder."
    /** Java's and Android's own code. A crash there says nothing of who called it. */
    private val SYSTEM = listOf("java.", "javax.", "jdk.", "sun.", "libcore.", "dalvik.", "android.", "com.android.")
    private const val OWN = "own"
    private const val JAVASCRIPT = "com.facebook.react.common.JavascriptException"

    /** The JavaScript running now, as its source map is named (app-errors.ts). */
    @Volatile private var bundle: String? = null
    /** The screens already wrote the error that ends the app: React Native throws it again here, without its place. */
    @Volatile private var written = false
    /** A file or link of her own is on the screen ([SuppliedActivity]): nothing at all is told (#2923). */
    @Volatile var own = false
        private set

    private fun folder(context: Context) = File(context.noBackupFilesDir, "crashes")
    private fun seen(context: Context) = context.getSharedPreferences("finder_crashes", Context.MODE_PRIVATE)

    fun running(name: String) { bundle = name }

    /** Her own file or link opened or closed. It is written down too: the system tells the next opening of a native
     * crash that this process could not. */
    fun own(context: Context, open: Boolean) {
        own = open
        val seen = seen(context)
        val now = System.currentTimeMillis()
        // On the disk before the player starts. Android may open it again by itself after a crash: that is still hers.
        if (!open) seen.edit().putLong("since", now).remove(OWN).commit()
        else if (!seen.contains(OWN)) seen.edit().putLong(OWN, now).commit()
    }

    /** Whoever heard the uncaught errors before (Android's own, which closes the app) still does. */
    fun watch(context: Context) {
        val next = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching {
                val script = causes(error).find { it.javaClass.name == JAVASCRIPT }
                if (script == null) write(context, failureOf(error)) else if (!written) write(context, scriptFailure(script.message.orEmpty()))
            }
            next?.uncaughtException(thread, error)
        }
    }

    /** The screens' own error, before React Native closes the app for it. */
    fun screens(context: Context, failure: JSONObject) {
        write(context, failure)
        written = true
    }

    private fun write(context: Context, failure: JSONObject) {
        if (own) return
        val folder = folder(context).apply { mkdirs() }
        // A crash at every opening keeps the first ones.
        if ((folder.list()?.size ?: 0) >= 5) return
        val now = System.currentTimeMillis()
        val part = File(folder, "$now.part")
        part.writeText(failure.put("operation", "crash").put("at", now).put("version", BuildConfig.VERSION_CODE.toString()).toString())
        part.renameTo(File(folder, "$now.json"))
    }

    /** The crashes since the last opening, each once, with when it was (`at`) and the version that ran. */
    fun collect(context: Context): List<JSONObject> {
        val files = folder(context).listFiles().orEmpty().sortedBy { it.name }
        val crashes = files.filter { it.extension == "json" }.mapNotNull { runCatching { JSONObject(it.readText()) }.getOrNull() }
        files.forEach { it.delete() }
        return crashes + if (Build.VERSION.SDK_INT < 30) emptyList() else runCatching { exits(context) }.getOrDefault(emptyList())
    }

    @androidx.annotation.RequiresApi(30)
    private fun exits(context: Context): List<JSONObject> {
        val seen = seen(context)
        // The first opening that asks: what ended before was another version's, which reported nothing.
        val since = seen.getLong("since", Long.MAX_VALUE)
        val version = seen.getString("version", null)
        // The app ended with her own file open: whatever ended it since is of that play.
        val ownSince = seen.getLong(OWN, Long.MAX_VALUE)
        if (!own) seen.edit().remove(OWN).apply()
        seen.edit().putLong("since", System.currentTimeMillis()).putString("version", BuildConfig.VERSION_CODE.toString()).apply()
        return context.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 5)
            .filter { it.timestamp > since && it.timestamp < ownSince }.mapNotNull { exit ->
                val (code, read) = when (exit.reason) {
                    ApplicationExitInfo.REASON_CRASH_NATIVE -> "native_crash" to ::tombstone
                    ApplicationExitInfo.REASON_ANR -> "not_responding" to ::mainThread
                    else -> return@mapNotNull null
                }
                val stack = runCatching { exit.traceInputStream?.use(read) }.getOrNull().orEmpty()
                JSONObject().put("operation", "crash").put("code", code).put("stack", JSONArray(stack)).put("at", exit.timestamp).put("version", version)
            }
    }

    private fun causes(error: Throwable) = generateSequence(error) { it.cause }.take(6).toList()

    /** The kind of [error] and where it came from: the one at the bottom, then who called into it. */
    fun failureOf(error: Throwable): JSONObject {
        val causes = causes(error)
        val frames = causes.last().stackTrace.toList() + causes.dropLast(1).reversed().flatMap { it.stackTrace.filter(::isOurs) }
        return JSONObject().put("code", causes.last().kind())
            .put("stack", JSONArray(places(frames.map { it.toString() })))
    }

    private fun isOurs(frame: StackTraceElement) = frame.className.startsWith(OURS)

    /** Where it broke, the first steps outside [SYSTEM], which name the library that led there, and every one of ours. */
    private fun places(frames: List<String>): List<String> {
        // Android may put the module before the class: `java.base/java.util…`.
        val said = frames.map { it.substringAfterLast('/') }
        val outside = said.indices.filter { at -> SYSTEM.none(said[at]::startsWith) }.take(3)
        return said.filterIndexed { at, frame -> at < 3 || at in outside || frame.startsWith(OURS) }.distinct().take(12)
    }

    /** React Native's text of an error it met before the screens could write it: `TypeError: …, stack:\nrender@1:2345`.
     * Hermes counts the bytes from 0 and a source map from 1. */
    private fun scriptFailure(text: String): JSONObject {
        val name = Regex("^([A-Z][A-Za-z]{2,40})Error\\b").find(text)?.groupValues?.get(1)
        val stack = Regex("@(\\d+):(\\d+)$", RegexOption.MULTILINE).findAll(text).take(12)
            .mapNotNull { at -> bundle?.let { "$it:${at.groupValues[1]}:${at.groupValues[2].toInt() + 1}" } }
        return JSONObject().put("code", name?.let { it.replace(Regex("(?<=[a-z])(?=[A-Z])"), "_").lowercase() + "_error" } ?: "error")
            .put("stack", JSONArray(stack.toList()))
    }

    /** The main thread's steps, from the system's dump of every thread. */
    fun mainThread(trace: InputStream): List<String> = trace.bufferedReader().useLines { lines ->
        places(lines.dropWhile { !it.startsWith("\"main\"") }.takeWhile { it.isNotBlank() }
            .mapNotNull { Regex("^\\s+at (\\S+)$").find(it)?.groupValues?.get(1) }.toList())
    }

    /** The libraries the crashed thread was in, from the system's tombstone (AOSP's `tombstone.proto`):
     * `librivulet-engine.so:4096:name`. */
    fun tombstone(trace: InputStream): List<String> {
        val fields = protobuf(trace.readBytes())
        val crashed = fields.find { it.first == 6 }?.second as? Long
        val thread = fields.filter { it.first == 16 }.map { protobuf(it.second as ByteArray) }
            .find { entry -> entry.any { it.first == 1 && it.second == crashed } }?.find { it.first == 2 }?.second as? ByteArray ?: return emptyList()
        return protobuf(thread).filter { it.first == 4 }.mapNotNull { (_, frame) ->
            val said = protobuf(frame as ByteArray).toMap()
            val library = (said[6] as? ByteArray)?.decodeToString()?.substringAfterLast('/')?.substringAfterLast('!')
            library?.takeIf { it.endsWith(".so") }?.let { "$it:${said[1] ?: 0}:${(said[4] as? ByteArray)?.decodeToString().orEmpty()}" }
        }.take(12)
    }

    /** Each field of a protobuf message: a number, or the bytes of a text or of another message. */
    private fun protobuf(bytes: ByteArray): List<Pair<Int, Any>> {
        var at = 0
        fun varint(): Long {
            var value = 0L
            var shift = 0
            while (true) {
                val byte = bytes[at++].toLong()
                value = value or ((byte and 0x7f) shl shift)
                if (byte >= 0) return value
                shift += 7
            }
        }
        val fields = mutableListOf<Pair<Int, Any>>()
        while (at < bytes.size) {
            val tag = varint().toInt()
            when (tag and 7) {
                0 -> fields += (tag ushr 3) to varint()
                2 -> {
                    val size = varint().toInt()
                    fields += (tag ushr 3) to bytes.copyOfRange(at, at + size)
                    at += size
                }
                1 -> at += 8
                5 -> at += 4
                else -> error("Not a tombstone")
            }
        }
        return fields
    }
}
