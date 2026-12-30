package cloud.temestudo.finder

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import cloud.temestudo.finder.device.BuildConfig
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

private const val TAG = "FinderUpdate"
private const val APK = "apk"
private const val REOPEN = "reopen"
private const val PROFILE = "assets/dexopt/baseline.prof"
private val ANDROID_9_PROFILE = "pro\u0000010\u0000".toByteArray()

private fun kept(context: Context) = context.getSharedPreferences("finder_updates", 0)

/**
 * The `.dm` that ART compiles the app from while it installs (#4993). For Android 9, Gradle's own `.dm` holds the very
 * bytes the APK carries for ProfileInstaller, so nothing more is published or downloaded.
 */
internal fun dexMetadata(apk: File): ByteArray? = ZipFile(apk).use { zip ->
    val profile = zip.getEntry(PROFILE)?.let { entry -> zip.getInputStream(entry).use { it.readBytes() } }
    if (profile == null || !profile.take(ANDROID_9_PROFILE.size).toByteArray().contentEquals(ANDROID_9_PROFILE)) return null
    ByteArrayOutputStream().also { bytes ->
        ZipOutputStream(bytes).use {
            it.putNextEntry(ZipEntry("primary.prof"))
            it.write(profile)
        }
    }.toByteArray()
}

/**
 * Installs the validated [apk] with its profile, on a TV with Android 9, the Fire OS 7. Android before 9 refuses a `.dm`.
 * From Android 10 on, a replaced app may not open itself, and the system's installer is the one that offers "Abrir".
 */
internal class ProfiledInstall private constructor(private val context: Context, private val apk: Intent, private val code: Int) {
    private val installer = context.packageManager.packageInstaller
    private val id = installer.createSession(
        PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            .apply { setAppPackageName(context.packageName) }
    )

    private fun stage(file: File, metadata: ByteArray) = installer.openSession(id).use { session ->
        session.openWrite("base.apk", 0, file.length()).use { out ->
            file.inputStream().use { it.copyTo(out) }
            session.fsync(out)
        }
        session.openWrite("base.dm", 0, metadata.size.toLong()).use { out ->
            out.write(metadata)
            session.fsync(out)
        }
    }

    fun abandon() {
        runCatching { installer.abandonSession(id) }.onFailure { Log.w(TAG, "Abandon: ${it.javaClass.simpleName}") }
    }

    /** False when the session could not start and the system's installer still has to open the APK. */
    fun commit() = runCatching {
        // The replacement kills this process: the note has to be on disk before.
        kept(context).edit().putInt(REOPEN, code).commit()
        val result = Intent(context, InstallResult::class.java).putExtra(APK, apk)
        val receiver = PendingIntent.getBroadcast(context, id, result, PendingIntent.FLAG_UPDATE_CURRENT)
        installer.openSession(id).use { it.commit(receiver.intentSender) }
    }.onFailure {
        Log.w(TAG, "Commit: ${it.javaClass.simpleName}")
        kept(context).edit().remove(REOPEN).apply()
        abandon()
    }.isSuccess

    companion object {
        /** Null when the system's installer should open the APK alone. Copies the APK: call it off the UI thread. */
        fun prepare(activity: Activity, apk: Intent, file: File, code: Int): ProfiledInstall? {
            if (Build.VERSION.SDK_INT != Build.VERSION_CODES.P || !activity.isTelevision()) return null
            return runCatching {
                val metadata = dexMetadata(file) ?: return null
                val install = ProfiledInstall(activity.applicationContext, apk, code)
                install.runCatching { stage(file, metadata) }.onFailure { install.abandon() }.getOrThrow()
                install
            }.onFailure { Log.w(TAG, "Profile: ${it.javaClass.simpleName}") }.getOrNull()
        }
    }
}

/** What Android answers to the session: its confirmation to show, or the end of an install that did not happen. */
class InstallResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        // The replaced app reopens by [AppReplaced]: Fire OS discards this answer with the old process.
        if (status == PackageInstaller.STATUS_SUCCESS) return
        val asks = status == PackageInstaller.STATUS_PENDING_USER_ACTION
        if (!asks) {
            Log.w(TAG, "Install status: $status")
            kept(context).edit().remove(REOPEN).apply()
        }
        // She said no: asking again with the APK alone would be the same question.
        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) return
        val next = intent.getParcelableExtra<Intent>(if (asks) Intent.EXTRA_INTENT else APK)
            ?: return Unit.also { Log.w(TAG, "Nothing to open for status $status") }
        runCatching { context.startActivity(next.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onFailure { Log.w(TAG, "Open for status $status: ${it.javaClass.simpleName}") }
    }
}

/** Runs in the new version, and opens it only after an install that [ProfiledInstall] began. */
class AppReplaced : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val asked = kept(context).getInt(REOPEN, 0)
        if (asked == 0) return
        kept(context).edit().remove(REOPEN).apply()
        if (asked != BuildConfig.VERSION_CODE) return
        val packages = context.packageManager
        val home = packages.getLeanbackLaunchIntentForPackage(context.packageName)
            ?: packages.getLaunchIntentForPackage(context.packageName)
        runCatching { context.startActivity(requireNotNull(home).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onFailure { Log.w(TAG, "Reopen: ${it.javaClass.simpleName}") }
    }
}
