package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The examples of packages/finder/language-lists-golden.json, which the website follows too (#3937). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LanguageListsTest {
    private val golden by lazy {
        JSONObject(listOf("../../../language-lists-golden.json", "packages/finder/language-lists-golden.json")
            .map(::File).first { it.exists() }.readText())
    }

    private fun examples(name: String) = golden.getJSONArray(name).let { all -> List(all.length()) { all.getJSONObject(it) } }

    @Test fun herAudioFollowsTheListAsOnTheWebsite() {
        for (example in examples("audio")) {
            val profile = JSONObject().put("onlyAudioLanguages", example.getBoolean("only"))
            example.optJSONArray("list")?.let { profile.put("audioLanguages", it) }
            example.optJSONArray("pair")?.let {
                profile.put("preferredAudioLanguage", it.getString(0)).put("fallbackAudioLanguage", it.getString(1))
            }
            val lists = LanguageLists.of(profile)
            val name = example.getString("name")
            val original = example.getJSONArray("original").strings()
            assertEquals(name, example.getJSONArray("order").strings(), lists.audioOrder(original))
            val files = example.getJSONObject("files")
            for (audio in files.keys())
                assertEquals("$name: $audio", files.getBoolean(audio), lists.acceptsAudio(audio.split(","), original))
        }
    }

    @Test fun guessedEnglishIsALanguageOnlyOnATitleMadeInIt() {
        for (example in examples("guessed")) {
            val original = example.getJSONArray("original").strings()
            assertEquals(example.getString("name"), example.getJSONArray("spoken").strings(),
                spokenAudio(example.getJSONArray("audio").strings(), example.getBoolean("assumed"), original))
        }
    }

    @Test fun herSubtitlesFollowTheListAsOnTheWebsite() {
        for (example in examples("subtitles")) {
            val list = example.getJSONArray("list").strings()
            val lists = LanguageLists.of(JSONObject().put("subtitleLanguage", list.first())
                .put("subtitleFallbacks", JSONArray(list.drop(1))).put("onlySubtitleLanguages", example.getBoolean("only")))
            val tracks = example.getJSONObject("tracks")
            for (tag in tracks.keys())
                assertEquals("${example.getString("name")}: $tag", tracks.getBoolean(tag), lists.acceptsSubtitle(tag))
        }
    }
}
