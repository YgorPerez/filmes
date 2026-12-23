package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.app.Activity
import android.app.Application
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UpdateTest {
    @Test fun launchDeletesTheOldUpdatersBundlesAndNothingElse() {
        val application = org.robolectric.RuntimeEnvironment.getApplication()
        val bundles = java.io.File(application.noBackupFilesDir, "bundles").apply { mkdirs() }
        java.io.File(bundles, "1086.bundle").writeText("old")
        val page = java.io.File(application.noBackupFilesDir, "pages/home").apply { parentFile!!.mkdirs(); writeText("page") }
        repeat(2) { FinderPackage().createApplicationLifecycleListeners(application).forEach { it.onCreate(application) } }
        assertFalse(bundles.exists())
        assertTrue(page.exists())
    }

    private val context = org.robolectric.RuntimeEnvironment.getApplication()
    private val next = BuildConfig.VERSION_CODE + 1
    private fun releases(code: Int) = """[{"code":$code,"name":"1.3.0","sha256":"aa","notes":"Novo"},{"code":1085,"name":"1.1"}]"""

    private fun AppUpdates.ask(action: String, vararg more: Pair<String, Any>) = Answer().also { answer ->
        act(JSONObject(mapOf("action" to action, *more)), Robolectric.buildActivity(Activity::class.java).setup().get(), answer)
    }

    @Test fun theChecksAnswerSaysWhatRunsAndWhatWaits() {
        val asked = mutableListOf<String>()
        var published = BuildConfig.VERSION_CODE
        val updates = AppUpdates(context, { true }) { path, read ->
            asked += path
            read(Result.success(releases(published).byteInputStream()))
        }
        val current = JSONObject(updates.ask("verificar").value!!)
        assertEquals(BuildConfig.VERSION_CODE, current.getInt("code"))
        assertEquals(BuildConfig.VERSION_NAME, current.getString("name"))
        assertTrue(current.isNull("waiting"))
        published = next
        assertEquals("1.3.0", JSONObject(updates.ask("verificar").value!!).getString("waiting"))
        // Você reads it at the next launch without asking the site again.
        assertEquals("1.3.0", AppUpdates(context, { true }, { _, _ -> fail() }).status().getString("waiting"))
        assertEquals(listOf("estavel/versions.json", "estavel/versions.json"), asked)
    }

    @Test fun theTestChannelIsOptInSurvivesRestartAndForgetsTheOtherOnesVersion() {
        val updates = AppUpdates(context, { true }) { path, read ->
            read(if (path.startsWith("estavel")) Result.success(releases(next).byteInputStream()) else Result.failure(java.io.IOException()))
        }
        assertEquals("1.3.0", JSONObject(updates.ask("verificar").value!!).getString("waiting"))
        assertFalse(updates.status().getBoolean("test"))
        assertEquals("offline", updates.ask("canal", "test" to true).refused)
        val restarted = AppUpdates(context, { true }).status()
        assertTrue(restarted.getBoolean("test"))
        assertTrue(restarted.isNull("waiting"))
    }

    @Test fun nothingIsDownloadedWhileTheAppIsInUseOrUpToDate() {
        val asked = mutableListOf<String>()
        var safe = false
        var published = next
        val updates = AppUpdates(context, { safe }) { path, read ->
            asked += path
            read(Result.success(releases(published).byteInputStream()))
        }
        updates.ask("verificar")
        assertEquals("busy", updates.ask("instalar").refused)
        safe = true
        published = BuildConfig.VERSION_CODE
        updates.ask("verificar")
        assertEquals("missing", updates.ask("instalar").refused)
        assertEquals(listOf("estavel/versions.json", "estavel/versions.json"), asked)
    }
}
