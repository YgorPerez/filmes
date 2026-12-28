package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The examples of packages/finder/seek-drag-golden.json, which the site's bars follow too (#3763, #3943). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SeekDragTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../seek-drag-golden.json", "packages/finder/seek-drag-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }
    private fun JSONObject.list(key: String): List<JSONObject> = getJSONArray(key).let { list: JSONArray -> List(list.length()) { list.getJSONObject(it) } }

    @Test fun theBarSaysTheTime() {
        for (clock in golden.list("clocks")) assertEquals(clock.getString("text"), barClock(clock.getInt("ms")))
    }

    @Test fun theThumbFollowsTheSameExamplesAsTheSite() {
        for (example in golden.list("precise")) {
            var drag: SeekDrag? = null
            val second = example.optDouble("second").toFloat()
            val steps = example.list("steps")
            val seen = steps.map { step ->
                val distance = step.getDouble("distance").toFloat()
                val rise = if (second.isNaN()) null
                    else SeekDrag.Rise(step.optDouble("up", 0.0).toFloat(), step.optDouble("along", distance.toDouble()).toFloat(), second)
                val now = drag?.to(distance, step.getDouble("moved").toFloat(), rise) ?: SeekDrag.press(distance)
                drag = now
                when {
                    now.back -> "back"
                    now.held -> "held"
                    now.slow != null -> "slow"
                    now.dragging -> "follows"
                    else -> "click"
                } to now.slow?.seconds
            }
            assertEquals(example.getString("name"),
                steps.map { it.getString("thumb") to if (it.has("seconds")) it.getInt("seconds") else null }, seen)
        }
    }
}
