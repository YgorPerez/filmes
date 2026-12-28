package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The lists of packages/finder/quality-list-golden.json, which the web's quality-list.test.ts reads too (#3653). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class QualityListTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../quality-list-golden.json", "packages/finder/quality-list-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.text(key: String) = if (has(key)) getString(key) else null
    private fun JSONObject.number(key: String) = if (has(key)) getInt(key) else null
    private fun JSONArray?.texts() = List(this?.length() ?: 0) { this!!.getString(it) }
    private fun JSONArray?.numbers() = List(this?.length() ?: 0) { this!!.getInt(it) }
    private fun cases(key: String) = golden.getJSONArray(key).let { list -> List(list.length()) { list.getJSONObject(it) } }
    private fun JSONObject.lines() = getJSONArray("lines").let { list -> List(list.length()) { list.getJSONObject(it) } }
        .map { QualityLine(it.number("quality"), it.getString("label"), it.text("size"), it.text("note"), it.text("language"), it.proof()) }
    private fun JSONObject.proof() = text("proof")?.let { QualityProof.valueOf(it.uppercase()) }
    private fun JSONObject.asked() = AskedQuality(number("picked"), optJSONArray("languages").texts(), optJSONArray("original").texts(),
        optBoolean("anyAudio"))

    @Test fun whileTheTitleOpensSheCanAskUpToTheCeiling() {
        for (case in cases("opening"))
            assertEquals(case.getString("name"), case.lines(), openingQualities(case.getInt("ceiling")))
    }

    @Test fun eachQualityOfTheTitleIsALine() {
        for (case in cases("lists"))
            assertEquals(case.getString("name"), case.lines(), qualityLines(SourceDetail.list(case.getJSONArray("details")),
                case.number("playing"), case.optJSONArray("blocked").numbers().toSet(), case.getInt("ceiling"), case.asked(),
                case.optJSONArray("preparing").numbers().toSet(), case.optJSONArray("shown").numbers().toSet()))
    }

    @Test fun theRowOfAQualitySaysWhatThePlayKnowsOfIt() {
        for (case in cases("notes")) {
            val line = case.getJSONObject("line")
            assertEquals(case.getString("name"), case.text("note"),
                QualityLine(label = line.getString("label"), note = line.text("note"), proof = line.proof()).said())
        }
    }

    @Test fun aQualityIsOnlyInAnotherLanguageWhenEverySourceNamesOne() {
        for (case in cases("has"))
            assertEquals(case.getString("name"), HasQuality.valueOf(case.getString("has").uppercase()),
                qualityHas(SourceDetail.list(case.getJSONArray("details")), case.asked()))
    }

    @Test fun anotherQualityIsSaidWithItsReason() {
        for (case in cases("fallbacks"))
            assertEquals(case.getString("name"), case.text("notice"), qualityNotice(case.number("picked"), case.number("playing"),
                HasQuality.valueOf(case.getString("has").uppercase())))
    }

    @Test fun aQualityIsTriedWholeBeforeTheNextOne() {
        for (case in cases("orders")) {
            val tiers = case.getJSONArray("tiers").let { list -> List(list.length()) { list.getJSONArray(it).numbers() } }
            assertEquals(case.getString("name"), tiers,
                fallbackTiers(SourceDetail.list(case.getJSONArray("details")), case.asked()).map { tier -> tier.map { it.next } })
        }
    }

    /** The server says it only of a device that tells what it plays, as this app does. */
    @Test fun whatNothingPlaysHereOffersNoQualityAndIsTriedLast() {
        val details = SourceDetail.list(JSONArray("""[{"next":1,"resolution":2160,"size":21474836480,"audio":["pt-BR"],"unplayable":true},
            {"next":2,"resolution":1080,"size":8589934592,"audio":["pt-BR"],"unplayable":true},
            {"next":3,"resolution":1080,"size":3221225472,"audio":["pt-BR"]},{"next":4,"resolution":720,"audio":["en"]}]"""))
        fun lines(playing: Int) = qualityLines(details, playing, emptySet(), 2160, AskedQuality(1080, listOf("pt-BR")))
        assertEquals(listOf(AUTOMATIC to null, "1080p" to "3 GB", "720p" to null), lines(3).map { it.label to it.size })
        // The one playing does play.
        assertEquals(listOf(AUTOMATIC, "4K", "1080p", "720p"), lines(1).map { it.label })
        for (anyAudio in listOf(false, true)) assertEquals(listOf(listOf(3), listOf(4), listOf(1, 2)),
            fallbackTiers(details, AskedQuality(1080, listOf("pt-BR"), anyAudio = anyAudio)).map { tier -> tier.map { it.next } })
    }

    @Test fun leavingTheCasaErasesEveryQualityKept() {
        val app = RuntimeEnvironment.getApplication()
        val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        for (leave in listOf<(FinderStore) -> Unit>({ it.signOut() }, { it.revoke("fixture") })) {
            val store = FinderStore(app) { key }.also { it.pair("fixture") }
            store.qualities.keep("home", "bruno", "tt9000101", 1080)
            store.qualities.keep("home", "iara", "tt9000101", 720)
            assertEquals(1080, FinderStore(app) { key }.qualities.of("home", "bruno", "tt9000101"))
            leave(store)
            for (person in listOf("bruno", "iara")) assertNull(FinderStore(app) { key }.qualities.of("home", person, "tt9000101"))
        }
    }
}
