// The Retrospectiva [year in review] of a Pessoa (#624, map #586): her year
// told as a story, from her Assistidas of the year and the Sessions she was
// among the Presentes of. Offered for a past year always, and for the
// current one from December 1st.

import { expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personCreate,
  recommendSession,
  recordFeedback,
  yearInReview,
  yearsInReview,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}
const DECEMBER: Vars = { FILMES_HOJE: '2026-12-02' }

/** The six films her diary resolves, with her rating (0,5 to 5) on the
 * first entry of each. */
const FILMS = [
  ['Linha Cruzada', 2024, '5'],
  ['O Farol de Areia', 2012, '4.5'],
  ['Maré Baixa', 2015, '2'],
  ['Cidade de Vidro', 2018, '4'],
  ["Noite d'Estreia", 2022, '3.5'],
  ['Jardim Suspenso', 2017, '3'],
] as const

const day = (offset: number) =>
  new Date(Date.UTC(2025, 0, 1 + offset)).toISOString().slice(0, 10)

/** 101 days in a row from 2025-01-01, one film a day, the six in turn,
 * one film in 2024 and one in 2026. */
const olgaYear = () => {
  const rows = Array.from({ length: 101 }, (_, i) => {
    const [name, year, rating] = FILMS[i % FILMS.length]!
    return `${day(i)},${name},${year},https://boxd.it/r${i},${i < 6 ? rating : ''},,,${day(i)}`
  })
  rows.push(
    '2024-06-01,O Farol de Areia,2012,https://boxd.it/old,,,,2024-06-01',
    '2026-03-01,Cidade de Vidro,2018,https://boxd.it/new,,,,2026-03-01',
  )
  return zipOf([
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        rows.join('\n') +
        '\n',
    ],
  ])
}

const withOlgaYear = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: olgaYear(),
      author: AUTHOR,
    }),
    TMDB_ON,
  )
  return fixture
}

// yearInReview:
test('her first and last Assistida, and every 50th of the year', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  expect(review.person).toBe('olga')
  expect(review.year).toBe(2025)
  const brief = (v: { count: number; filmId: string; date: string } | null) =>
    v && [v.count, v.filmId, v.date]
  expect(brief(review.first)).toEqual([1, 'tt9000802', '2025-01-01'])
  expect(brief(review.last)).toEqual([101, 'tt9000203', '2025-04-11'])
  expect(review.milestones.map(brief)).toEqual([
    [50, 'tt9000101', '2025-02-19'],
    [100, 'tt9000103', '2025-04-10'],
  ])
  expect(review.first?.title).toBe('Linha Cruzada')
})

test('her top 5 of the year by Nota, on 1 to 10', async () => {
  const fixture = await withOlgaYear(useFixture())

  const { top } = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  // Maré Baixa, her 4 of 10, is the sixth.
  expect(top.map((f) => [f.title, f.rating])).toEqual([
    ['Linha Cruzada', 10],
    ['O Farol de Areia', 9],
    ['Cidade de Vidro', 8],
    ['Noite de Estreia', 7],
    ['Jardim Suspenso', 6],
  ])
})

test('the year in numbers: films, viewings, Reprises, release year and the streak', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  expect(review.totals).toMatchObject({ films: 6, viewings: 101 })
  // Three of her six films are Helena Prado's.
  expect(review.director).toMatchObject({ label: 'Helena Prado', films: 3 })
  // The 2025 O Farol de Areia came after the one of 2024, so every film
  // but five is a Reprise.
  expect(review.repeats).toEqual({ first: 5, repeats: 96 })
  expect(review.released).toEqual({ inYear: 0, earlier: 6 })
  // 2025-01-01 is a Wednesday; 2025-04-11 a Friday of the 15th week.
  expect(review.streak).toEqual({
    weeks: 15,
    start: '2025-01-01',
    end: '2025-04-11',
  })
})

test('nobody seen twice: no director nor actor, not the first of a tie at 1 (#1106)', async () => {
  const fixture = await withOlgaYear(useFixture())

  // 2024 has one film of hers, O Farol de Areia: everyone in it is at 1.
  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2024 }))

  expect(review.totals.films).toBe(1)
  expect(review.director).toBeNull()
  expect(review.actor).toBeNull()
})

test('a year without Assistidas is empty, not an error', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2023 }))

  expect(review).toMatchObject({
    totals: { films: 0, viewings: 0, minutes: 0 },
    first: null,
    last: null,
    milestones: [],
    top: [],
    director: null,
    actor: null,
    streak: null,
    sessions: 0,
    favouriteChoice: null,
  })
})

test('the Sessions she was in and the Filme escolhido she liked most', async () => {
  const fixture = useFixture()
  const tell = async (rating: string) => {
    const { session, films } = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'] }),
      DECEMBER,
      { owner: 'bruno' },
    )
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: films[0]!.id,
        ratings: [`bruno=${rating}`, 'iara=3'],
      }),
      DECEMBER,
      { owner: 'bruno' },
    )
    return { session: session.id, film: films[0]!.id }
  }
  const loved = await tell('4.5')
  await tell('3.5')

  const review = await fixture.ok(
    yearInReview({ person: 'bruno', year: 2026 }),
    DECEMBER,
    { owner: 'bruno' },
  )

  expect(review.sessions).toBe(2)
  expect(review.favouriteChoice).toMatchObject({
    session: loved.session,
    film: loved.film,
    rating: 9,
  })
})

test('the current year opens on December 1st', async () => {
  const fixture = await withOlgaYear(useFixture())

  const november = await fixture.run(
    yearInReview({ person: 'olga', year: 2026 }),
  )
  const later = await fixture.run(
    yearInReview({ person: 'olga', year: 2027 }),
    DECEMBER,
  )

  expect(november.output).toMatchObject({
    error: { code: 'invalid_usage' },
  })
  expect(later.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(
    await fixture.ok(yearInReview({ person: 'olga', year: 2026 }), DECEMBER),
  ).toMatchObject({ year: 2026, totals: { films: 1 } })
})

test('a name of no one is unknown_person', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    yearInReview({ person: 'ninguem', year: 2025 }),
  )

  expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
})

// yearsInReview:
test('her years with an Assistida, the current one only from December 1st', async () => {
  const fixture = await withOlgaYear(useFixture())

  expect(await fixture.ok(yearsInReview({ person: 'olga' }))).toEqual([
    2025, 2024,
  ])
  expect(await fixture.ok(yearsInReview({ person: 'olga' }), DECEMBER)).toEqual(
    [2026, 2025, 2024],
  )
})
