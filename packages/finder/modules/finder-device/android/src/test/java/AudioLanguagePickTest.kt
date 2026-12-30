package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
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

/** The audio language picked in the player, before or during the play, is what the resolver is asked for (#2636). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class AudioLanguagePickTest {
    @get:Rule val screens = Screens()
    class Viewing : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        override val store by lazy { FinderStore(this) { key }.also { if (it.deviceToken() == null) it.pair("fixture") } }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
        companion object {
            val key: javax.crypto.SecretKey = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
        }
    }

    private val german = "d".repeat(64)
    private val english = "a".repeat(64)

    private fun open(tv: Boolean, preferred: String = "pt-BR"): Viewing {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        val intent = Intent().putExtra("viewing", """{"film":"tt9050703","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"$preferred","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        return screens.open(Viewing::class.java, intent).get()
    }

    private fun source(n: Int, file: String, vararg audio: String) = JSONObject()
        .put("url", "https://fixture.test/$n").put("next", n).put("sources", JSONArray("[1,2]"))
        .put("fileId", file).put("audio", JSONArray(audio.toList()))
        .put("sourceDetails", JSONArray()
            .put(JSONObject().put("next", 1).put("fileId", english).put("audio", JSONArray("[\"en\"]")))
            .put(JSONObject().put("next", 2).put("fileId", german).put("audio", JSONArray("[\"de\",\"en\"]"))
                .put("release", "Estacao.Norte.S01E02.DUAL.1080p.WEBRip.x265-CLARAO")))

    private fun Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().single().player!!
    private fun Viewing.reply(answer: JSONObject) {
        this.answer(answer)
        shadowOf(Looper.getMainLooper()).idle()
    }
    /** What is said of her pick, over the film. */
    private fun Viewing.told() = screen().allViews.filterIsInstance<PickNotice>().single().text.toString()
    private fun ready() = PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)

    private fun press(view: View, tv: Boolean) {
        if (tv) {
            view.requestFocus()
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                view.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER))
        } else view.performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Voz, then the language, which its one list has once (#3572). */
    private fun Viewing.pick(name: String, tv: Boolean) {
        val bar = screen().allViews.filterIsInstance<Button>()
        press(bar.single { it.contentDescription == "Voz" }, tv)
        press(screen().allViews.filterIsInstance<Button>().single { it.isShown && it.text.lines().first() == name }, tv)
    }

    @Test fun phonePicksTheLanguageBeforeTheFirstFrame() = beforePlayback(false)

    @Test fun tvPicksTheLanguageBeforeTheFirstFrame() = beforePlayback(true)

    private fun beforePlayback(tv: Boolean) {
        val viewing = open(tv)
        assertEquals("pt-BR", viewing.asked.last().getString("requestedAudio"))
        viewing.pick("Alemão", tv)
        val asked = viewing.asked.last()
        assertEquals("de", asked.getString("requestedAudio"))
        assertEquals("pt-BR", asked.getString("audio"))
        assertFalse(asked.has("manual"))
        viewing.reply(source(2, german, "de", "en"))
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
    }

    @Test fun phonePicksTheLanguageDuringPlaybackAndHearsItsTrack() = duringPlayback(false)

    @Test fun tvPicksTheLanguageDuringPlaybackAndHearsItsTrack() = duringPlayback(true)

    private fun duringPlayback(tv: Boolean) {
        val viewing = open(tv)
        viewing.reply(source(1, english, "en"))
        ready()
        viewing.pick("Alemão", tv)
        val asked = viewing.asked.last()
        assertEquals("de", asked.getString("requestedAudio"))
        assertFalse(asked.has("preferredFile"))
        viewing.reply(source(2, german, "de", "en"))
        // Ready beside the film in play, it takes its place, and then shows its own picture.
        ready()
        shadowOf(Looper.getMainLooper()).idle()
        ready()
        assertEquals("https://fixture.test/2", viewing.player().url)
        // The file's German track plays, not the plan's fallback (English).
        val audio = TrackGroup(*listOf("en", "de").map {
            Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it).build()
        }.toTypedArray())
        val group = Tracks.Group(audio, false, IntArray(2) { C.FORMAT_HANDLED }, BooleanArray(2))
        PlayerEvents.listener.onTracksChanged(Tracks(listOf(group)))
        assertEquals(listOf(1), viewing.player().trackSelectionParameters.overrides[audio]?.trackIndices)
    }

    @Test fun tvOffersHerKnownVoicesInOrderAndKeepsTheFilmWhenTheOtherFileFails() {
        val viewing = open(true, "de")
        viewing.reply(source(1, english, "en"))
        ready()
        fun buttons() = viewing.screen().allViews.filterIsInstance<Button>()
            .filter { it.isShown && it.contentDescription?.toString() in listOf("Alemão", "Inglês", "Outros") }.toList()
        assertEquals(listOf("Alemão", "Inglês", "Outros"), buttons().map { it.contentDescription.toString() })
        assertTrue(buttons()[1].isSelected)
        press(buttons().first(), true)
        assertEquals("de", viewing.asked.last().getString("requestedAudio"))
        assertTrue(viewing.told().contains("Mudando"))
        viewing.reply(JSONObject().put("error", "no_source"))
        assertEquals("Alemão não abriu. Continua em inglês.", viewing.told())
        assertTrue(buttons()[1].isSelected)
    }

    @Test fun tvCanCancelFromTheCurrentPresetAndReachBothListsThroughOthers() {
        val viewing = open(true, "de")
        viewing.reply(source(1, english, "en"))
        ready()
        fun button(label: String) = viewing.screen().allViews.filterIsInstance<Button>()
            .single { it.isShown && it.contentDescription == label }
        press(button("Alemão"), true)
        press(button("Inglês"), true)
        assertFalse(viewing.told().contains("Mudando"))
        press(button("Outros"), true)
        val panel = viewing.screen().allViews.filterIsInstance<PlayerPanel>().single()
        assertTrue(panel.isOpen)
        val words = panel.allViews.filterIsInstance<android.widget.TextView>().map { it.text.toString() }.toList()
        assertTrue(words.any { it.equals("Voz", ignoreCase = true) })
        assertTrue(words.any { it.equals("Legenda", ignoreCase = true) })
    }

    @Test fun aPickWithNoFileInTheLanguageKeepsWhatPlays() {
        val viewing = open(false)
        viewing.reply(source(1, english, "en"))
        ready()
        viewing.pick("Japonês", false)
        assertEquals("ja", viewing.asked.last().getString("requestedAudio"))
        val count = viewing.asked.size
        viewing.reply(JSONObject().put("error", "no_source"))
        assertEquals(count, viewing.asked.size)
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertEquals("Japonês não abriu. Continua em inglês.", viewing.told())
        // The pick that found nothing is dropped: the next failover asks for the profile's language again.
        PlayerEvents.listener.onPlayerError(
            androidx.media3.common.PlaybackException("unplayable", null, androidx.media3.common.PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("pt-BR", viewing.asked.last().getString("requestedAudio"))
    }

    @Test fun aFileInALanguageShePickedReopensAsHers() {
        val first = open(false)
        first.pick("Inglês", false)
        first.reply(source(2, english, "en"))
        ready()
        first.finish()
        repeat(2) {
            val again = open(false)
            assertEquals(english, again.asked.last().getString("preferredFile"))
            assertTrue(again.asked.last().getBoolean("pickedFile"))
            assertFalse(again.asked.last().has("handPicked"))
            again.reply(source(2, english, "en"))
            ready()
            again.finish()
        }
    }

    @Test fun aPickBeforeTheFirstFrameWithNoFileInItPlaysAnotherLanguage() {
        val viewing = open(false)
        viewing.pick("Japonês", false)
        viewing.reply(JSONObject().put("error", "no_source"))
        val other = viewing.asked.last()
        assertFalse(other.has("requestedAudio"))
        viewing.reply(source(1, english, "en"))
        ready()
        assertEquals("Nenhuma fonte abriu em japonês. Tocando em inglês.", ShadowToast.getTextOfLatestToast())
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    /** The only German file is tried and does not open. */
    private fun tried() = JSONObject("""{"advance":{"next":2,"fileId":"$german","reason":"no_source","remaining":0}}""")

    /** The refreshed list, with the German file that failed and nothing else in German. */
    private fun nothingNew() = JSONObject().put("sourceDetails", source(1, english, "en").getJSONArray("sourceDetails"))

    @Test fun aPickWhoseFilesAllFailKeepsWhatPlays() {
        val viewing = open(false)
        viewing.reply(source(1, english, "en"))
        ready()
        viewing.pick("Alemão", false)
        viewing.reply(tried())
        assertTrue(viewing.asked.last().getBoolean("refresh"))
        val count = viewing.asked.size
        viewing.reply(nothingNew())
        // Nothing new in German: no request for another language, and what plays goes on.
        assertEquals(count, viewing.asked.size)
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertEquals("Alemão não abriu. Continua em inglês.", viewing.told())
        // The pick is undone: the next failover asks for the profile's language.
        PlayerEvents.listener.onPlayerError(
            androidx.media3.common.PlaybackException("unplayable", null, androidx.media3.common.PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("pt-BR", viewing.asked.last().getString("requestedAudio"))
    }

    @Test fun aPickBeforeTheFirstFrameWhoseFilesAllFailPlaysAnotherLanguageAndSaysSo() {
        val viewing = open(false)
        viewing.pick("Alemão", false)
        viewing.reply(tried())
        assertTrue(viewing.asked.last().getBoolean("refresh"))
        viewing.reply(nothingNew())
        assertFalse(viewing.asked.last().has("requestedAudio"))
        viewing.reply(source(1, english, "en"))
        ready()
        assertEquals("Nenhuma fonte abriu em alemão. Tocando em inglês.", ShadowToast.getTextOfLatestToast())
        assertEquals("https://fixture.test/1", viewing.player().url)
    }
}
