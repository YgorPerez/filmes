package cloud.temestudo.finder

import android.app.Application
import java.io.File
import java.io.IOException
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A start outlives the app until the server has it (#4327), and what it says is what the site takes. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class StartOutboxTest {
    @get:Rule val folder = TemporaryFolder()
    private val sent = mutableListOf<JSONObject>()
    /** As each opening of the app has it. */
    private val outbox get() = StartOutbox(File(folder.root, "starts"))
    private fun shared(name: String) = JSONObject(listOf("../../../$name", "packages/finder/$name").map(::File).first { it.exists() }.readText())
    private fun post(status: Int = 204): (JSONObject) -> Int = { sent += it; status }
    private fun report(at: Long) = startReport("0123456789abcdef", "real", "fire-tv", listOf(StartEvent.Started(at, StartTrigger.PLAY)))

    @Test fun whatAClosedAppHadToSayIsSentAtTheNextOpeningAndOnce() {
        outbox.keep(report(5))
        outbox.send(post = post())
        outbox.send(post = post())
        assertEquals(report(5).toString(), sent.single().getJSONObject("start").toString())
    }

    @Test fun withNoNetworkItWaitsAndOnlyTheLastOfItIsSent() {
        outbox.keep(report(5))
        outbox.send { throw IOException() }
        outbox.keep(report(6))
        outbox.send(post = post(503))
        sent.clear()
        outbox.send(post = post())
        assertEquals(report(6).toString(), sent.single().getJSONObject("start").toString())
    }

    @Test fun whatIsToldWhileItIsSentIsNotLost() {
        outbox.keep(report(5))
        outbox.send { outbox.keep(report(6)); 204 }
        outbox.send(post = post())
        assertEquals(report(6).toString(), sent.single().getJSONObject("start").toString())
    }

    @Test @Config(sdk = [25, 35])
    fun utcExpiryOnOlderAndroidDoesNotDependOnTheDeviceZone() {
        val midnight = 1795219200000L // 2026-11-21 UTC
        fun save(day: String) = outbox.keep(report(5).put("timeline", JSONObject().put("day", day)))
        save("2026-11-14")
        outbox.send(now = midnight - 1, post = post(503))
        assertEquals(1, sent.size)
        outbox.send(now = midnight, post = post())
        for (day in listOf("2026-11-22", "2026-11-31", "invalid")) {
            save(day)
            outbox.send(now = midnight, post = post())
        }
        assertEquals(1, sent.size)
        assertEquals(0, File(folder.root, "starts").listFiles()!!.size)
    }

    @Test fun replayAfterRestartNeedsAnAcknowledgmentAndExpiresByOccurrence() {
        val today = java.time.LocalDate.now(java.time.ZoneOffset.UTC)
        val start = report(5).put("timeline", JSONObject().put("day", today.minusDays(6).toString()))
        outbox.keep(start)
        outbox.send(post = post(400))
        outbox.send(post = post(503))
        outbox.send(post = post())
        outbox.send(post = post())
        assertEquals(3, sent.size)
        outbox.keep(start)
        outbox.send(now = today.plusDays(1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli(), post = post())
        assertEquals(3, sent.size)
    }

    @Test fun interruptedWritesAreCleanedOnBothOpeningAndSaving() {
        val dir = folder.newFolder("starts")
        fun interrupt() = repeat(20) { File(dir, "$it.json.new").writeText("{") }
        interrupt()
        outbox.keep(report(5))
        assertEquals(1, dir.listFiles()!!.size)
        interrupt()
        outbox.send(post = post())
        assertEquals(0, dir.listFiles()!!.size)
        assertEquals(1, sent.size)
    }

    @Test fun overflowKeepsTheNewestSnapshots() {
        repeat(20) { outbox.keep(report(5).put("id", it.toString().padStart(32, '0'))) }
        outbox.send(post = post())
        assertEquals(16, sent.size)
        assertEquals(true, sent.any { it.getJSONObject("start").getString("id").endsWith("19") })
    }

    @Test fun nothingOfALoginStaysAfterItAndItsPlayerKeepsNothingMore() {
        val played = StartOutbox.login
        val today = java.time.LocalDate.now(java.time.ZoneOffset.UTC)
        fun start(id: Int, age: Long) = report(5).put("id", "$id").put("timeline", JSONObject().put("day", today.minusDays(age).toString()))
        outbox.keep(start(1, 7), played)
        outbox.keep(start(2, 6), played)
        assertEquals(listOf("2"), outbox.take().map { it.getString("id") })
        outbox.keep(start(3, 0), played)
        outbox.send(post = post())
        assertEquals(0, sent.size)
        outbox.keep(start(4, 0))
        outbox.send(post = post())
        assertEquals("4", sent.single().getJSONObject("start").getString("id"))
    }

    @Test fun anOpeningWithNoNetworkAlsoDropsWhatExpired() {
        val today = java.time.LocalDate.now(java.time.ZoneOffset.UTC)
        outbox.keep(report(5).put("timeline", JSONObject().put("day", today.minusDays(7).toString())))
        outbox.send { throw IOException() }
        assertEquals(0, File(folder.root, "starts").listFiles()!!.size)
    }

    @Test fun aLegacyStartExpiresAfterTwoDays() {
        outbox.keep(report(5))
        outbox.send(post = post(400))
        outbox.keep(report(5))
        outbox.send(now = System.currentTimeMillis() + 48 * 3_600_000L, post = post())
        outbox.send(post = post())
        assertEquals(1, sent.size)
    }

    @Test fun everyEventIsWrittenAndReadAsOnTheWeb() {
        val examples = shared("playback-start-golden.json").getJSONArray("examples")
        for (i in 0 until examples.length()) {
            val events = examples.getJSONObject(i).getJSONArray("events")
            for (j in 0 until events.length()) {
                val event = events.getJSONObject(j)
                assertEquals(event.keys().asSequence().associateWith { "${event.get(it)}" },
                    startEvent(event).json().let { said -> said.keys().asSequence().associateWith { "${said.get(it)}" } })
            }
        }
    }

    /** frontend/src/platform/playback-starts.test.ts posts the same file to the site. */
    @Test fun aReportIsTheOneTheSiteIsTestedWith() = assertEquals(
        shared("playback-start-native.json").toString(2),
        JSONObject().put("start", startReport("3f0c1b9e-6a57-4f0e-9d53-0c5f6f1f2a10", "real", "fire-tv", listOf(
            StartEvent.Started(1_000, StartTrigger.COUNTDOWN_ENDED),
            StartEvent.Stage(1_800, 1_000, StartStage.LIST),
            StartEvent.Retry(2_000),
            StartEvent.FirstByte(2_100),
            StartEvent.DecoderReady(2_500),
            StartEvent.Picture(3_000, true),
            StartEvent.Sound(3_100, StartSound.PLAYING),
            StartEvent.Stage(3_100, 2_000, StartStage.BUFFERING),
            StartEvent.Seen(13_100),
        ), version = 1_150)).toString(2))

    @Test fun whyTheSearchEnded() {
        val said = listOf("no_source", "playback_terms", "invalid_key", "forbidden", "network_offline", "gateway_error", null)
        assertEquals(listOf("no-source", "refused", "refused", "refused", "network", "network", "network"), said.map { startFailure(it, false).key })
        assertEquals("media", startFailure("no_source", true).key)
    }
}
