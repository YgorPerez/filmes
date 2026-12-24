import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  markEpisodes,
  personCreate,
  personRate,
  publicYearInReview,
  signIn,
  statsTitles,
  statsValues,
  yearInReview,
  type RunOptions,
  type StatsKind,
  type YearHighlights,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { watch } from '../social/watch.ts'
import { RECORDINGS } from '../sources/support.ts'

// The story of a year for each kind (#3321, spec #3290): Olga's 2025 opens with an episode of Vila Serena on 2 January,
// has O Farol de Areia in March, Lanterna do Vale (an anime) in June, and ends with Vila Serena again in December.

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const LANTERNA = 'tt9271301'
const VILA = 'tt9050701'

const KINDS = ['all', 'films', 'shows', 'anime'] as const

const withOlga = async (fixture: Fixture) => {
  const { ok } = fixture
  const mark = (episode: string, date: string) =>
    ok(markEpisodes({ person: 'olga', show: VILA, episodes: [episode], date }))
  await ok(personCreate({ name: 'Olga' }))
  await mark('tt9050711', '2025-01-02')
  await ok(watch('olga', { film: FAROL, watched: '2025-03-10', rating: 9 }))
  await ok(watch('olga', { film: LANTERNA, watched: '2025-06-02', rating: 10 }))
  await mark('tt9050712', '2025-12-20')
  await ok(personRate({ person: 'olga', ratings: [{ film: VILA, rating: 9 }] }))
  return fixture
}

const told = async ({ ok }: Fixture, kind: StatsKind, year = 2025) =>
  (await ok(yearInReview({ person: 'olga', year, kind }))).highlights

/** A Letterboxd diary with Maré Baixa on each of `days`. */
const diaryOf = (days: readonly string[]) =>
  zipOf([
    [
      'diary.csv',
      [
        'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date',
        ...days.map(
          (day, i) => `${day},Maré Baixa,2015,https://boxd.it/r${i},,,,${day}`,
        ),
      ].join('\n'),
    ],
  ])

/** The titles of a story: its highest Notas, then its ends. */
const idsOf = ({ top, first, last }: YearHighlights) => ({
  top: top.map(({ filmId }) => filmId),
  ends: [first, last].map((one) => one && [one.filmId, one.date, one.count]),
})

