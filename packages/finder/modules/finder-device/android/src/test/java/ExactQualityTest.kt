package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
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

    private fun open(tv: Boolean = false, episode: Int = 0, cap: Int = 2160): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val item = if (episode == 0) "" else
            ""","episode":{"episode":"tt905071$episode","season":2,"number":$episode,"title":"Parte $episode","code":"T2E$episode"}"""
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9050701","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "maxResolution":$cap,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}$item}""")).get()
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
        viewing.plays(files[3])
        viewing.pick("1080p")
        for (next in listOf(files[0], files[1])) {
            reply(viewing, next)
            fails()
        }
        assertEquals(1080, viewing.asked.last().getInt("exactQuality"))
        assertEquals("""["${files[0].id}","${files[1].id}"]""", viewing.asked.last().getJSONArray("failedFiles").toString())
        // The last one of 1080p is in English: it goes before any 720p, and she is told why.
        viewing.plays(files[2])
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", viewing.told())
        fails()
        // Only now those of 720p, side by side.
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
    private fun afterItBreaks(listed: List<File>, cap: Int = 2160): LanguageOrderTest.Viewing {
        val viewing = open(cap = cap)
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
        val listed = listOf(File(1, 1080), File(2, 1080, "en"), File(3, 1080, "en"), File(4, 720))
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
