package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.graphics.Rect
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.ui.PlayerView
import java.time.Duration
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

/** The Brazilian rating in the TV's corner as the film starts (#3974). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class], qualifiers = "w960dp-h540dp-land-mdpi")
class AgeRatingCardTest {
    @get:Rule val screens = Screens()
    @After fun letGo() {
        PlayerEvents.held = null
        PlayerEvents.at = null
    }

    private fun later(seconds: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))

    private fun source(n: Int, details: String) = JSONObject().put("url", "https://fixture.test/$n").put("next", n)
        .put("sources", JSONArray("[1,2]")).put("fileId", "$n".repeat(64)).put("audio", JSONArray("[\"en\"]"))
        .put("details", JSONObject(details))

    /** [title]: what the player opens on, a film unless a phone sent it. */
    private fun open(tv: Boolean = true, position: String = "bottom", title: String = """"film":"tt9000104","title":"Fronteira""""): LoadingChoicesTest.Viewing {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(!tv)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LoadingChoicesTest.Viewing::class.java, Intent().putExtra("viewing", """{$title,
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white",
            "subtitlePosition":"$position"}}""")).get()
    }

    /** The film's picture is here, playing, under the controls it starts with. */
    private fun LoadingChoicesTest.Viewing.starts(n: Int = 1, details: String = RATED) {
        answer(source(n, details))
        later(0)
        PlayerEvents.held = PlayerEvents.Held(60_000)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        later(0)
    }

    private val LoadingChoicesTest.Viewing.root get() = findViewById<ViewGroup>(android.R.id.content)
    private val LoadingChoicesTest.Viewing.controls get() = root.allViews.filterIsInstance<PlayerControls>().single()
    private val LoadingChoicesTest.Viewing.player get() = root.allViews.filterIsInstance<PlayerView>().single().player!!
    /** What the corner says, while it is on the screen. */
    private val LoadingChoicesTest.Viewing.rating
        get() = root.allViews.singleOrNull { it.tag == "age-rating" && it.isShown }?.contentDescription?.toString()
    private fun LoadingChoicesTest.Viewing.press(code: Int) {
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) dispatchKeyEvent(KeyEvent(action, code))
        later(0)
    }

    @Test fun theRatingShowsForAFewSecondsOnceTheFirstControlsAreAway() {
        val viewing = open()
        viewing.starts()
        assertTrue(viewing.controls.shown)
        assertNull(viewing.rating)
        later(6)
        assertFalse(viewing.controls.shown)
        assertEquals(SAID, viewing.rating)
        later(6)
        assertNull(viewing.rating)
        later(60)
        assertNull(viewing.rating)
    }

    @Test fun aControlOverTheFilmTakesItAwayAndItDoesNotComeBack() {
        val viewing = open()
        viewing.starts()
        later(6)
        assertEquals(SAID, viewing.rating)
        viewing.press(KeyEvent.KEYCODE_DPAD_UP)
        assertTrue(viewing.controls.shown)
        assertNull(viewing.rating)
        later(6)
        assertFalse(viewing.controls.shown)
        assertNull(viewing.rating)
    }

    @Test fun aPauseDoesNotBringItBack() {
        val viewing = open()
        viewing.starts()
        later(12)
        viewing.press(KeyEvent.KEYCODE_MEDIA_PAUSE)
        viewing.player.pause()
        later(10)
        assertNull(viewing.rating)
        viewing.player.play()
        viewing.controls.hide()
        later(2)
        assertFalse(viewing.controls.shown)
        assertNull(viewing.rating)
    }

    @Test fun anotherSourceDoesNotBringItBack() {
        val viewing = open()
        viewing.starts()
        later(6)
        assertEquals(SAID, viewing.rating)
        val before = viewing.asked.size
        PlayerEvents.listener.onPlayerError(PlaybackException("gone", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED))
        later(1)
        assertNull(viewing.rating)
        assertTrue(viewing.asked.size > before)
        viewing.starts(2)
        assertEquals("https://fixture.test/2", viewing.player.url)
        later(6)
        assertFalse(viewing.controls.shown)
        assertNull(viewing.rating)
    }

    /** Her pick is said over the film for as long as it is looked for (#4669). */
    @Test fun onTheTvItWaitsForWhatIsSaidOfAPickToGo() = waitsForThePick(tv = true)
    @Test fun onThePhoneItWaitsForWhatIsSaidOfAPickToGo() = waitsForThePick(tv = false)

    private fun waitsForThePick(tv: Boolean) {
        val viewing = open(tv)
        val heights = JSONArray(listOf(1080, 480).mapIndexed { i, height ->
            JSONObject().put("next", i + 1).put("fileId", "${i + 1}".repeat(64)).put("resolution", height).put("audio", JSONArray("[\"en\"]"))
        })
        viewing.answer(source(1, RATED).put("sourceDetails", heights))
        later(0)
        PlayerEvents.held = PlayerEvents.Held(60_000)
        PlayerEvents.at = 1_000
        // For so long, a film has to go on and to have its picture: without them it is left for another.
        fun goesOn(seconds: Int) = repeat(seconds) {
            PlayerEvents.at = PlayerEvents.at!! + 1_000
            later(1)
        }
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        PlayerEvents.listener.onRenderedFirstFrame()
        later(0)
        fun tap(what: (Button) -> Boolean) {
            viewing.root.allViews.filterIsInstance<Button>().first { it.isShown && what(it) }.performClick()
            later(0)
        }
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { (it.tag as? String)?.startsWith("quality:") == true && it.text.contains("480p") }
        val notice = viewing.root.allViews.filterIsInstance<PickNotice>().single()
        goesOn(10)
        assertFalse(viewing.controls.shown)
        assertEquals("Mudando para 480p…", notice.text.toString())
        assertNull(viewing.rating)
        viewing.answer(JSONObject().put("error", "no_source"))
        goesOn(1)
        assertEquals("480p não abriu. Continua em 1080p.", notice.text.toString())
        assertNull(viewing.rating)
        goesOn(5)
        assertEquals("", notice.text.toString())
        assertEquals(SAID, viewing.rating)
    }

    @Test fun aRatingFromAbroadOrNoneShowsNothing() {
        for (details in listOf("""{"title":"Fronteira","ageRating":"14","brazilianRating":null}""", """{"title":"Fronteira"}""")) {
            val viewing = open()
            viewing.starts(details = details)
            repeat(12) {
                later(1)
                assertNull(viewing.rating)
            }
            screens.close(viewing)
        }
    }

    /** A title sent to this TV has its own rating (#4916), and never the one of the title before it. */
    @Test fun aTitleSentOverAnotherShowsItsOwnRating() {
        val viewing = open()
        viewing.starts()
        later(12)
        viewing.receive(JSONObject().put("type", "title").put("replace", true).put("film", "tt9000102").put("chooser", "bruno"))
        later(0)
        assertEquals("tt9000102", viewing.asked.last().getString("film"))
        assertTrue(viewing.asked.last().optBoolean("details"))
        viewing.starts(2, """{"title":"Maré Baixa","ageRating":"18","brazilianRating":"18"}""")
        later(6)
        assertEquals("Classificação indicativa: 18 anos", viewing.rating)
        later(6)
        viewing.receive(JSONObject().put("type", "title").put("replace", true).put("film", "tt9000103").put("chooser", "bruno"))
        later(0)
        viewing.starts(3, """{"title":"Cidade de Vidro","ageRating":"10","brazilianRating":null}""")
        repeat(12) {
            later(1)
            assertNull(viewing.rating)
        }
    }

    @Test fun aTitleSentWithNothingPlayingShowsItsRating() {
        val viewing = open(title = """"films":[],"cast":{"type":"title","film":"tt9000104","chooser":"bruno"}""")
        viewing.starts()
        later(6)
        assertEquals(SAID, viewing.rating)
    }

    @Test fun itWaitsForAQuestionToGo() {
        val viewing = open()
        viewing.answer(source(1, RATED).put("audio", JSONArray("[\"pt\"]")))
        later(0)
        PlayerEvents.held = PlayerEvents.Held(60_000)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        later(8)
        fun asked() = viewing.root.allViews.filterIsInstance<Button>().firstOrNull { it.isShown && it.text == "Agora não" }
        assertNotNull(asked())
        assertFalse(viewing.controls.shown)
        assertNull(viewing.rating)
        asked()!!.performClick()
        later(1)
        assertNull(asked())
        assertEquals(SAID, viewing.rating)
    }

    private fun LoadingChoicesTest.Viewing.where() = Rect().also { at ->
        assertTrue(root.allViews.single { it.tag == "age-rating" }.getGlobalVisibleRect(at))
    }
    private fun line(cue: Cue.Builder = Cue.Builder()) =
        openedPlayback!!.cues!!.onCues(CueGroup(listOf(cue.setText("Ágil, a maré").build()), 0))

    @Test fun itStandsAwayFromTheLinesAtTheBottomAndAtTheTop() {
        for ((position, atTop) in listOf("bottom" to true, "higher" to true, "80%" to false, "top" to false)) {
            val viewing = open(position = position)
            viewing.starts()
            line()
            later(6)
            assertEquals(position, SAID, viewing.rating)
            val at = viewing.where()
            assertEquals("$position: $at", atTop, at.bottom < 540 / 4)
            assertEquals("$position: $at", !atTop, at.top > 540 * 3 / 4)
            line()
            assertEquals(position, SAID, viewing.rating)
            screens.close(viewing)
        }
    }

    @Test fun aLineTheFilePutsWhereItIsTakesItsPlace() {
        val viewing = open()
        viewing.starts()
        later(6)
        assertEquals(SAID, viewing.rating)
        line(Cue.Builder().setLine(.05f, Cue.LINE_TYPE_FRACTION).setPosition(.1f))
        assertNull(viewing.rating)
    }

    @Test fun theRemoteNeverLandsOnItAndTheScreenReaderHearsOneThing() {
        val viewing = open()
        viewing.starts()
        later(5)
        val focused = viewing.currentFocus
        later(1)
        val card = viewing.root.allViews.single { it.tag == "age-rating" } as ViewGroup
        assertTrue(card.isShown)
        assertSame(focused, viewing.currentFocus)
        assertFalse(card.hasFocusable())
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, card.accessibilityLiveRegion)
        for (part in card.allViews.filter { it !== card }) assertFalse(part.isImportantForAccessibility)
    }

    @Test fun thePhoneShowsTheSameRatingOnceWithoutTakingTouches() {
        val viewing = open(tv = false)
        viewing.starts()
        assertNull(viewing.rating)
        later(6)
        assertEquals(SAID, viewing.rating)
        val card = viewing.root.allViews.single { it.tag == "age-rating" }
        assertFalse(card.isClickable)
        assertFalse(card.hasFocusable())
        later(6)
        assertNull(viewing.rating)
    }

    private companion object {
        const val RATED = """{"title":"Fronteira","ageRating":"14","brazilianRating":"14"}"""
        const val SAID = "Classificação indicativa: 14 anos"
    }
}
