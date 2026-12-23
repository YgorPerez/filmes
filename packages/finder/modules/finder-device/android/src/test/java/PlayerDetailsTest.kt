package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The ports of `playingDetails` (source-details.test.ts) and of the film the player tells (#2057). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlayerDetailsTest {
    private val sourceDetails = JSONArray("""[
        {"next":1,"resolution":1080,"release":"A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.x264","codec":"H.264","size":2995739771,
         "audio":["pt-BR","en"],"channels":"5.1","addons":["torrentio"]},
        {"next":2,"resolution":2160,"release":"Night.of.the.Living.Dead.1968.2160p.REMUX.HDR10.DV.H265","codec":"HEVC",
         "hdr":["DV","HDR10"],"size":95100000000,"audio":["en"],"addons":["torrentio","mediafusion"]}]""")

    @Test fun detalhesTellsTheSourceInPlayPictureSizeProviderReleaseAndAudio() {
        assertEquals(PlayingDetails("Fonte 2 · 4K · HEVC · DV · HDR10 · 88,6 GB", "Torrentio + MediaFusion",
            "Night.of.the.Living.Dead.1968.2160p.REMUX.HDR10.DV.H265", "Inglês"), playingDetails(sourceDetails, 2))
        assertEquals(PlayingDetails("Fonte 1 · 1080p · H.264 · 2,8 GB", "Torrentio",
            "A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.x264", "Português e Inglês 5.1"), playingDetails(sourceDetails, 1))
    }

    @Test fun aSourceTheServerSaidNothingOfIsItsNumber() {
        assertEquals(PlayingDetails("Fonte 2"), playingDetails(null, 2))
    }

    @Test fun theFilmIsTheServersElseTheHomesCard() {
        val card = JSONObject("""{"title":"Maré","year":2015,"runtimeMinutes":98,"genres":["Drama"],"imdbRating":7.94,"synopsis":null}""")
        assertEquals(FilmFacts("Maré Baixa", 2015, "1h38", listOf("Drama"), imdbRating = 7.94),
            FilmFacts.of("Maré Baixa", null, card))
        assertEquals(listOf("IMDb 7,9"), FilmFacts.of("Maré Baixa", null, card).ratings)
        assertEquals("45min", durationLabel(45))
        val server = FilmFacts.of("Maré Baixa", JSONObject("""{"year":2015,"duration":"1h38","genres":["Drama","Romance"],
            "ageRating":"L","directors":[{"name":"Helena Prado"}],"cast":[],"score":{"predicted":true,"text":"8,5"},
            "evidence":"dirigido por Helena Prado","synopsis":null,"imdbRating":null}"""), card)
        assertEquals(Score(true, "8,5"), server.score)
        assertEquals(listOf("Nota prevista: 4,5 de 5 estrelas"), server.ratings)
        assertEquals("2015 · 1h38", server.facts)
        assertEquals(listOf("Helena Prado"), server.directors)
        assertEquals(null, server.synopsis)
        // Detalhes puts the Nota prevista in the mark's ink.
        val ratings = filmFacts(server, null).single { it.value.startsWith("Nota") }
        assertEquals(0 until "Nota prevista: 4,5 de 5 estrelas".length, ratings.mark)
    }
}
