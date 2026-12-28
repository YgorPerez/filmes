package cloud.temestudo.finder

import android.app.Application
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

    private class File(val n: Int, val height: Int, val audio: String? = "de", val unplayable: Boolean = false) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
        fun detail() = JSONObject().put("next", n).put("fileId", id).put("resolution", height)
            .put("audio", JSONArray(listOfNotNull(audio))).apply { if (unplayable) put("unplayable", true) }
    }

    private val files = listOf(File(1, 1080), File(2, 1080), File(3, 1080, "en"), File(4, 720), File(5, 720))
    private fun source(file: File, listed: List<File> = files): JSONObject = JSONObject().put("url", file.url).put("next", file.n)
        .put("fileId", file.id).put("audio", JSONArray(listOfNotNull(file.audio))).put("sources", JSONArray(listed.map { it.n }))
        .put("sourceDetails", JSONArray(listed.map { it.detail() }))

    private fun open(tv: Boolean = false, episode: Int = 0, cap: Int = 2160, only: Boolean = false,
                     hers: List<String> = listOf("de"), more: String = "", anime: String = ""): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode == 0) "" else
            ""","episode":{"episode":"tt905071$episode","season":2,"number":$episode,"title":"Parte $episode","code":"T2E$episode"}"""
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701","household":"home",
            "attendees":["bruno"],"playbackProfile":{$anime"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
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
    private fun LanguageOrderTest.Viewing.plays(file: File, listed: List<File> = files) {
        answer(source(file, listed))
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

    @Test fun allOfAQualityFailsBeforeTheNextOneDownAndItIsSaidOnce() {
        val viewing = open()
        viewing.pick("1080p")
        viewing.plays(files[0])
        fails()
        assertEquals(1080, viewing.asked.last().getInt("exactQuality"))
        assertEquals("""["${files[0].id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        viewing.plays(files[1])
        ShadowToast.reset()
        fails()
        // Only now those of 720p, side by side, and before the 1080p in English.
        assertEquals(listOf(files[3].id, files[4].id), viewing.beside.map { it.first.getString("expectedFile") })
        viewing.beside[0].second(source(files[3]))
        idle()
        ready()
        assertEquals(files[3].url, viewing.player().url)
        assertEquals("Nenhuma fonte em 1080p abriu. Tocando em 720p.", notice())
        ShadowToast.reset()
        fails()
        viewing.beside[1].second(source(files[4]))
        idle()
        ready()
        assertEquals(files[4].url, viewing.player().url)
        assertFalse("Nenhuma fonte em 1080p abriu" in notice().orEmpty())
        fails()
        // Nothing in German is left, and she is told why.
        viewing.plays(files[2])
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", notice())
    }

    @Test fun aHigherQualityNeverOpensOverTheFilmWhenBothCopiesOfThePickedOneFail() {
        for (height in listOf(480, 1080)) {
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

    /** The quality marked in Qualidade. */
    private fun LanguageOrderTest.Viewing.marked(): String? {
        button().performClick()
        idle()
        return screen().allViews.filterIsInstance<Button>()
            .firstOrNull { it.isShown && (it.tag as? String)?.startsWith("quality:") == true && it.text.startsWith("✓") }
            ?.text?.lines()?.first()?.removePrefix("✓  ")
    }
    private val kept get() = KeptQualities(RuntimeEnvironment.getApplication()).of("home", "bruno", "tt9050701")

    @Test fun onThePhoneAHigherQualityPlaysAndIsSaidAndMarkedWhenThePickedOneFailsAsTheTitleOpens() = goesUp(false)

    @Test fun onTheTvAHigherQualityPlaysAndIsSaidAndMarkedWhenThePickedOneFailsAsTheTitleOpens() = goesUp(true)

    private fun goesUp(tv: Boolean) {
        val listed = listOf(File(1, 720), File(2, 720), File(3, 1080))
        val viewing = open(tv)
        viewing.pick("720p")
        assertEquals(720, viewing.asked.last().getInt("exactQuality"))
        assertTrue(viewing.asked.last().getBoolean("anyAudio"))
        viewing.plays(listed[2], listed)
        assertEquals(listed[2].url, viewing.player().url)
        assertEquals("Nenhuma fonte em 720p abriu. Tocando em 1080p.", notice())
        assertEquals("Qualidade: 1080p", viewing.button().contentDescription)
        assertEquals("1080p", viewing.marked())
        // The next episode starts from what she picked.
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

    @Test fun aPickThatBreaksGoesDownWhileALowerQualityIsLeft() {
        val listed = listOf(File(1, 720), File(2, 1080), File(3, 480), File(4, 480), File(5, 1080))
        val viewing = afterItBreaks(listed)
        assertEquals(listOf(listed[2].id, listed[3].id), viewing.named)
        viewing.beside[0].second(source(listed[2], listed))
        idle()
        ready()
        assertEquals(listed[2].url, viewing.player().url)
        assertEquals("Nenhuma fonte em 720p abriu. Tocando em 480p.", notice())
    }

    /** Two copies of each, which get ready together: whose turn it is after the picked one broke. */
    private fun turnOf(vararg left: Pair<Int, String>, cap: Int = 2160, only: Boolean = false): List<Pair<Int, String?>> {
        val listed = listOf(File(1, 720)) + left.flatMap { listOf(it, it) }.mapIndexed { at, (height, audio) -> File(at + 2, height, audio) }
        val viewing = afterItBreaks(listed, cap, only)
        return viewing.named.map { id -> listed.single { it.id == id } }.map { it.height to it.audio }
    }

    /** "Sempre priorize o áudio" (#4669). */
    @Test fun aPickGoesDownAndUpInTheLanguageSheAsksForBeforeAnother() {
        fun twice(height: Int, audio: String) = listOf(height to audio, height to audio)
        val every = listOf(2160 to "en", 1080 to "en", 720 to "en", 480 to "en", 2160 to "de", 1080 to "de", 480 to "de")
        val order = listOf(480 to "de", 1080 to "de", 2160 to "de", 720 to "en", 480 to "en", 1080 to "en", 2160 to "en")
        for (spent in order.indices)
            assertEquals(twice(order[spent].first, order[spent].second), turnOf(*every.filter { it !in order.take(spent) }.toTypedArray()))
        // Ajustes leaves the 4K out, and "Só estes" the English.
        assertEquals(twice(720, "en"), turnOf(2160 to "de", 720 to "en", cap = 1080))
        assertEquals(twice(1080, "de"), turnOf(1080 to "de", 720 to "en", only = true))
        assertEquals(emptyList<Pair<Int, String?>>(), turnOf(720 to "en", only = true))
    }

    @Test fun englishThatPlayedByAccidentGivesTheTurnBackToGerman() {
        val listed = listOf(File(1, 720, "en"), File(2, 720, "en"), File(3, 480), File(4, 480))
        val viewing = afterItBreaks(listed)
        assertEquals(listOf(listed[2].id, listed[3].id), viewing.named)
        assertTrue(viewing.beside.all { it.first.getString("audio") == "de" })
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
        // The title's first request, before she picks: the second time, on purpose, with the 720p the first one kept, in
        // German.
        val before = viewing.asked.map { it.optString("requestedAudio") to it.has("exactQuality") }
        assertEquals("only=$only: before she picks", listOf("de" to only), before)
        viewing.pickVoice("Francês")
        viewing.pick("720p")
        val asked = viewing.asked.last()
        assertEquals("fr", asked.getString("requestedAudio"))
        assertEquals(720, asked.getInt("exactQuality"))
        assertFalse(asked.has("acceptedAudio"))
        viewing.plays(listed[0], listed)
        for ((at, file) in listed.drop(2).withIndex()) {
            fails()
            assertEquals(file.id, viewing.beside[at].first.getString("expectedFile"))
            viewing.beside[at].second(source(file, listed))
            idle()
            ready()
            assertEquals(file.url, viewing.player().url)
        }
        val requests = viewing.asked.size
        fails()
        // The German one is never asked for, by the app or by the server's own step.
        assertEquals("only=$only", listed.drop(2).map { it.id }, viewing.beside.map { it.first.getString("expectedFile") })
        assertEquals("only=$only", emptyList<String>(), viewing.asked.map { it.optString("expectedFile") }.filter { it.isNotEmpty() })
        if (viewing.asked.size > requests) {
            viewing.answer(JSONObject().put("error", "no_source"))
            idle()
        }
        assertTrue("only=$only: ${viewing.asked.size} requests after $requests", viewing.asked.size <= requests + 1)
        // Every request after she picked the voice, whatever it asks for.
        assertEquals("only=$only", emptyList<String>(), viewing.asked.drop(before.size).filter { it.optString("requestedAudio") != "fr" }.map { it.toString() })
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
            // English goes on being the first one, and German comes after it.
            assertEquals(listOf(listed[2].id, listed[3].id), viewing.beside.map { it.first.getString("expectedFile") })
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
    @Test fun aPickThatBreaksGoesUpWhenWhatIsLeftOfItAndBelowDoesNotPlayHere() {
        val listed = listOf(File(1, 720), File(2, 720, unplayable = true), File(3, 480, unplayable = true), File(4, 1080), File(5, 1080))
        val viewing = afterItBreaks(listed)
        assertEquals(listOf(listed[3].id, listed[4].id), viewing.named)
    }

    @Test fun aPickThatBreaksWithNothingLowerGoesUpToTheNearestUnderAjustes() {
        val listed = listOf(File(1, 720), File(2, 2160), File(3, 1440), File(4, 1080), File(5, 1080), File(6, 2160))
        val viewing = afterItBreaks(listed, cap = 1440)
        assertEquals(listOf(listed[3].id, listed[4].id), viewing.named)
        viewing.beside[0].second(source(listed[3], listed))
        idle()
        ready()
        assertEquals(listed[3].url, viewing.player().url)
        assertEquals("Nenhuma fonte em 720p abriu. Tocando em 1080p.", notice())
        assertEquals("1080p", viewing.marked())
        assertEquals(720, kept)
        // Nothing above Ajustes was named.
        assertTrue(viewing.named.none { it == listed[1].id || it == listed[5].id })
    }

    @Test fun aQualityKeptThatTheTitleOnlyHasHigherIsMarkedAsWhatPlaysAndStaysKept() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val viewing = open()
        assertEquals(720, viewing.asked.last().getInt("exactQuality"))
        assertFalse(viewing.asked.last().has("anyAudio"))
        viewing.plays(files[0], files.take(2))
        assertEquals("Sem fonte em 720p aqui. Tocando em 1080p.", notice())
        assertEquals("1080p", viewing.marked())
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
    @Test fun overAnEnglishFilmAHigherGermanFileComesBeforeThePickedQualityInEnglish() = listOf(false, true).forEach { tv ->
        val listed = listOf(File(1, 1080, "en"), File(2, 720), File(3, 2160), File(4, 1440), File(5, 720, "en"))
        val viewing = open(tv)
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        fails()
        viewing.plays(listed[3], listed)
        assertEquals(listed[3].url, viewing.player().url)
        assertEquals("Nenhuma fonte em 720p abriu. Tocando em 1440p.", viewing.told())
        // As for any pick over a film, the one that opened is stored (#3916).
        assertEquals(1440, kept)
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
    @Test fun aLowerQualityThatTookOverGoesUpToTheNearestOnceItBreaks() {
        val listed = listOf(File(1, 360), File(2, 720), File(3, 480), File(4, 2160), File(5, 2160), File(6, 1080), File(7, 1080))
        val viewing = open()
        viewing.plays(listed[0], listed)
        viewing.pick("720p")
        viewing.answer(source(listed[1], listed))
        idle()
        fails()
        viewing.plays(listed[2], listed)
        assertEquals(listed[2].url, viewing.player().url)
        assertEquals(480, kept)
        fails()
        // What is below it still comes first.
        assertEquals(480, viewing.asked.last().getInt("exactQuality"))
        assertTrue(viewing.asked.last().getBoolean("anyAudio"))
        viewing.plays(listed[0], listed)
        fails()
        assertEquals(listOf(listed[5].id, listed[6].id), viewing.named)
        assertEquals(480, kept)
    }

    @Test fun aboveAQualityKeptTheUsualOrderHolds() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 720)
        val listed = listOf(File(1, 720), File(2, 2160), File(3, 1440), File(4, 1080), File(5, 720, "en"))
        val viewing = open()
        viewing.plays(listed[0], listed)
        fails()
        // As the server numbers them, and not from the nearest up.
        assertEquals(listOf(listed[1].id, listed[2].id, listed[3].id), viewing.named)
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
        // Kept, it goes down before it leaves her language.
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

    @Test fun aQualityKeptButOnlyInAnotherLanguageIsSaidAndCanBePicked() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        val viewing = open()
        val listed = listOf(files[2], files[3])
        viewing.plays(files[3], listed)
        assertEquals("1080p aqui só em outro idioma. Tocando em 720p.", notice())
        viewing.button().performClick()
        idle()
        assertTrue(viewing.screen().allViews.filterIsInstance<Button>().any { it.isShown && it.text.contains("1080p\nsó em inglês") })
        viewing.tap { it is Button && it.text.contains("só em inglês") }
        ShadowToast.reset()
        viewing.plays(files[2], listed)
        assertEquals(files[2].url, viewing.player().url)
        // She knew: nothing is said of the language, and hers is not looked for.
        assertEquals("Tocando em 1080p.", viewing.told())
        assertTrue(viewing.beside.isEmpty())
    }

    /** #3844: a file that names no language may have hers. */
    @Test fun aQualityKeptOfASourceThatNamesNoLanguageIsNotOnlyInAnother() {
        KeptQualities(RuntimeEnvironment.getApplication()).keep("home", "bruno", "tt9050701", 1080)
        val viewing = open()
        viewing.plays(files[3], listOf(files[2], files[3], File(6, 1080, null)))
        assertEquals("Nenhuma fonte em 1080p abriu. Tocando em 720p.", notice())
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

    /** An anime keeps a voice for the show (#4203): the one she picks, and not the language of that row. */
    private fun markedInAnAnime(tv: Boolean) {
        val listed = listOf(File(1, 1080, "pt"), File(2, 720, "en"), File(3, 480, "pt"))
        val viewing = open(tv, episode = 1, more = ""","details":{"title":"Anime","anime":true}""", anime = """"animeAudio":"dubbed",""")
        assertEquals("pt", viewing.asked.single().getString("audio"))
        viewing.plays(listed[0], listed)
        viewing.button().performClick()
        idle()
        viewing.tap { it is Button && it.text.lines().first() == "720p" && it.text.contains("só em inglês") }
        assertEquals("en", viewing.asked.last().getString("audio"))
        viewing.answer(source(listed[1], listed).put("nextEpisode",
            JSONObject("""{"episode":"tt9050712","season":2,"number":2,"title":"Parte 2","code":"T2E2"}""")))
        idle()
        repeat(2) { ready() }
        assertEquals(listed[1].url, viewing.player().url)
        val voices = RuntimeEnvironment.getApplication().getSharedPreferences("anime-audio", android.content.Context.MODE_PRIVATE)
        assertTrue(voices.all.isEmpty())
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        assertEquals("tt9050712", viewing.asked.last().getString("episodeId"))
        assertEquals("pt", viewing.asked.last().getString("audio"))
        viewing.plays(listed[0], listed)
        viewing.pickVoice("Inglês")
        assertTrue("en" in voices.all.values)
    }
    @Test fun onThePhoneAMarkedRowKeepsNoVoiceForAnAnime() = markedInAnAnime(false)
    @Test fun onTheTvAMarkedRowKeepsNoVoiceForAnAnime() = markedInAnAnime(true)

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
        button().performClick()
        idle()
        tap { it.contentDescription?.startsWith("Ver todas as fontes") == true }
        screen().allViews.filterIsInstance<SourceCardView>().filter { it.isShown }.toList()[1].performClick()
        idle()
        plays(listed[1], listed)
    }, ::comesBack)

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
