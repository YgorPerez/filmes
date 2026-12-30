package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.Button
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import java.time.Duration
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config

/** A TV's player whose source the test answers. Nothing leaves the test. */
class ArrowsViewing : ViewingActivity() {
    override val requests by lazy { offline(store) }
    override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
        FoundSubtitles(emptyList())
    override val torrentWorker = java.util.concurrent.Executor { it.run() }
    override val store by lazy { FinderStore(this) { LoadingChoicesTest.Viewing.key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
    override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
    private lateinit var answer: (JSONObject?) -> Unit
    override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) { answer = done }

    private val screen get() = findViewById<ViewGroup>(android.R.id.content)
    val media get() = screen.allViews.filterIsInstance<PlayerView>().single().player!!
    val lines get() = screen.allViews.filterIsInstance<PlayerView>().single().subtitleView!!
    val bar get() = screen.allViews.filterIsInstance<SeekBar>().first()
    fun button(label: String) = screen.allViews.filterIsInstance<Button>().single { it.contentDescription == label }
    fun texts() = screen.allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()

    /** The title, a minute long, ready and paused at [at], with the controls away. */
    fun playFrom(at: Long, more: String = "{}") {
        answer(JSONObject(more).put("url", "https://fixture.test/1").put("next", 1).put("fileId", "1".repeat(64)))
        media.settle()
        media.seekTo(at)
        media.settle()
        // The bar follows the title, and the controls fade.
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(6))
        assertFalse(bar.isShown)
    }
}

/** An episode opens on a TV. */
internal fun Screens.arrowsTv(): ActivityController<ArrowsViewing> {
    androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
    shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
    return open(ArrowsViewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena",
        "household":"home","attendees":["bruno"],
        "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
        "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR","autoplay":true,
        "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}"""))
}

