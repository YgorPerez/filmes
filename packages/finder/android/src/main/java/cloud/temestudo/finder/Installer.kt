package cloud.temestudo.finder

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.FileProvider
import java.io.File
import java.security.DigestInputStream
import java.security.MessageDigest
import java.io.InputStream

// Pin the selection to the immutable version shown in the dialog. Android
// performs its own signature and user-consent checks when opening the APK.
fun installer(activity: Activity, update: Update, input: InputStream): Intent {
    val folder = File(activity.cacheDir, "updates").apply { mkdirs() }
    val apk = File(folder, "Finder.apk")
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
