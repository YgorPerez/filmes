package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LivePlayerTest {
    @Test fun completingAgainAfterALostReplayPauseFinishesBothViewers() {
        val pending = PlaybackRetries()
        val player = PlaybackCheckpoint(org.json.JSONObject("""{"position":23000,"revisions":[2,5]}"""), pending)
        fun sample() = org.json.JSONObject("""{"episodeId":"tt9050713","attendees":["ana","bruno"],"chooser":"bruno","position":12000}""")
        val attempts = mutableListOf<org.json.JSONObject>()
        val receipts = mutableMapOf<String, org.json.JSONObject>()
        fun post(body: org.json.JSONObject): org.json.JSONObject {
            attempts.add(org.json.JSONObject(body.toString()))
            val reply = receipts.getOrPut(body.getString("checkpoint")) {
                org.json.JSONObject().put("position", body.getInt("position"))
                    .put("revisions", org.json.JSONArray(listOf(3 + receipts.size, 6 + receipts.size)))
            }
            if (attempts.size == 2) throw java.io.IOException()
            return reply
        }
        assertTrue(player.save(sample(), true, ::post))
        assertFalse(player.save(sample(), false, ::post))
        assertTrue(player.save(sample(), true, ::post))
        pending.retry(post = ::post)
        assertEquals(listOf(true, false, false, true), attempts.map { it.getBoolean("completed") })
        assertEquals(attempts[1].toString(), attempts[2].toString())
        assertEquals("[4,7]", attempts.last().getJSONArray("revisions").toString())
        assertEquals("""["ana","bruno"]""", attempts.last().getJSONArray("attendees").toString())
        assertEquals(3, receipts.size)
        assertEquals(0, player.position)
    }

    @Test fun pipPauseAndExitResolveTheExactLostGroupWriteBeforeSavingANewDuration() {
        val pending = PlaybackRetries()
        val player = PlaybackCheckpoint(org.json.JSONObject("""{"position":145000,"revisions":[2,5]}"""), pending)
        fun sample(ms: Int, length: Int) = org.json.JSONObject("""{"episodeId":"tt9050713","attendees":["bruno","iara"]}""")
            .put("position", ms).put("duration", length)
        val attempts = mutableListOf<org.json.JSONObject>()
        fun post(body: org.json.JSONObject): org.json.JSONObject {
            attempts.add(org.json.JSONObject(body.toString()))
            if (attempts.size <= 2) throw java.io.IOException()
            return org.json.JSONObject().put("position", body.getInt("position"))
                .put("revisions", org.json.JSONArray(if (attempts.size == 3) "[3,6]" else "[4,7]"))
        }
        assertFalse(player.save(sample(219000, 1800000), false, ::post))
        assertFalse(player.save(sample(219000, 1801000), false, ::post))
        assertTrue(player.save(sample(345000, 1801000), false, ::post))
        pending.retry(post = ::post)
        assertEquals(4, attempts.size)
        assertEquals(1, attempts.take(3).map { it.toString() }.distinct().size)
        assertNotEquals(attempts.first().getString("checkpoint"), attempts.last().getString("checkpoint"))
        assertEquals("[3,6]", attempts.last().getJSONArray("revisions").toString())
        assertEquals(1801000, attempts.last().getInt("duration"))
        assertEquals(345000, player.position)
    }

    @Test fun aChangedEpisodeDurationIsSavedOnceEvenWhilePaused() {
        val player = PlaybackCheckpoint(org.json.JSONObject("""{"position":0,"revisions":[2]}"""))
        val writes = mutableListOf<Int>()
        for (duration in listOf(1800000, 1801000, 1801000)) {
            val body = org.json.JSONObject("""{"episodeId":"tt9050713","position":219000}""").put("duration", duration)
            assertTrue(player.save(body, false) {
                writes.add(it.getInt("duration"))
                org.json.JSONObject().put("position", 219000).put("revisions", org.json.JSONArray(listOf(2 + writes.size)))
            })
        }
        assertEquals(listOf(1800000, 1801000), writes)
    }

    @Test fun aRefusalNeverRebasesTheGroupOrQueuesAnAutomaticRetry() {
        for (reason in listOf(null, "stale_revisions")) {
            val pending = PlaybackRetries()
            val player = PlaybackCheckpoint(org.json.JSONObject("""{"position":145000,"revisions":[2,5]}"""), pending)
            fun sample() = org.json.JSONObject("""{"episodeId":"tt9050713","position":219000}""")
            assertFalse(player.save(sample(), false) { throw Refusal(400, reason) })
            pending.retry { error("Retried a refusal") }
            if (reason != null) assertFalse(player.save(sample(), false) { error("Rebased a stale player") })
            assertEquals(145000, player.position)
        }
    }

    @Test fun replayAtTheLastAcknowledgedPositionKeepsGroupCompletionBeforeTheLatestPause() {
        val pending = PlaybackRetries()
        fun saved(position: Int, revision: Int) = org.json.JSONObject()
            .put("position", position).put("revisions", org.json.JSONArray(listOf(revision, revision + 2)))
        fun sample(position: Int) = org.json.JSONObject("""{"episodeId":"tt9050713","attendees":["ana","bruno"],"chooser":"bruno"}""")
            .put("position", position)
        val checkpoint = PlaybackCheckpoint(saved(23000, 3), pending)
        assertFalse(checkpoint.save(sample(60000), true) { throw java.io.IOException() })
        checkpoint.save(sample(23000), false) { throw java.io.IOException() }
        val sent = mutableListOf<Int>()
        repeat(2) {
            pending.retry {
                assertEquals("""["ana","bruno"]""", it.getJSONArray("attendees").toString())
                assertEquals("bruno", it.getString("chooser"))
                assertEquals("[${3 + sent.size},${5 + sent.size}]", it.getJSONArray("revisions").toString())
                assertEquals(sent.isEmpty(), it.getBoolean("completed"))
                sent.add(it.getInt("position"))
                saved(sent.last(), 3 + sent.size)
            }
        }
        assertEquals(listOf(0, 23000), sent)
    }

    @Test fun replacedEpisodeRetriesOnlyGroupHistoryAndNeverMovesTheNewPosition() {
        val pending = PlaybackRetries()
        val saved = org.json.JSONObject("""{"position":23000,"revisions":[7,2]}""")
        val sample = org.json.JSONObject("""{"film":"tt9050701","episodeId":"tt9050713","attendees":["ana","bruno"],"chooser":"bruno"}""")
        val first = PlaybackCheckpoint(saved, pending)
        repeat(2) { assertFalse(first.save(sample, true) { throw java.io.IOException() }) }
        pending.retire(first)
        val replacement = PlaybackCheckpoint(saved, pending)
        assertTrue(replacement.save(org.json.JSONObject().put("position", 500), false) { it })
        val sent = mutableListOf<String>()
        repeat(3) {
            pending.retry(history = { body ->
                assertFalse(body.has("position"))
                assertEquals("tt9050701", body.getString("show"))
                assertEquals("""["ana","bruno"]""", body.getJSONArray("attendees").toString())
                sent.add(body.getString("episode"))
                sent.size > 1
            }) { error("Replaced episode overwrote the new position") }
        }
        assertEquals(listOf("tt9050713", "tt9050713"), sent)
    }

    @Test fun reconnectAfterThePlayerEndsRetriesOnlyTheUnacknowledgedEpisode() {
        val saved = org.json.JSONObject("""{"position":23000,"revisions":[3]}""")
        val pending = PlaybackRetries()
        val checkpoint = PlaybackCheckpoint(saved, pending)
        val sample = org.json.JSONObject("""{"position":60000,"episodeId":"tt9050713"}""")
        assertFalse(checkpoint.save(sample, true) { throw java.io.IOException() })
        var attempts = 0
        repeat(2) {
            pending.retry { body ->
                attempts++
                assertEquals(0, body.getInt("position"))
                assertTrue(body.getBoolean("completed"))
                assertEquals("[3]", body.getJSONArray("revisions").toString())
                org.json.JSONObject("""{"position":0,"revisions":[4]}""")
            }
        }
        assertEquals(1, attempts)
    }

    @Test fun rewindingAPausedEpisodeToZeroReopensItOnlyOnce() {
        fun sample() = org.json.JSONObject().put("position", 0).put("episodeId", "tt9050713")
        fun saved(revision: Int) = sample().put("revisions", org.json.JSONArray(listOf(revision)))
        val checkpoint = PlaybackCheckpoint(saved(0))
        val sent = mutableListOf<Boolean>()
        for (done in listOf(false, true, true, false, false)) {
            assertTrue(checkpoint.save(sample(), done) { body ->
                assertEquals(sent.size, body.getJSONArray("revisions").getInt(0))
                sent.add(body.getBoolean("completed"))
                saved(sent.size)
            })
        }
        assertEquals(listOf(true, false), sent)
    }

    @Test fun completionFromZeroAndRetryUseOnlyAcknowledgedRevisions() {
        fun sample(position: Int) = org.json.JSONObject().put("position", position)
        fun saved(position: Int, revision: Int) = sample(position).put("revisions", org.json.JSONArray(listOf(revision)))
        val checkpoint = PlaybackCheckpoint(saved(0, 0))
        val sent = mutableListOf<Int>()
        fun send(body: org.json.JSONObject): org.json.JSONObject {
            sent.add(body.getJSONArray("revisions").getInt(0))
            if (sent.size == 1) throw java.io.IOException()
            return saved(body.getInt("position"), sent.size - 1)
        }
        assertFalse(checkpoint.save(sample(200), false, ::send))
        assertTrue(checkpoint.save(sample(300), false, ::send))
        assertTrue(checkpoint.save(sample(0), true, ::send))
        assertTrue(PlaybackCheckpoint(saved(0, 0)).save(sample(500), true, ::send))
        assertEquals(listOf(0, 0, 1, 0), sent)
    }

    @Test fun retryingCompletionKeepsTheOriginalGroupRevisions() {
        val observed = org.json.JSONObject("""{"position":12000,"revisions":[2,5]}""")
        val checkpoint = PlaybackCheckpoint(observed)
        val sent = mutableListOf<Pair<Int, String>>()
        repeat(2) {
            assertFalse(checkpoint.save(org.json.JSONObject(), true) { body ->
                sent.add(body.getInt("position") to body.getJSONArray("revisions").toString())
                throw java.io.IOException()
            })
        }
        assertEquals(List(2) { 0 to "[2,5]" }, sent)
    }

    @Test fun onlyTheLatestInvitationCanStartAFilmOnce() {
        var now = 0L
        val ready = ReadyPlayer { now }
        val command = ready.state().put("type", "start").put("film", "tt9000102")
        now += 11000
        assertNull(ready.accept(command))
        val fresh = ready.state().put("type", "start").put("film", "tt9000102")
        assertEquals("tt9000102", ready.accept(fresh))
        assertNull(ready.accept(fresh))
    }
    @Test fun aReportThatCrossesACommandLeavesItGoodOnce() {
        val media = androidx.media3.exoplayer.ExoPlayer.Builder(org.robolectric.RuntimeEnvironment.getApplication()).build()
        var now = 0L
        val player = LivePlayer(media, "tt9000102", 1) { now }
        val first = player.state()
        now += 2500
        val second = player.state()
        assertTrue(player.consume(first))
        // One command spends them all.
        assertFalse(player.consume(first))
        assertFalse(player.consume(second))
        val late = player.state()
        now += 9000
        val fresh = player.state()
        now += 1000
        assertFalse(player.consume(late))
        assertTrue(player.consume(fresh))
        media.release()
    }

    @Test fun reportsThePlayerAfterSeekAndIgnoresRepeatedOrLateCommands() {
        val media = androidx.media3.exoplayer.ExoPlayer.Builder(org.robolectric.RuntimeEnvironment.getApplication()).build()
        media.setMediaSource(androidx.media3.exoplayer.source.SilenceMediaSource(60_000_000))
        media.prepare()
        media.settle()
        assertEquals(60000L, media.duration)
        var now = 0L
        val player = LivePlayer(media, "tt9000102", 1, source = 3) { now }
        assertEquals(3, player.state().getInt("source"))
        val play = player.state().put("type", "play")
        player.applyCommand(play)
        assertTrue(media.playWhenReady)
        media.pause()
        player.applyCommand(play)
        assertFalse(media.playWhenReady)
        player.applyCommand(player.state().put("type", "seek").put("position", 15000))
        assertEquals(15000, player.state().getInt("position"))
        media.play()
        val pause = player.state().put("type", "pause")
        now += 11000
        player.applyCommand(pause)
        assertTrue(media.playWhenReady)
        player.applyCommand(player.state().put("type", "pause"))
        assertFalse(player.state().getBoolean("playing"))
        val saved = player.positionFor(org.json.JSONArray(listOf("bruno", "iara")))
        assertEquals("bruno", saved.getJSONArray("attendees").getString(0))
        assertEquals("iara", saved.getJSONArray("attendees").getString(1))
        assertEquals("tt9000102", saved.getString("film"))
        assertEquals(15000, saved.getInt("position"))
        media.release()
    }
}
