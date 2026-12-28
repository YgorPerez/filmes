package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.Signature
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.concurrent.FutureTask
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
    private val controller = Robolectric.buildActivity(Activity::class.java).setup()
    private val activity = controller.get()
    private val folder = File(activity.cacheDir, "updates")
    private val version = BuildConfig.VERSION_CODE + 1
    private val archive = PackageInfo().apply {
        packageName = activity.packageName
        versionCode = version
        signatures = arrayOf(Signature(byteArrayOf(1)))
    }

    init {
        controller.windowFocusChanged(true)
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

    /** Her tap on Atualizar in the test channel; the answer brings the APK when called. */
    private fun confirmTestUpdate(answer: Answer, profile: String? = null): Pair<AppUpdates, () -> Unit> {
        val profiles = profile?.let { ""","profiles":{"Finder-31.dm":"${hash("modern")}","Finder-28.dm":"${hash("legacy")}"}""" }.orEmpty()
        lateinit var deliver: () -> Unit
        val updates = AppUpdates(activity, { safe }) { path, read ->
            when (path) {
                "teste/versions.json", "estavel/versions.json" ->
                    read(Result.success("""[{"code":$version,"name":"next","sha256":"${hash("test")}"$profiles}]""".byteInputStream()))
                "$version/Finder.apk" -> deliver = { fixture("test").use { read(Result.success(it)) } }
                "$version/Finder-31.dm", "$version/Finder-28.dm" -> {
                    if (profile == "missing") read(Result.failure(java.io.IOException()))
                    else read(Result.success(requireNotNull(profile).byteInputStream()))
                }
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

    @Test fun matchingProfileCommitsASessionInsteadOfOpeningTheApk() {
        val answer = Answer()
        confirmTestUpdate(answer, "modern").second()
        assertEquals("{}", answer.value)
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals(1, activity.packageManager.packageInstaller.mySessions.size)
    }

    @Test @Config(sdk = [28]) fun androidNineUsesTheLegacyProfile() {
        confirmTestUpdate(Answer(), "legacy").second()
        assertEquals(1, activity.packageManager.packageInstaller.mySessions.size)
    }

    @Test fun unavailableOrCorruptProfileStillOffersTheVerifiedApk() {
        for (profile in listOf("missing", "corrupt")) {
            confirmTestUpdate(Answer(), profile).second()
            assertEquals("test", contents(shadowOf(activity).nextStartedActivity))
            assertTrue(activity.packageManager.packageInstaller.mySessions.isEmpty())
        }
    }

    private fun pendingConsent(): Intent {
        confirmTestUpdate(Answer(), "modern").second()
        val id = activity.packageManager.packageInstaller.mySessions.single().sessionId
        return Intent().putExtra("apk", download("verified"))
            .putExtra(PackageInstaller.EXTRA_SESSION_ID, id)
            .putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_PENDING_USER_ACTION)
            .putExtra(Intent.EXTRA_INTENT, Intent("confirm"))
    }

    @Test fun leavingBeforeConsentAbandonsTheSessionAndAllowsAnotherTap() {
        val callback = pendingConsent()
        controller.windowFocusChanged(false).pause().stop()
        InstallResult().onReceive(activity.application, callback)
        assertNull(shadowOf(activity).nextStartedActivity)
        assertTrue(activity.packageManager.packageInstaller.mySessions.isEmpty())
        controller.restart().start().resume().windowFocusChanged(true)
        InstallResult().onReceive(activity.application, pendingConsent())
        assertEquals("confirm", shadowOf(activity).nextStartedActivity.action)
    }

    @Test fun blockedConfirmationAbandonsWithoutAnApkPrompt() {
        val callback = pendingConsent()
        shadowOf(activity.application).checkActivities(true)
        InstallResult().onReceive(activity.application, callback)
        assertTrue(activity.packageManager.packageInstaller.mySessions.isEmpty())
        assertNull(shadowOf(activity).nextStartedActivity)
    }

    @Test fun systemConfirmationIsForwardedAndCancellationDoesNotPromptAgain() {
        val callback = pendingConsent()
        InstallResult().onReceive(activity.application, callback)
        assertEquals("confirm", shadowOf(activity).nextStartedActivity.action)
        callback.putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE_ABORTED)
        InstallResult().onReceive(activity.application, callback)
        assertNull(shadowOf(activity).nextStartedActivity)
    }

    @Test fun rejectedMetadataReopensOnlyTheValidatedApk() {
        val callback = Intent().putExtra("apk", download("verified"))
            .putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE_INVALID)
        InstallResult().onReceive(activity, callback)
        assertEquals("verified", contents(shadowOf(activity).nextStartedActivity))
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
