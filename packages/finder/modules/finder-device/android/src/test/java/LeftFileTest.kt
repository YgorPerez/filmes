package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.PlaybackException
import java.io.File
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Why a file was left before its picture (#5013). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LeftFileTest {
    private var now = 1_000L
    private val trace = PlaybackTrace()
    private val start = FileStart({ now }) { trace }
    private fun steps() = trace.steps().let { steps -> List(steps.length(), steps::getJSONObject) }
    private fun told() = steps().single()

    @Test fun theReasonsAndTheirWordsAreTheServers() {
        val server = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "packages/engine/src/failures/words.ts") }.first { it.isFile }.readText()
        val listed = server.substringAfter("LEFT_FILE_WORDS = {").substringBefore("} as const")
        assertEquals(Regex("(\\w+): '([^']+)'").findAll(listed).map { it.groupValues[1] to it.groupValues[2] }.toList(),
            LeftFile.entries.map { it.code to it.words })
        assertTrue(server.contains("LEFT_FILE = '${LeftFile.STEP}'") && server.contains("'${LeftFile.LABEL}'"))
    }

    @Test fun aSlowOpeningKeepsTheFirstStepsAndBothNetworkSamples() {
        val journey = PlaybackTrace(JSONObject().put("downKbps", 30000))
        journey.Attempt("start").finish()
        journey.left(LeftFile.REFUSED, "debrid", 32)
        repeat(55) { journey.note("link_test", "readable") }
        val opening = journey.opening(JSONObject().put("validated", false))
        val first = opening.getJSONArray("steps")
        assertEquals(8, first.length())
        assertEquals("start", first.getJSONObject(0).getString("step"))
        assertEquals("left_file", first.getJSONObject(1).getString("step"))
        assertTrue(first.getJSONObject(0).getLong("ago") >= 0)
        assertEquals(30000, opening.getJSONObject("before").getInt("downKbps"))
        assertFalse(opening.getJSONObject("after").getBoolean("validated"))
        assertEquals(25, journey.steps().length())
    }

    @Test fun aWaitThatRunsOutSaysWhatHadCome() {
        fun waited(look: () -> Unit): String {
            val before = steps().size
            start.begin("debrid", 0)
            look()
            start.stalled()
            return steps()[before].getString("reason")
        }
        assertEquals("no_answer", waited { now += 15_000; start.look(0) })
        assertEquals("data_stopped", waited { start.look(500); now += 9_000; start.look(500) })
        assertEquals("late", waited { now += 9_000; start.look(500); now += 500 })
        // Read from what the device kept: nothing came from the network.
        assertEquals("data_stopped", waited { start.came(); now += 9_000; start.look(0) })
    }

    @Test fun aConnectionThatBreaksSaysWhetherDataHadCome() {
        val error = PlaybackException(null, null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        assertEquals(LeftFile.NO_ANSWER, LeftFile.by(error, came = false))
        assertEquals(LeftFile.DATA_STOPPED, LeftFile.by(error, came = true))
    }

    @Test fun aFileThatWasOnlySlowWasNotRefused() {
        assertEquals(LeftFile.LATE, LeftFile.by(AlternativeFailure("file_stalled"), came = false))
        assertEquals(LeftFile.REFUSED, LeftFile.by(AlternativeFailure("file_restricted"), came = false))
        // One that found no decoder free is opened again, unless the time is up (#4998).
        assertEquals(LeftFile.LATE, LeftFile.by(FileBeside.NoRoom(), came = false))
    }

    @Test fun theSameFileReadAnotherWayKeepsItsTime() {
        start.begin("debrid", 0)
        now += 4_000
        start.readAgain()
        start.released()
        start.begin("debrid", 0)
        now += 3_000
        start.leave(LeftFile.LATE)
        assertEquals(7_000, told().getLong("duration"))
    }

    @Test fun onlyTheFirstReasonStaysAndAFileWithItsPictureHasNone() {
        start.begin("torrent", 0)
        start.leave(LeftFile.WRONG_FILE, "wrong_language")
        start.released()
        assertEquals("wrong_file", told().getString("reason"))
        start.begin("torrent", 0)
        start.shown()
        start.stalled()
        start.released()
        assertEquals(1, steps().count { it.getString("step") == LeftFile.STEP })
    }

    @Test fun aFileInPlayIsNeverLeftInSilence() {
        fun leftFor(why: String?): JSONObject {
            start.begin("debrid", 0)
            start.shown()
            now += 7_000
            // The picture comes again, as after a seek.
            start.shown()
            why?.let(start::because)
            start.released()
            return steps().last()
        }
        val named = leftFor("better_picture")
        assertEquals(listOf("file_change", "better_picture", "debrid"), listOf("step", "reason", "route").map(named::getString))
        assertEquals(7_000, named.getLong("duration"))
        // The reason was of that file alone.
        assertEquals("unnamed", leftFor(null).getString("reason"))
        assertEquals("step file_change, unnamed, route debrid, duration 7000",
            org.robolectric.shadows.ShadowLog.getLogsForTag("FinderOpening").last().msg)
    }

    @Test fun aRaceNeitherHidesTheFileThePlayerOpenedNorFillsTheReport() {
        repeat(16) { trace.Attempt("start").finish() }
        repeat(23) { trace.note("link_test", "readable") }
        trace.left(LeftFile.REFUSED, "debrid", 6_200, status = 403)
        repeat(20) { trace.left(LeftFile.ANOTHER_FILE, "torrent", 100, opened = false) }
        assertEquals(PlaybackTrace.MOST_STEPS, steps().size)
        val left = steps().filter { it.getString("step") == LeftFile.STEP }
        assertEquals(PlaybackTrace.MOST_LEFT, left.size)
        assertEquals(403, left.first().getInt("status"))
    }

    /** What the device's log and the report say of it (#5256). */
    @Test fun oneLeftForItsAudioSaysTheLanguagesAsCodes() {
        start.begin("debrid", 0)
        start.leave(LeftFile.WRONG_FILE, "wrong_language", audio = LeftAudio(listOf("ja", "pt-BR"), emptyList(), listOf("en", "", "Nome do filme")))
        assertEquals("""["ja","pt-BR"] [] ["en","und"]""", told().run { "${get("wanted")} ${get("advertised")} ${get("actual")}" })
        assertTrue(org.robolectric.shadows.ShadowLog.getLogsForTag("FinderOpening").last().msg
            .endsWith("in 0 ms, wanted ja+pt-BR, advertised -, actual en+und"))
        assertTrue(stepLine(told()).endsWith("wrong_language · debrid · pedido: ja, pt-BR · no arquivo: en, und"))
    }

    @Test fun theSheetSaysItInWords() {
        val line = stepLine(JSONObject().put("step", "left_file").put("reason", "refused").put("status", 403).put("duration", 6200).put("ago", 900))
        assertEquals("0,9 s antes · Arquivo deixado antes da imagem · o link foi recusado · HTTP 403 · 6200 ms", line)
        // The other steps read as before.
        assertEquals("0,9 s antes · recovery · next_file", stepLine(JSONObject().put("step", "recovery").put("reason", "next_file").put("ago", 900)))
    }
}
