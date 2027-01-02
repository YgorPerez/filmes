package cloud.temestudo.finder

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Which ready file starts a play, as packages/finder/start-rule-golden.json tells it, which start-rule.test.ts reads too (#6247). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class StartRuleTest {
    private val golden = listOf("../../../start-rule-golden.json", "packages/finder/start-rule-golden.json").map(::File)
        .first { it.exists() }.let { JSONObject(it.readText()) }
    private fun each(name: String) = golden.getJSONArray(name).let { all -> List(all.length(), all::getJSONObject) }

    @Test fun theHeightAPlayNeeds() {
        for (case in each("needed")) {
            val limits = case.optJSONArray("limits")?.let { all -> List(all.length(), all::getInt) }.orEmpty()
            assertEquals(case.getString("name"), case.getInt("needs"),
                neededHeight(case.optInt("picked").takeIf { case.has("picked") }, *limits.toTypedArray()))
        }
    }

    @Test fun whatStartsNow() {
        for (case in each("cases")) {
            val files = case.getJSONArray("files").let { all -> List(all.length(), all::getJSONObject) }.map {
                StartFile(StartFile.State.valueOf(it.getString("state").uppercase()), it.getInt("height"), it.getBoolean("hers"), it.optBoolean("heavy"))
            }
            assertEquals(case.getString("name"), case.optInt("starts", -1),
                startsNow(files, case.getInt("needed"), case.getLong("left")) ?: -1)
        }
    }
}