/** The arrows of the TV's remote over a title whose controls are away (#3554). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class], qualifiers = "w960dp-h540dp-land-mdpi")
class ViewingArrowsTest {
    @get:Rule val screens = Screens()

    private fun later(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun ArrowsViewing.key(code: Int) {
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) window.decorView.dispatchKeyEvent(KeyEvent(action, code))
        later(0)
    }
    private fun ArrowsViewing.left() = key(KeyEvent.KEYCODE_DPAD_LEFT)
    private fun ArrowsViewing.right() = key(KeyEvent.KEYCODE_DPAD_RIGHT)
    private fun ArrowsViewing.ok() = key(KeyEvent.KEYCODE_DPAD_CENTER)

    @Test fun theFirstPressMovesAndTheNextOnesGoOnFromTheBar() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        viewing.right()
        assertTrue(viewing.bar.isFocused)
        assertTrue(viewing.texts().containsAll(listOf("0:30", "−0:30")))
        assertEquals(20_000L, viewing.media.currentPosition)
        viewing.right()
        viewing.left()
        viewing.left()
        viewing.left()
        assertTrue("0:10" in viewing.texts())
        later(1_000)
        assertEquals(10_000L, viewing.media.currentPosition)
    }

    @Test fun theSubtitleIsAwayWhileTheFrameAndItsTimeShow() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        assertTrue(viewing.lines.isShown)
        viewing.right()
        assertFalse(viewing.lines.isShown)
        later(1_000)
        viewing.right()
        later(1_000)
        assertFalse(viewing.lines.isShown)
        later(300)
        assertTrue(viewing.lines.isShown)
    }

    @Test fun okPlaysWhereSheIsGoingAndDownReachesTheButtons() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        viewing.right()
        viewing.ok()
        assertTrue(viewing.media.playWhenReady)
        assertTrue("${viewing.media.currentPosition}", viewing.media.currentPosition >= 30_000)
        viewing.ok()
        assertFalse(viewing.media.playWhenReady)
        assertSame(viewing.button("Reproduzir").parent, viewing.bar.focusSearch(android.view.View.FOCUS_DOWN).parent)
    }

    @Test fun okUpAndDownBringTheControlsUpOnPlay() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        for (code in listOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
            viewing.key(code)
            assertTrue("$code", viewing.button("Reproduzir").isFocused)
            assertFalse(viewing.media.playWhenReady)
            later(6_000)
            assertFalse(viewing.bar.isShown)
        }
        assertEquals(20_000L, viewing.media.currentPosition)
    }

    /** The clock of the controls runs every 500 ms: what a press changes does not wait for it (#5053). */
    @Test fun aSkipMovesTheBarInThePress() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        viewing.ok()
        viewing.button("Avançar 10 segundos").performClick()
        assertEquals(30_000, viewing.bar.progress)
        assertTrue("0:30" in viewing.texts())
        viewing.button("Voltar 10 segundos").performClick()
        viewing.button("Voltar 10 segundos").performClick()
        assertEquals(10_000, viewing.bar.progress)
    }

    @Test fun playAndPauseChangeTheirIconInThePress() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        viewing.ok()
        viewing.button("Reproduzir").performClick()
        viewing.button("Pausar").performClick()
        assertTrue(viewing.button("Reproduzir").isShown)
    }

    @Test fun onAButtonAndInAPanelTheArrowsOnlyMoveTheFocus() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000)
        viewing.ok()
        viewing.right()
        viewing.button("Opções").performClick()
        later(0)
        viewing.right()
        viewing.left()
        later(2_000)
        assertEquals(20_000L, viewing.media.currentPosition)
        assertFalse(viewing.bar.isFocused)
    }

    @Test fun whileTheTitleOpensTheArrowsMoveNothing() {
        val viewing = screens.arrowsTv().get()
        viewing.right()
        assertFalse(viewing.bar.isShown)
        viewing.playFrom(20_000)
        assertEquals(20_000L, viewing.media.currentPosition)
    }

    @Test fun withPularAberturaOnScreenTheArrowsMoveAndOkTakesIt() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(15_000, """{"markers":{"intro":{"start":0,"end":40}}}""")
        assertTrue("Pular abertura" in viewing.texts())
        viewing.right()
        viewing.ok()
        assertEquals(40_000L, viewing.media.currentPosition)
        assertFalse(viewing.media.playWhenReady)
        later(1_000)
        // Past the intro, OK is play's again, even before the title went there.
        viewing.left()
        later(1_000)
        assertTrue("Pular abertura" in viewing.texts())
        viewing.right()
        viewing.ok()
        assertTrue(viewing.media.playWhenReady)
    }

    @Test fun anotherLanguageOnOfferKeepsTheArrows() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000, """{"audio":["pt"]}""")
        assertTrue(viewing.texts().toString(), "Tentar em inglês" in viewing.texts())
        viewing.right()
        assertTrue(viewing.button("Reproduzir").isFocused)
        later(1_000)
        assertEquals(20_000L, viewing.media.currentPosition)
    }

    /** Paused silence never drains: without it the title is over. */
    private fun ArrowsViewing.end() {
        (media as androidx.media3.exoplayer.ExoPlayer).removeMediaItem(0)
        media.settle()
        assertEquals(Player.STATE_ENDED, media.playbackState)
    }

    private val next = """"nextEpisode":{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}"""

    @Test fun atTheEndTheNextEpisodeIsOfferedAndDoesNotStartByItself() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(55_000, "{$next}")
        viewing.right()
        later(1_000)
        // Media3 stops within the last millisecond.
        assertTrue("${viewing.media.currentPosition}", viewing.media.currentPosition >= 59_990)
        viewing.end()
        val opened = viewing.media
        later(15_000)
        assertSame(opened, viewing.media)
        assertTrue("Próximo episódio · T2E2" in viewing.texts())
        // The offer keeps the arrows.
        val at = viewing.media.currentPosition
        viewing.left()
        later(1_000)
        assertEquals(at, viewing.media.currentPosition)
    }

    @Test fun afterTheOfferOverAMissingEpisodeIsDismissedTheArrowsMoveAgain() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000, """{"nextEpisode":{"episode":"tt9050715","number":3,"season":2,"title":"Outono","code":"T2E3",
            "missing":{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}}}""")
        viewing.button("Próximo episódio").performClick()
        later(0)
        assertTrue(viewing.texts().toString(), viewing.texts().any { it.startsWith("T2E2 indisponível") })
        viewing.right()
        assertFalse(viewing.bar.isShown)
        viewing.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>()
            .single { it.isShown && it.text.toString() == "Cancelar" }.performClick()
        later(6_000)
        assertFalse(viewing.bar.isShown)
        viewing.right()
        later(1_000)
        assertEquals(30_000L, viewing.media.currentPosition)
    }

    @Test fun anEpisodeThatEndsByItselfStillCountsDown() {
        val viewing = screens.arrowsTv().get()
        viewing.playFrom(20_000, "{$next}")
        viewing.right()
        later(1_000)
        viewing.end()
        assertTrue(viewing.texts().toString(), viewing.texts().any { it.startsWith("Próximo episódio em") })
    }
}
