package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import android.widget.TextView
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
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A file whose tracks lacked the language asked for is left for last in the next plays (#4865). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class RememberedLanguageTest {
    @get:Rule val screens = Screens()

    private val mislabeled = "b".repeat(64)
    private val german = "d".repeat(64)
    private val english = "a".repeat(64)

    /** A play of its own activity and store, as after Finder closes. */
    private fun play(film: String = "tt9000101", audio: String = "de", tv: Boolean = false, more: String = "",
                     profile: String = ""): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"$film",
            "household":"home","attendees":["bruno"],$more"playbackProfile":{$profile"preferredAudioLanguage":"$audio",
            "fallbackAudioLanguage":"en","subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true}}""")).get()
    }

    private fun listed(next: Int, file: String, vararg audio: String) =
        JSONObject().put("next", next).put("fileId", file).put("audio", JSONArray(audio.toList()))

    /** The server's list: the mislabeled file leads it, and another is said to be in German too. */
    private val list get() = JSONArray().put(listed(1, mislabeled, "de")).put(listed(2, german, "de")).put(listed(3, english, "en"))

    private fun source(n: Int, file: String, audio: String, files: JSONArray = list) = JSONObject()
        .put("url", "https://fixture.test/$n").put("next", n).put("fileId", file).put("audio", JSONArray().put(audio))
        .put("sources", JSONArray(List(files.length()) { files.getJSONObject(it).getInt("next") })).put("sourceDetails", files)

    private val nothing get() = JSONObject().put("error", "no_source")

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun LanguageOrderTest.Viewing.reply(answer: JSONObject) {
        this.answer(answer)
        idle()
    }
    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.url() = screen().allViews.filterIsInstance<PlayerView>().singleOrNull()?.player?.url
    private fun LanguageOrderTest.Viewing.shown(text: String) =
        screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains(text) }
    private fun LanguageOrderTest.Viewing.excluded() =
        asked.last().getJSONArray("failedFiles").let { files -> List(files.length()) { files.getString(it) } }

    /** The player read the file's tracks, and their languages. */
    private fun tracks(vararg audio: String) {
        PlayerEvents.listener.onTracksChanged(Tracks(audio.map {
            Tracks.Group(TrackGroup(it, Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it).build()),
                false, intArrayOf(C.FORMAT_HANDLED), booleanArrayOf(true))
        }))
        idle()
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }

    /** A play that gave the mislabeled file up for its language. */
    private fun gaveUp(tv: Boolean = false) {
        val viewing = play(tv = tv)
        viewing.reply(source(1, mislabeled, "de"))
        assertEquals("https://fixture.test/1", viewing.url())
        tracks("en")
        assertNull(viewing.url())
        screens.close(viewing)
    }

    @Test fun phoneDoesNotOpenItInTheNextPlay() = leftOut(false)
    @Test fun tvDoesNotOpenItInTheNextPlay() = leftOut(true)

    private fun leftOut(tv: Boolean) {
        gaveUp(tv)
        val again = play(tv = tv)
        assertEquals(listOf(mislabeled), again.excluded())
        assertEquals("de", again.asked.last().getString("requestedAudio"))
        again.reply(source(2, german, "de"))
        tracks("de")
        ready()
        assertEquals("https://fixture.test/2", again.url())
    }

    /** The title's list is not known yet: the server still leads with it, and it does not open. */
    @Test fun theServersFirstAnswerDoesNotOpenItEither() {
        gaveUp()
        val another = play(film = "tt9000777")
        assertEquals(emptyList<String>(), another.excluded())
        another.reply(source(1, mislabeled, "de"))
        assertNull(another.url())
        assertEquals(listOf(mislabeled), another.excluded())
        assertEquals("de", another.asked.last().getString("requestedAudio"))
    }

    @Test fun anotherLanguageStillOpensIt() {
        gaveUp()
        val again = play(audio = "en")
        assertEquals(emptyList<String>(), again.excluded())
        again.reply(source(1, mislabeled, "en"))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/1", again.url())
    }

    @Test fun oneShePickedByHandStillOpens() {
        gaveUp()
        FinderStore(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }
            .saveLastFile("bruno", "tt9000101", mislabeled, picked = true)
        val again = play()
        assertEquals(mislabeled, again.asked.last().getString("preferredFile"))
        assertEquals(emptyList<String>(), again.excluded())
        again.reply(source(1, mislabeled, "de"))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/1", again.url())
    }

    @Test fun withNoOtherFileItPlaysWithoutAnError() {
        gaveUp()
        val again = play()
        again.reply(nothing)
        // First the ones in any other language.
        assertFalse(again.asked.last().has("requestedAudio"))
        assertEquals(listOf(mislabeled), again.excluded())
        again.reply(nothing)
        assertEquals(emptyList<String>(), again.excluded())
        assertTrue(again.shown("Procurando"))
        again.reply(source(1, mislabeled, "de", JSONArray().put(listed(1, mislabeled, "de"))))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/1", again.url())
    }

    /**
     * Real-Debrid refuses the files that name no language, and the server ends that search after six of them (#4864).
     * The play goes on as when the language runs out: one refresh, then the next language, and no error.
     */
    private fun goesOnAfterTheSearchEnds(viewing: LanguageOrderTest.Viewing) {
        val unstated = List(12) { "%02d".format(it).repeat(32) }
        val files = JSONArray().put(listed(1, mislabeled, "de"))
        unstated.forEachIndexed { i, file -> files.put(listed(i + 2, file)) }
        files.put(listed(14, english, "en"))
        unstated.take(6).forEachIndexed { i, file ->
            assertEquals("de", viewing.asked.last().getString("requestedAudio"))
            viewing.reply(JSONObject().put("sourceDetails", files).put("sources", JSONArray(List(14) { it + 1 }))
                .put("advance", JSONObject().put("fileId", file).put("next", i + 2).put("reason", "file_restricted").put("remaining", 11 - i)))
        }
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        viewing.reply(nothing)
        assertTrue(viewing.asked.last().getBoolean("refresh"))
        assertTrue(viewing.shown("Atualizando fontes para áudio em Alemão"))
        viewing.reply(JSONObject().put("sourceDetails", files))
        val other = viewing.asked.last()
        assertFalse(other.has("requestedAudio") || other.has("refresh"))
        viewing.reply(source(14, english, "en", files))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/14", viewing.url())
    }

    @Test fun theNextLanguagePlaysWhenTheServerEndsTheSearch() {
        gaveUp()
        val again = play()
        assertEquals(listOf(mislabeled), again.excluded())
        goesOnAfterTheSearchEnds(again)
    }

    @Test fun theNextLanguagePlaysThenWithNothingRememberedToo() {
        val viewing = play("tt9000806")
        assertEquals(emptyList<String>(), viewing.excluded())
        // The one said to have it is refused too.
        viewing.reply(JSONObject().put("advance", JSONObject().put("fileId", mislabeled).put("next", 1)
            .put("reason", "file_restricted").put("remaining", 13)))
        goesOnAfterTheSearchEnds(viewing)
    }

    /** No other was said to have it, so it played: her last file is no worse than the others without the language. */
    @Test fun oneThatPlayedAnywayComesBackOnceTheLanguageRanOut() {
        val only = JSONArray().put(listed(1, mislabeled, "de")).put(listed(3, english, "en"))
        val viewing = play()
        viewing.reply(source(1, mislabeled, "de", only))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/1", viewing.url())
        screens.close(viewing)
        val again = play()
        assertEquals(listOf(mislabeled), again.excluded())
        assertEquals("de", again.asked.last().getString("requestedAudio"))
        again.reply(nothing)
        assertEquals(mislabeled, again.asked.last().getString("preferredFile"))
        assertEquals(emptyList<String>(), again.excluded())
    }

    /** It had its turn in this very play: the end is said at once. */
    @Test fun thePlayThatGaveItUpDoesNotAskForItAgain() {
        val viewing = play("tt9000805")
        viewing.reply(source(1, mislabeled, "de"))
        tracks("en")
        while (viewing.asked.last().has("requestedAudio")) viewing.reply(nothing)
        val asked = viewing.asked.size
        viewing.reply(nothing)
        assertEquals(asked, viewing.asked.size)
    }

    private fun breaks() {
        PlayerEvents.listener.onPlayerError(PlaybackException("decoder", null, PlaybackException.ERROR_CODE_DECODING_FAILED))
        idle()
    }

    /** Buffering for ever: once tried again in place, then given up. */
    private fun stalls() {
        PlayerEvents.at = 5_000L
        PlayerEvents.held = PlayerEvents.Held(0, state = Player.STATE_BUFFERING)
        repeat(100) { shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(500)) }
        PlayerEvents.at = null
        PlayerEvents.held = null
        idle()
    }

    /** The only other file, in another language, opened with none after it, and [ends]. The remembered one has its turn, once. */
    private fun comesBackAfter(ends: () -> Unit) {
        gaveUp()
        val two = JSONArray().put(listed(1, mislabeled, "de")).put(listed(3, english, "en"))
        val again = play()
        again.reply(nothing)
        again.reply(source(3, english, "en", two).put("remaining", 0))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/3", again.url())
        ends()
        assertEquals(listOf(english), again.excluded())
        assertTrue(again.shown("Tentando fonte compatível"))
        again.reply(source(1, mislabeled, "de", two).put("remaining", 0))
        tracks("en")
        ready()
        assertEquals("https://fixture.test/1", again.url())
        val asked = again.asked.size
        breaks()
        assertEquals(asked, again.asked.size)
        assertNull(again.url())
    }

    @Test fun itComesBackWhenTheLastOtherFileBreaks() = comesBackAfter(::breaks)
    @Test fun itComesBackWhenTheLastOtherFileStalls() = comesBackAfter(::stalls)

    /** The server answers with a file already given up: that is no file either. */
    @Test fun itComesBackWhenTheServerHasOnlyFilesGivenUp() {
        gaveUp()
        val again = play()
        again.reply(nothing)
        again.reply(source(1, mislabeled, "de"))
        assertEquals(emptyList<String>(), again.excluded())
    }

    /** A play that asks for the original, in a title whose original nobody knows: "Só estes", when [only], leaves German and English. */
    private fun ofHers(film: String = "tt9000101", only: Boolean = true) = play(film, audio = "original", profile =
        """"audioLanguages":["original","de","en"],"onlyAudioLanguages":$only,""")

    /** None of the languages of the file that opened is hers. */
    private fun LanguageOrderTest.Viewing.refusesIt() {
        reply(source(1, mislabeled, "de"))
        assertEquals("https://fixture.test/1", url())
        tracks("fr")
        assertNull(url())
    }

    /** The server has no other file, however often it is asked: what the screen says then. */
    private fun LanguageOrderTest.Viewing.ends(): List<String> {
        var before = 0
        while (asked.size > before) {
            assertTrue("It asks for ever", asked.size < 12)
            before = asked.size
            reply(nothing)
        }
        return screen().allViews.filterIsInstance<TextView>().filter { it.isShown }.map { it.text.toString() }.toList()
    }

    @Test fun oneWithNoneOfHersIsLeftForLastWhenNobodyKnowsTheOriginal() {
        ofHers().run { refusesIt(); screens.close(this) }
        val again = ofHers()
        assertFalse(again.asked.last().has("requestedAudio"))
        assertEquals(listOf(mislabeled), again.excluded())
        again.reply(source(2, german, "de"))
        tracks("de")
        ready()
        assertEquals("https://fixture.test/2", again.url())
    }

    @Test fun oneWithNoneOfHersComesBackOnceAndThePlayEndsAsBefore() {
        val first = ofHers()
        first.refusesIt()
        val end = first.ends()
        assertTrue(end.isNotEmpty())
        screens.close(first)
        val again = ofHers()
        assertEquals(listOf(mislabeled), again.excluded())
        again.reply(nothing)
        assertEquals(emptyList<String>(), again.excluded())
        again.refusesIt()
        assertEquals(listOf(mislabeled), again.excluded())
        assertEquals(end, again.ends())
    }

    @Test fun oneThatLacksOnlySomeOfHersIsNotLeftForLast() {
        gaveUp()
        assertEquals(emptyList<String>(), ofHers().excluded())
    }

    @Test fun withoutOnlyHersAnUnknownOriginalLeavesNoneForLast() {
        ofHers().run { refusesIt(); screens.close(this) }
        assertEquals(emptyList<String>(), ofHers(only = false).excluded())
    }

    /** Her last file has none of hers either; one she picked by hand opens. */
    @Test fun onlyAPickedFileWithNoneOfHersOpensFirst() {
        ofHers().run { refusesIt(); screens.close(this) }
        val store = FinderStore(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }
        store.saveLastFile("bruno", "tt9000101", mislabeled, picked = false)
        ofHers().run { assertEquals(listOf(mislabeled), excluded()); screens.close(this) }
        store.saveLastFile("bruno", "tt9000101", mislabeled, picked = true)
        assertEquals(emptyList<String>(), ofHers().excluded())
    }

    /** What the next play of the title leaves out, after one in which [happens] with the file open. */
    private fun afterwards(film: String, more: String = "", happens: () -> Unit): List<String> {
        val viewing = play(film, more = more)
        viewing.reply(source(1, mislabeled, "de"))
        happens()
        screens.close(viewing)
        return play(film).excluded()
    }

    @Test fun aFileThatBreaksIsNotRemembered() = assertEquals(emptyList<String>(), afterwards("tt9000801") {
        PlayerEvents.listener.onPlayerError(PlaybackException("timeout", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT))
        idle()
    })

    @Test fun aTrackThatDoesNotNameItsLanguageIsNotRemembered() =
        assertEquals(emptyList<String>(), afterwards("tt9000802") { tracks("en", "und") })

    @Test fun aVideoOfAnotherLengthIsNotRemembered() {
        // The simulated video has one minute.
        val viewing = play("tt9000803")
        viewing.reply(source(1, mislabeled, "de").put("details", JSONObject().put("duration", "2h00")))
        tracks("en")
        assertNull(viewing.url())
        screens.close(viewing)
        assertEquals(emptyList<String>(), play("tt9000803").excluded())
    }

    /** The oldest leave first, and only ids and languages are kept. */
    @Test fun theMemoryIsBounded() {
        val context = RuntimeEnvironment.getApplication()
        val memory = SetAsideFiles(context)
        val files = List(301) { "%064x".format(it) }
        for (file in files) memory.add(file, listOf("de"))
        memory.listed("tt9000804", JSONObject().put("sourceDetails", JSONArray(files.map { JSONObject().put("fileId", it) })))
        assertEquals(files.drop(1).toSet(), SetAsideFiles(context).of("tt9000804", "de-AT"))
        assertEquals(emptySet<String>(), memory.of("tt9000804", "en"))
        val saved = context.getSharedPreferences("set_aside_files", 0).all.values.joinToString("\n")
        assertTrue(saved.lines().all { it.matches(Regex("[a-f0-9]{64} [a-z]{3}")) })
    }
}
