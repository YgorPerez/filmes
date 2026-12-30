package cloud.temestudo.finder

import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.text.TextOutput
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SubtitleRetryTest {
    private val playback = TitlePlayback(FinderPlaybackPlan.of(JSONObject("""{"subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true}""")))
    private val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    private val main = Handler(Looper.getMainLooper())
    private val first = ExternalSubtitle("finder-hash-0", "one", "pt-BR", SubtitleOrigin.HASH, provider = "A")
    private val other = first.copy(id = "finder-imdb-1", url = "two", origin = SubtitleOrigin.IMDB, provider = "B")

    @Test fun theNextProviderShowsDialogueAtTheCurrentPosition() {
        playback.restore(5000)
        playback.open(player, "file:///fixture.mp4")
        val failures = mutableListOf<String>()
        playback.subtitleFailure = { failures += it }
        var line = ""
        playback.cues = PlacedCues(object : TextOutput {
            override fun onCues(cueGroup: CueGroup) { line = cueGroup.cues.firstOrNull()?.text.toString() }
        }) { playback }
        val tried = mutableListOf<String>()
        playback.attachSubtitles(player, listOf(first, first.copy(id = "finder-hash-2"), other), main, { it.run() }, { url, _ ->
            tried += url
            if (url == "one") error("private link")
            "WEBVTT\n\n00:04.000 --> 00:06.000\nOi\n".toByteArray()
        }, SaidAudio("ja", listOf("ja")))
        shadowOf(main.looper).idle()
        assertEquals(listOf("one", "two"), tried)
        assertEquals("Oi", line)
        assertEquals(listOf("illegal_state_exception"), failures)
        assertEquals(5000L, player.currentPosition)
        assertTrue(player.playWhenReady)
        playback.late = null
        player.release()
    }

    @Test fun theReplacementUsesItsAlignedDialogueBeforeAReleaseGuess() {
        playback.restore(5000)
        playback.open(player, "file:///replacement.mp4")
        val guess = other.copy(sameRelease = true)
        val aligned = other.copy(id = "finder-imdb-2", url = "aligned", synced = true, raw = "raw")
        val tried = mutableListOf<String>()
        playback.attachSubtitles(player, listOf(guess, aligned), main, { it.run() }, { url, _ ->
            tried += url
            "WEBVTT\n\n00:04.000 --> 00:06.000\nOi\n".toByteArray()
        }, SaidAudio("ja", listOf("ja")))
        shadowOf(main.looper).idle()
        assertEquals(listOf("aligned"), tried)
        playback.late = null
        player.release()
    }

    @Test fun brokenRenderingAndMalformedFilesExhaustOnlyTheTextBudget() {
        playback.open(player, "file:///fixture.mp4")
        val failures = mutableListOf<String>()
        playback.subtitleFailure = { failures += it }
        playback.cues = PlacedCues(object : TextOutput {
            override fun onCues(cueGroup: CueGroup) {
                if (cueGroup.cues.isNotEmpty()) error("private")
            }
        }) { playback }
        val offers = List(7) { first.copy(id = "finder-hash-$it", url = "$it") }
        playback.attachSubtitles(player, offers, main, { it.run() }, { url, _ ->
            if (url == "0") "WEBVTT\n\n00:00.000 --> 00:04.000\nOi\n".toByteArray()
            else "WEBVTT\n\n".toByteArray()
        }, SaidAudio("ja", listOf("ja")))
        shadowOf(main.looper).idle()
        assertEquals(listOf("subtitle_render") + List(4) { "subtitle_parse" }, failures)
        assertNull(playback.caption)
        assertTrue(player.playWhenReady)
        player.release()
    }

    @Test fun missingDialogueRetriesOnlyWhilePlayingInsideTheAdjustedInterval() {
        var position = 4000L
        var moving = true
        var output = CueGroup.EMPTY_TIME_ZERO
        val media = object : androidx.media3.common.ForwardingPlayer(player) {
            override fun getCurrentPosition() = position
            override fun isPlaying() = moving
            override fun getCurrentCues() = output
        }
        playback.open(media, "file:///fixture.mp4")
        playback.subtitleDelayMs = 1000
        playback.fit = SpeechFit(1.0, 1000)
        val failures = mutableListOf<String>()
        playback.subtitleFailure = { failures += it }
        playback.cues = PlacedCues(object : TextOutput {
            override fun onCues(cueGroup: CueGroup) {
                if (cueGroup.cues.none { it.text.toString() == "Lost" }) output = cueGroup
            }
        }) { playback }
        playback.attachSubtitles(media, listOf(first, other), main, { it.run() }, { url, _ ->
            val line = if (url == "one") "Lost" else "Oi"
            "WEBVTT\n\n00:04.000 --> 00:10.000\n$line\n".toByteArray()
        }, SaidAudio("ja", listOf("ja")))
        fun advance() {
            repeat(10) {
                position += 80
                shadowOf(main.looper).idleFor(80, java.util.concurrent.TimeUnit.MILLISECONDS)
            }
        }
        advance()
        position = 6200
        moving = false
        advance()
        moving = true
        position = 8900
        assertTrue(failures.isEmpty())
        advance()
        assertEquals(listOf("subtitle_missing"), failures)
        assertEquals("Oi", output.cues.first().text.toString())
        advance()
        assertEquals(1, failures.size)
        playback.pickText(media, null)
        advance()
        assertEquals(1, failures.size)
        media.release()
    }
}
