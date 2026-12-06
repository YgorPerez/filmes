// The content path across kinds (#509, map #460 decision 6): a Série de TV
// has the Wikidata edges of a film plus its creator (`criador`), and film
// Notas seed shows and show Notas seed films through the entities they
// share.
//
// In the fixture (LEIAME, "Séries de TV"): O Vale Calado has Ana Ruiz as a
// writer and Rita Lobo in the cast, like O Farol de Areia and Ponte Aérea,
// which Bruno rated; Leo Matos created Vila Serena and Estação Norte; Nina
// Teles is in the cast of Vila Serena and of Pequenos Milagres, a film.
// Rita Lobo is outside O Vale Calado's first 3 IMDb credits.

import { describe, expect, test } from 'vite-plus/test'
import { filmReason, importImdb } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, evidenceOf, film } from './support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const sortedRows = <T>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (String(a) < String(b) ? -1 : 1))

/** Vera gives Vila Serena a 10 (a 5, a strong seed). */
const veraRatesVilaSerena = (fixture: Fixture) =>
  fixture.ok(
    importImdb({
      person: 'vera',
      original: 'ratings.csv',
      content: new TextEncoder().encode(
        'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n' +
          'tt9050701,10,2025-03-01,Vila Serena,Vila Serena,https://www.imdb.com/title/tt9050701/,TV Series,8.4,45,2019,Drama,52000,2019-03-01,\n',
      ),
      author: AUTHOR,
    }),
  )

describe('the content path across kinds', () => {
  test('film Notas reach a show through its writer and its cast, the supporting cast at most weak', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      count: 10,
      kind: 'show',
    })

    expect(sortedRows(evidenceOf(out, 'O Vale Calado', 'bruno'))).toEqual([
      [
        'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
        'weak',
        'metadata',
        0.15,
      ],
      [
        'deu 10 de 10 a O Farol de Areia (2012), também escrito por Ana Ruiz',
        'moderate',
        'rating',
        0.3915,
      ],
      [
        'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
        // Outside the show's first 3 IMDb credits: weak at most.
        'weak',
        'rating',
        // 0.5 × 0.3, ×0.7528 for the 4.5 of 2024-11-02.
        0.1129,
      ],
      [
        'escrito por Ana Ruiz, como 1 filme a que deu nota alta: O Farol de Areia (2012)',
        'weak',
        'metadata',
        0.24,
      ],
    ])
  })

  test('the creator links a show Nota to another show, up to strong', async () => {
    const fixture = useFixture()
    await veraRatesVilaSerena(fixture)
    const out = await engineRecommendation(fixture, {
      attendees: ['vera'],
      count: 10,
      kind: 'show',
    })

    expect(sortedRows(evidenceOf(out, 'Estação Norte', 'vera'))).toEqual([
      [
        'criada por Leo Matos, como 1 série a que deu nota alta: Vila Serena (2019)',
        'weak',
        'metadata',
        0.3,
      ],
      [
        'deu 10 de 10 a Vila Serena (2019), também criada por Leo Matos',
        'strong',
        'rating',
        // 1.0 × 1.0, ×0.7876 for the 5 of 2025-03-01.
        0.7876,
      ],
      // Vera watched two episodes of Estação Norte (#513), so it is Já visto.
      ['já viu', 'strong', 'stated', -3],
    ])
    expect(filmReason(film(out, 'Estação Norte').evidence)).toEqual({
      kind: 'entity',
      name: 'Leo Matos',
      people: ['vera'],
    })
  })

  test('a show Nota reaches a film through a shared actor', async () => {
    const fixture = useFixture()
    await veraRatesVilaSerena(fixture)
    const out = await engineRecommendation(fixture, {
      attendees: ['vera'],
      count: 100,
    })

    expect(sortedRows(evidenceOf(out, 'Pequenos Milagres', 'vera'))).toEqual([
      [
        'com Nina Teles no elenco, como 1 série a que deu nota alta: Vila Serena (2019)',
        'weak',
        'metadata',
        0.15,
      ],
      [
        'deu 10 de 10 a Vila Serena (2019), também com Nina Teles',
        'moderate',
        'rating',
        0.2363,
      ],
    ])
  })
})
