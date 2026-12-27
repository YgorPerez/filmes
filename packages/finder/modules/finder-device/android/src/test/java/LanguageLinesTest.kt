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

/** The examples of packages/finder/language-lines-golden.json, which the website follows too (#3939). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LanguageLinesTest {
    private val golden by lazy {
        JSONObject(listOf("../../../language-lines-golden.json", "packages/finder/language-lines-golden.json")
            .map(::File).first { it.exists() }.readText())
    }

    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    private fun examples(name: String) = golden.getJSONArray(name).objects().also { assertTrue(it.isNotEmpty()) }
    private fun List<JSONObject>.on() = indexOfFirst { it.optBoolean("on") }.toString()

    /** A line as the table writes it, whatever the order of its fields. */
    private fun JSONObject.fields(): Map<String, Any> = keys().asSequence()
        .associateWith { key -> get(key).let { if (it is JSONArray) it.strings() else it } }

    private fun versions(line: LanguageLine) = line.versions.map { listOfNotNull(it.label, it.note).joinToString(" · ") }.ifEmpty { null }
    private fun fields(vararg all: Pair<String, Any?>) = all.mapNotNull { (key, value) -> value?.let { key to it } }.toMap()

    @Test fun legendaHasTheLinesOfTheSharedTable() {
        for (example in examples("subtitles")) {
            val tracks = example.getJSONArray("tracks").objects()
            val listed = tracks.mapIndexed { i, track ->
                val origin = SubtitleOrigin.valueOf(track.getString("from").uppercase())
                val forced = track.optBoolean("forced")
                ListedTrack("$i", track.getString("language"), "",
                    subtitleNote(origin, forced, synced = track.optBoolean("synced"), sameRelease = track.optBoolean("sameRelease")), origin, forced)
            }
            val lists = LanguageLists(emptyList(), subtitles = example.getJSONArray("list").strings(), onlySubtitles = example.getBoolean("only"))
            val on = tracks.on()
            assertEquals(example.getString("name"), example.getJSONArray("lines").objects().map { it.fields() },
                subtitleLines(listed, lists, on).map { line ->
                    fields("label" to line.label, "spoken" to line.spoken, "code" to line.mark?.code, "on" to (line.value == on).takeIf { it },
                        "track" to line.value.toInt(), "note" to line.note, "versions" to versions(line))
                })
        }
    }

    @Test fun vozHasTheLinesOfTheSharedTable() {
        for (example in examples("voice")) {
            val tracks = example.optJSONArray("tracks")?.objects().orEmpty()
            val voices = voiceLines(Voices(
                tracks = tracks.mapIndexed { i, track ->
                    FileVoice("$i", VoiceTrack(i + 1, track.getString("language"), track.optInt("channels").takeIf { it > 0 },
                        audioRole(track.optString("label"))))
                },
                on = tracks.on(),
                said = example.optJSONArray("said").strings(),
                heard = example.optString("heard").ifEmpty { null },
                asked = example.optString("asked").ifEmpty { null },
                sources = example.getJSONArray("sources").let { all -> List(all.length()) { it to all.getJSONArray(it).strings() } },
                lists = LanguageLists(example.getJSONArray("list").strings(), example.getBoolean("only")),
                original = example.getJSONArray("original").strings(),
                opening = example.optString("opening").ifEmpty { null }))
            assertEquals(example.getString("name"), example.getJSONArray("lines").objects().map { it.fields() },
                voices.lines.map { line ->
                    fields("label" to line.label, "on" to (line.value == voices.on).takeIf { it },
                        "track" to if (line.search != null) null else line.value.toIntOrNull() ?: line.value,
                        "source" to line.source, "note" to line.note, "versions" to versions(line))
                })
        }
    }
}
