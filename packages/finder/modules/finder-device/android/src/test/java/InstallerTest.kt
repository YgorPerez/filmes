package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.app.Application
import android.content.DialogInterface
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.Signature
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.concurrent.FutureTask
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class InstallerTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val folder = File(activity.cacheDir, "updates")
    private val version = BuildConfig.VERSION_CODE + 1
    private val archive = PackageInfo().apply {
        packageName = activity.packageName
        versionCode = version
        signatures = arrayOf(Signature(byteArrayOf(1)))
    }

    init {
        // Each test has a new cache directory. Attach the provider to reset its cached root.
        Robolectric.setupContentProvider(FileProvider::class.java)
        val manager = shadowOf(activity.packageManager)
        manager.getInternalMutablePackageInfo(activity.packageName).signatures = archive.signatures
    }

    private fun fixture(body: String, onEnd: () -> Unit = {}): FileInputStream {
        val file = File.createTempFile("fixture", ".apk", activity.filesDir).apply { writeText(body) }
        return object : FileInputStream(file) {
            override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
                val count = super.read(bytes, offset, length)
                if (count == -1) {
                    onEnd()
                    // Robolectric needs the archive metadata registered at the actual download path.
                    folder.listFiles()!!.forEach {
                        shadowOf(activity.packageManager).setPackageArchiveInfo(it.path, archive)
                    }
                }
                return count
            }
        }
    }

    private fun hash(expected: String) = MessageDigest.getInstance("SHA-256").digest(expected.toByteArray())
        .joinToString("") { "%02x".format(it) }

    private fun download(body: String, expected: String = body, onEnd: () -> Unit = {}): Intent =
        fixture(body, onEnd).use { installer(activity, Update(version, hash(expected)), it) }

    private fun contents(intent: Intent) =
        activity.contentResolver.openInputStream(intent.data!!)!!.bufferedReader().use { it.readText() }

    private fun selectChannel(index: Int) {
        chooseChannel(activity) {}
        ShadowAlertDialog.getLatestAlertDialog().listView.performItemClick(null, index, index.toLong())
        shadowOf(android.os.Looper.getMainLooper()).idle()
    }

    private fun confirmTestUpdate(): () -> Unit {
        selectChannel(1)
        lateinit var deliver: () -> Unit
        checkUpdates(activity, "teste", true) { _, path, _, read ->
            when (path) {
                "teste/versions.json" -> {
                    val json = """[{"code":$version,"name":"next","sha256":"${hash("test")}"}]"""
                    json.byteInputStream().use(read).invoke()
                }
                "$version/Finder.apk" -> deliver = fixture("test").use(read)
                else -> fail(path)
            }
        }
        ShadowAlertDialog.getLatestAlertDialog().getButton(DialogInterface.BUTTON_POSITIVE).performClick()
        shadowOf(android.os.Looper.getMainLooper()).idle()
        return deliver
    }

    @Test fun switchingToStableDiscardsOnlyTheSupersededTestDownload() {
        val pending = download("pending")
        val deliver = confirmTestUpdate()
        selectChannel(0)
        deliver()
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals("pending", contents(pending))
        assertEquals(1, folder.listFiles()!!.size)
    }

    @Test fun unchangedChannelLaunchesTheConfirmedInstaller() {
        confirmTestUpdate().invoke()
        assertEquals("test", contents(shadowOf(activity).nextStartedActivity))
    }

    @Test fun rejectedDownloadCannotReplaceAPendingInstall() {
        val pending = download("validated")
        assertThrows(IllegalArgumentException::class.java) { download("rejected", "validated") }
        assertEquals("validated", contents(pending))
        assertEquals(1, folder.listFiles()!!.size)
    }

    @Test fun overlappingDownloadsKeepBothPendingInstallsReadable() {
        val second = FutureTask { download("second") }
        val first = download("first") {
            Thread(second).start()
            second.get()
        }
        assertEquals("first", contents(first))
        assertEquals("second", contents(second.get()))
    }

    @Test fun aLaterDownloadRemovesStaleApks() {
        download("old")
        val old = folder.listFiles()!!.single()
        assertTrue(old.setLastModified(1))
        val pending = download("current")
        assertFalse(old.exists())
        assertEquals("current", contents(pending))
    }
}
