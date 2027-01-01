package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.app.Application
import android.app.UiModeManager
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.Signature
import android.content.res.Configuration
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.concurrent.FutureTask
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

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

    private fun fixture(body: String, onEnd: () -> Unit = {}) = fixture(body.toByteArray(), onEnd)

    private fun fixture(body: ByteArray, onEnd: () -> Unit = {}): FileInputStream {
        val file = File.createTempFile("fixture", ".apk", activity.filesDir).apply { writeBytes(body) }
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

    private fun hash(expected: String) = hash(expected.toByteArray())

    private fun hash(expected: ByteArray) = MessageDigest.getInstance("SHA-256").digest(expected)
        .joinToString("") { "%02x".format(it) }

    private fun download(body: String, expected: String = body, onEnd: () -> Unit = {}): Intent =
        fixture(body, onEnd).use { installer(activity, Update(version, hash(expected)), it) }

    private fun contents(intent: Intent) =
        activity.contentResolver.openInputStream(intent.data!!)!!.bufferedReader().use { it.readText() }

    /** Her tap on Atualizar in the test channel; the answer brings the APK when called. */
    private fun confirmTestUpdate(answer: Answer, apk: ByteArray = "test".toByteArray()): Pair<AppUpdates, () -> Unit> {
        lateinit var deliver: () -> Unit
        val updates = AppUpdates(activity, { safe }) { path, read ->
            when (path) {
                "teste/versions.json", "estavel/versions.json" ->
                    read(Result.success("""[{"code":$version,"name":"next","sha256":"${hash(apk)}"}]""".byteInputStream()))
                "$version/Finder.apk" -> deliver = { fixture(apk).use { read(Result.success(it)) } }
                else -> fail(path)
            }
        }
        updates.act(JSONObject().put("action", "canal").put("test", true), activity, Answer())
        updates.act(JSONObject().put("action", "instalar"), activity, answer)
        return updates to { deliver() }
    }
    private var safe = true

    @Test fun switchingToStableDiscardsOnlyTheSupersededTestDownload() {
        val pending = download("pending")
        val answer = Answer()
        val (updates, deliver) = confirmTestUpdate(answer)
        updates.act(JSONObject().put("action", "canal").put("test", false), activity, Answer())
        deliver()
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals("busy", answer.refused)
        assertEquals("pending", contents(pending))
        assertEquals(1, folder.listFiles()!!.size)
    }

    @Test fun aFilmStartedDuringTheDownloadKeepsTheInstallerClosed() {
        val answer = Answer()
        val (_, deliver) = confirmTestUpdate(answer)
        safe = false
        deliver()
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals("busy", answer.refused)
    }

    @Test fun unchangedChannelLaunchesTheConfirmedInstaller() {
        val answer = Answer()
        confirmTestUpdate(answer).second()
        assertEquals("test", contents(shadowOf(activity).nextStartedActivity))
        assertEquals("{}", answer.value)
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

    private val profile = "pro\u0000010\u0000the methods".toByteArray()

    private fun apkWith(profile: ByteArray?) = ByteArrayOutputStream().also { bytes ->
        ZipOutputStream(bytes).use { zip ->
            zip.putNextEntry(ZipEntry("classes.dex"))
            profile?.let {
                zip.putNextEntry(ZipEntry("assets/dexopt/baseline.prof"))
                zip.write(it)
            }
        }
    }.toByteArray()

    private fun onTelevision() = shadowOf(activity.application.getSystemService(UiModeManager::class.java))
        .setCurrentModeType(Configuration.UI_MODE_TYPE_TELEVISION)

    private val sessions get() = activity.packageManager.packageInstaller.mySessions
    private val started get() = shadowOf(activity.application).nextStartedActivity
    private val notes get() = activity.getSharedPreferences("finder_updates", 0)

    private fun answered(status: Int, apk: Intent = download("verified")) =
        InstallResult().onReceive(activity.application, Intent().putExtra("apk", apk)
            .putExtra(Intent.EXTRA_INTENT, Intent("confirm")).putExtra(PackageInstaller.EXTRA_STATUS, status))

    @Test @Config(sdk = [28]) fun aTvWithAndroid9InstallsTheApkTogetherWithItsProfile() {
        onTelevision()
        val answer = Answer()
        confirmTestUpdate(answer, apkWith(profile)).second()
        assertEquals("{}", answer.value)
        assertNull(started)
        assertEquals(1, sessions.size)
    }

    @Test @Config(sdk = [28]) fun theDexMetadataCarriesTheProfileOfTheApk() {
        val apk = File(activity.filesDir, "Finder.apk").apply { writeBytes(apkWith(profile)) }
        ZipInputStream(dexMetadata(apk)!!.inputStream()).use {
            assertEquals("primary.prof", it.nextEntry!!.name)
            assertArrayEquals(profile, it.readBytes())
            assertNull(it.nextEntry)
        }
    }

    @Test @Config(sdk = [28]) fun anApkWithoutAProfileAndroid9ReadsOpensAlone() {
        onTelevision()
        for (other in listOf(null, "pro\u0000015\u0000the methods".toByteArray())) {
            confirmTestUpdate(Answer(), apkWith(other)).second()
            assertEquals(Intent.ACTION_VIEW, started.action)
        }
        assertEquals(0, sessions.size)
    }

    @Test @Config(sdk = [28]) fun aPhoneWithAndroid9OpensTheApkAlone() {
        confirmTestUpdate(Answer(), apkWith(profile)).second()
        assertEquals(Intent.ACTION_VIEW, started.action)
        assertEquals(0, sessions.size)
    }

    // Before 9 Android refuses the `.dm`; after it, the app could not open itself again.
    @Test @Config(sdk = [25, 30]) fun aTvWithAnotherAndroidOpensTheApkAlone() {
        onTelevision()
        confirmTestUpdate(Answer(), apkWith(profile)).second()
        assertEquals(Intent.ACTION_VIEW, started.action)
        assertEquals(0, sessions.size)
    }

    @Test @Config(sdk = [28]) fun aFilmStartedDuringTheDownloadAbandonsTheSession() {
        onTelevision()
        val answer = Answer()
        val (_, deliver) = confirmTestUpdate(answer, apkWith(profile))
        safe = false
        deliver()
        assertEquals("busy", answer.refused)
        assertEquals(0, sessions.size)
        assertEquals(0, folder.listFiles()!!.size)
    }

    @Test @Config(sdk = [28]) fun androidsConfirmationOpensAndANoIsNotAskedAgain() {
        answered(PackageInstaller.STATUS_PENDING_USER_ACTION)
        assertEquals("confirm", started.action)
        answered(PackageInstaller.STATUS_FAILURE_ABORTED)
        assertNull(started)
    }

    @Test @Config(sdk = [28]) fun aRefusedProfileOpensTheApkAlone() {
        answered(PackageInstaller.STATUS_FAILURE_INVALID)
        assertEquals("verified", contents(started))
    }

    @Test @Config(sdk = [28]) fun theNewVersionOpensOnceAndOnlyAfterItsOwnInstall() {
        val home = ComponentName(activity.packageName, "Main")
        shadowOf(activity.packageManager).run {
            addActivityIfNotPresent(home)
            addIntentFilterForActivity(home, IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER) })
        }
        val replaced = { AppReplaced().onReceive(activity.application, Intent(Intent.ACTION_MY_PACKAGE_REPLACED)) }
        replaced()
        assertNull(started)
        notes.edit().putInt("reopen", BuildConfig.VERSION_CODE).commit()
        replaced()
        assertEquals(home, started.component)
        replaced()
        assertNull(started)
    }

    @Test @Config(sdk = [28]) fun aCancelledInstallDoesNotOpenALaterUpdate() {
        onTelevision()
        confirmTestUpdate(Answer(), apkWith(profile)).second()
        assertEquals(version, notes.getInt("reopen", 0))
        answered(PackageInstaller.STATUS_FAILURE_ABORTED)
        assertFalse(notes.contains("reopen"))
    }
}
