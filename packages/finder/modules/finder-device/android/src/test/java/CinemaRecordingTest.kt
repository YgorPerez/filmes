package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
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

/** A gravação de cinema plays only when she picks it by hand, on the phone and on the TV (#4331). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class CinemaRecordingTest {
    @get:Rule val screens = Screens()
    @org.junit.After fun lets() = goesOn()
    /** A link that broke: its player asks for nothing, and the film stays where it was. */
    private fun stands() {
        PlayerEvents.held = PlayerEvents.Held(0, loading = false, state = Player.STATE_IDLE)
        PlayerEvents.at = 5_000
    }
    private fun goesOn() {
        PlayerEvents.held = null
        PlayerEvents.at = null
    }

    private val copy = "a".repeat(64)
    private val camera = "c".repeat(64)
    private val otherCamera = "d".repeat(64)

    private fun open(tv: Boolean): LanguageOrderTest.Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9000101","household":"home",
            "attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"original","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
    }

    private fun file(next: Int, id: String, height: Int, camera: Boolean) = JSONObject().put("next", next).put("fileId", id)
        .put("resolution", height).put("audio", JSONArray("[\"en\"]")).apply { if (camera) put("camera", true) }
    private val recordings get() = JSONArray().put(file(1, camera, 1080, true)).put(file(2, otherCamera, 720, true))
    private val mixed get() = JSONArray().put(file(1, camera, 1080, true)).put(file(2, copy, 720, false))
    private fun onlyRecordings(files: JSONArray) = JSONObject().put("error", "no_source").put("status", 404)
        .put("cameraOnly", true).put("sourceDetails", files)
    private fun source(next: Int, id: String, files: JSONArray) = JSONObject().put("url", "https://fixture.test/$next").put("next", next)
        .put("sources", JSONArray("[1,2]")).put("fileId", id).put("audio", JSONArray("[\"en\"]")).put("sourceDetails", files)

    private fun ViewingActivity.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun ViewingActivity.shown(text: String) = screen().allViews.filterIsInstance<TextView>().any { it.isShown && it.text.contains(text) }
    private fun ViewingActivity.button(text: String) = screen().allViews.filterIsInstance<Button>().firstOrNull { it.isShown && it.text.toString() == text }
    private fun ViewingActivity.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun LanguageOrderTest.Viewing.reply(answer: JSONObject) {
        this.answer(answer)
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun phoneOffersTheRecordingsAndPlaysTheOneShePicks() = offers(false)

    @Test fun tvOffersTheRecordingsAndPlaysTheOneShePicks() = offers(true)

    private fun offers(tv: Boolean) {
        val viewing = open(tv)
        viewing.reply(onlyRecordings(recordings))
        assertTrue(viewing.shown("Só achamos gravação de cinema deste título, com imagem e som piores. Ela só toca se você escolher."))
        assertTrue(viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
        assertNotNull(viewing.button("Fonte 1 · 1080p · gravação de cinema"))
        if (tv) assertTrue(viewing.button("Fonte 1 · 1080p · gravação de cinema")!!.hasFocus())
        assertNotNull(viewing.button("Tentar novamente"))
        viewing.button("Fonte 2 · 720p · gravação de cinema")!!.performClick()
        val asked = viewing.asked.last()
        assertTrue(asked.getBoolean("manual"))
        assertEquals(1, asked.getInt("from"))
        assertEquals(otherCamera, asked.getString("expectedFile"))
        viewing.reply(source(2, otherCamera, recordings))
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        assertEquals("https://fixture.test/2", viewing.player().url)
    }

    /** `pickedFile` alone may be only the language she chose (#4323). */
    @Test fun onlyTheRecordingShePickedItselfIsAskedForAgain() {
        val first = open(false)
        first.reply(onlyRecordings(recordings))
        first.button("Fonte 2 · 720p · gravação de cinema")!!.performClick()
        first.reply(source(2, otherCamera, recordings))
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        screens.close(first)
        val again = open(false)
        assertEquals(otherCamera, again.asked.last().getString("preferredFile"))
        assertTrue(again.asked.last().getBoolean("handPicked"))
        screens.close(again)
        val store = FinderStore(RuntimeEnvironment.getApplication()) { LanguageOrderTest.Viewing.key }
        // As the versions before this one kept it.
        store.saveLastFile("bruno", "tt9000101", otherCamera, picked = true)
        val old = open(false).asked.last()
        assertTrue(old.getBoolean("pickedFile"))
        assertFalse(old.has("handPicked"))
    }

    @Test fun afterTheCopyFailsTheRecordingIsOfferedAndNeverPreparedByItself() {
        for (tv in listOf(false, true)) for (code in listOf(PlaybackException.ERROR_CODE_DECODING_FAILED,
            PlaybackException.ERROR_CODE_IO_UNSPECIFIED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)) {
            val case = "tv $tv, $code"
            val viewing = open(tv)
            fun prepares() = viewing.beside.any { it.first.optString("expectedFile") == camera } || viewing.asked.any { it.has("manual") }
            viewing.reply(source(2, copy, mixed))
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            if (code != PlaybackException.ERROR_CODE_DECODING_FAILED) stands()
            PlayerEvents.listener.onPlayerError(PlaybackException("unplayable", null, code))
            shadowOf(Looper.getMainLooper()).idle()
            assertFalse(case, prepares())
            viewing.reply(onlyRecordings(mixed))
            // A recording is no other allowed file: the copy whose link broke has its 2 minutes first (#6036).
            if (code != PlaybackException.ERROR_CODE_DECODING_FAILED) {
                assertEquals(case, "https://fixture.test/2", viewing.player().url)
                assertNull(case, viewing.button("Fonte 1 · 1080p · gravação de cinema"))
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(125))
                assertTrue(case, viewing.shown("A conexão com a fonte caiu e não voltou. Só resta gravação de cinema"))
            } else assertTrue(case, viewing.shown("nenhuma abriu. Só resta gravação de cinema"))
            assertFalse(case, prepares())
            assertTrue(case, viewing.screen().allViews.filterIsInstance<PlayerView>().none { it.player != null })
            assertNotNull(case, viewing.button("Fonte 1 · 1080p · gravação de cinema"))
            assertNull(case, viewing.button("Fonte 2 · 720p"))
            if (tv) assertTrue(case, viewing.button("Fonte 1 · 1080p · gravação de cinema")!!.hasFocus())
            goesOn()
            // The button searches, and does not open the list.
            val asked = viewing.asked.size
            viewing.button("Tentar novamente")!!.performClick()
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(case, asked + 1, viewing.asked.size)
            screens.close(viewing)
        }
    }

    @Test fun aRecordingIsNoCandidateButTheOneShePickedBefore() {
        val data = JSONObject().put("sources", JSONArray("[1,2]")).put("sourceDetails", mixed)
        fun left(excluded: Set<String>, picked: String? = null) =
            raceCandidates(data, null, excluded, 0, null, picked = picked).map { it.getString("fileId") }
        assertEquals(listOf(copy), left(emptySet()))
        assertEquals(emptyList<String>(), left(setOf(copy)))
        assertEquals(listOf(camera), left(setOf(copy), camera))
        // Nor is it the better picture a play moves to.
        assertEquals(emptyList<JSONObject>(), betterSources(data, 2, 720, 1080, "en", emptySet(), null))
    }

    @Test fun voicesComeFromTheCopiesAlone() {
        val german = file(3, "e".repeat(64), 1080, true).put("audio", JSONArray("[\"de\"]"))
        val data = JSONObject().put("sourceDetails", mixed.put(german))
        val section = sourceAudioSection(data, listOf(1, 2, 3), 2, { emptyList() }) {}
        assertTrue(section.choices.none { it.label.contains("Alemão") })
    }
}
