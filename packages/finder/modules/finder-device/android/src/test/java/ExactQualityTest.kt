package cloud.temestudo.finder

import android.app.Application
import android.app.AlertDialog
import org.robolectric.shadows.ShadowAlertDialog
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/** The quality she picks in the player plays, is kept for the title, and goes down only once all of it failed (#3653). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class ExactQualityTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val audio: String? = "de", val unplayable: Boolean = false, val assumed: Boolean = false,
                       /** Its second voice. */ val also: String? = null) {
        val voices get() = listOfNotNull(audio, also)
        /** Nothing says its voice. */
        val silent get() = audio == null || assumed
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
        fun detail() = JSONObject().put("next", n).put("fileId", id).put("resolution", height)
            .put("audio", JSONArray(voices)).apply {
                if (unplayable) put("unplayable", true)
                if (assumed) put("assumedAudio", true)
            }
    }

    private val files = listOf(File(1, 1080), File(2, 1080), File(3, 1080, "en"), File(4, 720), File(5, 720))
    private fun source(file: File, listed: List<File> = files): JSONObject = JSONObject().put("url", file.url).put("next", file.n)
        .put("fileId", file.id).put("audio", JSONArray(file.voices)).put("sources", JSONArray(listed.map { it.n }))
        .put("sourceDetails", JSONArray(listed.map { it.detail() })).put("remaining", remains)

    private var title = "tt9050701"
    private fun open(tv: Boolean = false, episode: Int = 0, cap: Int = 2160, only: Boolean = false,
                     hers: List<String> = listOf("de"), more: String = "", asks: String = "de",
                     of: Class<out LanguageOrderTest.Viewing> = LanguageOrderTest.Viewing::class.java): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode == 0) "" else
            ""","episode":{"episode":"tt905071$episode","season":2,"number":$episode,"title":"Parte $episode","code":"T2E$episode"}"""
        return screens.open(of, Intent().putExtra("viewing", """{"film":"$title","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"$asks","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "audioLanguages":${JSONArray(hers)},"onlyAudioLanguages":$only,"maxResolution":$cap,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}$item$more}""")).get()
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.button() =
        screen().allViews.filterIsInstance<Button>().single { it.contentDescription?.startsWith("Qualidade: ") == true }
    private fun LanguageOrderTest.Viewing.pick(label: String) {
        button().performClick()
        idle()
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    /** [file] is the resolver's answer, and shows its picture. */
    private fun LanguageOrderTest.Viewing.plays(file: File, listed: List<File> = files, next: Int = 0) {
        answer(source(file, listed).apply {
            if (next != 0) put("nextEpisode", JSONObject("""{"episode":"tt905071$next","season":2,"number":$next,"title":"Parte $next","code":"T2E$next"}"""))
        })
        idle()
        ready()
        // Got ready beside the film in play, it takes its place and then shows its own picture.
        ready()
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun fails() {
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
    }
    private fun reply(viewing: LanguageOrderTest.Viewing, file: File) {
        viewing.answer(source(file))
        idle()
    }
    private fun notice() = ShadowToast.getTextOfLatestToast()
    /** What is said of her pick, over the film. */
    private fun LanguageOrderTest.Viewing.told() = screen().allViews.filterIsInstance<PickNotice>().single().text.toString()

    @Test fun thePhonePlaysWhatShePickedFromTheSamePoint() = samePoint(false)

    @Test fun theTvPlaysWhatShePickedFromTheSamePoint() = samePoint(true)

    private fun samePoint(tv: Boolean) {
        val viewing = open(tv)
        viewing.plays(files[3])
        assertEquals("Qualidade: 720p", viewing.button().contentDescription)
        viewing.player().seekTo(17_000)
        viewing.pick("1080p")
        val asked = viewing.asked.last()
        assertEquals(1080, asked.getInt("exactQuality"))
        assertEquals(2160, asked.getInt("maxResolution"))
        assertTrue(asked.getBoolean("anyAudio"))
        assertEquals("de", asked.getString("audio"))
        // Limited to her language, the 1080p in another one would come after the 720p in hers.
        assertFalse(asked.has("requestedAudio"))
        viewing.plays(files[0])
        assertEquals(files[0].url, viewing.player().url)
        assertEquals(17_000L, viewing.player().currentPosition)
        assertEquals("Qualidade: 1080p", viewing.button().contentDescription)
    }

    @Test fun onlyCopiesAtTheChosenHeightMayRecover() {
        val viewing = open()
        viewing.pick("1080p")
        viewing.plays(files[0])
        fails()
        assertEquals(1080, viewing.asked.last().getInt("exactQuality"))
        assertEquals("""["${files[0].id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.plays(files[1])
        ShadowToast.reset()
        fails()
        assertTrue(viewing.named.none { it == files[3].id || it == files[4].id })
        assertEquals(1080, kept)
    }

    @Test fun aHigherQualityNeverOpensOverTheFilmWhenBothCopiesOfThePickedOneFail() {
        for (height in listOf(480, 1080)) {
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
            val listed = listOf(File(1, height), File(2, 720), File(3, 720), File(4, 1080))
            val viewing = open()
            viewing.plays(listed[0], listed)
            val film = viewing.player()
            viewing.pick("720p")
            for (next in listed.subList(1, 3)) {
                viewing.answer(source(next, listed))
                idle()
                fails()
            }
            val asked = viewing.asked.last()
            assertEquals(720, asked.getInt("exactQuality"))
            assertTrue(asked.getBoolean("anyAudio"))
            assertFalse(asked.has("manual"))
            assertEquals("""["${listed[1].id}","${listed[2].id}"]""", asked.getJSONArray("failedFiles").toString())
            // All that the server has left.
            viewing.answer(source(listed[3], listed))
            idle()
            assertSame(film, viewing.player())
            assertEquals(listed[0].url, viewing.player().url)
            assertEquals("720p não abriu. Continua em ${height}p.", viewing.told())
            assertEquals("Qualidade: ${height}p", viewing.button().contentDescription)
            screens.close(viewing)
        }
    }

    private val kept get() = KeptQualities(RuntimeEnvironment.getApplication()).of("home", "bruno", "tt9050701")

    @Test fun onThePhoneAStaleHeightCannotStartTheTitle() = goesUp(false)

    @Test fun onTheTvAStaleHeightCannotStartTheTitle() = goesUp(true)

    private fun goesUp(tv: Boolean) {
        val listed = listOf(File(1, 720), File(2, 720), File(3, 1080))
        val viewing = open(tv)
        viewing.pick("720p")
        assertEquals(720, viewing.asked.last().getInt("exactQuality"))
        assertTrue(viewing.asked.last().getBoolean("anyAudio"))
        viewing.answer(source(listed[2], listed))
        idle()
        assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
        assertEquals(720, kept)
    }

    /** She picked 720p as the title opened, and its one copy broke: what gets ready in its place, of [listed]. */
    private fun afterItBreaks(listed: List<File>, cap: Int = 2160, only: Boolean = false): LanguageOrderTest.Viewing {
        val viewing = open(cap = cap, only = only)
        viewing.pick("720p")
        viewing.plays(listed[0], listed)
        ShadowToast.reset()
        fails()
        return viewing
    }
    private val LanguageOrderTest.Viewing.named get() = (asked + beside.map { it.first }).mapNotNull { it.optString("expectedFile").ifEmpty { null } }

    @Test fun aPickThatBreaksNeverOpensLowerCopies() {
        val listed = listOf(File(1, 720), File(2, 1080), File(3, 480), File(4, 480), File(5, 1080))
        val viewing = afterItBreaks(listed)
        assertTrue(viewing.named.isEmpty())
        assertEquals(720, kept)
    }

    /** Two copies of each, which get ready together: whose turn it is after the picked one broke. */
    private fun turnOf(vararg left: Pair<Int, String>, cap: Int = 2160, only: Boolean = false): List<Pair<Int, String?>> {
        val listed = listOf(File(1, 720)) + left.flatMap { listOf(it, it) }.mapIndexed { at, (height, audio) -> File(at + 2, height, audio) }
        val viewing = afterItBreaks(listed, cap, only)
        return viewing.named.map { id -> listed.single { it.id == id } }.map { it.height to it.audio }
    }

    @Test fun recoveryRespectsBothHeightAndLanguageLimits() {
        val choices = arrayOf(2160 to "de", 1080 to "de", 720 to "de", 480 to "de", 720 to "en")
        assertEquals(List(2) { 720 to "de" }, turnOf(*choices))
        assertTrue(turnOf(1080 to "de", 720 to "en", only = true).isEmpty())
        assertTrue(turnOf(480 to "de", 2160 to "de", cap = 1080).isEmpty())
    }

    private fun LanguageOrderTest.Viewing.pickVoice(name: String) {
        tap { it.contentDescription == "Voz" }
        tap { it is Button && it.text.lines().first().removePrefix("✓  ") == name }
    }

    @Test fun onThePhoneTheVoiceShePickedIsTheOnlyOneInAQuality() = onlyHerVoice(false)

    @Test fun onTheTvTheVoiceShePickedIsTheOnlyOneInAQuality() = onlyHerVoice(true)

    private fun onlyHerVoice(tv: Boolean) = listOf(false, true).forEach { only ->
        val listed = listOf(File(1, 720, "fr"), File(2, 720), File(3, 480, "fr"), File(4, 480, "fr"), File(5, 1080, "fr"), File(6, 1080, "fr"))
        val viewing = open(tv, only = only, hers = listOf("de", "fr"))
        // A preferred file may already be available on the second play.
        val before = viewing.asked.map { it.optString("audio") to it.has("exactQuality") }
        assertEquals("only=$only: before she picks", listOf("de" to only), before)
        viewing.pickVoice("Francês")
        viewing.pick("720p")
        val asked = viewing.asked.last()
        assertEquals("fr", asked.getString("requestedAudio"))
        assertEquals(720, asked.getInt("exactQuality"))
        assertFalse(asked.has("acceptedAudio"))
        viewing.plays(listed[0], listed)
        val requests = viewing.asked.size
        fails()
        // The German one is never asked for, by the app or by the server's own step.
        assertEquals("only=$only", emptyList<String>(), viewing.beside.map { it.first.getString("expectedFile") })
        assertEquals("only=$only", emptyList<String>(), viewing.asked.map { it.optString("expectedFile") }.filter { it.isNotEmpty() })
        if (viewing.asked.size > requests) {
            viewing.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        assertTrue("only=$only: ${viewing.asked.size} requests after $requests", viewing.asked.size <= requests + 1)
        // Every request after she picked the voice, whatever it asks for.
        assertEquals("only=$only", emptyList<String>(), viewing.asked.drop(before.size).filter { it.optString("requestedAudio") != "fr" }.map { it.toString() })
        // The title would start the other case in the voice she picked in this one (#6156).
        viewing.store.forgetLastFile("bruno", title)
        screens.close(viewing)
    }

    @Test fun withNothingLeftInHerVoiceTheFilmStaysAndItIsSaid() {
        val viewing = open()
        val listed = listOf(File(1, 1080, "fr"), File(2, 720, "fr"), File(3, 720))
        viewing.pickVoice("Francês")
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        assertEquals("fr", viewing.asked.last().getString("requestedAudio"))
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        assertEquals(listed[0].url, viewing.player().url)
        assertEquals("720p não abriu. Continua em 1080p.", viewing.told())
    }

    @Test fun onThePhoneAMarkedRowIsForThatPlaybackAlone() = marksOnePlayback(false)

    @Test fun onTheTvAMarkedRowIsForThatPlaybackAlone() = marksOnePlayback(true)

    /** "Usar inglês só nessa reprodução e manter a preferência por alemão" (#4669). */
    private fun marksOnePlayback(tv: Boolean) {
        val listed = listOf(File(1, 1080), File(2, 720, "en"), File(3, 480, "en"), File(4, 480, "en"), File(5, 480))
        for (voice in listOf(false, true)) {
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
            val viewing = open(tv, only = true)
            if (voice) viewing.pickVoice("Alemão")
            viewing.plays(listed[0], listed)
            viewing.button().performClick()
            idle()
            viewing.tap { it is Button && it.text.lines().first() == "720p" && it.text.contains("só em inglês") }
            val asked = viewing.asked.last()
            assertEquals("en", asked.getString("audio"))
            assertEquals("""["en","de"]""", asked.getJSONArray("acceptedAudio").toString())
            assertFalse(asked.has("requestedAudio"))
            viewing.plays(listed[1], listed)
            assertEquals(listed[1].url, viewing.player().url)
            fails()
            assertTrue(viewing.beside.isEmpty())
            assertEquals(720, kept)
            screens.close(viewing)
            // The same title again, and the episodes.
            for (episode in 0..2) {
                val next = open(tv, episode, only = true)
                val again = next.asked.single()
                assertEquals("de", again.getString("audio"))
                assertEquals("""["de"]""", again.getJSONArray("acceptedAudio").toString())
                assertFalse(again.has("marksAudio"))
                assertFalse(again.has("pickedFile"))
                screens.close(next)
            }
        }
    }

    /** What does not play here is spent (#4772). */
    @Test fun aBrokenPickDoesNotRaceUnplayableOrHigherCopies() {
        val listed = listOf(File(1, 720), File(2, 720, unplayable = true), File(3, 480, unplayable = true), File(4, 1080), File(5, 1080))
        val viewing = afterItBreaks(listed)
        assertTrue(viewing.named.isEmpty())
        assertEquals(720, kept)
    }

    @Test fun consentAtStartupKeepsTheOriginalVoice() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val viewing = open()
        // Not even the nearest height has a file: only then is she asked (#5985).
        repeat(2) {
            assertNull(ShadowAlertDialog.getLatestAlertDialog())
            viewing.answer(JSONObject().put("error", "no_source").put("originalAudio", JSONArray().put("ja")))
            idle()
        }
        ShadowAlertDialog.getLatestAlertDialog().getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        idle()
        val automatic = viewing.asked.last()
        assertFalse(automatic.has("exactQuality"))
        assertEquals("ja", automatic.optString("requestedAudio"))
        viewing.plays(File(1, 1080, "ja"))
        assertEquals(files.first().url, viewing.player().url)
    }

    /** #5985: a film goes to the nearest height by itself, says it once and keeps what she picked. */
    @Test fun aFilmWithoutTheRememberedQualityPlaysTheNearest() = listOf(false, true).forEach { tv ->
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        ShadowToast.reset()
        val viewing = open(tv)
        val asked = viewing.asked.last()
        assertEquals(1080, asked.getInt("exactQuality"))
        assertFalse(asked.has("resolution"))
        assertFalse(asked.getBoolean("pickedQuality"))
        viewing.plays(files[3], listOf(files[3], files[4]))
        assertEquals(files[3].url, viewing.player().url)
        assertEquals("Sem fonte em 1080p aqui. Tocando em 720p.", notice())
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        assertEquals(1080, kept)
        screens.close(viewing)
    }

    @Test fun aRememberedFilmQualityFallsBackByTheSameLanguageRule() {
        val dub = File(1, 720, "en")
        val german = File(2, 720)
        val original = File(3, 720, "ja")
        for ((files, asks, plays) in listOf(
            Triple(listOf(german, original), "de", german),
            Triple(listOf(dub, original), "de", original),
            Triple(listOf(dub, original), "original", original),
            Triple(listOf(dub), "original", null),
        )) {
            val (shown, viewing) = fallsBack(files, "ja", asks, episode = 0)
            assertEquals("$asks ${files.size}", plays?.url, shown)
            screens.close(viewing)
        }
    }

    /** The title's own language. */
    private var original = "ja"
    private fun JSONObject.known() = put("originalAudio", JSONArray().put(original))
    /** What the resolver says of [file] when it does not open: [reason]. */
    private fun passes(file: File, reason: String, left: Int, listed: List<File>) = JSONObject().known()
        .put("sources", JSONArray(listed.map { it.n })).put("sourceDetails", JSONArray(listed.map { it.detail() }))
        .put("advance", JSONObject().put("fileId", file.id).put("next", file.n).put("reason", reason).put("remaining", left))

    /** The debrid would download it before it is refused: once the list says what it speaks, it is left out. */
    @Test fun aListedDubThatWouldBeRefusedIsNeitherAskedForNorWaitedFor() {
        val original = File(1, 1080, "ja")
        val dub = File(2, 720, "en")
        for (episode in listOf(0, 2)) {
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
            ShadowAlertDialog.reset()
            val viewing = open(episode = episode, asks = "original", hers = listOf("original"))
            viewing.answer(passes(original, "no_source", 1, listOf(original, dub)))
            idle()
            assertEquals("$episode", listOf(original.id, dub.id), viewing.asked.last().getJSONArray("failedFiles").strings().sorted())
            screens.close(viewing)
            // Alone in the first answer.
            val only = open(episode = episode, asks = "original", hers = listOf("original"))
            only.answer(passes(dub, "preparing", 0, listOf(dub)))
            idle()
            assertTrue("$episode", ShadowAlertDialog.getLatestAlertDialog().isShowing)
            screens.close(only)
        }
    }

    class WithoutEngine : LanguageOrderTest.Viewing() {
        override val torrentEngine: TorrentEngine? = null
    }

    /** The server lists the files beside its step only for an app that checks them: the engine has no part in it (#6023). */
    @Test fun withoutTheEngineAListedDubThatWouldBeRefusedIsNotWaitedForEither() {
        val dub = File(2, 720, "en")
        for (episode in listOf(0, 2)) {
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
            ShadowAlertDialog.reset()
            val viewing = open(episode = episode, asks = "original", hers = listOf("original"), of = WithoutEngine::class.java)
            val asked = viewing.asked.single()
            assertFalse("$episode", asked.has("torrents") || asked.has("deliveryPath"))
            viewing.answer(passes(dub, "preparing", 0, listOf(dub)).apply {
                if (!asked.optBoolean("check")) for (name in listOf("sources", "sourceDetails")) remove(name)
            })
            idle()
            assertTrue("$episode", ShadowAlertDialog.getLatestAlertDialog()?.isShowing == true)
            assertEquals("$episode", 1, viewing.asked.size)
            screens.close(viewing)
        }
    }

    private val german = File(1, 1080)
    private val english = File(1, 1080, "en")
    private val japanese = File(3, 720, "ja")
    private val lost = "Nenhuma fonte abriu em alemão. Tocando em japonês."

    /** The voice of a file that stops, with a quality remembered from another play (#5985). */
    @Test fun aFilmThatStallsKeepsTheDubSheHears() = goesOn(german, listOf(File(2, 720), japanese), listOf("de" to 2))
    @Test fun aFilmThatStallsKeepsTheOriginalSheHears() = goesOn(File(1, 1080, "ja"), listOf(File(2, 720), japanese), listOf("ja" to 3))
    @Test fun aFilmThatStallsPlaysTheOriginalWithNoGermanLeft() = goesOn(german, listOf(japanese), listOf("de" to 0, "ja" to 3), tells = true)
    @Test fun anEpisodeThatStallsPlaysTheOriginalWithNoGermanLeft() = goesOn(german, listOf(japanese), listOf("de" to 0, "ja" to 3), episode = 2, tells = true)
    @Test fun aFilmThatBreaksPlaysTheOriginalWithNoGermanLeft() = goesOn(german, listOf(japanese), listOf("de" to 0, "ja" to 3), breaks = true, tells = true)
    @Test fun anEpisodeThatBreaksPlaysTheOriginalWithNoGermanLeft() = goesOn(german, listOf(japanese), listOf("de" to 0, "ja" to 3), episode = 2, breaks = true, tells = true)
    @Test fun aFilmThatStallsGoesFromADubToTheOriginalOfAProfileThatAsksForIt() = goesOn(english, listOf(japanese), listOf("ja" to 3), asks = "original")
    @Test fun anEpisodeThatStallsGoesFromADubToTheOriginalOfAProfileThatAsksForIt() = goesOn(english, listOf(japanese), listOf("ja" to 3), asks = "original", episode = 2)
    @Test fun aFilmThatBreaksGoesFromADubToTheOriginalOfAProfileThatAsksForIt() = goesOn(english, listOf(japanese), listOf("ja" to 3), asks = "original", breaks = true)
    @Test fun anEpisodeThatBreaksGoesFromADubToTheOriginalOfAProfileThatAsksForIt() = goesOn(english, listOf(japanese), listOf("ja" to 3), asks = "original", episode = 2, breaks = true)
    @Test fun aFilmThatStallsPrefersTheOriginalToAnotherDub() = goesOn(english, dubAndOriginal, listOf("ja" to 3), asks = "original")
    @Test fun anEpisodeThatStallsPrefersTheOriginalToAnotherDub() = goesOn(english, dubAndOriginal, listOf("ja" to 3), asks = "original", episode = 2)
    @Test fun aFilmThatStallsKeepsTheDubWithNoOriginalLeft() = goesOn(english, listOf(File(2, 1080, "en")), listOf("ja" to 0, "en" to 2), asks = "original")
    @Test fun aFilmThatStallsDoesNotBringBackTheLanguageSheLeft() = leftGerman(0)
    @Test fun anEpisodeThatStallsDoesNotBringBackTheLanguageSheLeft() = leftGerman(2)
    private fun leftGerman(episode: Int) =
        goesOn(english, listOf(File(2, 1080), japanese), listOf("en" to 0, "ja" to 3), episode = episode, leaves = true)
    @Test fun aFilmThatStallsDoesNotBringBackTheOriginalSheLeft() = leftOriginal(0)
    @Test fun anEpisodeThatStallsDoesNotBringBackTheOriginalSheLeft() = leftOriginal(2)
    private fun leftOriginal(episode: Int) =
        goesOn(english, listOf(File(2, 1080, "en"), File(3, 1080, "ja")), emptyList(), asks = "original", episode = episode, leaves = true)
    @Test fun aFilmThatBreaksKeepsTheDubSheHearsAtAnotherHeight() = goesOn(english, listOf(File(2, 720, "en"), japanese), listOf("en" to 2), breaks = true)
    @Test fun anEpisodeThatBreaksKeepsTheDubSheHearsAtAnotherHeight() = goesOn(english, listOf(File(2, 720, "en"), japanese), listOf("en" to 2), episode = 2, breaks = true)

    @Test fun aFileThatShowedNoPictureDoesNotSayWhichVoiceWasHeard() {
        served = listOf(german, File(2, 1080, "ja"), japanese)
        val viewing = playsRemembered(german, served, "de", 0)
        fails()
        viewing.serves(german)
        assertEquals(served[1].url, viewing.shown())
        // It stands before its picture.
        viewing.stops(served[1], Entry.STALL)
        for (step in 0 until 4) if (viewing.shown() != japanese.url) {
            viewing.answer(answers(viewing.asked.last(), german))
            idle()
        }
        assertEquals(japanese.url, viewing.shown())
        ShadowToast.reset()
        ready()
        assertTrue(ShadowToast.showedToast(lost))
    }

    private val dubAndOriginal = listOf(File(2, 1080, "en"), File(3, 1080, "ja"))

    @Test fun aFilmThatBreaksWhileShePicksAVoicePlaysThePickedOne() = breaksInAPick(0, stalls = false, found = true)
    @Test fun anEpisodeThatBreaksWhileShePicksAVoicePlaysThePickedOne() = breaksInAPick(2, stalls = false, found = true)
    @Test fun aFilmThatStallsWhileShePicksAVoicePlaysThePickedOne() = breaksInAPick(0, stalls = true, found = true)
    @Test fun anEpisodeThatStallsWhileShePicksAVoicePlaysThePickedOne() = breaksInAPick(2, stalls = true, found = true)
    @Test fun aFilmThatBreaksWhileSheFindsNoOtherVoiceGoesOnInTheOneBefore() = breaksInAPick(0, stalls = false, found = false)
    @Test fun anEpisodeThatBreaksWhileSheFindsNoOtherVoiceGoesOnInTheOneBefore() = breaksInAPick(2, stalls = false, found = false)
    private fun breaksInAPick(episode: Int, stalls: Boolean, found: Boolean) {
        served = listOf(german, File(2, 1080, "en"), File(3, 1080, "ja"), File(4, 1080))
        val viewing = playsRemembered(german, served, "de", episode)
        viewing.pickVoice("Inglês")
        assertEquals("en", viewing.asked.last().getString("requestedAudio"))
        viewing.stops(german, if (stalls) Entry.STALL else Entry.ERROR)
        ShadowToast.reset()
        // The one in English does not open, when none is [found].
        if (!found) served = served.filter { it.n != 2 }
        viewing.serves(german)
        ready()
        assertEquals("https://fixture.test/${if (found) 2 else 4}", viewing.shown())
        assertEquals(!found, ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em alemão."))
        assertFalse(ShadowToast.showedToast("Nenhuma fonte abriu em alemão. Tocando em inglês."))
    }

    /** The file that stopped is tried again in its place, and what she picked comes meanwhile: it is not held to the voice before. */
    @Test fun aVoiceShePickedTakesOverAFilmThatIsTriedAgain() {
        val english = File(2, 1080, "en")
        for (episode in listOf(0, 2)) {
            title = "tt90616${10 + cases++}"
            served = listOf(german, english)
            val viewing = playsRemembered(german, served, "de", episode, quality = null)
            viewing.pickVoice("Inglês")
            val again = "Sem progresso. Tentando a mesma fonte novamente."
            ShadowToast.reset()
            viewing.stops(german, Entry.STALL) { ShadowToast.showedToast(again) }
            assertTrue(ShadowToast.showedToast(again))
            assertEquals(german.url, viewing.shown())
            PlayerEvents.tracks = mapOf(english.url to spokenIn("en"))
            viewing.plays(english, served)
            PlayerEvents.tracks = emptyMap()
            assertEquals("$episode", english.url, viewing.shown())
            screens.close(viewing)
        }
    }

    /** Nor does any other file have her voice: the film that stopped comes back, and says what was not found (#6036). */
    @Test fun aFilmThatIsTheOnlyOneLeftSaysTheVoiceThatWasNotFound() {
        for (episode in listOf(0, 2)) for (stalls in listOf(true, false)) {
            served = listOf(german, File(2, 1080, "en"))
            val viewing = playsRemembered(german, served, "de", episode)
            viewing.pickVoice("Inglês")
            viewing.stops(german, if (stalls) Entry.STALL else Entry.ERROR)
            ShadowToast.reset()
            served = listOf(german)
            for (step in 0 until 8) if (viewing.shown() == null) {
                viewing.answer(JSONObject().put("error", "no_source"))
                idle()
            }
            assertEquals("$episode $stalls", german.url, viewing.shown())
            ready()
            assertTrue("$episode $stalls", ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em alemão."))
            screens.close(viewing)
        }
    }

    /** The voice she picked came from another file, which then stops: one more in it, and then the original with the notice. */
    @Test fun aFilmInAPickedVoiceFromAnotherFileThatBreaksGoesOnInIt() = pickedVoiceGoesOn(0, Entry.ERROR)
    @Test fun anEpisodeInAPickedVoiceFromAnotherFileThatBreaksGoesOnInIt() = pickedVoiceGoesOn(2, Entry.ERROR)
    @Test fun aFilmInAPickedVoiceFromAnotherFileThatStallsGoesOnInIt() = pickedVoiceGoesOn(0, Entry.STALL)
    @Test fun anEpisodeInAPickedVoiceFromAnotherFileThatStallsGoesOnInIt() = pickedVoiceGoesOn(2, Entry.STALL)
    private fun pickedVoiceGoesOn(episode: Int, entry: Entry) {
        val picked = File(2, 1080, "en")
        val another = File(5, 1080, "en")
        served = listOf(german, picked, File(3, 1080, "ja"), File(4, 1080), another)
        val viewing = playsRemembered(german, served, "de", episode)
        fun shows() {
            repeat(2) { ready() }
            PlayerEvents.listener.onRenderedFirstFrame()
            idle()
        }
        viewing.pickVoice("Inglês")
        viewing.answer(source(picked, served).known())
        idle()
        shows()
        assertEquals(picked.url, viewing.shown())
        viewing.stops(picked, entry)
        viewing.serves(picked)
        ShadowToast.reset()
        shows()
        assertEquals(another.url, viewing.shown())
        assertFalse(ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em japonês."))
        viewing.stops(another, Entry.ERROR)
        viewing.serves(another)
        shows()
        assertEquals("https://fixture.test/3", viewing.shown())
        assertTrue(ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em japonês."))
    }

    /** [film] plays and stops with [left] in the list: each search asks for a voice, and the server gives that file, or none.
     * With no [searches], whatever it asks for is answered, and the second file plays. */
    private fun goesOn(film: File, left: List<File>, searches: List<Pair<String, Int>>, asks: String = "de", episode: Int = 0,
                       breaks: Boolean = false, tells: Boolean = false, leaves: Boolean = false) {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        val viewing = open(asks = asks, episode = episode)
        val listed = listOf(film) + left
        // The answer that says which is the original comes before she leaves it.
        if (leaves && asks == "original") {
            viewing.answer(passes(File(4, 720, "ja"), "no_source", 3, listed))
            idle()
        }
        if (leaves) viewing.tap { it is Button && it.text == PlaybackRecovery.OTHER_LANGUAGE }
        // Only [film] opens for now, once its voice has its turn.
        for (step in 0 until 6) {
            if (viewing.shown() != null) break
            val asked = viewing.asked.last()
            val voice = asked.optString("requestedAudio")
            val out = asked.optJSONArray("failedFiles")?.toString().orEmpty().contains(film.id)
            viewing.answer(if (!out && (voice.isEmpty() || voice == film.audio)) source(film, listed).known() else JSONObject().put("error", "no_source"))
            idle()
        }
        assertEquals(film.url, viewing.shown())
        val before = viewing.asked.size
        try {
            PlayerEvents.held = PlayerEvents.Held(8_000)
            PlayerEvents.at = 5_000
            PlayerEvents.drawn = 0
            val listener = PlayerEvents.listener
            ready()
            listener.onRenderedFirstFrame()
            viewing.player().playWhenReady = true
            idle()
            if (breaks) fails()
            else {
                PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
                for (half in 0 until 90) {
                    if (viewing.shown() != film.url) break
                    openedPlayback!!.sounded = true
                    PlayerEvents.drawn = PlayerEvents.drawn!! + 12
                    shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(500))
                }
            }
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
            PlayerEvents.drawn = null
        }
        for ((voice, gives) in searches) {
            // A smaller picture in her voice is asked for by its file, beside the film that stopped (#6253).
            val known = viewing.beside.indexOfFirst { (body) -> body !in viewing.dropped && listed.any { it.n == gives && it.id == body.optString("expectedFile") } }
            if (known >= 0) {
                served = listed
                viewing.beside.removeAt(known).let { (body, done) -> done(answers(body, film)) }
                idle()
                // It has the screen with its picture.
                ready()
                continue
            }
            assertEquals(voice, viewing.asked.last().optString("requestedAudio"))
            viewing.answer(listed.find { it.n == gives && gives > 0 }?.let { source(it, listed).known() } ?: JSONObject().put("error", "no_source"))
            idle()
        }
        if (searches.isEmpty()) {
            // The next one may already be opening.
            served = listed
            viewing.serves(film)
            if (leaves) assertFalse(viewing.asked.drop(before).any { it.optString("requestedAudio") == "ja" })
        }
        assertEquals("https://fixture.test/${searches.lastOrNull()?.second ?: 2}", viewing.shown())
        ShadowToast.reset()
        ready()
        assertEquals(tells, ShadowToast.showedToast(lost))
        if (leaves && asks == "de") assertTrue(ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em japonês."))
        screens.close(viewing)
    }

    private enum class Entry { STALL, ERROR, PICK }
    private enum class Known { ONLY_VOICE, SELECTED_TRACK, HER_PICK }

    private var served = emptyList<File>()
    private var silentFirst = false
    /** How many files the server says are left, in every answer. */
    private var remains: Int? = null

    /** Every way a file stops, by how its voice is known, for both kinds of profile, films and episodes, with another dub
     * left or not (#5985). EarlyUpgradeTest has a rescue, SlowFileOverTheFilmTest a preparation, and slow-file.test.tsx the web's. */
    @Test fun theVoiceAfterAStall() = voiceAfter(Entry.STALL)
    @Test fun theVoiceAfterAnError() = voiceAfter(Entry.ERROR)
    @Test fun theVoiceAfterAPickThatFindsNothing() = voiceAfter(Entry.PICK)
    private fun voiceAfter(entry: Entry) {
        val wrong = mutableListOf<String>()
        var case = 0
        for (known in Known.entries) for (asks in listOf("de", "original")) for (episode in listOf(0, 2)) for (dubLeft in listOf(true, false)) {
            // What one play learns of its files is kept by title.
            title = "tt90600${10 + case++}"
            val name = "$known, profile on $asks, ${if (episode == 0) "film" else "episode"}, ${if (dubLeft) "a dub left" else "no dub left"}"
            val hears = if (asks == "de") "de" else "en"
            val film = File(1, 1080, hears, also = "ja".takeIf { known != Known.ONLY_VOICE })
            val original = File(2, 1080, "ja")
            val dub = File(3, 1080, hears)
            val listed = listOfNotNull(film, original, dub.takeIf { dubLeft })
            val keeps = asks == "de" || known == Known.HER_PICK
            val expected = if (keeps && dubLeft) dub else original
            val viewing = playsRemembered(film, listed, asks, episode)
            if (known == Known.HER_PICK) viewing.pickVoice(if (hears == "de") "Alemão" else "Inglês")
            if (entry == Entry.PICK) viewing.pickVoice("Francês")
            served = listed
            viewing.stops(film, entry)
            viewing.serves(film)
            ShadowToast.reset()
            ready()
            val heard = if (asks == "de") "alemão" else "inglês"
            val told = ShadowToast.showedToast("Nenhuma fonte abriu em $heard. Tocando em japonês.")
            // The voice she lost is told before the one she looked for.
            val looked = "Nenhuma fonte abriu em francês. Tocando em ${if (keeps && dubLeft) heard else "japonês"}."
            if (ShadowToast.showedToast(looked) != (entry == Entry.PICK && (!keeps || dubLeft))) wrong += "$name: $looked"
            if (viewing.shown() != expected.url) wrong += "$name: ${viewing.shown()}, not ${expected.url}"
            if (told != (keeps && !dubLeft)) wrong += "$name: ${notice()}"
            PlayerEvents.tracks = emptyMap()
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** What plays after [film] stops in each way, for a film and an episode, with a quality remembered from another play or not. */
    private fun afterItStops(left: List<File>, remembered: List<Boolean> = listOf(true, false), only: Boolean = false,
                             asks: String = "de", entries: List<Entry> = listOf(Entry.STALL, Entry.ERROR), before: (LanguageOrderTest.Viewing) -> Unit = {},
                             episodes: List<Int> = listOf(0, 2), plays: (Boolean) -> String?) {
        val film = File(1, 1080, if (asks == "original") "ja" else asks)
        val wrong = mutableListOf<String>()
        for (entry in entries) for (episode in episodes) for (kept in remembered) {
            title = "tt90610${10 + cases++}"
            val viewing = playsRemembered(film, listOf(film) + left, asks, episode, quality = 1080.takeIf { kept }, only = only)
            served = listOf(film) + left
            before(viewing)
            viewing.stops(film, entry)
            viewing.serves(film)
            val shown = viewing.shown().takeIf { it != film.url }
            if (shown != plays(kept)) wrong += "$entry, ${if (episode == 0) "film" else "episode"}, remembered $kept: $shown, not ${plays(kept)}"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }
    private var cases = 0

    /** #6061: nothing states the voice looked for, and one that states none plays before one that states another. */
    @Test fun aFileThatStatesNoVoicePlaysAfterOneThatStopped() {
        for (silent in listOf(File(3, 1080, null), File(3, 1080, "en", assumed = true)))
            afterItStops(listOf(File(2, 1080, "ja"), silent), listOf(true)) { silent.url }
        val silent = File(3, 1080, null)
        afterItStops(listOf(silent)) { silent.url }
        // The server counts none left in the voice it was asked for.
        remains = 0
        afterItStops(listOf(File(2, 1080, "ja"), silent), listOf(true)) { silent.url }
        afterItStops(listOf(silent)) { silent.url }
        for (assumed in listOf(silent, File(3, 1080, "en", assumed = true)))
            afterItStops(listOf(File(2, 1080, "fr"), assumed), asks = "original") { assumed.url }
        // Nor is there a language left to look for.
        afterItStops(listOf(silent), asks = "original") { silent.url }
    }

    /** The film came with the title and no voice was asked for, and the server counts none left. */
    @Test fun aFileThatStatesNoVoicePlaysWithNoneLeftToCount() {
        remains = 0
        val film = File(1, 1080, "ja")
        val silent = File(2, 1080, null)
        for (entry in listOf(Entry.STALL, Entry.ERROR)) for (episode in listOf(0, 2)) {
            title = "tt90613${10 + cases++}"
            val viewing = open(asks = "original", episode = episode)
            served = listOf(film, silent)
            viewing.answer(source(film, served).known())
            idle()
            assertEquals(film.url, viewing.shown())
            ready()
            viewing.stops(film, entry)
            viewing.serves(film)
            assertEquals("$entry, $episode", silent.url, viewing.shown())
            screens.close(viewing)
        }
    }

    /** It got ready beside the one that stopped, and no other search is made. */
    @Test fun aFileThatStatesNoVoiceReadyBesideTheFilmTakesItsPlace() {
        val silent = File(3, 1080, null)
        val listed = listOf(File(1, 1080, "ja"), File(2, 1080, "ja"), silent)
        val viewing = open()
        // No German: any language plays.
        for (step in 0 until 6) {
            if (viewing.shown() != null) break
            viewing.answer(if (viewing.asked.last().has("requestedAudio")) JSONObject().put("error", "no_source").put("originalAudio", JSONArray().put("ja"))
                else source(listed[0], listed).known())
            idle()
        }
        assertEquals(listed[0].url, viewing.shown())
        fails()
        assertEquals(setOf(listed[1].id, silent.id), viewing.beside.map { it.first.optString("expectedFile") }.toSet())
        for (file in listed.drop(1)) {
            viewing.beside.first { it.first.optString("expectedFile") == file.id }.second(source(file, listed).known())
            idle()
        }
        assertEquals(listed[1].url, viewing.shown())
        repeat(2) { ready() }
        PlayerEvents.listener.onRenderedFirstFrame()
        idle()
        val searches = viewing.asked.size
        viewing.stops(listed[1], Entry.STALL)
        assertEquals(silent.url, viewing.shown())
        assertEquals(searches, viewing.asked.size)
    }

    /** Read here before, and the voice looked for was not there. */
    @Test fun aFileReadWithoutTheVoiceStaysOut() {
        val silent = File(3, 1080, null)
        afterItStops(listOf(silent), listOf(false), entries = listOf(Entry.STALL), episodes = listOf(0), before = { it.store.setAside.add(silent.id, listOf("ja")) }) { null }
    }

    /** Whichever the server gives first, it waits for those that state the voice. */
    @Test fun aFileThatStatesNoVoiceWaitsForOneThatStatesIt() {
        silentFirst = true
        val silent = File(2, 1080, null)
        val german = File(3, 1080, "de")
        afterItStops(listOf(silent, german), listOf(true)) { german.url }
        // With no quality remembered too.
        afterItStops(listOf(silent, File(3, 1080, "ja")), listOf(false), asks = "original") { german.url }
        // A failure looks for the voice of the profile.
        afterItStops(listOf(silent, german, File(4, 1080, "ja")), listOf(false), entries = listOf(Entry.ERROR)) { german.url }
        // The one that states it does not open.
        served = emptyList()
        val film = File(1, 1080, "de")
        for (kept in listOf(true, false)) for (episode in listOf(0, 2)) {
            title = "tt90611${10 + cases++}"
            // With no quality remembered, a stop looks for a film's original and for an episode's own voice.
            val stated = if (kept || episode != 0) german else File(4, 1080, "ja")
            val viewing = playsRemembered(film, listOf(film, silent, german, File(4, 1080, "ja")), "de", episode, quality = 1080.takeIf { kept })
            served = listOf(film, silent, german, File(4, 1080, "ja"))
            viewing.stops(film, if (kept) Entry.ERROR else Entry.STALL)
            viewing.serves(film)
            assertEquals("remembered $kept, $episode", stated.url, viewing.shown())
            if (kept) {
                fails()
                viewing.serves(stated)
                assertEquals("remembered $kept, $episode", silent.url, viewing.shown())
            }
            screens.close(viewing)
        }
    }

    /** [left] by what each file really speaks, or null for one that breaks: what plays once [film] stalls, when the server
     * gives them all in turn. */
    private fun LanguageOrderTest.Viewing.playsAfterAStall(film: File, left: Map<File, String?>, picking: Boolean = false): String? {
        served = listOf(film) + left.keys
        // What she picked is still to be answered.
        var answered = if (picking) asked.size - 1 else asked.size
        val opened = mutableListOf<String?>()
        stops(film, Entry.STALL)
        for (step in 0 until 16) {
            val now = shown()
            if (now != null && now != film.url) {
                opened += now
                left.entries.first { it.key.url == now }.value?.let { PlayerEvents.listener.onTracksChanged(spokenIn(it)) } ?: fails()
                idle()
                if (shown() == now) return now
            } else if (beside.isNotEmpty()) beside.removeAt(0).let { (body, done) -> done(answers(body, film)) }
            // Nothing more is asked for: the film is back, or the play is over.
            else if (now != null || asked.size == answered) break
            else {
                answered = asked.size
                answer(answers(asked.last(), film))
            }
            idle()
        }
        // The film did leave its place to them.
        assertTrue("nothing else opened", opened.isNotEmpty())
        return shown()
    }

    /** A file that opens in another voice than it was taken for ends no search: the film comes back before a dub plays. */
    @Test fun aFilmThatStallsComesBackBeforeADubThatOnlyItsTracksTell() {
        val silent = File(2, 1080, null)
        val french = File(3, 1080, "fr")
        val wrong = mutableListOf<String>()
        for ((spoken, asks) in listOf("ja" to "original", "de" to "de")) for (byHand in listOf(false, true)) for ((name, left) in listOf(
            "silent and stated" to mapOf(silent to "fr", french to "fr"),
            "two silent" to mapOf(silent to "fr", File(3, 1080, null) to "fr"),
            "wrongly stated" to mapOf(File(2, 1080, spoken) to "fr", french to "fr"),
            "broken" to mapOf(File(2, 1080, spoken) to null, french to "fr"))) {
            original = spoken
            title = "tt90614${10 + cases++}"
            val film = File(1, 1080, spoken)
            val other = File(5, 480, "en")
            val listed = if (byHand) listOf(other, film) + left.keys else listOf(film) + left.keys
            val viewing = playsRemembered(listed[0], listed, asks, 0, quality = null)
            if (byHand) {
                viewing.tapSource(0)
                assertEquals(film.id, viewing.asked.last().getString("expectedFile"))
                viewing.plays(film, listed)
                PlayerEvents.listener.onRenderedFirstFrame()
                idle()
            }
            assertEquals(film.url, viewing.shown())
            // What a case before this one read of the same files.
            viewing.store.setAside.forget()
            val shown = viewing.playsAfterAStall(film, if (byHand) left + (other to "en") else left)
            if (shown != film.url) wrong += "$name, in $spoken, by hand $byHand: $shown"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** Once the original runs out, the voice she was hearing has its turn before the film comes back. */
    @Test fun aFilmThatStallsGoesOnInTheVoiceShePickedOrHeard() {
        val broken = File(5, 1080, "ja")
        val french = File(3, 1080, "fr")
        val wrong = mutableListOf<String>()
        for ((voice, picks) in listOf("en" to true, "de" to false)) for (other in listOf(true, false)) {
            title = "tt90617${10 + cases++}"
            original = "ja"
            val film = File(1, 1080, voice)
            val same = File(4, 1080, voice)
            val left = mapOf(broken to null, same to voice.takeIf { other }, french to "fr")
            val listed = listOf(broken, film, same, french)
            val viewing = if (picks) playsRemembered(broken, listed, "original", 0, quality = null).apply {
                pickVoice("Inglês")
                plays(film, listed)
                PlayerEvents.listener.onRenderedFirstFrame()
                idle()
            } else playsRemembered(film, listed, "de", 0, quality = null)
            assertEquals(film.url, viewing.shown())
            viewing.store.setAside.forget()
            val shown = viewing.playsAfterAStall(film, left)
            val expected = (if (other) same else film).url
            if (shown != expected) wrong += "$voice, another $other: $shown, not $expected"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** What she picked comes before the original, as with a quality remembered. */
    @Test fun aVoiceShePickedComesBeforeTheOriginalAfterAStall() {
        val japanese = File(5, 1080, "ja")
        val film = File(1, 1080, "en")
        val same = File(4, 1080, "en")
        val listed = listOf(japanese, film, same)
        val viewing = playsRemembered(japanese, listed, "original", 0, quality = null)
        viewing.pickVoice("Inglês")
        viewing.plays(film, listed)
        PlayerEvents.listener.onRenderedFirstFrame()
        idle()
        assertEquals(same.url, viewing.playsAfterAStall(film, mapOf(japanese to "ja", same to "en")))
    }

    /** A commentary she turned to by hand is not a wish for a film in its language. */
    @Test fun aCommentaryShePickedDoesNotBringADubAfterAStall() {
        val wrong = mutableListOf<String>()
        for ((episode, byHand) in listOf(0 to false, 0 to true, 2 to true)) {
            title = "tt90619${10 + cases++}"
            val film = File(1, 1080, "ja", also = "en")
            val japanese = File(2, 1080, "ja")
            val dub = File(3, 1080, "en")
            val viewing = playsRemembered(film, listOf(film, dub, japanese), "original", episode, quality = null)
            if (byHand) viewing.pick("1080p")
            val tracks = Tracks(twoVoices(film).groups.mapIndexed { n, group ->
                val format = group.getTrackFormat(0).buildUpon().setRoleFlags(if (n == 1) C.ROLE_FLAG_COMMENTARY else 0).build()
                Tracks.Group(TrackGroup("$n", format), false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(n == 0))
            })
            PlayerEvents.tracks = mapOf(film.url to tracks)
            PlayerEvents.listener.onTracksChanged(tracks)
            idle()
            viewing.pickVoice("Inglês")
            assertEquals(tracks.groups[1].mediaTrackGroup, viewing.player().trackSelectionParameters.overrides.keys.single())
            viewing.store.setAside.forget()
            val shown = viewing.playsAfterAStall(film, mapOf(dub to "en", japanese to "ja"))
            if (shown != japanese.url) wrong += "episode $episode, quality by hand $byHand: $shown"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** The title started in the voice she picked in it before, and she turned back: that one is no longer hers (#6156). */
    @Test fun aRecalledVoiceSheLeftHasNoTurnAfterAStall() {
        original = "ja"
        val film = File(1, 1080, "de", also = "it")
        val italian = File(2, 1080, "it")
        val german = File(3, 1080, "de")
        FinderStore(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }.apply {
            if (deviceToken() == null) pair("fixture")
            saveLastFile("bruno", title, film.id, true, voice = "it")
        }
        val viewing = playsRemembered(film, listOf(film, italian, german), "de", 0, quality = null)
        assertEquals("it", viewing.asked.first().getString("audio"))
        viewing.pickVoice("Alemão")
        assertEquals(german.url, viewing.playsAfterAStall(film, mapOf(italian to "it", german to "de")))
    }

    /** She turned to it from her phone while the film was tried again where it stopped. */
    @Test fun aVoiceShePickedDuringTheRetryInPlaceIsLookedForAfterIt() {
        original = "ja"
        for (episode in listOf(0, 2)) {
            title = "tt90622${10 + cases++}"
            val film = File(1, 1080, "ja", also = "it")
            val italian = File(2, 1080, "it")
            val japanese = File(3, 1080, "ja")
            val viewing = playsRemembered(film, listOf(film, italian, japanese), "original", episode, quality = null)
            viewing.store.setAside.forget()
            ShadowToast.reset()
            viewing.stops(film, Entry.STALL) { ShadowToast.shownToastCount() > 0 }
            assertEquals("Sem progresso. Tentando a mesma fonte novamente.", ShadowToast.getTextOfLatestToast())
            for (what in listOf("open", "take")) viewing.receive(JSONObject().put("type", "panel").put("name", "voice")
                .put("controller", "phone").put("do", what).put("sample", 1).put("row", 1))
            assertEquals("it", viewing.player().trackSelectionParameters.overrides.keys.single().getFormat(0).language)
            // The player then has that track on, which the fake one does not do.
            val turned = Tracks(twoVoices(film).groups.mapIndexed { n, group ->
                Tracks.Group(group.mediaTrackGroup, false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(n == 1)) })
            PlayerEvents.tracks = mapOf(film.url to turned)
            PlayerEvents.listener.onTracksChanged(turned)
            idle()
            assertEquals("episode $episode", italian.url, viewing.playsAfterAStall(film, mapOf(japanese to "ja", italian to "it")))
            screens.close(viewing)
        }
    }

    /** The voice she picked was still on its way, and no file has it: the play goes on in the original. */
    @Test fun aFilmThatStallsBeforeAVoiceThatNoFileHasGoesOnInTheOriginal() {
        val film = File(1, 1080, "ja")
        val other = File(2, 1080, "ja")
        val viewing = playsRemembered(film, listOf(film, other), "original", 0, quality = null)
        viewing.pickVoice("Inglês")
        assertEquals(other.url, viewing.playsAfterAStall(film, mapOf(other to "ja"), picking = true))
    }

    /** What plays once [film] stalls and she picks Inglês, before it ([early]) or while another file is looked for. [left] says
     * what each other file has: a voice, none if it breaks, or [STALLS]. */
    private fun LanguageOrderTest.Viewing.picksAfterAStall(film: File, left: Map<File, String?>, early: Boolean, another: Boolean = false): Pair<String?, List<String>> {
        served = listOf(film) + left.keys
        val opened = mutableListOf<String>()
        ShadowToast.reset()
        if (early) pickVoice("Inglês")
        stops(film, Entry.STALL)
        if (!early) pickVoice("Inglês")
        assertEquals("en", asked.last().getString("requestedAudio"))
        if (another) tap { it is Button && it.text == PlaybackRecovery.OTHER_LANGUAGE }
        var answered = -1
        for (step in 0 until 24) {
            val now = shown()
            if (now == film.url) break
            if (now != null) {
                opened += now
                val (file, voice) = left.entries.first { it.key.url == now }
                if (voice == STALLS) stops(file, Entry.STALL)
                else voice?.let { PlayerEvents.listener.onTracksChanged(spokenIn(it)) } ?: fails()
                idle()
                if (shown() == now) break
            } else if (beside.isNotEmpty()) beside.removeAt(0).let { (body, done) -> done(answers(body, film)) }
            else if (asked.size == answered) break
            else {
                answered = asked.size
                answer(answers(asked.last(), film))
            }
            idle()
        }
        return shown() to opened
    }

    /** A pick in Voz that finds nothing leaves the search as it was: the voices of the stall, and then the film (#6164). */
    @Test fun aPickThatFindsNothingAfterAStallDoesNotLeaveTheFilmToADub() {
        val japanese = File(2, 1080, "ja")
        val french = File(3, 1080, "fr")
        val english = File(4, 1080, "en")
        val german = File(5, 1080, "de")
        val wrong = mutableListOf<String>()
        original = "ja"
        for ((episode, quality) in listOf(0 to null, 0 to 1080, 2 to null, 2 to 1080)) for (early in listOf(false, true))
            for ((name, asks, left, expected) in listOf(
                Row("no English", "original", mapOf(japanese to null, french to "fr"), null),
                Row("English breaks", "original", mapOf(japanese to null, french to "fr", english to null), null),
                Row("English stalls", "original", mapOf(japanese to null, french to "fr", english to STALLS), null),
                Row("English is French", "original", mapOf(japanese to null, french to "fr", english to "fr"), null),
                Row("Japanese left", "original", mapOf(french to "fr", english to null, japanese to "ja"), japanese),
                Row("English plays", "original", mapOf(japanese to "ja", french to "fr", english to "en"), english),
                Row("the profile's", "de", mapOf(japanese to null, french to "fr", english to null, german to "de"), german))) {
                // An episode looks only for the voice it had.
                if (episode != 0 && name == "the profile's") continue
                title = "tt90620${100 + cases++}"
                val film = File(1, 1080, "ja")
                val viewing = playsRemembered(film, listOf(film) + left.keys, asks, episode, quality)
                viewing.store.setAside.forget()
                val (shown, opened) = viewing.picksAfterAStall(film, left, early)
                // With a quality remembered, only what was heard and the originals.
                val plays = expected?.takeUnless { it === german && quality != null } ?: film
                if (shown != plays.url)
                    wrong += "$name, episode $episode, quality $quality, early $early: $shown after $opened"
                ready()
                val lost = plays !== english && ShadowToast.showedToast("Nenhuma fonte abriu em inglês. Tocando em ${if (plays === german) "alemão" else "japonês"}.")
                if (lost == (plays === english)) wrong += "$name, episode $episode, quality $quality, early $early: told ${notice()}"
                screens.close(viewing)
            }
        assertEquals("", wrong.joinToString("\n"))
    }
    @Test fun watchingInAnotherLanguageReleasesTheVoicePickedAroundAStall() {
        original = "ja"
        val film = File(1, 1080, "ja")
        val french = File(3, 1080, "fr")
        val left = mapOf(File(2, 1080, "ja") to null, french to "fr")
        for (episode in listOf(0, 2)) for (quality in listOf(null, 1080)) for (early in listOf(false, true)) {
            title = "tt90621${100 + cases++}"
            val viewing = playsRemembered(film, listOf(film) + left.keys, "original", episode, quality)
            viewing.store.setAside.forget()
            val (shown, opened) = viewing.picksAfterAStall(film, left, early, another = true)
            assertEquals("episode $episode, quality $quality, early $early after $opened", french.url, shown)
            screens.close(viewing)
        }
    }

    @Test fun aRememberedQualityCannotBringBackAFileThatNeverShowedAPictureAfterAVoicePick() {
        original = "ja"
        val film = File(1, 1080, "ja")
        val other = File(2, 1080, "en")
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", title, 1080)
        val viewing = open(asks = "original")
        viewing.store.setAside.forget()
        viewing.answer(source(film, listOf(film, other)).known())
        idle()
        assertEquals(film.url, viewing.shown())
        val (shown, _) = viewing.picksAfterAStall(film, mapOf(other to "fr"), early = false)
        assertEquals(other.url, shown)
    }

    private val STALLS = "stalls"
    private data class Row(val name: String, val asks: String, val left: Map<File, String?>, val expected: File?)

    /** It never showed a picture, so there is no film to come back to: a dub plays with nothing else left (#2703). */
    @Test fun aFileThatStallsAsItOpensLeavesTheTurnToADub() {
        original = "ja"
        val film = File(1, 1080, "ja")
        val french = File(3, 1080, "fr")
        val wrong = mutableListOf<String>()
        for ((name, left) in listOf(
            "broken" to mapOf(File(2, 1080, "ja") to null, french to "fr"),
            "wrongly stated" to mapOf(File(2, 1080, "ja") to "fr", french to "fr"),
            "silent" to mapOf(File(2, 1080, null) to "fr", french to "fr"),
            "a dub alone" to mapOf(french to "fr"))) {
            title = "tt90618${10 + cases++}"
            val viewing = open(asks = "original")
            viewing.store.setAside.forget()
            val listed = listOf(film) + left.keys
            viewing.answer(source(film, listed).known())
            idle()
            assertEquals(film.url, viewing.shown())
            val shown = viewing.playsAfterAStall(film, left)
            if (left.none { (file, speaks) -> file.url == shown && speaks == "fr" }) wrong += "$name: $shown"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** The film broke, and what opened in its place, a dub too, stalls with no picture: the film can still come back, before a dub. */
    @Test fun aFileThatStallsInThePlaceOfAFilmDoesNotLeaveItToADub() {
        val wrong = mutableListOf<String>()
        for ((spoken, asks) in listOf("ja" to "original", "de" to "de")) for (voice in listOf(spoken, "fr")) {
            title = "tt90619${10 + cases++}"
            original = spoken
            val film = File(1, 1080, spoken)
            val next = File(2, 1080, voice)
            served = listOf(film, next, File(3, 1080, "fr"))
            val viewing = playsRemembered(film, served, asks, 0, quality = null)
            viewing.store.setAside.forget()
            viewing.stops(film, Entry.ERROR)
            viewing.serves(film)
            assertEquals("$spoken, then $voice", next.url, viewing.shown())
            var answered = viewing.asked.size
            viewing.stops(next, Entry.STALL)
            while (viewing.shown() == null && viewing.asked.size > answered) {
                answered = viewing.asked.size
                viewing.answer(answers(viewing.asked.last(), film))
                idle()
            }
            if (viewing.shown() != film.url) wrong += "$spoken, then $voice: ${viewing.shown()}"
            screens.close(viewing)
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** A dub that played as the last resort is no voice she asked for: it comes back itself, and no other dub does. */
    @Test fun aDubOfTheLastResortThatStallsComesBackBeforeAnother() {
        original = "ja"
        val film = File(1, 1080, "fr")
        val viewing = playsRemembered(film, listOf(film, File(2, 1080, "ja"), File(3, 1080, "fr")), "original", 0, quality = null)
        assertEquals(film.url, viewing.playsAfterAStall(film, mapOf(File(2, 1080, "ja") to null, File(3, 1080, "fr") to "fr")))
    }

    /** The original took the place of her German film and stalls too: German is still a voice to look for. */
    @Test fun theLanguageOfTheProfileOutlivesASecondStall() {
        original = "ja"
        val film = File(1, 1080, "de")
        val japanese = File(2, 1080, "ja")
        val german = File(3, 1080, "de")
        val listed = listOf(film, japanese, german)
        val viewing = playsRemembered(film, listed, "de", 0, quality = null)
        assertEquals(japanese.url, viewing.playsAfterAStall(film, mapOf(japanese to "ja", german to "de")))
        PlayerEvents.listener.onRenderedFirstFrame()
        ready()
        assertEquals(german.url, viewing.playsAfterAStall(japanese, mapOf(german to "de")))
    }

    /** Her voice of the last episode is the one looked for in this one, and a silent file refused does not lose it. */
    @Test fun aVoiceOfTheLastEpisodeOutlivesAFileWithoutIt() {
        val before = listOf(File(6, 1080, "ja"), File(7, 1080, "en"))
        val film = File(1, 1080, "en")
        val left = listOf(File(2, 1080, null), File(3, 1080, null), File(4, 1080, "fr")).associateWith { "fr" }
        val viewing = open(episode = 1, asks = "original")
        viewing.answer(source(before[0], before).known())
        idle()
        ready()
        viewing.pickVoice("Inglês")
        viewing.plays(before[1], before, next = 2)
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        assertEquals("tt9050712", viewing.asked.last().getString("episodeId"))
        assertEquals("en", viewing.asked.last().getString("requestedAudio"))
        viewing.plays(film, listOf(film) + left.keys)
        PlayerEvents.listener.onRenderedFirstFrame()
        idle()
        assertEquals(film.url, viewing.shown())
        assertEquals(film.url, viewing.playsAfterAStall(film, left))
    }

    @Test fun aFileThatStatesNoVoiceStaysOutWithOnlyHersAndInAnotherHeight() {
        afterItStops(listOf(File(2, 1080, null)), listOf(true), only = true) { null }
        afterItStops(listOf(File(2, 720, null)), listOf(true)) { null }
    }

    /** One that states another voice than those looked for is still refused. */
    @Test fun aFileThatStatesAnotherVoiceIsStillRefused() = afterItStops(listOf(File(2, 1080, "fr")), listOf(true)) { null }

    private fun twoVoices(file: File) = Tracks(file.voices.mapIndexed { n, voice ->
        Tracks.Group(TrackGroup("$n", Format.Builder().setId("$n").setSampleMimeType(MimeTypes.AUDIO_AAC).setLanguage(voice).build()),
            false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(n == 0))
    })

    /** [film] plays with 1080p remembered from another play, in the first of its voices. */
    private fun playsRemembered(film: File, listed: List<File>, asks: String, episode: Int,
                                quality: Int? = 1080, only: Boolean = false): LanguageOrderTest.Viewing {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", title, quality)
        PlayerEvents.tracks = if (film.also == null) emptyMap() else mapOf(film.url to twoVoices(film))
        val viewing = open(asks = asks, episode = episode, only = only)
        for (step in 0 until 6) {
            if (viewing.shown() != null) break
            val asked = viewing.asked.last()
            val out = film.id in asked.optJSONArray("failedFiles").strings()
            val voice = asked.optString("requestedAudio")
            viewing.answer(if (!out && (voice.isEmpty() || voice in film.voices)) source(film, listed).known() else JSONObject().put("error", "no_source"))
            idle()
        }
        assertEquals(film.url, viewing.shown())
        ready()
        PlayerEvents.tracks[film.url]?.let(PlayerEvents.listener::onTracksChanged)
        PlayerEvents.listener.onRenderedFirstFrame()
        idle()
        return viewing
    }

    private fun LanguageOrderTest.Viewing.stops(film: File, entry: Entry, until: () -> Boolean = { shown() != film.url }) {
        if (entry == Entry.ERROR || entry == Entry.PICK) return fails()
        try {
            PlayerEvents.at = 5_000
            PlayerEvents.drawn = 0
            player().playWhenReady = true
            PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
            for (half in 0 until 90) {
                if (until()) break
                openedPlayback!!.sounded = true
                PlayerEvents.drawn = PlayerEvents.drawn!! + 12
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(500))
            }
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
            PlayerEvents.drawn = null
        }
    }
    private fun answers(body: JSONObject, film: File): JSONObject {
        val out = body.optJSONArray("failedFiles").strings()
        val voice = body.optString("requestedAudio")
        val file = served.filter { it.id !in out && it != film && (voice.isEmpty() || voice in it.voices || it.silent) }
            .sortedBy { voice.isNotEmpty() && it.silent && !silentFirst }
            .firstOrNull { !body.has("expectedFile") || it.id == body.getString("expectedFile") }
        return file?.let { source(it, served).known() } ?: JSONObject().put("error", "no_source")
    }
    /** The server answers each search until another file plays. */
    private fun LanguageOrderTest.Viewing.serves(film: File) {
        for (step in 0 until 8) {
            if (shown() != null && shown() != film.url) return
            if (beside.isNotEmpty()) beside.removeAt(0).let { (body, done) -> done(answers(body, film)) }
            else answer(answers(asked.last(), film))
            idle()
        }
    }

    private val castClient = okhttp3.OkHttpClient.Builder().addInterceptor {
        val trade = it.request().url.encodedPath.endsWith("/receber")
        val body = if (trade) """{"household":"home","playback":true,"profiles":[{"person":"bruno","playbackProfile":{"maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true}}]}"""
            else """{"position":0,"revisions":[1]}"""
        okhttp3.Response.Builder().request(it.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("answer")
            .header("Set-Cookie", "__Host-cast=grant; Path=/; Secure; HttpOnly").body(body.toResponseBody()).build()
    }.build()

    /** Over a film that Cast opened in the Android TV app, 720p is picked by [pick] and its one copy does not open. */
    private fun castWithout720(episode: Boolean, pick: LanguageOrderTest.Viewing.(CastChannel, List<JSONObject>) -> Unit): Pair<LanguageOrderTest.Viewing, List<JSONObject>> {
        ShadowAlertDialog.reset()
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(android.app.UiModeManager::class.java))
            .currentModeType = android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        val listed = listOf(File(1, 1080, "ja"), File(2, 720, "ja"), File(3, 480, "ja"), File(4, 540, "en"))
        PlayerEvents.tracks = listed.associate { it.url to spokenIn(it.audio!!) }
        val title = JSONObject().put("film", "tt9050701").put("code", "x".repeat(43))
        if (episode) title.put("episodeId", "tt9050712").put("season", 2).put("episode", 2)
        val frames = mutableListOf<JSONObject>()
        val cast = CastViewing(CastGrant.open(castClient, title)!!, CastChannel { frames += JSONObject(it.toString()) })
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, cast.intent(RuntimeEnvironment.getApplication())).get()
        fun plays(file: File) {
            viewing.answer(source(file, listed).known())
            idle()
            repeat(2) {
                // The player checks the voice before the film shows.
                PlayerEvents.listener.onTracksChanged(spokenIn("ja"))
                ready()
            }
        }
        plays(listed[0])
        assertEquals(listed[0].url, viewing.player().url)
        ShadowToast.reset()
        viewing.pick(cast.channel, frames)
        idle()
        viewing.answer(source(listed[1], listed).known())
        idle()
        fails()
        plays(listed[2])
        return viewing to frames
    }

    /** Cast opens this app on a Chromecast with Google TV: who picks on the phone may be far from the remote. */
    @Test fun aQualityPickedOnThePhoneThroughCastPlaysTheNearest() = listOf(false, true).forEach { episode ->
        try {
            val (viewing, frames) = castWithout720(episode) { channel, sent ->
                channel.command(JSONObject().put("type", "panel").put("name", "quality").put("do", "open"))
                val panel = sent.last { it.optString("type") == "panel" }
                val rows = panel.getJSONArray("sections").getJSONObject(0).getJSONArray("rows")
                val row = (0 until rows.length()).map(rows::getJSONObject).first { it.getString("label") == "720p" }
                channel.command(JSONObject().put("type", "panel").put("name", "quality").put("do", "take").put("row", row.getInt("row"))
                    .put("sample", panel.getLong("sample")))
            }
            assertEquals("https://fixture.test/3", viewing.player().url)
            // Said where she picked, once.
            val said = frames.map { it.optString("pick") }.filter { it.isNotEmpty() }.distinct()
            assertEquals(listOf("Mudando para 720p…", "Nenhuma fonte em 720p abriu. Tocando em 480p."), said)
            assertNull(ShadowAlertDialog.getLatestAlertDialog())
            assertEquals(720, viewing.asked.last().getInt("exactQuality"))
            assertFalse(viewing.asked.last().has("resolution"))
            screens.close(viewing)
        } finally {
            PlayerEvents.tracks = emptyMap()
        }
    }

    /** With the remote of the TV in hand, she is asked as in any other pick. */
    @Test fun aQualityPickedWithTheRemoteOverACastFilmStillAsks() {
        try {
            val (viewing) = castWithout720(false) { _, _ -> pick("720p") }
            assertEquals("https://fixture.test/1", viewing.player().url)
            assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
            screens.close(viewing)
        } finally {
            PlayerEvents.tracks = emptyMap()
        }
    }

    @Test fun aSavedHeightWithNothingToPlayWaitsForConsentAndCanRecoverAfterDismissal() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val viewing = open()
        val request = viewing.asked.last()
        assertEquals(720, request.getInt("exactQuality"))
        // Remembered, it asks for no height alone: she is asked only once nothing at all opens (#5985).
        assertFalse(request.has("resolution"))
        repeat(3) {
            if (ShadowAlertDialog.getLatestAlertDialog() == null) viewing.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        val dialog = ShadowAlertDialog.getLatestAlertDialog()
        assertTrue(dialog.isShowing)
        dialog.cancel()
        idle()
        assertEquals(720, kept)
        screens.close(viewing)
        val retry = open()
        retry.plays(files[3])
        assertEquals(files[3].url, retry.player().url)
        assertEquals(720, kept)
    }

    /** The only file lost its connection: one tap looks for another file, and with none left goes back to it, once. */
    @Test fun tryingAgainLooksForAnotherFileAndThenGoesBackToTheOneThatStopped() {
        val viewing = open()
        viewing.plays(files[0], listOf(files[0]))
        PlayerEvents.listener.onPlayerError(PlaybackException("lost", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED))
        idle()
        viewing.answer(JSONObject().put("error", "network_error"))
        idle()
        val before = viewing.asked.size
        viewing.tap { it is Button && it.text.toString() == "Tentar novamente" }
        fun failed() = viewing.asked.last().getJSONArray("failedFiles").toString()
        assertEquals("[\"${files[0].id}\"]", failed())
        // Its language may have the list read again first.
        while (failed() != "[]" && viewing.asked.size < before + 5) {
            viewing.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        assertEquals("[]", failed())
        // No loop: with nothing at all the try ends.
        val last = viewing.asked.size
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        assertEquals(last, viewing.asked.size)
    }

    /** Down to the film's own place in the order, and never above her pick. */
    @Test fun aGermanFilmStaysBeforeThePickedQualityInEnglish() {
        val listed = listOf(File(1, 1080), File(2, 720), File(3, 720, "en"))
        val viewing = open()
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        fails()
        viewing.answer(source(listed[2], listed))
        idle()
        assertEquals(listed[0].url, viewing.player().url)
        assertEquals("720p não abriu. Continua em 1080p.", viewing.told())
    }

    /** The whole of her language comes before any other: over a film in English it goes up too, the nearest first. */
    @Test fun overAnEnglishFilmAHigherGermanFileCannotReplaceTheFixedHeight() = listOf(false, true).forEach { tv ->
        val listed = listOf(File(1, 1080, "en"), File(2, 720), File(3, 2160), File(4, 1440), File(5, 720, "en"))
        val viewing = open(tv)
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        fails()
        viewing.answer(source(listed[3], listed))
        idle()
        assertEquals(listed[0].url, viewing.player().url)
        assertEquals(720, kept)
        screens.close(viewing)
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", null)
    }

    @Test fun overAnEnglishFilmWithNoHigherGermanFileThePickedQualityInEnglishPlays() {
        val listed = listOf(File(1, 1080, "en"), File(2, 720), File(3, 720, "en"))
        val viewing = open()
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        fails()
        viewing.plays(listed[2], listed)
        assertEquals(listed[2].url, viewing.player().url)
    }

    private fun spokenIn(language: String) = Tracks(listOf(Tracks.Group(
        TrackGroup(Format.Builder().setId("0").setSampleMimeType(MimeTypes.AUDIO_AAC).setLanguage(language).build()),
        false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))))

    @Test fun onThePhoneAFileWhoseTracksLackHerVoiceDoesNotTakeOver() = lacksHerVoice(false)

    @Test fun onTheTvAFileWhoseTracksLackHerVoiceDoesNotTakeOver() = lacksHerVoice(true)

    /** The simulated tracks are the ones that the pick reads: with French ones the same file takes over. */
    @Test fun aFileWithHerVoiceInItsTracksTakesOver() {
        val listed = listOf(File(1, 1080, "fr"), File(2, 720, "fr"))
        val viewing = picksInFrench(false, listed, spoken = "fr")
        assertEquals(listed[1].url, viewing.player().url)
    }

    /** She picked French, and then 720p over the film: what the server gives has its tracks in [spoken]. */
    private fun picksInFrench(tv: Boolean, listed: List<File>, spoken: String): LanguageOrderTest.Viewing {
        val viewing = open(tv)
        viewing.pickVoice("Francês")
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        PlayerEvents.tracks = mapOf(listed[1].url to spokenIn(spoken))
        try {
            ready()
        } finally {
            PlayerEvents.tracks = emptyMap()
        }
        return viewing
    }

    /** Its label says French, and its tracks are German. */
    private fun lacksHerVoice(tv: Boolean) {
        val listed = listOf(File(1, 1080, "fr"), File(2, 720, "fr"))
        val viewing = picksInFrench(tv, listed, spoken = "de")
        assertEquals(listed[0].url, viewing.player().url)
        assertEquals("""["${listed[1].id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        assertEquals("fr", viewing.asked.last().getString("requestedAudio"))
    }

    /** Still this playback, and her pick: only the next one starts from what is stored. */
    @Test fun aSavedHeightAlsoLimitsTheRace() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val listed = listOf(File(1, 720), File(2, 2160), File(3, 1440), File(4, 1080), File(5, 720))
        val viewing = open()
        viewing.plays(listed[0], listed)
        fails()
        assertTrue(viewing.named.all { it == listed[4].id })
        assertEquals(720, kept)
    }

    @Test fun theNextEpisodesAskForItUntilAutomaticaErasesIt() {
        val first = open(episode = 1)
        first.plays(files[3])
        first.pick("1080p")
        first.plays(files[0])
        screens.close(first)
        val next = open(episode = 2)
        val asked = next.asked.single()
        assertEquals(1080, asked.getInt("exactQuality"))
        // Kept from another episode, it is a preference: the nearest height plays, and the notice says so (#3652, #5853).
        assertFalse(asked.has("resolution"))
        assertFalse(asked.getBoolean("pickedQuality"))
        assertFalse(asked.has("anyAudio"))
        assertEquals("de", asked.getString("requestedAudio"))
        val lower = listOf(files[3], files[4])
        next.plays(files[3], lower)
        assertEquals("Sem fonte em 1080p aqui. Tocando em 720p.", notice())
        next.pick("Automática")
        assertFalse(next.asked.last().has("exactQuality"))
        screens.close(next)
        assertFalse(open(episode = 3).asked.single().has("exactQuality"))
    }

    /** #5589: with nothing at all to play, she is asked before the quality is let go. */
    @Test fun anInheritedQualityWithNothingToPlayStillOffersAutomatica() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        val next = open(episode = 2)
        assertEquals(1080, next.asked.single().getInt("exactQuality"))
        // Her language, a new list for it, and any language come first.
        repeat(3) {
            if (ShadowAlertDialog.getLatestAlertDialog() == null) next.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        ShadowAlertDialog.getLatestAlertDialog().getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        idle()
        assertFalse(next.asked.last().has("exactQuality"))
    }

    /** The web's "refuses a dubbed fallback to a remembered episode quality": another height plays only in the language
     * she asked for or in a known original, and nobody guessed which it speaks. */
    @Test fun aRememberedEpisodeQualityRefusesADubbedFallback() {
        val dub = File(4, 720, "en")
        val original = File(4, 720, "ja")
        for ((file, known, assumed) in listOf(Triple(dub, "ja", false), Triple(dub, null, false), Triple(File(4, 720, null), "ja", false),
            Triple(original, "ja", true))) {
            val case = "$known ${file.audio} $assumed"
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
            ShadowAlertDialog.reset()
            val viewing = open(episode = 2)
            // With nothing in her language, the next request asks for any.
            var offered = 0
            for (step in 0 until 4) {
                if (ShadowAlertDialog.getLatestAlertDialog() != null) break
                val any = !viewing.asked.last().has("requestedAudio")
                if (any) offered++
                viewing.answer(if (!any) JSONObject().put("error", "no_source") else source(file, listOf(file)).apply {
                    if (known != null) put("originalAudio", JSONArray().put(known))
                    put("assumedAudio", assumed)
                })
                idle()
            }
            assertTrue(case, offered > 0)
            assertNull(case, viewing.shown())
            assertTrue(case, ShadowAlertDialog.getLatestAlertDialog().isShowing)
            assertEquals(1080, kept)
            screens.close(viewing)
        }
    }

    /** With 1080p remembered from another episode: the first of [answers] that may play, by the server's own steps. */
    private fun fallsBack(answers: List<File>, original: String?, asks: String = "de", only: Boolean = false,
                          another: Boolean = false, episode: Int = 2): Pair<String?, LanguageOrderTest.Viewing> {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        ShadowAlertDialog.reset()
        val viewing = open(episode = episode, asks = asks, only = only, hers = listOf(asks))
        if (another) viewing.tap { it is Button && it.text == PlaybackRecovery.OTHER_LANGUAGE }
        for (step in 0 until 8) {
            if (viewing.shown() != null || ShadowAlertDialog.getLatestAlertDialog() != null) break
            val asked = viewing.asked.last()
            val out = asked.getJSONArray("failedFiles").strings()
            val voice = asked.optString("requestedAudio")
            val file = answers.firstOrNull { it.id !in out && (voice.isEmpty() || it.audio == voice) }
            viewing.answer(if (file == null) JSONObject().put("error", "no_source") else source(file, answers).apply {
                if (original != null) put("originalAudio", JSONArray().put(original))
            })
            idle()
        }
        return viewing.shown() to viewing
    }

    @Test fun aRememberedEpisodeQualityFallsBackInTheLanguageOfTheProfile() {
        val dub = File(1, 720)
        val original = File(2, 720, "ja")
        // Her dub goes before the original, and needs no word of which one that is.
        for ((files, known) in listOf(listOf(dub, original) to "ja", listOf(dub) to "ja", listOf(dub) to null)) {
            val (shown, viewing) = fallsBack(files, known)
            assertEquals("${files.size} $known", dub.url, shown)
            screens.close(viewing)
        }
    }

    /** #2703: she gave up on German. Any other language that a file says plays, and German only with nothing else left. */
    @Test fun inAnotherLanguageARememberedQualityLeavesHersForLast() {
        val english = File(2, 720, "en")
        val assumed = File(3, 720, "en", assumed = true)
        for ((files, plays) in listOf(
            listOf(english, File(4, 720)) to english,
            listOf(File(4, 720), english) to english,
            listOf(File(1, 1080), english) to english,
            listOf(assumed, File(5, 720, "fr")) to File(5, 720, "fr"),
            listOf(File(4, 720), assumed) to File(4, 720),
        )) for (known in listOf("ja", null)) {
            val case = files.map { "${it.audio} ${it.height}" } + known
            val (shown, viewing) = fallsBack(files, known, another = true)
            assertEquals("$case", "de", viewing.asked.last().getString("avoidAudio"))
            assertEquals("$case", plays.url, shown)
            screens.close(viewing)
        }
    }

    /** A profile that asks for the original gets no dub by itself, at the remembered height either, while an original is left. */
    @Test fun aDubInTheRememberedHeightWaitsForTheOriginals() {
        val dub = File(1, 1080, "en")
        val original = File(2, 720, "ja")
        for ((files, plays) in listOf(listOf(dub, original) to original, listOf(dub) to dub)) {
            val (shown, viewing) = fallsBack(files, "ja", "original")
            assertEquals("${files.size}", plays.url, shown)
            screens.close(viewing)
        }
        // One that prefers German takes the other language there.
        fallsBack(listOf(dub), "ja").let { (shown, viewing) ->
            assertEquals(dub.url, shown)
            screens.close(viewing)
        }
    }

    /** The files left for last go together: none is asked for alone, which would fetch it before it is refused. */
    @Test fun filesWithNoTurnNowAreNotAskedForOneByOne() {
        val ready = File(1, 1080, "en")
        val dubs = listOf(ready) + (2..9).map { File(it, 1080, "fr") }
        val unstated = File(2, 1080, null)
        val assumed = File(1, 1080, "en", assumed = true)
        for ((files, asks, requests) in listOf(
            Triple(listOf(ready, File(2, 1080, "fr")), "original", 2),
            Triple(dubs, "original", 2),
            // One that states no language has its own turn.
            Triple(listOf(ready, unstated), "original", 3),
            // She left German.
            Triple(listOf(assumed, File(2, 1080)), "de", 2),
        )) {
            val case = "$asks ${files.size}"
            val (shown, viewing) = fallsBack(files, "ja", asks, another = asks == "de")
            assertEquals(case, files.first().url, shown)
            val out = viewing.asked.drop(if (asks == "de") 1 else 0).map { it.getJSONArray("failedFiles").strings() }
            assertEquals("$case $out", requests, out.size)
            if (requests == 2) assertEquals(case, listOf(emptyList<String>(), emptyList()), out)
            screens.close(viewing)
        }
    }

    /** An original that may still open, or that played, is not given up for a dub: she is asked. */
    @Test fun aDubNeverTakesThePlaceOfAnOriginalThatOnlyStopped() {
        val original = File(1, 1080, "ja")
        val dub = File(2, 1080, "en")
        val listed = listOf(original, dub)
        fun stops(begins: LanguageOrderTest.Viewing.() -> Unit) {
            KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
            ShadowAlertDialog.reset()
            val viewing = open(episode = 2, asks = "original", hers = listOf("original"))
            viewing.begins()
            for (step in 0 until 4) {
                if (ShadowAlertDialog.getLatestAlertDialog() != null) break
                val out = viewing.asked.last().getJSONArray("failedFiles").strings()
                viewing.answer(listed.firstOrNull { it.id !in out }?.let { source(it, listed).known() } ?: JSONObject().put("error", "no_source"))
                idle()
                assertNotEquals(dub.url, viewing.shown())
            }
            assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
            screens.close(viewing)
        }
        stops {
            answer(source(dub, listed).known().put("failures", JSONObject().put(original.id, "file_stalled")))
            idle()
        }
        fun LanguageOrderTest.Viewing.breaks(code: Int) {
            answer(source(original, listed).known())
            idle()
            ready()
            PlayerEvents.listener.onPlayerError(PlaybackException("stopped", null, code))
            idle()
        }
        stops { breaks(PlaybackException.ERROR_CODE_DECODING_FAILED) }
        // A link that broke has its own place again, and she is asked nothing (#6036).
        ShadowAlertDialog.reset()
        val viewing = open(episode = 2, asks = "original", hers = listOf("original"))
        viewing.breaks(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        for (step in 0 until 4) {
            if (viewing.shown() == original.url) break
            viewing.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        assertEquals(original.url, viewing.shown())
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
    }

    @Test fun aRefusedDubGivesItsTurnToTheNextFile() {
        val dubs = listOf(File(1, 720, "en"), File(2, 720, "fr"))
        val original = File(3, 720, "ja")
        for ((asks, only) in listOf("original" to true, "original" to false, "de" to false)) {
            fallsBack(dubs + original, "ja", asks, only).let { (shown, viewing) ->
                assertEquals("$asks $only", original.url, shown)
                screens.close(viewing)
            }
            // With no other left, she is asked.
            fallsBack(dubs, "ja", asks, only).let { (shown, viewing) ->
                assertNull("$asks $only", shown)
                assertTrue("$asks $only", ShadowAlertDialog.getLatestAlertDialog().isShowing)
                screens.close(viewing)
            }
        }
    }

    @Test fun aRememberedEpisodeQualityFallsBackInTheOriginal() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        val file = File(4, 720, "ja")
        val viewing = open(episode = 2)
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        viewing.answer(source(file, listOf(file)).put("originalAudio", JSONArray().put("ja")))
        idle()
        assertEquals(file.url, viewing.shown())
    }

    @Test fun aDifferentHeightCannotStandInForAnUnstatedLanguageInThePickedOne() {
        val viewing = open()
        viewing.pick("1080p")
        viewing.answer(source(files[3], listOf(files[2], files[3], File(6, 1080, null))))
        idle()
        assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
        assertNull(viewing.shown())
        assertEquals(1080, kept)
    }

    /** #3844: the server reads it before it plays, so it does not get ready here. */
    @Test fun inTheQualityShePickedOneThatNamesNoLanguageIsLeftToTheServerBeforeTheOthers() {
        val listed = listOf(File(1, 1080), File(2, 1080, null), File(3, 1080, "en"), File(4, 1080, "en"), File(5, 720))
        val viewing = open()
        viewing.plays(listed[4], listed)
        viewing.pick("1080p")
        viewing.answer(source(listed[0], listed))
        idle()
        fails()
        assertTrue(viewing.beside.isEmpty())
        assertEquals(1080, viewing.asked.last().getInt("exactQuality"))
        assertEquals("""["${listed[0].id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
    }

    /**
     * The film plays in English for [how] it was asked for, by itself without it, and she leaves. The title is opened again
     * by Continuar and from the start, each with the height of that play, as the app says it, and without.
     */
    private fun leavesInEnglish(tv: Boolean, how: (LanguageOrderTest.Viewing.(List<File>) -> Unit)?, next: (LanguageOrderTest.Viewing, String) -> Unit) {
        val listed = listOf(File(1, 1080), File(2, 720, "en"), File(3, 480))
        val viewing = open(tv)
        viewing.plays(listed[if (how == null) 1 else 0], listed)
        how?.invoke(viewing, listed)
        assertEquals(listed[1].url, viewing.player().url)
        PlayerEvents.listener.onRenderedFirstFrame()
        viewing.player().seekTo(17_000)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(6))
        screens.close(viewing)
        val height = ""","resolution":720"""
        val start = ""","resume":{"position":0,"paused":false}"""
        for (more in listOf("", height, start, start + height)) open(tv, more = more).let {
            next(it, more)
            screens.close(it)
        }
    }
    private fun LanguageOrderTest.Viewing.shown() = screen().allViews.filterIsInstance<PlayerView>().singleOrNull()?.player?.url

    /** Neither what the device kept nor the height that played goes before her language (#4669). */
    private fun afterEnglishByItself(tv: Boolean) = leavesInEnglish(tv, null) { next, more ->
        assertNull(more, next.shown())
        val asked = next.asked.single()
        assertEquals("de", asked.getString("audio"))
        assertEquals("2".repeat(64), asked.getString("preferredFile"))
        assertFalse(asked.has("pickedFile"))
        assertEquals(more, "resolution" in more, asked.optInt("resolution") == 720)
        assertFalse("nobody picked that height", asked.getBoolean("pickedQuality"))
        next.answer(source(File(1, 1080)))
        idle()
        assertEquals(more, "https://fixture.test/1", next.shown())
    }
    @Test fun onThePhoneTheNextPlayAfterEnglishByItselfAsksForHersFirst() = afterEnglishByItself(false)
    @Test fun onTheTvTheNextPlayAfterEnglishByItselfAsksForHersFirst() = afterEnglishByItself(true)

    /** The row marked "só em inglês" is for one playback: the next one is in her language (#4669). */
    private fun afterTheMarkedRow(tv: Boolean) = leavesInEnglish(tv, { listed ->
        button().performClick()
        idle()
        tap { it is Button && it.text.lines().first() == "720p" && it.text.contains("só em inglês") }
        plays(listed[1], listed)
    }) { next, _ ->
        assertNull(next.shown())
        val asked = next.asked.single()
        assertEquals("de", asked.getString("audio"))
        assertFalse(asked.has("pickedFile"))
        assertFalse(asked.has("marksAudio"))
    }
    @Test fun onThePhoneTheNextPlayAfterAMarkedRowIsInHerLanguage() = afterTheMarkedRow(false)
    @Test fun onTheTvTheNextPlayAfterAMarkedRowIsInHerLanguage() = afterTheMarkedRow(true)

    /** By Continuar it starts at once, as it did; from the start the server is asked for that file. */
    private fun comesBack(next: LanguageOrderTest.Viewing, more: String) {
        if ("resume" !in more) assertEquals("https://fixture.test/2", next.shown())
        val asked = next.asked.single()
        assertTrue(asked.getBoolean("pickedFile"))
        assertEquals("2".repeat(64), asked.getString("preferredFile"))
    }
    @Test fun aVoiceShePickedByHandComesBackInTheNextPlay() = leavesInEnglish(true, { listed ->
        pickVoice("Inglês")
        plays(listed[1], listed)
    }, ::comesBack)
    @Test fun aSourceShePickedByHandComesBackInTheNextPlay() = leavesInEnglish(true, { listed ->
        tapSource(1)
        plays(listed[1], listed)
    }, ::comesBack)

    /** The card at [index] of the list. */
    private fun LanguageOrderTest.Viewing.tapSource(index: Int) {
        button().performClick()
        idle()
        tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
        screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[index].performClick()
        idle()
    }

    /** The last card of the list: the second 720p. */
    private fun LanguageOrderTest.Viewing.tapLastSource() {
        button().performClick()
        idle()
        tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
        screen().allViews.filterIsInstance<SourceCardView>().last { it.isShown }.performClick()
        idle()
    }

    /** The resolver numbers the files by the quality and the language she asked for: a tap names its file. */
    @Test fun aLanguageThatIsNotFoundLeavesTheQualityAndTheTappedSourceAsTheyWere() {
        val viewing = open()
        viewing.plays(files[3])
        viewing.pick("1080p")
        viewing.plays(files[0])
        viewing.tap { it.contentDescription == "Voz" }
        viewing.tap { it is Button && it.text.lines().first() == "Francês" }
        assertEquals("fr", viewing.asked.last().getString("requestedAudio"))
        assertFalse(viewing.asked.last().has("anyAudio"))
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        assertEquals("Francês não abriu. Continua em alemão.", viewing.told())
        assertEquals(files[0].url, viewing.player().url)
        viewing.tapLastSource()
        val asked = viewing.asked.last()
        assertTrue(asked.getBoolean("manual"))
        assertEquals(1080, asked.getInt("exactQuality"))
        assertTrue(asked.getBoolean("anyAudio"))
        assertEquals(files[4].id, asked.getString("expectedFile"))
        viewing.plays(files[4])
        assertEquals(files[4].url, viewing.player().url)
    }

    @Test fun aSourceTappedAfterAQualityThatWasNotFoundIsTheOneThatOpens() {
        val viewing = open()
        viewing.plays(files[3])
        viewing.pick("1080p")
        viewing.answer(JSONObject().put("error", "network_error"))
        idle()
        assertEquals(files[3].url, viewing.player().url)
        viewing.tapLastSource()
        assertEquals(files[4].id, viewing.asked.last().getString("expectedFile"))
        // The order of 1080p gives it a lower number than the list on the screen.
        viewing.answer(source(files[4]).put("next", 2))
        idle()
        ready()
        ready()
        assertEquals(files[4].url, viewing.player().url)
        // Another file is not the one she tapped.
        viewing.tapLastSource()
        viewing.answer(source(files[0]).put("next", 5))
        idle()
        assertEquals(files[4].url, viewing.player().url)
    }

    @Test fun theLanguageAPickLeavesIsSaidOnce() {
        // Over a German film one in English would not take over.
        val listed = listOf(File(1, 1080), File(2, 1080, "en"), File(3, 1080, "en"), File(4, 720, "en"))
        val viewing = open()
        viewing.plays(listed[3], listed)
        viewing.pick("1080p")
        viewing.answer(source(listed[0], listed))
        idle()
        fails()
        // Those in English come after it, while the film goes on.
        assertEquals(listed[3].url, viewing.player().url)
        viewing.plays(listed[1], listed)
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", viewing.told())
        assertEquals(listed[1].url, viewing.player().url)
        fails()
        viewing.plays(listed[2], listed)
        assertEquals(listed[2].url, viewing.player().url)
        assertEquals("A fonte anterior parou de carregar. Tocando: Fonte 3 · 1080p", notice())
        // Detalhes says it too, after the notice is gone.
        assertEquals("no lugar de uma fonte que parou de carregar", viewing.inPlaceOf())
    }

    private fun LanguageOrderTest.Viewing.inPlaceOf(): String? {
        tap { it.contentDescription == "Detalhes" }
        tap { it is Button && it.text.toString() == "Dados técnicos" }
        return screen().allViews.filterIsInstance<TextView>()
            .firstOrNull { it.isShown && it.text.startsWith("no lugar de") }?.text?.toString()
    }

    @Test fun aFileOfTheQualityShePickedThatDoesNotOpenIsToldByTheOneInItsPlace() {
        val viewing = open()
        viewing.plays(files[3])
        viewing.pick("1080p")
        reply(viewing, files[0])
        fails()
        viewing.plays(files[1])
        assertEquals("Tocando em 1080p.", viewing.told())
        assertEquals("no lugar de uma fonte que não abriu", viewing.inPlaceOf())
    }

    @Test fun aPickAfterASourceThatDidNotOpenIsHersAndReplacesNothing() {
        val viewing = open()
        reply(viewing, files[3])
        fails()
        viewing.pick("1080p")
        viewing.plays(files[0])
        // The title was still opening: no film went on, and the switch is told as any other.
        assertEquals("Tocando: Fonte 1 · 1080p", notice())
        assertNull(viewing.inPlaceOf())
    }

    @Test fun aQualityAboveTheCeilingOfAjustesWaitsForIt() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        assertFalse(open(cap = 720).asked.single().has("exactQuality"))
        assertEquals(1080, open().asked.single().getInt("exactQuality"))
    }
}
