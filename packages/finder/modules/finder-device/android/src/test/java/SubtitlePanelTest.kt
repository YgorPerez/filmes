package cloud.temestudo.finder

import android.app.Application
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Legenda (#2056): the web's list and its Sincronização automática. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SubtitlePanelTest {
    private val exo = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    private var tracks = Tracks.EMPTY
    private val media = object : ForwardingPlayer(exo) {
        override fun getCurrentTracks() = tracks
    }
    private val plan = FinderPlaybackPlan("en", "en", "pt-br", false, subtitleFallbacks = listOf("es"))
    private val playback = TitlePlayback(plan)
    private val legendas = "/api/legendas/${"a".repeat(32)}.vtt"
    private val subtitles = ExternalSubtitle.list(JSONArray("""[
        {"url":"$legendas","raw":"/api/legendas/${"b".repeat(32)}.vtt","synced":true,"language":"pt-BR",
         "match":"imdb","provider":"OpenSubtitles","release":"Farol.2019.1080p"},
        {"url":"/api/legendas/${"c".repeat(32)}.vtt","language":"pt-BR","match":"hash","provider":"Subdl"}]"""))

    @After fun release() = exo.release()

    private fun text(vararg formats: Format, selected: Int? = null): Tracks {
        val group = TrackGroup(*formats)
        return Tracks(listOf(Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED },
            BooleanArray(group.length) { it == selected })))
    }

    private fun format(id: String, language: String, label: String? = null) =
        Format.Builder().setId(id).setSampleMimeType("text/vtt").setLanguage(language).setLabel(label).build()

    private val formats = arrayOf(
        format("0", "en", "English SDH"),
        format("1:finder-imdb-0", "pt-BR"),
        format("2", "es"),
        format("1:finder-hash-1", "pt-BR"),
        format("3", "fr")
    )

    private fun sections() = trackSections(media, playback) {}

    private fun legendas() = sections().single { it.key == "subtitles" }

    /** The phone's remote (#3036) names an audio as Voz does on the TV (#3185). */
    @Test fun theRemoteNamesEachAudioAsVoz() {
        fun audio(language: String, label: String) = Format.Builder().setSampleMimeType("audio/ac3")
            .setLanguage(language).setLabel(label).setChannelCount(6).build()
        tracks = text(audio("ger", "AC3 5.1 @ 640 kbps"), audio("en", "Original"), audio("en", "Commentary"), selected = 1)
        val frame = org.json.JSONObject().also { LiveTracks(media).report(it) }
        assertEquals("""["Alemão","Inglês","Inglês · comentário"]""", frame.getJSONArray("audioNames").toString())
        assertEquals(2, frame.getInt("selectedAudio"))
        val voz = sections().single { it.key == "audio" }.choices.map { listOfNotNull(it.label, it.note).joinToString(" · ") }
        assertEquals(voz, List(3) { frame.getJSONArray("audioNames").getString(it) })
    }

    @Test fun legendasGroupsByLanguageHersFirstAndNumbersEachEntry() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats)
        val choices = legendas().choices
        assertEquals(listOf("Sem legendas", "Português 1", "Português 2", "Espanhol 1", "Francês 1", "Inglês 1"), choices.map { it.label })
        assertEquals(listOf(null, "Português", "Português", "Espanhol", "Francês", "Inglês"), choices.map { it.section })
        assertEquals(listOf(false, false, false, false, true, true), choices.map { it.folded })
        assertEquals(listOf(null, "do título · OpenSubtitles · Farol.2019.1080p · sincronizada automaticamente",
            "deste arquivo · Subdl", "embutida", "embutida", "embutida · English SDH"), choices.map { it.note })
        // Nothing is chosen: no synchronization to offer.
        assertNull(sections().firstOrNull { it.key == "sync" })
    }

    @Test fun anOpenSubtitlesOfferCarriesItsRequiredCreditInLegendas() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats)
        assertEquals(OPENSUBTITLES_CREDIT, legendas().credit)
        assertEquals("Subtitles provided by OpenSubtitles.com", OPENSUBTITLES_CREDIT.text)
        assertEquals("https://opensubtitles.com", OPENSUBTITLES_CREDIT.url)
    }

    @Test fun thePanelShowsTheCreditAsALinkOnThePhoneAndWithItsAddressOnTv() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats)
        fun shown(television: Boolean) = PlayerPanel(RuntimeEnvironment.getApplication(), television) {}.apply {
            open("Legenda", { sections() })
        }.allViews.filterIsInstance<TextView>().single { it.text.startsWith("Subtitles provided by") }
        val phone = shown(false)
        assertEquals("Subtitles provided by OpenSubtitles.com", phone.text.toString())
        phone.performClick()
        val opened = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        assertEquals("https://opensubtitles.com", opened.dataString)
        assertEquals("Subtitles provided by OpenSubtitles.com\nhttps://opensubtitles.com", shown(true).text.toString())
    }

    @Test fun withoutAnOpenSubtitlesOfferLegendasNamesNoCredit() {
        playback.open(media, "https://fixture.test/1", subtitles.filter { it.provider != "OpenSubtitles" })
        tracks = text(format("0", "en"), format("1:finder-hash-1", "pt-BR"))
        assertNull(legendas().credit)
    }

    @Test fun aSyncedSubtitleOffersDesfazerThenSincronizarDeNovoFromTheCurrentSecond() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 1)
        fun details() = playingFacts(PlayingDetails("4K"), media, playback).last()
        assertEquals("Português 1", details().value)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p · sincronizada automaticamente"), details().notes)
        fun sync() = sections().single { it.key == "sync" }
        fun loaded() = exo.currentMediaItem!!.localConfiguration!!.subtitleConfigurations.first().uri.toString()
        assertEquals(listOf("Desfazer", "Sincronizar de novo"), sync().choices.map { it.label })
        assertEquals("Sincronizada automaticamente", sync().note!!.lines().first())
        // The delay stepper stays, on top of the synchronization.
        assertEquals(listOf("subtitles", "sync", "delay"), sections().map { it.key }.filter { it in setOf("subtitles", "sync", "delay") })

        exo.seekTo(95_400)
        sync().choices.first().pick()
        assertEquals("$ORIGIN/api/legendas/${"b".repeat(32)}.vtt", loaded())
        assertEquals(95_400, exo.currentPosition)
        assertEquals(listOf("do título · OpenSubtitles · Farol.2019.1080p"), details().notes)
        assertEquals("No tempo original da legenda", sync().note!!.lines().first())
        assertEquals(listOf("Sincronizar de novo"), sync().choices.map { it.label })
        assertEquals("do título · OpenSubtitles · Farol.2019.1080p", legendas().choices[1].note)

        sync().choices.single().pick()
        assertEquals("$ORIGIN$legendas?desde=95", loaded())
        assertEquals(listOf("Desfazer", "Sincronizar de novo"), sync().choices.map { it.label })
    }

    @Test fun aSubtitleTheServerDidNotAlignHasNoSynchronization() {
        playback.open(media, "https://fixture.test/1", subtitles)
        tracks = text(*formats, selected = 3)
        assertNull(sections().firstOrNull { it.key == "sync" })
    }
}
