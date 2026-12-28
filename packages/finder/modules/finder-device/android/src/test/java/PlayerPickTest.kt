package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The picks of packages/finder/player-pick-golden.json, which the web's player-pick.test.ts reads too (#3915). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlayerPickTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../player-pick-golden.json", "packages/finder/player-pick-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.text(key: String) = if (isNull(key)) null else getString(key)
    private fun JSONObject.number(key: String) = if (isNull(key)) null else getInt(key)
    private fun cases(key: String) = golden.getJSONArray(key).let { list -> List(list.length()) { list.getJSONObject(it) } }
        .also { check(it.isNotEmpty()) }
    private fun JSONObject.file() = PickedFile(number("quality"), text("language"), number("source"), text("label"))

    @Test fun theButtonAndTheNoticeSayWhatTheWebSays() {
        for (case in cases("told")) {
            val pick = case.getJSONObject("pick")
            val opened = case.optJSONObject("opened")
            val told = pickTold(
                PlayerPick(PickKind.valueOf(pick.getString("kind").uppercase()), pick.getJSONObject("asked").file(), pick.getJSONObject("playing").file()),
                PickStage.valueOf(case.getString("stage").uppercase()),
                OpenedPick(opened?.number("quality"), opened?.text("has")?.let { HasQuality.valueOf(it.uppercase()) } ?: HasQuality.HERS))
            assertEquals(case.getString("name"),
                PickTold(case.text("button"), case.getBoolean("changing"), case.getString("notice")), told)
        }
    }

    @Test fun aPickHasAsLongAsOnTheWeb() {
        assertEquals(golden.getLong("limitMs"), PICK_LIMIT_MS)
        assertEquals(golden.getLong("fileLimitMs"), PICK_FILE_LIMIT_MS)
    }

    @Test fun onlyABetterAnswerTakesThePlaceOfWhatPlays() {
        for (case in cases("takesOver"))
            assertEquals(case.getString("name"),
                if (case.getBoolean("takes")) OverFilm.TAKES else if (case.optBoolean("higher")) OverFilm.HIGHER else OverFilm.STAYS,
                overFilm(AskedQuality(case.number("asked"), case.optJSONArray("languages").strings()),
                    SourceDetail(1, resolution = case.number("opened"), audio = case.optJSONArray("openedAudio").strings(),
                        toFetch = case.optBoolean("openedToFetch")),
                    SourceDetail(2, resolution = case.number("playing"), audio = case.optJSONArray("playingAudio").strings(),
                        toFetch = case.optBoolean("playingToFetch"))))
    }

    @Test fun aQualityThatDidNotOpenIsNotKept() {
        for (case in cases("choice"))
            assertEquals(case.getString("name"), case.number("choice"),
                choiceAfter(PickStage.valueOf(case.getString("stage").uppercase()), case.number("asked"), case.number("before"),
                    case.number("opened") ?: case.number("asked")))
    }
}
