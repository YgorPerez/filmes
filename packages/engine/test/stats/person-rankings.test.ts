// The rankings of the Estatísticas (#615, map #586): genres, countries,
// languages and crew of her films, most watched and highest rated, with
// the films behind each. Bruno's are counted by hand in
// tests/fixture/LEIAME.md ("Estatísticas").
import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personCreate,
  personSeen,
  personStats,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const labels = (items: ReadonlyArray<{ readonly label: string }>) =>
  items.map((item) => item.label)

describe('personStats rankings', () => {
  test('directors: most watched by count, highest rated by mean of 3+ rated films', async () => {
    const fixture = useFixture()

    const { crew } = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    expect(crew.directors.mostWatched.map((d) => [d.label, d.films])).toEqual([
      ['Helena Prado', 3],
      ['Caio Brandão', 2],
      ['Marta Quintal', 2],
      ['Otávio Lins', 2],
      ['Rui Tavares', 2],
    ])
    // Otávio Lins has 2 rated films: in most watched, out of highest rated.
    expect(crew.directors.highestRated).toEqual([
      {
        key: 'Q9000001',
        label: 'Helena Prado',
        films: 3,
        rated: 3,
        // 10, 9 and 8 of 10.
        mean: 9,
        titles: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 10,
          },
          { filmId: 'tt9000102', title: 'Maré Baixa', year: 2015, rating: 9 },
          {
            filmId: 'tt9000103',
            title: expect.any(String),
            year: expect.any(Number),
            rating: 8,
          },
        ],
      },
    ])
  })
  test("cast: an actor outside the first 3 IMDb credits doesn't count where IMDb credits the film", async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    // Rita Lobo is in all three: Ponte Aérea has no IMDb credits, she is
    // 2nd in Voo Noturno and out of the first 3 of Escala em Lisboa.
    for (const film of ['tt9000201', 'tt9001902', 'tt9003501'])
      await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))

    const { crew } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(crew.cast.mostWatched.map((a) => [a.label, a.films])).toEqual([
      ['Rita Lobo', 2],
    ])
    expect(crew.cast.mostWatched[0]?.titles.map((f) => f.filmId)).toEqual([
      'tt9000201',
      'tt9001902',
    ])
    expect(crew.cast.highestRated).toEqual([])
  })
  test("genres, countries and languages: Bruno's, in Portuguese", async () => {
    const fixture = useFixture()

    const { genres, countries, languages } = await fixture.ok(
      personStats({ person: 'bruno', period: 'all' }),
    )

    // Drama in 101, 102 and 103; Romance in 102; Crime in 103.
    expect(genres.mostWatched.map((g) => [g.label, g.films])).toEqual([
      ['Drama', 3],
      ['Crime', 1],
      ['Romance', 1],
    ])
    expect(genres.highestRated.map((g) => [g.key, g.mean])).toEqual([
      ['Drama', 9],
    ])
    // Brasil in 101, 102 and 402 (10, 9, 8); Portugal in 401 and 402.
    expect(countries.mostWatched.map((c) => [c.label, c.films])).toEqual([
      ['Brasil', 3],
      ['Portugal', 2],
    ])
    expect(labels(countries.highestRated)).toEqual(['Brasil'])
    // Português in 101, 102, 103 and 301 (10, 9, 8, 8); inglês in 201,
    // 202 and 401 (9, 8, 10); espanhol in 301.
    expect(languages.mostWatched.map((l) => [l.label, l.films])).toEqual([
      ['português', 4],
      ['inglês', 3],
      ['espanhol', 1],
    ])
    expect(languages.highestRated.map((l) => [l.label, l.mean])).toEqual([
      ['inglês', 9],
      ['português', 8.75],
    ])
  })
  test('most watched films: each film once and each Reprise again, from 2 viewings', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    // O Farol de Areia three times, Maré Baixa once with Rewatch=Yes and
    // Cidade de Vidro once.
    const diary =
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
      '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
      '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
      '2024-04-06,O Farol de Areia,2012,https://boxd.it/d4,,,,2024-04-05\n' +
      '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
      '2024-03-12,Cidade de Vidro,2018,https://boxd.it/d5,,,,2024-03-12\n'
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: zipOf([['diary.csv', diary]]),
        author: AUTHOR,
      }),
      { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
    )

    const { mostWatchedFilms } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(mostWatchedFilms).toEqual([
      {
        filmId: 'tt9000101',
        title: 'O Farol de Areia',
        year: 2012,
        rating: 9,
        viewings: 3,
      },
      {
        filmId: 'tt9000102',
        title: 'Maré Baixa',
        year: 2015,
        rating: 4,
        viewings: 2,
      },
    ])
  })
})
