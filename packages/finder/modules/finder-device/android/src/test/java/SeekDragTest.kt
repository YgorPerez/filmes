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

/** The examples of packages/finder/seek-drag-golden.json, which the site's bar follows too (#3763). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SeekDragTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../seek-drag-golden.json", "packages/finder/seek-drag-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }
    private fun JSONObject.list(key: String): List<JSONObject> = getJSONArray(key).let { list: JSONArray -> List(list.length()) { list.getJSONObject(it) } }

    @Test fun theBarSaysTheTimeAndTheDifference() {
        for (text in golden.list("texts"))
            assertEquals(text.getString("text"), seekText(text.getInt("to"), text.getInt("from")))
    }

    @Test fun theThumbHoldsNearTheMark() {
        for (example in golden.list("drags")) {
            var drag: SeekDrag? = null
            val steps = example.list("steps")
            val seen = steps.map { step ->
                val distance = step.getDouble("distance").toFloat()
                val now = drag?.to(distance, step.getDouble("moved").toFloat()) ?: SeekDrag.press(distance)
                drag = now
                when {
                    now.back -> "back"
                    now.held -> "held"
                    now.dragging -> "follows"
                    else -> "click"
                }
            }
            assertEquals(example.getString("name"), steps.map { it.getString("thumb") }, seen)
        }
    }
}
