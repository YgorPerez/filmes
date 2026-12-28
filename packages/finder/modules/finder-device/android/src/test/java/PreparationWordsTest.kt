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
        assertEquals(golden.getInt("lostLooks"), LOST_LOOKS)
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

    @Test fun looksThatNobodyAnswersCountOnlyInAWait() {
        val looks = Looks()
        assertNull(looks.after(null, unanswered = true))
        assertEquals(Preparing("b"), looks.after(Preparing("b"), unanswered = false))
        repeat(LOST_LOOKS - 1) { assertEquals(Preparing("b", unsure = true), looks.after(null, unanswered = true)) }
        assertEquals(Preparing("b", unknown = true), looks.after(null, unanswered = true))
        // She said "Tentar novamente": it has all of them again.
        assertEquals(Preparing("b", unsure = true), looks.after(null, unanswered = true))
        assertNull(looks.after(null, unanswered = false))
        assertNull(looks.after(null, unanswered = true))
    }
}
