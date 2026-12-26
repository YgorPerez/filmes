package cloud.temestudo.finder

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The film the player tells (#2057). What Detalhes says of it is in DetailsPanelTest. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlayerDetailsTest {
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
    }
}
