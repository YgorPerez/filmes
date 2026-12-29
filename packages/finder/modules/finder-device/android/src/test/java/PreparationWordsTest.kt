package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The words of packages/finder/preparation-words-golden.json, which every other player says too (#4669). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PreparationWordsTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../preparation-words-golden.json", "packages/finder/preparation-words-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    @Test fun eachWaitSaysWhatHappensOnceTheFileIsThere() {
        val notes = golden.getJSONArray("notes")
        for (note in List(notes.length()) { notes.getJSONObject(it) })
            assertEquals(note.getString("note"), preparingNote(WaitsOver.valueOf(note.getString("over").uppercase()), note.optBoolean("episode")))
    }

    @Test fun theQuestionItsAnswersAndTheLooksAreThoseOfTheOtherPlayers() {
        assertEquals(listOf("unknown", "again", "next").map(golden::getString), listOf(UNKNOWN_PREPARATION, PREPARATION_AGAIN, PREPARATION_NEXT))
        assertEquals(golden.getLong("lookMs"), LOOK_MS)
        assertEquals(golden.getLong("unansweredMs"), UNANSWERED_MS)
    }

    @Test fun onlyAFileThatNoneComesBeforeIsWaitedFor() {
        fun step(remaining: Int) = JSONObject("""{"advance":{"fileId":"b","reason":"preparing","remaining":$remaining,"unsure":true}}""")
        assertEquals(Preparing("b", unsure = true), lookOf(step(0)))
        assertNull(lookOf(step(2)))
        assertEquals(Preparing("b", unknown = true), lookOf(JSONObject("""{"error":"preparing","fileId":"b","unknown":true}""")))
        assertEquals(Preparing(null), lookOf(JSONObject("""{"error":"preparing"}""")))
        assertNull(lookOf(JSONObject("""{"error":"no_source"}""")))
        assertNull(lookOf(null))
    }

    private var now = 5_000L
    private val waits = Preparing("b")
    private val unsure = Preparing("b", unsure = true)
    private val asked = Preparing("b", unknown = true)

    /** A look that nobody answers, which takes [ms], after the time between two. */
    private fun Looks.lost(ms: Long): Preparing? {
        now += LOOK_MS
        asks()
        now += ms
        return after(null, unanswered = true)
    }
    private fun waiting() = Looks { now }.apply {
        asks()
        assertEquals(waits, after(waits, unanswered = false))
    }

    @Test fun sheIsAsked2MinutesAfterTheLastAnswerHoweverLongEachLookTakes() {
        for ((takes, count) in listOf(0L to 12, 20_000L to 4, 60_000L to 2, 90_000L to 2, 110_000L to 1)) {
            val looks = waiting()
            repeat(count - 1) { assertEquals("$takes", unsure, looks.lost(takes)) }
            assertEquals("$takes", asked, looks.lost(takes))
        }
    }

    @Test fun anAnswerStartsThe2MinutesAgainAndOneThatTellsNothingToo() {
        val looks = waiting()
        assertEquals(unsure, looks.lost(60_000))
        assertEquals(unsure, looks.after(unsure, unanswered = false))
        assertEquals(unsure, looks.lost(60_000))
        assertEquals(asked, looks.lost(60_000))
    }

    @Test fun herAnswerHas2MinutesFromHerPressAndNotFromTheQuestion() {
        val looks = waiting()
        looks.lost(60_000)
        assertEquals(asked, looks.lost(60_000))
        now += 30 * 60_000
        looks.asks()
        now += 60_000
        assertEquals(unsure, looks.after(null, unanswered = true))
        assertEquals(asked, looks.lost(60_000))
    }

    @Test fun soHasItWhenTheServerHadHerAsked() {
        val looks = waiting()
        assertEquals(asked, looks.after(asked, unanswered = false))
        now += 5 * 60_000
        looks.asks()
        now += 60_000
        assertEquals(unsure, looks.after(null, unanswered = true))
        assertEquals(asked, looks.lost(60_000))
    }

    @Test fun whatNobodyAnswersIsAWaitOnlyOnceAFileIsWaitedFor() {
        val looks = Looks { now }
        looks.asks()
        assertNull(looks.after(null, unanswered = true))
        looks.after(waits, unanswered = false)
        assertNull(looks.after(null, unanswered = false))
        assertNull(looks.after(null, unanswered = true))
    }
}
