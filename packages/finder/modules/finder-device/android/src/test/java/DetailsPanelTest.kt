package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Detalhes as packages/finder/details-panel-golden.json tells it, which the site's details-panel.test.ts reads too
 * (#3761). Her own file and link have a player without Detalhes in the app, so their examples are the site's alone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DetailsPanelTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../details-panel-golden.json", "packages/finder/details-panel-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.text(key: String) = if (has(key)) getString(key) else null
    private fun JSONArray?.texts() = List(this?.length() ?: 0) { this!!.getString(it) }
    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }

    private fun playing(from: JSONObject) = NowPlaying(
        // A source is numbered from 1 on; a download has no number to tell.
        SourceDetail.list(JSONArray().put(from.getJSONObject("detail").let { if (it.getInt("next") > 0) it else it.put("next", 1) })).single(),
        from.optJSONObject("listener")?.let { Listener(it.getJSONArray("languages").texts(), it.optJSONArray("original").texts()) }
            ?: Listener(emptyList()),
        downloaded = from.text("own") == "download",
        previous = from.text("previous")?.let { PlaybackRecovery.LeftSource.valueOf(it.uppercase()) },
        track = from.text("track"),
        subtitle = from.optJSONObject("subtitle")?.let { SubtitleInPlay(it.getString("label"), it.text("note"), it.optLong("delay")) })

    private fun card(said: JSONObject) = SourceCard(
        quality = said.getString("quality"), hdr = said.text("hdr"), size = said.text("size"),
        languages = said.getJSONArray("languages").objects().map { LanguageMark(it.getString("code"), it.text("flag")) },
        more = said.optInt("more"), guessed = said.optBoolean("guessed"), dubbed = said.optBoolean("dubbed"),
        channels = said.text("channels"), notes = said.getJSONArray("notes").texts(), spoken = said.getString("spoken"))

    /** A line of the film: its label, its words, the rating in the seal and the words in the mark's ink. */
    private fun line(said: JSONObject): List<String?> {
        val ratings = said.optJSONArray("ratings")?.objects().orEmpty()
        return listOf(said.text("label"), said.text("text") ?: ratings.joinToString(" · ") { it.getString("text") },
            said.text("ageRating"), ratings.firstOrNull { it.optBoolean("predicted") }?.getString("text"))
    }

    @Test fun theFilmComesFirstThenWhatPlaysAsACardThenTheTechnicalLines() {
        val cases = golden.getJSONArray("cases").objects().filter { it.optJSONObject("playing")?.text("own") !in setOf("file", "link") }
        assertTrue(cases.any { it.optJSONObject("playing")?.text("own") == "download" })
        for (case in cases) {
            val name = case.getString("name")
            val film = case.optJSONObject("film") ?: JSONObject().put("title", "Farol")
            val said = case.getJSONArray("sections").objects().associateBy { it.getString("is") }
            val sections = detailsPanel(FilmFacts.of(film.getString("title"), film, null), film.text("episode"),
                playing = case.optJSONObject("playing")?.let { { playing(it) } })

            assertEquals(name, listOfNotNull("film", "playing".takeIf { it in said }), sections.map { it.key })
            said["film"]?.let { expected ->
                assertEquals(name, expected.getJSONArray("lines").objects().map(::line),
                    sections.first().facts.map { fact -> listOf(fact.label, fact.value, fact.seal, fact.mark?.let(fact.value::substring)) })
            }
            val playing = sections.getOrNull(1) ?: continue
            assertEquals(name, said.getValue("playing").getString("title"), playing.title)
            assertEquals(name, card(said.getValue("playing").getJSONObject("card")), playing.card)
            // Closed under the card: a line that opens the page.
            val technical = said.getValue("technical")
            val row = playing.choices.single()
            assertEquals(name, technical.getString("title"), row.label)
            assertEquals(name, technical.getString("title"), row.page!!.title)
            assertEquals(name, technical.getJSONArray("facts").objects().map { Triple(it.getString("label"), it.getString("value"), it.getJSONArray("notes").texts()) },
                row.page!!.content().single().facts.map { Triple(it.label, it.value, it.notes) })
        }
    }
}
