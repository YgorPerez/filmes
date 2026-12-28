package cloud.temestudo.finder

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import android.content.pm.PackageManager
import androidx.core.content.FileProvider
import java.io.File
import java.io.InputStream
import java.lang.ref.WeakReference
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

// Pin the selection to the immutable version she was shown. Android
// performs its own signature and user-consent checks when opening the APK.
fun installer(activity: Activity, update: Update, input: InputStream): Intent {
    val folder = File(activity.cacheDir, "updates").apply { mkdirs() }
    // Android may open an earlier intent after another download has started.
    val cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1)
    folder.listFiles()?.forEach { file ->
        if (file.extension == "apk" && file.lastModified() < cutoff) file.delete()
    }
    val apk = File.createTempFile("Finder-", ".apk", folder)
    try {
        return validatedIntent(activity, update, input, apk)
    } catch (failure: Throwable) {
        apk.delete()
        throw failure
    }
}

private fun validatedIntent(activity: Activity, update: Update, input: InputStream, apk: File): Intent {
    val digest = MessageDigest.getInstance("SHA-256")
    apk.outputStream().use { DigestInputStream(input, digest).copyTo(it) }
    require(digest.digest().joinToString("") { "%02x".format(it) } == update.sha256)
    val manager = activity.packageManager
    val archive = requireNotNull(manager.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNATURES))
    val current = manager.getPackageInfo(activity.packageName, PackageManager.GET_SIGNATURES)
    require(archive.packageName == current.packageName && archive.versionCode == update.code)
    require(archive.signatures?.singleOrNull() != null && archive.signatures.contentEquals(current.signatures))
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", apk)
    return Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
}

private const val FALLBACK = "apk"
private const val TAG = "FinderUpdate"

internal fun profileName(): String? = when {
    Build.VERSION.SDK_INT >= 31 -> "Finder-31.dm"
    Build.VERSION.SDK_INT >= 28 -> "Finder-28.dm"
    else -> null
}

// Keep the validated APK available for the system installer until the session has a final result.
internal class ProfileInstall(private val context: Activity, private val apk: Intent) {
    private val installer = context.packageManager.packageInstaller
    private val id = installer.createSession(
        PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
        }
    )

    fun stage(profile: ByteArray) {
        installer.openSession(id).use { session ->
            context.contentResolver.openInputStream(requireNotNull(apk.data))!!.use { input ->
                session.openWrite("base.apk", 0, -1).use { input.copyTo(it) }
            }
            session.openWrite("base.dm", 0, profile.size.toLong()).use { it.write(profile) }
        }
    }

    fun abandon() {
        runCatching { installer.abandonSession(id) }.onFailure { updateFailure(it) }
    }

    fun launch() {
        try {
            hosts[id] = WeakReference(context)
            commit()
        } catch (failure: Exception) {
            updateFailure(failure)
            hosts.remove(id)
            abandon()
            context.startActivity(apk)
        }
    }

    private fun commit() {
        val result = Intent(context, InstallResult::class.java)
            .putExtra(FALLBACK, apk)
            .putExtra(PackageInstaller.EXTRA_SESSION_ID, id)
        // Android supplies the status and confirmation intent on each callback.
        val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val receiver = PendingIntent.getBroadcast(context, id, result, flags or PendingIntent.FLAG_UPDATE_CURRENT)
        installer.openSession(id).use { it.commit(receiver.intentSender) }
    }
}

internal fun updateFailure(error: Throwable) {
    Log.w(TAG, "Update failed: ${error.javaClass.simpleName}")
}

// Commit and callbacks run on the main thread. If the process or requesting
// screen is gone, release the session and require a fresh tap on Atualizar.
private val hosts = mutableMapOf<Int, WeakReference<Activity>>()

class InstallResult : BroadcastReceiver() {
    private fun confirm(context: Context, intent: Intent, id: Int, host: Activity?) {
        val consent = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        when {
            consent == null -> Log.w(TAG, "Missing install confirmation")
            host == null || host.isFinishing || host.isDestroyed || !host.hasWindowFocus() ->
                Log.w(TAG, "Install confirmation lost foreground")
            else -> try {
                host.startActivity(consent)
                return
            } catch (failure: Exception) {
                updateFailure(failure)
            }
        }
        runCatching { context.packageManager.packageInstaller.abandonSession(id) }
            .onFailure { updateFailure(it) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (!intent.hasExtra(PackageInstaller.EXTRA_STATUS)) {
            Log.w(TAG, "Missing install status")
            return
        }
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        val host = hosts.remove(id)?.get()
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION)
            return confirm(context, intent, id, host)
        val apk = intent.getParcelableExtra<Intent>(FALLBACK) ?: return
        if (status != PackageInstaller.STATUS_SUCCESS)
            Log.w(TAG, "Install status: $status")
        val next = when (status) {
            PackageInstaller.STATUS_SUCCESS -> context.packageManager.getLaunchIntentForPackage(context.packageName)
            PackageInstaller.STATUS_FAILURE_INVALID, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE,
            PackageInstaller.STATUS_FAILURE -> apk
            else -> null // Cancellation and policy refusals must not ask again.
        }
        if (next != null) runCatching {
            context.startActivity(next.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { updateFailure(it) }
    }
}
