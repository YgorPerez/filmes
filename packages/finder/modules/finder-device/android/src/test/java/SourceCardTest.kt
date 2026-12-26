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

/** The cards of packages/finder/source-card-golden.json, which the web's source-card.test.ts reads too (#3646). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SourceCardTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../source-card-golden.json", "packages/finder/source-card-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.text(key: String) = if (has(key)) getString(key) else null
    private fun JSONArray?.texts() = List(this?.length() ?: 0) { this!!.getString(it) }
    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    private fun JSONObject.listener() = getJSONObject("listener")
        .let { Listener(it.getJSONArray("languages").texts(), it.optJSONArray("original").texts()) }

    @Test fun aLanguageIsAShortCodeWithItsFlagAndAWord() {
        for (case in golden.getJSONArray("languages").objects()) {
            val tag = case.getString("tag")
            assertEquals(tag, LanguageMark(case.getString("code"), case.text("flag")), languageMark(tag))
            assertEquals(tag, case.getString("words"), languageInWords(tag))
        }
    }

    @Test fun aSourceIsACardOfWhatDecides() {
        for (case in golden.getJSONArray("cards").objects()) {
            val name = case.getString("name")
            val said = case.getJSONObject("card")
            val card = SourceCard(
                quality = said.getString("quality"), hdr = said.text("hdr"), size = said.text("size"),
                languages = said.getJSONArray("languages").objects().map { LanguageMark(it.getString("code"), it.text("flag")) },
                more = said.optInt("more"), guessed = said.optBoolean("guessed"), dubbed = said.optBoolean("dubbed"),
                channels = said.text("channels"), notes = said.getJSONArray("notes").texts(), spoken = said.getString("spoken"))
            val detail = SourceDetail.list(JSONArray().put(case.getJSONObject("detail"))).single()
            assertEquals(name, card, sourceCard(detail, case.listener(), case.optJSONArray("notes").texts()))
        }
    }

    @Test fun theListGoesByResolutionAndThenByRank() {
        val list = golden.getJSONObject("list")
        val groups = sourceGroups(SourceDetail.list(list.getJSONArray("details")), list.getInt("playing"), list.listener())
        assertEquals(
            list.getJSONArray("groups").objects().map { group ->
                group.getString("label") to group.getJSONArray("rows").objects().map { it.getInt("next") to it.getJSONArray("notes").texts() }
            },
            groups.map { group -> group.label to group.rows.map { it.next to it.card.notes } })
    }
}
