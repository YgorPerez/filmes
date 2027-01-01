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

/** The starts of packages/finder/playback-start-golden.json, which playback-start.test.ts answers to as well (#4324). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlaybackStartTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../playback-start-golden.json", "packages/finder/playback-start-golden.json").map(::File)
            .first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    private fun words(key: String) = golden.getJSONArray(key).let { list -> List(list.length()) { list.getString(it) } }
    private fun stage(key: String) = StartStage.entries.first { it.key == key }

    private fun event(said: JSONObject): StartEvent {
        val at = said.getLong("at")
        return when (val type = said.getString("type")) {
            "started" -> StartEvent.Started(at, StartTrigger.entries.first { it.key == said.getString("trigger") })
            "stage" -> StartEvent.Stage(at, said.getLong("from"), stage(said.getString("stage")))
            "retry" -> StartEvent.Retry(at)
            "picture" -> StartEvent.Picture(at, said.getBoolean("moving"))
            "sound" -> StartEvent.Sound(at, StartSound.entries.first { it.key == said.getString("state") })
            "left" -> StartEvent.Left(at)
            "failed" -> StartEvent.Failed(at, StartFailure.entries.first { it.key == said.getString("why") })
            "lost" -> StartEvent.Lost(at)
            "seen" -> StartEvent.Seen(at)
            else -> StartEvent.Interrupted(at, StartInterruption.entries.first { it.key == type })
        }
    }

    private fun outcome(said: JSONObject) = StartOutcome(
        verdict = StartVerdict.valueOf(said.getString("verdict").uppercase()),
        reason = if (said.has("reason")) StartReason.valueOf(said.getString("reason").uppercase().replace('-', '_')) else null,
        startMs = if (said.has("startMs")) said.getLong("startMs") else null,
        waiting = said.optBoolean("waiting"),
        observingLateStart = said.optBoolean("observingLateStart"),
        cancelled = said.optBoolean("cancelled"),
        retries = said.optInt("retries"),
        stages = said.optJSONObject("stages")?.let { all ->
            all.keys().asSequence().associate { stage(it) to all.getLong(it) }
        } ?: emptyMap(),
    )

    @Test fun everyStartEndsAsOnTheWeb() {
        val examples = golden.getJSONArray("examples").objects()
        check(examples.isNotEmpty())
        for (example in examples) assertEquals(
            example.getString("name"),
            outcome(example.getJSONObject("outcome")),
            startOutcome(example.getJSONArray("events").objects().map(::event)),
        )
    }

    @Test fun theWordsAndLimitsAreTheOnesOfTheWeb() {
        assertEquals(golden.getLong("startLimitMs"), SlowStartWatch.SLOW_START_MS)
        assertEquals(golden.getLong("steadyMs"), STEADY_MS)
        assertEquals(words("triggers"), StartTrigger.entries.map { it.key })
        assertEquals(words("stages"), StartStage.entries.map { it.key })
        assertEquals(words("failures"), StartFailure.entries.map { it.key })
    }
}