describe('the highlights of a year', () => {
  test('each kind has its own highest Notas, first and last', async () => {
    const fixture = await withOlga(useFixture())

    // A tie of Notas goes by the name: "O Farol de Areia", "Vila Serena".
    expect(idsOf(await told(fixture, 'all'))).toEqual({
      top: [LANTERNA, FAROL, VILA],
      ends: [
        [VILA, '2025-01-02', null],
        [VILA, '2025-12-20', null],
      ],
    })
    expect(idsOf(await told(fixture, 'films'))).toEqual({
      top: [LANTERNA, FAROL],
      ends: [
        [FAROL, '2025-03-10', 1],
        [LANTERNA, '2025-06-02', 2],
      ],
    })
    expect(idsOf(await told(fixture, 'shows'))).toEqual({
      top: [VILA],
      ends: [
        [VILA, '2025-01-02', null],
        [VILA, '2025-12-20', null],
      ],
    })
    expect(idsOf(await told(fixture, 'anime'))).toEqual({
      top: [LANTERNA],
      ends: [
        [LANTERNA, '2025-06-02', 1],
        [LANTERNA, '2025-06-02', 1],
      ],
    })
  })

  test('says what each title is, and of a Série the Série', async () => {
    const fixture = await withOlga(useFixture())

    const { top, first } = await told(fixture, 'all')

    expect(first).toMatchObject({
      kind: 'show',
      title: 'Vila Serena',
      rating: 9,
    })
    expect(top[0]).toMatchObject({ kind: 'film', anime: true, rating: 10 })
  })

  test('the highest Notas are the first of the Estatísticas of the kind', async () => {
    const fixture = await withOlga(useFixture())
    const asked = { person: 'olga', period: { year: 2025 } }

    for (const kind of KINDS) {
      const { top } = await told(fixture, kind)
      const values = await fixture.ok(statsValues({ ...asked, kind }))
      const list = await fixture.ok(
        statsTitles({ ...asked, kind, of: 'total' }),
      )
      expect(top).toHaveLength(values.ratings.count)
      expect(top.map(({ rating }) => rating)).toEqual(
        list.titles.map(({ rating }) => rating),
      )
    }
  })

  test('every fiftieth film is marked, under Tudo and Filmes only', async () => {
    const fixture = await withOlga(useFixture())
    // One film a day from 1 July: with the two before them, the 50th is the 48th.
    const days = Array.from({ length: 60 }, (_, i) =>
      new Date(Date.UTC(2025, 6, 1 + i)).toISOString().slice(0, 10),
    )
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: diaryOf(days),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
      { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
    )
    const fiftieth = [[MARE, 50, '2025-08-17']]
    for (const [kind, marks] of [
      ['all', fiftieth],
      ['films', fiftieth],
      ['shows', []],
      ['anime', []],
    ] as const) {
      const { milestones } = await told(fixture, kind)
      expect(milestones.map((m) => [m.filmId, m.count, m.date])).toEqual(marks)
    }
  })

  test('a kind with nothing in the year has nothing to tell', async () => {
    const fixture = await withOlga(useFixture())

    for (const kind of KINDS)
      expect(await told(fixture, kind, 1901)).toEqual({
        top: [],
        first: null,
        last: null,
        milestones: [],
      })
  })

  test('the kind changes only the highlights: the rest stays of the films', async () => {
    const { ok } = await withOlga(useFixture())
    const read = (kind?: StatsKind) =>
      ok(yearInReview({ person: 'olga', year: 2025, kind }))

    const { highlights: _, ...films } = await read('films')
    const { highlights: all, ...rest } = await read()

    expect(rest).toEqual(films)
    expect(films).toMatchObject({
      totals: { films: 2, viewings: 2 },
      first: { filmId: FAROL, count: 1 },
      shows: { shows: 1, episodes: 2 },
    })
    expect(all.top).toHaveLength(3)
  })
})

test('her Perfil tells nothing that is private', async () => {
  const { ok } = useFixture()
  const signed = await ok(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: signed.account, owner: 'ana' }
  await ok(
    watch('ana', { film: FAROL, watched: '2025-03-10', rating: 8 }),
    {},
    as,
  )
  await ok(
    watch('ana', {
      film: MARE,
      watched: '2025-01-01',
      rating: 10,
      private: true,
    }),
    {},
    as,
  )

  for (const kind of ['all', 'films'] as const) {
    const { highlights } = await ok(
      publicYearInReview({ handle: 'ana', viewer: null, year: 2025, kind }),
    )
    expect(idsOf(highlights)).toEqual({
      top: [FAROL],
      ends: [
        [FAROL, '2025-03-10', 1],
        [FAROL, '2025-03-10', 1],
      ],
    })
  }
})

test('the highest Notas go on as a list, with the last day of each', async () => {
  const fixture = await withOlga(useFixture())
  const { ok } = fixture
  const { top } = await told(fixture, 'all')
  expect(top.map(({ filmId, day }) => [filmId, day])).toEqual([
    [LANTERNA, '2025-06-02'],
    [FAROL, '2025-03-10'],
    [VILA, '2025-12-20'],
  ])
  const list = await ok(
    statsTitles({
      person: 'olga',
      period: { year: 2025 },
      kind: 'all',
      of: 'top',
    }),
  )
  expect(list.total).toBe(3)
  expect(list.titles.map(({ id, rating }) => [id, rating])).toEqual([
    [LANTERNA, 10],
    [FAROL, 9],
    [VILA, 9],
  ])
})
