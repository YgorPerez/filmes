package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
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

/** The language of a voice she picked by hand, also one of the file in play, is the next episode's and the title's in its next play (#6156). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class KeptVoiceTest {
    @get:Rule val screens = Screens()
    @After fun noTracks() { PlayerEvents.tracks = emptyMap() }

    private val file = "a".repeat(64)
    private val other = "b".repeat(64)
    private val first = """{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}"""
    private val second = """{"episode":"tt9050714","season":2,"number":2,"title":"O Farol","code":"T2E2"}"""

    /** A play of its own activity and store, as after Finder closes. */
    private fun play(tv: Boolean = false, film: Boolean = false, profile: String = ""): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val what = if (film) """"film":"tt9000101"""" else """"film":"tt9050701","episode":$first"""
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{$what,"household":"home",
            "attendees":["bruno"],"playbackProfile":{$profile"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true}}""")).get()
    }

    private fun voice(language: String?, role: Int = 0) = Format.Builder().setSampleMimeType("audio/mp4a-latm")
        .setLanguage(language).setRoleFlags(role).build()

    /** The file at [n] has these [voices], and the one at [on] plays. */
    private fun has(n: Int, vararg voices: Format, on: Int = 0) {
        val group = TrackGroup("audio", *voices)
        PlayerEvents.tracks += "https://fixture.test/$n" to Tracks(listOf(Tracks.Group(group, false,
            IntArray(voices.size) { C.FORMAT_HANDLED }, BooleanArray(voices.size) { it == on })))
    }

    private fun source(n: Int, id: String, vararg audio: String) = JSONObject().put("url", "https://fixture.test/$n").put("next", n)
        .put("fileId", id).put("audio", JSONArray(audio.toList())).put("sources", JSONArray("[1,2]")).put("sourceDetails", JSONArray()
            .put(JSONObject().put("next", n).put("fileId", id).put("audio", JSONArray(audio.toList())))
            .put(JSONObject().put("next", 3 - n).put("fileId", if (id == file) other else file).put("audio", JSONArray("""["fr"]"""))))
        .put("nextEpisode", JSONObject(second))

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!

    /** The file at 1, in [audio], plays. */
    private fun LanguageOrderTest.Viewing.opens(vararg audio: String): LanguageOrderTest.Viewing {
        answer(source(1, file, *audio))
        idle()
        ready()
        assertEquals("https://fixture.test/1", player().url)
        return this
    }

    private fun LanguageOrderTest.Viewing.press(name: String) {
        val shown = screen().allViews.filterIsInstance<Button>().filter { it.isShown }.toList()
        // The button also says what is on or on its way: "Italiano, escolhido", "Voz: Francês, mudando".
        requireNotNull(shown.firstOrNull { (it.contentDescription ?: it.text.lines().first()).split(", ", ": ").first() == name }) {
            "$name in ${shown.map { it.contentDescription ?: it.text }}"
        }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.pick(name: String): LanguageOrderTest.Viewing {
        press("Voz")
        press(name)
        return this
    }

    /** What the next episode asks the resolver for. */
    private fun LanguageOrderTest.Viewing.next(): JSONObject {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_ENDED)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(11))
        return asked.last().also { assertEquals("tt9050714", it.getString("episodeId")) }
    }

    @Test fun phoneStartsTheNextEpisodeInAVoiceOfTheFile() = nextEpisode(false)
    @Test fun tvStartsTheNextEpisodeInAVoiceOfTheFile() = nextEpisode(true)

    private fun nextEpisode(tv: Boolean) {
        has(1, voice("de"), voice("it"))
        val viewing = play(tv).opens("de", "it").pick("Italiano")
        assertEquals("it", viewing.next().getString("requestedAudio"))
        // And the file plays its track in it.
        has(2, voice("de"), voice("it"))
        viewing.answer(source(2, other, "de", "it"))
        idle()
        ready()
        PlayerEvents.listener.onTracksChanged(viewing.player().currentTracks)
        assertEquals(listOf(1), viewing.player().trackSelectionParameters.overrides.values.single().trackIndices)
    }

    @Test fun theVoiceThatAlreadyPlaysCountsWhenShePicksIt() {
        for (tv in listOf(false, true)) {
            has(1, voice("it"), voice("de"))
            assertEquals("it", play(tv).opens("it", "de").pick("Italiano").next().getString("requestedAudio"))
        }
    }

    /** One track, which the file may not name: the panel lists what the file says. */
    @Test fun soDoesTheOnlyVoiceOfAFile() {
        for (track in listOf("it", null)) {
            has(1, voice(track))
            assertEquals(track, "it", play().opens("it").pick("Italiano").next().getString("requestedAudio"))
        }
    }

    @Test fun aVoiceThatOnlyPlayedIsNotKept() {
        has(1, voice("it"), voice("en"))
        val viewing = play().opens("it", "en")
        assertNull(viewing.kept()?.voice)
        assertEquals("de", viewing.next().getString("requestedAudio"))
    }

    private fun LanguageOrderTest.Viewing.kept() = store.lastFile("bruno", "tt9050713")

    @Test fun aCommentaryLeavesTheVoiceSheHad() {
        has(1, voice("it"), voice("en", C.ROLE_FLAG_COMMENTARY), voice("fr"))
        val viewing = play().opens("it", "en", "fr").pick("Inglês")
        assertEquals(listOf(1), viewing.player().trackSelectionParameters.overrides.values.single().trackIndices)
        assertNull(viewing.kept()?.voice)
        viewing.pick("Francês").pick("Inglês")
        assertEquals("fr", viewing.kept()?.voice)
        assertEquals("fr", viewing.next().getString("requestedAudio"))
    }

    /** Nor does it become the voice of the file that takes the place of a broken one. */
    @Test fun aCommentaryIsNotTheVoiceOfTheFileThatFollowsABrokenOne() {
        for (had in listOf(null, "it")) {
            has(1, voice("de"), voice("en", C.ROLE_FLAG_COMMENTARY), voice("it"))
            has(2, voice("de"), voice("en"), voice("it"))
            val viewing = play(film = true).opens("de", "en", "it")
            if (had != null) viewing.pick("Italiano")
            viewing.pick("Inglês")
            PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
            idle()
            viewing.answer(source(2, other, "de", "en", "it"))
            idle()
            ready()
            assertEquals("https://fixture.test/2", viewing.player().url)
            PlayerEvents.listener.onTracksChanged(viewing.player().currentTracks)
            val last = viewing.store.lastFile("bruno", "tt9000101")!!
            assertEquals(other to had, last.file to last.voice)
            val on = viewing.player().trackSelectionParameters.overrides.values.single().trackIndices.single()
            assertNotEquals("the dub, had $had", 1, on)
            screens.close(viewing)
            viewing.store.forgetLastFile("bruno", "tt9000101")
        }
    }

    @Test fun aVoiceWithNoNameEndsTheOneSheHad() {
        has(1, voice("it"), voice(null))
        val viewing = play().opens("it").pick("Italiano")
        assertEquals("it", viewing.kept()?.voice)
        viewing.pick("Idioma não informado")
        assertNull(viewing.kept()?.voice)
        assertEquals("de", viewing.next().getString("requestedAudio"))
    }

    /** She turns back to the voice that plays while another is on its way: that is a pick too. */
    @Test fun stayingInTheVoiceThatPlaysIsAPick() {
        has(1, voice("it"), voice("en"))
        val viewing = play().opens("it", "en").pick("Francês")
        assertEquals("fr", viewing.asked.last().getString("requestedAudio"))
        viewing.pick("Italiano")
        assertEquals("it", viewing.kept()?.voice)
        assertEquals("it", viewing.next().getString("requestedAudio"))
    }

    @Test fun aVoiceNoFileHadLeavesTheOneBefore() {
        has(1, voice("it"), voice("en"))
        val viewing = play().opens("it", "en").pick("Italiano").pick("Francês")
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        assertEquals("it", viewing.kept()?.voice)
        assertEquals("it", viewing.next().getString("requestedAudio"))
    }

    /** A quality on its way holds the title's last file, and gives it back when she cancels it. */
    @Test fun aVoicePickedWhileAQualityComesIsKept() {
        has(1, voice("de"), voice("it"))
        val viewing = play()
        val here = source(1, file, "de", "it")
        here.getJSONArray("sourceDetails").apply {
            getJSONObject(0).put("resolution", 1080)
            getJSONObject(1).put("resolution", 720)
        }
        viewing.answer(here)
        idle()
        ready()
        viewing.press("Qualidade")
        viewing.press("720p")
        viewing.pick("Italiano")
        viewing.answer(JSONObject().put("error", "forbidden"))
        idle()
        assertEquals("it", viewing.kept()?.voice)
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    @Test fun onlyTheseStillLimitsTheNextEpisode() {
        has(1, voice("de"), voice("it"))
        val next = play(profile = """"audioLanguages":["de","it","en"],"onlyAudioLanguages":true,""").opens("de", "it").pick("Italiano").next()
        assertEquals("""["it","de","en"]""", next.getJSONArray("acceptedAudio").toString())
    }

    @Test fun theSameTitleStartsInItLater() {
        for (tv in listOf(false, true)) {
            has(1, voice("de"), voice("it"))
            screens.close(play(tv, film = true).opens("de", "it").pick("Italiano"))
            repeat(2) {
                val again = play(tv, film = true)
                val asked = again.asked.last()
                // The file she left goes first, and the others in that voice after it.
                assertEquals(file, asked.getString("preferredFile"))
                assertTrue(asked.getBoolean("pickedFile"))
                assertEquals("it", asked.getString("audio"))
                again.opens("de", "it")
                PlayerEvents.listener.onTracksChanged(again.player().currentTracks)
                assertEquals(listOf(1), again.player().trackSelectionParameters.overrides.values.single().trackIndices)
                screens.close(again)
            }
        }
    }

    @Test fun withoutItsFileTheTitleLooksForTheVoice() {
        has(1, voice("de"), voice("it"))
        screens.close(play(film = true).opens("de", "it").pick("Italiano"))
        val again = play(film = true).opens("de", "it")
        PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
        assertEquals("it", again.asked.last().getString("requestedAudio"))
        assertFalse(again.asked.last().has("preferredFile"))
    }

    @Test fun anotherTitleDoesNotStartInItLater() {
        has(1, voice("de"), voice("it"))
        screens.close(play().opens("de", "it").pick("Italiano"))
        assertEquals("de", play(film = true).asked.last().getString("requestedAudio"))
    }

    /** Nor another film that a phone sends to the same viewing: only what she picks in it goes on to that one. */
    @Test fun anotherFilmOfTheViewingDoesNotStartInARecalledVoice() {
        has(1, voice("de"), voice("it"))
        screens.close(play(tv = true, film = true).opens("de", "it").pick("Italiano"))
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"films":[],"household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true}}""")).get()
        fun send(film: String): JSONObject {
            viewing.receive(viewing.state().put("type", "start").put("film", film))
            return viewing.asked.last().also { assertEquals(film, it.getString("film")) }
        }
        assertEquals("it", send("tt9000101").getString("audio"))
        viewing.answer(null)
        idle()
        assertEquals("de", send("tt9000102").getString("requestedAudio"))
    }

    /** The title of [film] starts in Italian, which she picked in it before. */
    private fun recalled(film: Boolean = true): LanguageOrderTest.Viewing {
        has(1, voice("de"), voice("it"))
        screens.close(play(film = film).opens("de", "it").pick("Italiano"))
        return play(film = film)
    }

    /** She turned back from the recalled voice: what comes next is in the one she turned to. */
    @Test fun afterSheTurnsBackAFileThatFailsGoesOnInTheNewVoice() {
        for (film in listOf(true, false)) {
            val viewing = recalled(film).opens("de", "it").pick("Alemão")
            PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
            idle()
            assertEquals("film $film", "de", viewing.asked.last().getString("requestedAudio"))
            screens.close(viewing)
            viewing.store.forgetLastFile("bruno", if (film) "tt9000101" else "tt9050713")
        }
    }

    @Test fun afterSheTurnsBackAPickedQualityComesInTheNewVoice() {
        val viewing = recalled()
        val here = source(1, file, "de", "it")
        here.getJSONArray("sourceDetails").apply {
            getJSONObject(0).put("resolution", 1080)
            getJSONObject(1).put("resolution", 720).put("audio", JSONArray("""["de","it"]"""))
        }
        viewing.answer(here)
        idle()
        ready()
        viewing.pick("Alemão")
        viewing.press("Qualidade")
        viewing.press("720p")
        val asked = viewing.asked.last()
        assertEquals(720, asked.getInt("exactQuality"))
        assertEquals("de", asked.getString("audio"))
    }

    /** A dub that played for lack of the kept voice is not her choice: the play after it lets another file lead. */
    @Test fun aFileWithoutTheKeptVoiceIsNotHerChoice() {
        val second = recalled()
        has(2, voice("fr"))
        for (step in 0 until 4) {
            second.answer(if (step == 0) JSONObject().put("error", "no_source") else source(2, other, "fr"))
            idle()
            if (second.screen().allViews.any { it is PlayerView && it.player != null }) break
        }
        ready()
        assertEquals("https://fixture.test/2", second.player().url)
        val last = second.store.lastFile("bruno", "tt9000101")!!
        assertEquals(other, last.file)
        assertFalse(last.picked)
        screens.close(second)
        assertFalse(play(film = true).asked.last().optBoolean("pickedFile"))
    }

    /** The list says nothing of the file's voices, and its tracks do: only one of the kept voice, or of none said, is still hers. */
    @Test fun aFileWithNoLanguageIsHersOnlyUntilItsTracksNameAnother() {
        for ((spoken, stays) in listOf(listOf("fr") to false, listOf("fr", "it") to true, listOf("fr", null) to true)) for (byHand in listOf(false, true)) {
            val second = recalled()
            // A file she chose herself stays hers, in whatever voice.
            if (byHand) second.store.saveLastFile("bruno", "tt9000101", other, true, true, "it")
            has(2, *spoken.map { voice(it) }.toTypedArray())
            for (step in 0 until 4) {
                second.answer(if (step == 0) JSONObject().put("error", "no_source") else source(2, other))
                idle()
                if (second.screen().allViews.any { it is PlayerView && it.player != null }) break
            }
            PlayerEvents.listener.onTracksChanged(second.player().currentTracks)
            ready()
            assertEquals("https://fixture.test/2", second.player().url)
            val last = second.store.lastFile("bruno", "tt9000101")!!
            assertEquals("$spoken, by hand $byHand", FinderStore.LastFile(other, stays || byHand, byHand, "it".takeIf { stays }), last)
            screens.close(second)
            assertEquals("$spoken, by hand $byHand", stays || byHand, play(film = true).also(screens::close).asked.last().optBoolean("pickedFile"))
            second.store.forgetLastFile("bruno", "tt9000101")
        }
    }

    /** Only titles count, and each leaves with its voice. */
    @Test fun aKeptVoiceTakesNoTitlesPlace() {
        val store = play().store
        fun name(n: Int) = "tt91${n.toString().padStart(5, '0')}"
        for (n in 0..200) store.saveLastFile("bruno", name(n), file, true, voice = "it")
        assertNull(store.lastFile("bruno", name(0)))
        assertEquals("it", store.lastFile("bruno", name(1))!!.voice)
        val hers = JSONObject(DeviceRecords(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }.read(DeviceRecord.LAST_FILES)!!).getJSONObject("bruno")
        assertEquals(2 * 200, hers.length())
    }

    /** Picked again by hand while the film opens, it is no longer only recalled. */
    @Test fun aRecalledVoiceSheAlsoPickedGoesOnToTheNextFilm() {
        has(1, voice("de"), voice("it"))
        screens.close(play(tv = true, film = true).opens("de", "it").pick("Italiano"))
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"films":[],"household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true}}""")).get()
        fun send(film: String): JSONObject {
            viewing.receive(viewing.state().put("type", "start").put("film", film))
            return viewing.asked.last().also { assertEquals(film, it.getString("film")) }
        }
        assertEquals("it", send("tt9000101").getString("audio"))
        viewing.pick("Italiano")
        assertEquals("it", viewing.asked.last().getString("requestedAudio"))
        viewing.answer(null)
        idle()
        assertEquals("it", send("tt9000102").getString("requestedAudio"))
    }

    /** An older app reads the title's own field, and still finds its last file there. */
    @Test fun theVoiceStaysOutOfWhatAnOlderAppReads() {
        val store = play().store
        store.saveLastFile("bruno", "tt9000101", file, true, true, "it")
        val hers = DeviceRecords(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }.read(DeviceRecord.LAST_FILES)!!
        assertEquals("$file+!", JSONObject(hers).getJSONObject("bruno").getString("tt9000101"))
        store.saveLastFile("bruno", "tt9000101", file, true)
        assertNull(store.lastFile("bruno", "tt9000101")!!.voice)
    }

    @Test fun aVoiceThatDidNotComeIsNotKept() {
        val viewing = play(film = true).pick("Japonês")
        viewing.answer(JSONObject().put("error", "no_source"))
        idle()
        viewing.opens("de")
        assertNull(viewing.store.lastFile("bruno", "tt9000101")!!.voice)
    }

    @Test fun theFileAndItsVoiceAreKeptTogether() {
        val store = play().store
        for (last in listOf(FinderStore.LastFile(file, false, false, "it"), FinderStore.LastFile(file, true, false, "pt-BR"),
                FinderStore.LastFile(file, true, true, "it"), FinderStore.LastFile(file, true, true))) {
            store.saveLastFile("bruno", "tt9000101", last.file, last.picked, last.byHand, last.voice)
            assertEquals(last, store.lastFile("bruno", "tt9000101"))
        }
    }
}
