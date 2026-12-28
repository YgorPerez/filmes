package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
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
import org.robolectric.shadows.ShadowSystemClock

/** A file in her language that the debrid has to download is waited for, and no other language starts by itself (#4669). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class DownloadWaitTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val audio: String = "de", val toFetch: Boolean = false) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }

    private val playing = File(1, 720)
    private val download = File(2, 1080, toFetch = true)
    private val other = File(3, 2160, toFetch = true)
    private val english = File(4, 1080, "en")
    private var files = listOf(playing, download, other, english)

    private fun JSONObject.listing() = put("sources", JSONArray(files.map { it.n })).put("sourceDetails", JSONArray(files.map {
        JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put(it.audio))
            .apply { if (it.toFetch) put("toFetch", true) }
    }))
    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id)
        .put("audio", JSONArray().put(file.audio)).listing()
    /** The debrid downloads [file]: nothing comes before it. */
    private fun preparing(file: File, unsure: Boolean = false, unknown: Boolean = false) = JSONObject().listing()
        .put("advance", JSONObject().put("fileId", file.id).put("next", file.n).put("reason", "preparing").put("remaining", 0)
            .apply { if (unsure) put("unsure", true) }.apply { if (unknown) put("unknown", true) })
    private val lost get() = JSONObject().put("error", "network_timeout")
    private val nothing get() = JSONObject().put("error", "no_source")

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    /** Time goes by, and a film that plays with it. */
    private fun goesBy(ms: Long) = repeat((ms / 1_000).toInt()) {
        if (PlayerEvents.held != null) PlayerEvents.at = PlayerEvents.at!! + 1_000
        idle(1_000)
    }

    @After fun forget() {
        PlayerEvents.at = null
        PlayerEvents.held = null
    }

    private fun open(tv: Boolean = false, film: String = "tt9050701"): LanguageOrderTest.Viewing {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"$film",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
    }
    /** The film is 17 s in, with its picture on the screen. */
    private fun watching(tv: Boolean = false, start: File = playing, plays: Boolean = false,
                         film: String = "tt9050701") = open(tv, film).apply {
        answers(source(start))
        ready()
        PlayerEvents.listener.onRenderedFirstFrame()
        player().seekTo(17_000)
        PlayerEvents.at = 17_000
        if (plays) PlayerEvents.held = PlayerEvents.Held(8_000)
        player().playWhenReady = plays
        idle()
    }

    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun LanguageOrderTest.Viewing.says(text: String) =
        screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.toString() == text }
    private fun LanguageOrderTest.Viewing.button(text: String) =
        screen().allViews.filterIsInstance<Button>().firstOrNull { it.isShown && it.text.toString() == text }
    private fun LanguageOrderTest.Viewing.notice() = screen().allViews.filterIsInstance<PickNotice>().single()
        .takeIf { it.isShown }?.text?.toString().orEmpty()
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.quality(label: String) {
        // The controls went away by themselves, over a paused film too: a touch brings them back.
        screen().allViews.filterIsInstance<PlayerControls>().single().show()
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun LanguageOrderTest.Viewing.answers(what: JSONObject) {
        answer(what)
        idle()
    }
    /** [times] looks that answer [what], and the time until each next one. */
    private fun LanguageOrderTest.Viewing.looks(times: Int, what: () -> JSONObject) = repeat(times) {
        val before = asked.size
        answers(what())
        assertEquals("nothing is asked before the time", before, asked.size)
        goesBy(LOOK_MS)
        assertEquals("the look after $it", before + 1, asked.size)
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun JSONObject.failed() = getJSONArray("failedFiles").let { list -> List(list.length()) { list.getString(it) } }

    @Test fun onThePhoneTheFirstStartWaitsAndPlaysByItself() = starts(false)

    @Test fun onTheTvTheFirstStartWaitsAndPlaysByItself() = starts(true)

    private fun starts(tv: Boolean) {
        val viewing = open(tv)
        viewing.looks(120) { preparing(download) }
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertNotNull(viewing.button("Cancelar"))
        assertTrue(viewing.asked.all { it.getBoolean("waits") && it.getString("requestedAudio") == "de" })
        // Nothing is left out while it is waited for, so nothing takes its turn.
        assertEquals(emptyList<String>(), viewing.asked.flatMap { it.failed() })
        assertEquals(emptyList<JSONObject>(), viewing.beside)
        // Her press covers the one file it led to.
        assertEquals(listOf(true) + List(120) { download.id }, viewing.asked.map { it.opt("pressed") })
        viewing.answers(source(download))
        ready()
        assertEquals(download.url, viewing.player().url)
    }

    @Test fun leavingEndsTheLooks() {
        val viewing = open()
        viewing.answers(preparing(download))
        viewing.button("Cancelar")!!.performClick()
        idle(60_000)
        assertTrue(viewing.isFinishing)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun onThePhoneOnceTheServerCannotTellSheChooses() = chooses(false) { answers(preparing(download, unknown = true)) }

    @Test fun onTheTvOnceTheServerCannotTellSheChooses() = chooses(true) { answers(preparing(download, unknown = true)) }

    @Test fun onceNoLookGetsAnAnswerSheChooses() = chooses(false) {
        looks(LOST_LOOKS - 1) { lost }
        assertFalse(says(UNKNOWN_PREPARATION))
        answers(lost)
    }

    private fun chooses(tv: Boolean, unknown: LanguageOrderTest.Viewing.() -> Unit) {
        val viewing = open(tv)
        viewing.looks(1) { preparing(download) }
        viewing.unknown()
        assertTrue(viewing.says(UNKNOWN_PREPARATION))
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, viewing.screen().allViews.filterIsInstance<TextView>()
            .first { it.isShown && it.text.toString() == UNKNOWN_PREPARATION }.accessibilityLiveRegion)
        val again = viewing.button(PREPARATION_AGAIN)!!
        if (tv) assertTrue(again.hasFocus())
        assertNotNull(viewing.button("Cancelar"))
        val before = viewing.asked.size
        idle(10 * 60_000)
        assertEquals("no look goes on by itself", before, viewing.asked.size)
        // "Tentar novamente" looks again, for the same download.
        again.performClick()
        idle()
        assertEquals(before + 1, viewing.asked.size)
        assertEquals(emptyList<String>(), viewing.asked.last().failed())
        assertEquals(true, viewing.asked.last().get("pressed"))
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        viewing.looks(1) { preparing(download) }
        viewing.answers(preparing(download, unknown = true))
        // "Próxima fonte" may end in another language: she asks for it.
        viewing.button(PREPARATION_NEXT)!!.performClick()
        idle()
        assertEquals(listOf(download.id), viewing.asked.last().failed())
        assertEquals(true, viewing.asked.last().get("pressed"))
        assertNull(viewing.button(PREPARATION_NEXT))
        viewing.answers(source(english))
        ready()
        assertEquals(english.url, viewing.player().url)
    }

    /** Something the player shows keeps the screen on; nothing hidden may say so either. */
    private fun LanguageOrderTest.Viewing.lit(): Boolean {
        val holding = screen().allViews.filter { it.keepScreenOn }.toList()
        assertTrue("$holding", holding.all { it.isShown })
        return holding.isNotEmpty()
    }

    /** The debrid said that it downloads the file, and the screen stays on for it. */
    private fun waits(tv: Boolean) = open(tv).apply {
        assertFalse("a search", lit())
        answers(preparing(download))
        assertTrue(says(preparingNote(WaitsOver.STARTS)))
        assertTrue("confirmed", lit())
    }

    @Test fun onThePhoneTheScreenStaysOnOnlyWhileThePreparationIsConfirmed() = staysOn(false)
    @Test fun onTheTvTheScreenStaysOnOnlyWhileThePreparationIsConfirmed() = staysOn(true)

    private fun staysOn(tv: Boolean) {
        val viewing = waits(tv)
        goesBy(LOOK_MS)
        viewing.looks(12) { preparing(download).also { assertTrue(viewing.lit()) } }
        // The service falls silent for the two minutes that the server lets it.
        repeat(12) {
            viewing.answers(preparing(download, unsure = true))
            assertTrue("silent for ${it * 10} s", viewing.lit())
            goesBy(LOOK_MS)
            assertTrue("and until the next look", viewing.lit())
        }
        viewing.answers(preparing(download, unknown = true))
        assertTrue(viewing.says(UNKNOWN_PREPARATION))
        assertFalse("the recovery choices", viewing.lit())
        viewing.button(PREPARATION_AGAIN)!!.performClick()
        idle()
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertFalse("not confirmed yet", viewing.lit())
        viewing.answers(preparing(download, unsure = true))
        assertFalse("nor by a look that tells nothing", viewing.lit())
        goesBy(LOOK_MS)
        viewing.answers(preparing(download))
        assertTrue("confirmed once more", viewing.lit())
        goesBy(LOOK_MS)
        viewing.answers(preparing(download, unknown = true))
        viewing.button(PREPARATION_NEXT)!!.performClick()
        idle()
        assertFalse("another file is looked for", viewing.lit())
    }

    @Test fun onThePhoneTheScreenStaysOnWithNoAnswerUntilSheIsAsked() = unanswered(false)
    @Test fun onTheTvTheScreenStaysOnWithNoAnswerUntilSheIsAsked() = unanswered(true)

    private fun unanswered(tv: Boolean) {
        val viewing = waits(tv)
        goesBy(LOOK_MS)
        viewing.looks(LOST_LOOKS - 1) { lost.also { assertTrue(viewing.lit()) } }
        assertTrue(viewing.lit())
        viewing.answers(lost)
        assertTrue(viewing.says(UNKNOWN_PREPARATION))
        assertFalse("the recovery choices", viewing.lit())
    }

    @Test fun onThePhoneAWaitThatNoLookConfirmedDoesNotKeepTheScreenOn() = neverConfirmed(false)
    @Test fun onTheTvAWaitThatNoLookConfirmedDoesNotKeepTheScreenOn() = neverConfirmed(true)

    private fun neverConfirmed(tv: Boolean) {
        val viewing = open(tv)
        repeat(12) {
            viewing.answers(preparing(download, unsure = true))
            assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
            assertFalse(viewing.lit())
            goesBy(LOOK_MS)
        }
        viewing.answers(preparing(download, unknown = true))
        assertTrue(viewing.says(UNKNOWN_PREPARATION))
        assertFalse(viewing.lit())
    }

    /** Looks more than a minute apart start the server's two minutes again, and it might never ask her. */
    @Test fun silenceDoesNotKeepTheScreenOnForEver() {
        val viewing = waits(false)
        goesBy(LOOK_MS)
        val waited = SystemClock.elapsedRealtime()
        while (viewing.lit()) {
            assertTrue("held for ${SystemClock.elapsedRealtime() - waited} ms", SystemClock.elapsedRealtime() - waited <= HELD_MS)
            viewing.looks(6) { lost }
            viewing.answers(preparing(download, unsure = true))
            goesBy(LOOK_MS)
        }
        assertFalse(viewing.says(UNKNOWN_PREPARATION))
        assertTrue("the wait goes on", viewing.says(preparingNote(WaitsOver.STARTS)))
        viewing.answers(preparing(download))
        assertTrue("and holds it again once confirmed", viewing.lit())
    }

    @Test fun onThePhoneCancellingTheWaitLetsTheScreenGo() = cancelled(false)
    @Test fun onTheTvCancellingTheWaitLetsTheScreenGo() = cancelled(true)

    private fun cancelled(tv: Boolean) {
        val viewing = waits(tv)
        viewing.button("Cancelar")!!.performClick()
        assertTrue(viewing.isFinishing)
        assertFalse(viewing.lit())
    }

    @Test fun onThePhoneAWaitThatFailsLetsTheScreenGo() = fails(false)
    @Test fun onTheTvAWaitThatFailsLetsTheScreenGo() = fails(true)

    private fun fails(tv: Boolean) {
        val viewing = waits(tv)
        viewing.answers(JSONObject().put("error", "forbidden").put("status", 403))
        assertFalse(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertTrue("the failure is said", viewing.screen().allViews.filterIsInstance<PlayerLoading>().single().failed)
        assertFalse(viewing.lit())
    }

    @Test fun onThePhoneTheFilmThatStartsKeepsTheScreenByThePlayersRule() = begins(false)
    @Test fun onTheTvTheFilmThatStartsKeepsTheScreenByThePlayersRule() = begins(true)

    private fun begins(tv: Boolean) {
        val viewing = waits(tv)
        viewing.answers(source(download))
        assertTrue("on until the film takes over", viewing.lit())
        ready()
        PlayerEvents.listener.onRenderedFirstFrame()
        idle()
        assertEquals(download.url, viewing.player().url)
        // The simulated player tells its view nothing: what is left is what the wait held.
        assertFalse(viewing.lit())
    }

    @Test fun onThePhoneAPausedFilmKeepsTheScreenOnWhileItsNoticeSaysThatAFileIsPrepared() = overAPausedFilm(false)
    @Test fun onTheTvAPausedFilmKeepsTheScreenOnWhileItsNoticeSaysThatAFileIsPrepared() = overAPausedFilm(true)

    private fun overAPausedFilm(tv: Boolean) {
        val viewing = watching(tv)
        assertFalse("a paused film", viewing.lit())
        viewing.quality("1080p")
        assertFalse("a search", viewing.lit())
        viewing.looks(8) { preparing(download) }
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        assertTrue("confirmed", viewing.lit())
        viewing.answers(preparing(download, unsure = true))
        assertTrue("silent, with the notice still there", viewing.lit())
        goesBy(LOOK_MS)
        viewing.answers(lost)
        assertTrue("nobody answered", viewing.lit())
        goesBy(LOOK_MS)
        viewing.answers(preparing(download))
        assertTrue(viewing.lit())
        viewing.quality("720p")
        assertEquals("Continua em 720p.", viewing.notice())
        assertFalse("cancelled", viewing.lit())
    }

    @Test fun onThePhoneAPausedFilmLetsTheScreenGoOnceNobodyCanTell() = pausedEnds(false) {
        answers(preparing(download, unknown = true))
        assertEquals("$UNKNOWN_PREPARATION 1080p não abriu. Continua em 720p.", notice())
    }
    @Test fun onTheTvAPausedFilmLetsTheScreenGoOnceNobodyCanTell() = pausedEnds(true) {
        answers(preparing(download, unknown = true))
        assertEquals("$UNKNOWN_PREPARATION 1080p não abriu. Continua em 720p.", notice())
    }
    @Test fun onThePhoneAPausedFilmKeepsTheScreenOnInSilenceUntilThePickFails() = pausedEnds(false) { minuteOfSilence() }
    @Test fun onTheTvAPausedFilmKeepsTheScreenOnInSilenceUntilThePickFails() = pausedEnds(true) { minuteOfSilence() }

    /** The minute of a pick counts from the first look that tells nothing. */
    private fun LanguageOrderTest.Viewing.minuteOfSilence() {
        repeat(6) {
            answers(if (it % 2 == 0) preparing(download, unsure = true) else lost)
            assertTrue("silent for ${it * 10} s", lit())
            goesBy(LOOK_MS)
        }
        assertEquals("1080p não abriu. Continua em 720p.", notice())
    }

    @Test fun onThePhoneAPausedFilmWhosePickNoLookConfirmedDoesNotKeepTheScreenOn() {
        val viewing = watching()
        viewing.quality("1080p")
        repeat(3) {
            viewing.answers(preparing(download, unsure = true))
            assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
            assertFalse(viewing.lit())
            goesBy(LOOK_MS)
        }
    }

    @Test fun onThePhoneTheSwapIntoAPausedFilmLetsTheScreenGo() = pausedEnds(false) { swaps() }
    @Test fun onTheTvTheSwapIntoAPausedFilmLetsTheScreenGo() = pausedEnds(true) { swaps() }
    @Test fun onThePhoneLeavingAPausedFilmLetsTheScreenGo() = pausedEnds(false) { finish() }
    @Test fun onTheTvLeavingAPausedFilmLetsTheScreenGo() = pausedEnds(true) { finish() }

    private fun LanguageOrderTest.Viewing.swaps() {
        forget()
        answers(source(download))
        ready()
        ready()
        assertEquals("Tocando em 1080p.", notice())
    }

    private fun pausedEnds(tv: Boolean, end: LanguageOrderTest.Viewing.() -> Unit) {
        val viewing = watching(tv)
        viewing.quality("1080p")
        viewing.looks(1) { preparing(download) }
        viewing.answers(preparing(download))
        assertTrue("confirmed", viewing.lit())
        goesBy(LOOK_MS)
        viewing.end()
        assertFalse(viewing.lit())
    }

    @Test fun onThePhoneAQualityIsWaitedForOverTheFilm() = overTheFilm(tv = false, plays = true)
    @Test fun onThePhoneAQualityIsWaitedForOverAPausedFilm() = overTheFilm(tv = false, plays = false)
    @Test fun onTheTvAQualityIsWaitedForOverTheFilm() = overTheFilm(tv = true, plays = true)
    @Test fun onTheTvAQualityIsWaitedForOverAPausedFilm() = overTheFilm(tv = true, plays = false)

    private fun overTheFilm(tv: Boolean, plays: Boolean) {
        val viewing = watching(tv, plays = plays)
        val film = viewing.player()
        viewing.quality("1080p")
        // Far past the minute of a pick.
        viewing.looks(30) { preparing(download) }
        assertEquals(preparingNote(if (plays) WaitsOver.PLAYING else WaitsOver.PAUSED), viewing.notice())
        assertSame(film, viewing.player())
        assertEquals(playing.url, film.url)
        assertEquals(PlayerEvents.at, film.currentPosition)
        assertEquals(plays, film.playWhenReady)
        assertFalse(viewing.asked.any { download.id in it.failed() })
        forget()
        viewing.answers(source(download))
        ready()
        ready()
        assertEquals(download.url, viewing.player().url)
        assertEquals(plays, openedPlayback!!.playWhenReady)
        assertEquals("Tocando em 1080p.", viewing.notice())
    }

    @Test fun looksThatTellNothingCountInTheMinuteOfAPick() {
        val viewing = watching()
        val film = viewing.player()
        viewing.quality("1080p")
        viewing.looks(12) { preparing(download) }
        viewing.looks(5) { preparing(download, unsure = true) }
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        viewing.answers(preparing(download, unsure = true))
        // The five looks before took 50 s of the minute, and the twelve that said that it is downloaded none.
        idle(9_000)
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        idle(1_000)
        assertEquals("1080p não abriu. Continua em 720p.", viewing.notice())
        assertSame(film, viewing.player())
        val asked = viewing.asked.size
        idle(60_000)
        assertEquals(asked, viewing.asked.size)
    }

    /** The device slept past the minute, and a look is read before what was due. */
    @Test fun aPickWhoseMinuteWentByAsleepStillEnds() {
        var ended = 0
        val clock = PickClock(Handler(Looper.getMainLooper()), PICK_LIMIT_MS) { ended++ }
        ShadowSystemClock.advanceBy(Duration.ofHours(3))
        clock.hold()
        clock.go()
        idle()
        assertEquals(1, ended)
        clock.hold()
        clock.go()
        idle(PICK_LIMIT_MS)
        assertEquals("once", 1, ended)
    }

    @Test fun whenNobodyCanTellThePickEndsAndTheFilmStays() {
        val viewing = watching()
        val film = viewing.player()
        viewing.quality("1080p")
        viewing.answers(preparing(download, unknown = true))
        assertEquals("$UNKNOWN_PREPARATION 1080p não abriu. Continua em 720p.", viewing.notice())
        val asked = viewing.asked.size
        idle(60_000)
        assertEquals(asked, viewing.asked.size)
        assertSame(film, viewing.player())
        // She may ask for it again.
        viewing.quality("1080p")
        assertEquals(asked + 1, viewing.asked.size)
        assertFalse(download.id in viewing.asked.last().failed())
    }

    @Test fun aTapOnWhatPlaysCancelsTheWait() {
        val viewing = watching()
        viewing.quality("1080p")
        viewing.looks(2) { preparing(download) }
        viewing.answers(preparing(download))
        val asked = viewing.asked.size
        viewing.quality("720p")
        assertEquals("Continua em 720p.", viewing.notice())
        idle(60_000)
        assertEquals(asked, viewing.asked.count { !it.optBoolean("list") })
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun afterAFileOfHersBreaksNoDownloadIsPreparedBesideAnother() {
        val viewing = watching()
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
        assertEquals(emptyList<JSONObject>(), viewing.beside)
        val asked = viewing.asked.last()
        assertEquals("de", asked.getString("requestedAudio"))
        assertEquals(listOf(playing.id), asked.failed())
        // The play goes on to it by itself: she did not press for it.
        assertFalse(asked.has("pressed"))
        viewing.looks(6) { preparing(download) }
        assertEquals(listOf(playing.id), viewing.asked.last().failed())
        assertFalse(viewing.asked.last().has("pressed"))
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
    }

    @Test fun nothingIsDownloadedThatWouldNotTakeThePlaceOfTheFilm() {
        val film = File(5, 1080)
        val lower = File(6, 480, toFetch = true)
        files = listOf(film, lower, File(7, 720))
        val viewing = watching(start = film)
        viewing.quality("720p")
        assertEquals(listOf(lower.id), viewing.asked.last().failed())
        viewing.answers(nothing)
        assertEquals("720p não abriu. Continua em 1080p.", viewing.notice())
    }

    /** An earlier play read the tracks of [file], with none in her language (#4865). */
    private fun knownToLack(file: File) =
        FinderStore(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }.setAside.add(file.id, listOf("de"))

    @Test fun onThePhoneAFileKnownToLackHerLanguageIsNotWaitedFor() = lacks(false)
    @Test fun onTheTvAFileKnownToLackHerLanguageIsNotWaitedFor() = lacks(true)

    private fun lacks(tv: Boolean) {
        knownToLack(download)
        // A title of its own: nobody knows its files yet.
        val viewing = open(tv, film = if (tv) "tt9050702" else "tt9050703")
        viewing.answers(preparing(download))
        assertEquals("the next is asked for at once", listOf(emptyList(), listOf(download.id)), viewing.asked.map { it.failed() })
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        viewing.looks(6) { preparing(other) }
        assertTrue(viewing.says(preparingNote(WaitsOver.STARTS)))
        assertEquals("one that is waited for is not left for last", listOf(download.id), viewing.asked.last().failed())
        viewing.answers(source(other))
        ready()
        assertEquals(other.url, viewing.player().url)
    }

    @Test fun aQualityShePicksWaitsForThatFileToo() {
        knownToLack(download)
        // A title of its own: nobody knows its files yet, and the first request leaves none out.
        val viewing = watching(film = "tt9050704")
        viewing.quality("1080p")
        viewing.looks(3) { preparing(download) }
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        // Of the pick, only the download that comes after the film.
        assertEquals(listOf(emptyList<String>()) + List(4) { listOf(other.id) }, viewing.asked.map { it.failed() })
    }

    /** A shortcut of the TV, on its row over the film (#3954). */
    private fun LanguageOrderTest.Viewing.preset(name: String): Button {
        screen().allViews.filterIsInstance<PlayerControls>().single().show()
        val button = screen().allViews.filterIsInstance<Button>().single { it.isShown && it.contentDescription?.toString() == name }
        assertTrue(button.requestFocus())
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) button.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        idle()
        return button
    }

    @Test fun aVoiceOfTheShortcutsIsWaitedForAndIsTheOnlyOneFromThen() {
        val viewing = watching(tv = true, start = english, film = "tt9050705")
        val shortcut = viewing.preset("Alemão")
        assertTrue("the focus stays on it", shortcut.isFocused)
        viewing.looks(12) { preparing(download) }
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        assertEquals(english.url, viewing.player().url)
        viewing.answers(source(download))
        ready()
        ready()
        assertEquals(download.url, viewing.player().url)
        // As one picked in Voz: no quality brings another language.
        val before = viewing.asked.size
        viewing.quality("720p")
        while (viewing.notice() == "Mudando para 720p…" && viewing.asked.size < before + 9) viewing.answers(nothing)
        assertEquals("720p não abriu. Continua em 1080p.", viewing.notice())
        assertEquals(setOf("de"), viewing.asked.drop(before).map { it.optString("requestedAudio") }.toSet())
    }

    @Test fun overAFilmThatPlaysTheShortcutOfItsVoiceEndsTheWaitAndBackDoesNot() {
        val viewing = watching(tv = true, start = english, plays = true, film = "tt9050706")
        viewing.preset("Alemão")
        viewing.looks(2) { preparing(download) }
        viewing.answers(preparing(download))
        val controls = viewing.back()
        assertFalse(controls.shown)
        assertFalse(viewing.isFinishing)
        assertEquals(preparingNote(WaitsOver.PLAYING), viewing.notice())
        assertTrue(viewing.preset("Inglês").isFocused)
        assertEquals("Continua em inglês.", viewing.notice())
        val asked = viewing.asked.size
        idle(60_000)
        assertEquals(asked, viewing.asked.count { !it.optBoolean("list") })
        assertEquals(english.url, viewing.player().url)
    }

    /** Back takes the controls away, and then leaves the player: the wait ends with it. */
    @Test fun aSecondBackOverAFilmThatPlaysLeavesThePlayerAndEndsTheWait() {
        val viewing = watching(tv = true, start = english, plays = true, film = "tt9050708")
        viewing.preset("Alemão")
        viewing.looks(2) { preparing(download) }
        viewing.answers(preparing(download))
        assertFalse(viewing.back().shown)
        assertFalse(viewing.isFinishing)
        val asked = viewing.asked.size
        viewing.back(shows = false)
        assertTrue(viewing.isFinishing)
        screens.close(viewing)
        idle(60_000)
        assertEquals(asked, viewing.asked.size)
    }

    /** The same with the film paused, whose controls Back does not take away: it leaves the player, and the wait ends. */
    @Test fun backOverAPausedFilmLeavesThePlayerAndEndsTheWait() {
        val viewing = watching(tv = true, start = english, film = "tt9050707")
        viewing.preset("Alemão")
        viewing.looks(2) { preparing(download) }
        viewing.answers(preparing(download))
        assertEquals(preparingNote(WaitsOver.PAUSED), viewing.notice())
        val asked = viewing.asked.size
        viewing.back()
        assertTrue(viewing.isFinishing)
        screens.close(viewing)
        idle(60_000)
        assertEquals(asked, viewing.asked.size)
    }

    /** Back, with the controls up or, unless it [shows] them, as they are. */
    private fun LanguageOrderTest.Viewing.back(shows: Boolean = true): PlayerControls {
        val controls = screen().allViews.filterIsInstance<PlayerControls>().single()
        if (shows) controls.show()
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_BACK))
        idle()
        return controls
    }
}
