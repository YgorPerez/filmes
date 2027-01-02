package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The player leaves the file in play by itself: the next one enters at the same place (#4094), whether she asked for it
 * or not (#4669). Only a file that never showed a picture gives its place back to where it opened (#3916).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class LeftAtThePlaceTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }

    private val playing = File(1, 720)
    private val next = File(2, 1080)
    private val files = listOf(playing, next)

    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id)
        .put("audio", JSONArray().put("de")).put("sources", JSONArray(files.map { it.n }))
        .put("sourceDetails", JSONArray(files.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put("de"))
        }))

    @After fun forget() {
        PlayerEvents.held = null
        PlayerEvents.at = null
        PlayerEvents.drawn = null
    }

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.file() = screen().allViews.filterIsInstance<PlayerView>().firstOrNull()?.player?.url
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.picks(label: String) {
        screen().allViews.filterIsInstance<PlayerControls>().single().show()
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }

    private enum class Fault { CRAWLS, NO_DECODER, NO_PICTURE, SILENT, STALLS, BREAKS }

    /** The film's own time: [frames] a second reach the screen, and it [moves] or stands still. It ends once the file is left. */
    private fun LanguageOrderTest.Viewing.passes(seconds: Int, frames: Int = 24, moves: Boolean = true, sounds: Boolean = true) {
        repeat(seconds * 2) { half ->
            if (file() != playing.url) return
            openedPlayback!!.sounded = sounds
            if (half % 2 == 0) PlayerEvents.drawn = PlayerEvents.drawn!! + frames
            if (moves) PlayerEvents.at = PlayerEvents.at!! + 500
            idle(500)
        }
    }

    /** The simulated file is written to the sound by a thread of its own, at any moment: with its player stopped there, no
     * more of it is, and the film goes on as [PlayerEvents] says. */
    private fun LanguageOrderTest.Viewing.hush() {
        val player = screen().allViews.filterIsInstance<PlayerView>().single().player as ExoPlayer
        player.stop()
        val stopped = CountDownLatch(1)
        Handler(player.playbackLooper).post { stopped.countDown() }
        assertTrue(stopped.await(5, TimeUnit.SECONDS))
    }

    private fun LanguageOrderTest.Viewing.meets(fault: Fault, film: Player.Listener) {
        when (fault) {
            Fault.CRAWLS -> passes(15, frames = 1)
            Fault.NO_PICTURE -> passes(8)
            Fault.SILENT -> {
                hush()
                passes(6, sounds = false)
            }
            Fault.STALLS -> {
                PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
                passes(45, moves = false)
            }
            Fault.NO_DECODER -> film.onTracksChanged(Tracks(listOf(Tracks.Group(
                TrackGroup(Format.Builder().setSampleMimeType("video/theora").build()), false,
                intArrayOf(C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false)))))
            Fault.BREAKS -> film.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        }
        idle()
    }

    /** The film, opened at its start, is 5 s in, and she [picks] another quality or nothing. Each is a title of its own:
     * the device keeps the place of the first. */
    private fun watching(tv: Boolean, plays: Boolean, picks: Boolean, fault: Fault): Pair<LanguageOrderTest.Viewing, Player.Listener> {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"${if (picks) "tt9050702" else "tt9050701"}",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        viewing.answer(source(playing))
        idle()
        assertEquals(0L, openedAt)
        PlayerEvents.held = PlayerEvents.Held(8_000)
        PlayerEvents.drawn = 0
        PlayerEvents.at = 4_500
        val film = PlayerEvents.listener
        ready()
        if (fault != Fault.NO_PICTURE) film.onRenderedFirstFrame()
        openedPlayback!!.sounded = true
        // The play sees it move: nothing waits beside it any more.
        PlayerEvents.at = 5_000
        viewing.screen().allViews.filterIsInstance<PlayerView>().single().player!!.playWhenReady = true
        idle(1_000)
        viewing.screen().allViews.filterIsInstance<PlayerView>().single().player!!.playWhenReady = plays
        idle()
        if (picks) viewing.picks("1080p")
        return viewing to film
    }

    /** The other file enters at [place], or where the film was as it was left, and plays or not as the film did. */
    private fun leaves(tv: Boolean, fault: Fault, plays: Boolean = true, place: Long? = null) {
        val entered = listOf(false, true).map { picks ->
            val (viewing, film) = watching(tv, plays, picks, fault)
            viewing.meets(fault, film)
            val said = "$fault, with a pick: $picks"
            assertNotEquals(said, playing.url, viewing.file())
            val left = PlayerEvents.at!!
            assertTrue("$said: $left", left in 5_000L..20_000L)
            forget()
            viewing.answer(source(next))
            idle()
            assertEquals(said, next.url, viewing.file())
            assertEquals(said, plays, openedPlayback!!.playWhenReady)
            val at = openedAt
            screens.close(viewing)
            Triple(said, place ?: left, at)
        }
        assertEquals(entered.map { (said, place) -> said to place }, entered.map { (said, _, at) -> said to at })
    }

    private fun stays(tv: Boolean, fault: Fault) {
        for (picks in listOf(false, true)) {
            val (viewing, film) = watching(tv, plays = false, picks, fault)
            viewing.meets(fault, film)
            assertEquals("$fault, with a pick: $picks", playing.url, viewing.file())
            forget()
            screens.close(viewing)
        }
    }

    @Test fun onThePhoneAFilmThatCrawlsGivesItsPlaceToTheNextFile() = leaves(false, Fault.CRAWLS)
    @Test fun onTheTvAFilmThatCrawlsGivesItsPlaceToTheNextFile() = leaves(true, Fault.CRAWLS)
    @Test fun onThePhoneAFilmWhosePictureIsNoLongerDecodedGivesItsPlaceToTheNextFile() = leaves(false, Fault.NO_DECODER)
    @Test fun onTheTvAFilmWhosePictureIsNoLongerDecodedGivesItsPlaceToTheNextFile() = leaves(true, Fault.NO_DECODER)
    @Test fun onThePhoneThatFilmPausedStaysPausedAtItsPlace() = leaves(false, Fault.NO_DECODER, plays = false)
    @Test fun onTheTvThatFilmPausedStaysPausedAtItsPlace() = leaves(true, Fault.NO_DECODER, plays = false)
    @Test fun onThePhoneAPausedFilmDoesNotCrawl() = stays(false, Fault.CRAWLS)
    @Test fun onTheTvAPausedFilmDoesNotCrawl() = stays(true, Fault.CRAWLS)
    @Test fun onThePhoneAFileThatNeverShowedAPictureIsSeenFromWhereItOpened() = leaves(false, Fault.NO_PICTURE, place = 0)
    @Test fun onTheTvAFileThatNeverShowedAPictureIsSeenFromWhereItOpened() = leaves(true, Fault.NO_PICTURE, place = 0)
    @Test fun onThePhoneASilentFilmGivesItsPlaceToTheNextFile() = leaves(false, Fault.SILENT)
    @Test fun onTheTvASilentFilmGivesItsPlaceToTheNextFile() = leaves(true, Fault.SILENT)
    @Test fun onThePhoneAFilmThatStallsGivesItsPlaceToTheNextFile() = leaves(false, Fault.STALLS)
    @Test fun onTheTvAFilmThatStallsGivesItsPlaceToTheNextFile() = leaves(true, Fault.STALLS)
    @Test fun onThePhoneAFilmThatBreaksGivesItsPlaceToTheNextFile() = leaves(false, Fault.BREAKS)
    @Test fun onTheTvAFilmThatBreaksGivesItsPlaceToTheNextFile() = leaves(true, Fault.BREAKS)
}
