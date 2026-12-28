// When a film opens, in Brazil and elsewhere (#3812), from the dates of
// every country TMDB has.

import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { filmDetails, filmReleases, releases } from '../src/index.ts'
import { datesKeptFor } from '../src/sources/Tmdb.ts'
import { useFixture, type Fixture } from './fixture.ts'
import {
  RECORDED,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

const FICHA_COMPLETA = 'tt9055801'
const FICHA_VAZIA = 'tt9055802'
const GUARDIOES = 'tt9200601'
const LONGE_DEMAIS = 'tt9200602'
/** Vila Serena, a Série de TV. */
const VILA_SERENA = 'tt9050701'

type Dated = readonly [type: number, date: string, certification?: string]

/** The recordings with `countries` as the film's `release_dates`. */
const dated = (
  fixture: Fixture,
  tmdbId: number,
  countries: Readonly<Record<string, ReadonlyArray<Dated>>>,
) => {
  const dir = recordingsCopy(fixture)
  writeFileSync(
    join(dir, 'tmdb', `extras-${tmdbId}.json`),
    JSON.stringify({
      id: tmdbId,
      keywords: { keywords: [] },
      release_dates: {
        results: Object.entries(countries).map(([country, dates]) => ({
          iso_3166_1: country,
          release_dates: dates.map(([type, date, certification = '']) => ({
            type,
            certification,
            release_date: date && `${date}T00:00:00.000Z`,
          })),
        })),
      },
    }),
  )
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

test('Brazil says its cinema and digital dates, and every country its releases', async () => {
  const fixture = useFixture()
  const vars = dated(fixture, 9055801, {
    US: [
      [4, '2019-08-20'],
      [3, '2019-06-01', 'R'],
    ],
    BR: [
      [1, '2019-07-20'],
      [3, '2019-08-01', '16'],
      [4, '2019-11-05'],
      [4, '2019-10-03'],
      [5, '2019-12-01'],
    ],
    DE: [[3, '2019-06-01', '12']],
  })

  const out = await fixture.ok(filmReleases({ film: FICHA_COMPLETA }), vars)

  expect(out.brazil).toEqual({ cinema: '2019-08-01', digital: '2019-10-03' })
  // By type, then date, then the country's name; a date with no rating of
  // its own has its country's.
  expect(out.releases).toEqual([
    {
      code: 'BR',
      country: 'Brasil',
      type: 'premiere',
      date: '2019-07-20',
      rating: '16',
    },
    {
      code: 'DE',
      country: 'Alemanha',
      type: 'theatrical',
      date: '2019-06-01',
      rating: '12',
    },
    {
      code: 'US',
      country: 'Estados Unidos',
      type: 'theatrical',
      date: '2019-06-01',
      rating: 'R',
    },
    {
      code: 'BR',
      country: 'Brasil',
      type: 'theatrical',
      date: '2019-08-01',
      rating: '16',
    },
    {
      code: 'US',
      country: 'Estados Unidos',
      type: 'digital',
      date: '2019-08-20',
      rating: 'R',
    },
    {
      code: 'BR',
      country: 'Brasil',
      type: 'digital',
      date: '2019-10-03',
      rating: '16',
    },
    {
      code: 'BR',
      country: 'Brasil',
      type: 'digital',
      date: '2019-11-05',
      rating: '16',
    },
    {
      code: 'BR',
      country: 'Brasil',
      type: 'physical',
      date: '2019-12-01',
      rating: '16',
    },
  ])
  expect(out.attributions).toHaveLength(1)
})

test('a film with no Brazilian date says none, whatever the others have', async () => {
  const fixture = useFixture()
  const vars = dated(fixture, 9055802, {
    PT: [
      [3, '2020-02-01', 'M/12'],
      [4, '2020-05-01'],
    ],
  })

  const out = await fixture.ok(filmReleases({ film: FICHA_VAZIA }), vars)

  expect(out.brazil).toEqual({ cinema: null, digital: null })
  expect(out.releases.map(({ country }) => country)).toEqual([
    'Portugal',
    'Portugal',
  ])
})

test('the Brazilian cinema date is the one the Lançamentos show', async () => {
  const fixture = useFixture()
  // The film's own extras, cached another day, still have an older date.
  const vars = dated(fixture, 64006, { BR: [[3, '2026-12-25']] })
  const { items } = await fixture.ok(releases({}), vars)
  const shown = (film: string) =>
    items.find(({ filmId }) => filmId === film)?.date

  for (const [film, date] of [
    [GUARDIOES, '2026-11-20'],
    // Only a limited release there.
    [LONGE_DEMAIS, '2027-02-18'],
  ] as const) {
    const { brazil } = await fixture.ok(filmReleases({ film }), vars)
    expect(brazil.cinema).toBe(date)
    expect(shown(film)).toBe(date)
  }
})

test('a date TMDB repeats for one country and type is one, with its rating', async () => {
  const fixture = useFixture()
  const vars = dated(fixture, 9055801, {
    US: [
      [1, '2019-05-20'],
      [1, '2019-05-20', 'PG-13'],
      [3, ''],
    ],
  })

  const out = await fixture.ok(filmReleases({ film: FICHA_COMPLETA }), vars)

  expect(out.releases).toEqual([
    {
      code: 'US',
      country: 'Estados Unidos',
      type: 'premiere',
      date: '2019-05-20',
      rating: 'PG-13',
    },
  ])
})

test("a country that is gone keeps its name of the time, whatever TMDB's code for it", async () => {
  const fixture = useFixture()
  const vars = dated(fixture, 9055801, {
    SU: [[3, '1972-02-05']],
    XC: [[3, '1972-03-01']],
    XG: [[3, '1972-04-01']],
    YU: [[3, '1972-05-01']],
    HK: [[3, '1972-06-01']],
    QQ: [[3, '1972-07-01']],
  })

  const out = await fixture.ok(filmReleases({ film: FICHA_COMPLETA }), vars)

  expect(out.releases.map(({ code, country }) => [code, country])).toEqual([
    ['SUHH', 'União Soviética'],
    ['CSHH', 'Tchecoslováquia'],
    ['DDDE', 'Alemanha Oriental'],
    ['YUCS', 'Iugoslávia'],
    ['HK', 'Hong Kong'],
    // Nobody knows this one.
    ['QQ', 'QQ'],
  ])
})

test('a Série de TV has no dates, and an id out of the Catálogo is refused', async () => {
  const fixture = useFixture()

  expect(
    await fixture.ok(filmReleases({ film: VILA_SERENA }), RECORDED),
  ).toEqual({
    film: VILA_SERENA,
    brazil: { cinema: null, digital: null },
    releases: [],
    attributions: [],
  })
  const outside = await fixture.run(filmReleases({ film: 'tt0000000' }))
  expect(outside).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_target' } },
  })
})

test('a film whose prefetched extras kept no dates asks TMDB for them', async () => {
  const fixture = useFixture()
  // As a dump from before #3812 leaves it.
  const db = new DatabaseSync(fixture.database)
  db.prepare('INSERT INTO tmdb_extras (filme_id, json) VALUES (?, ?)').run(
    FICHA_COMPLETA,
    JSON.stringify({
      cast: [],
      certificationBr: null,
      backdrop: null,
      alternativeTitlesBr: [],
    }),
  )
  db.close()
  const vars = dated(fixture, 9055801, { BR: [[3, '2019-08-01']] })

  const { brazil } = await fixture.ok(
    filmReleases({ film: FICHA_COMPLETA }),
    vars,
  )

  expect(brazil).toEqual({ cinema: '2019-08-01', digital: null })
})

test('one TMDB answer gives the Ficha its crew and studios, and the dates', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  // The film Wikidata has no crew nor studio for gets a whole answer.
  const answer = join(dir, 'tmdb', 'extras-9055802.json')
  const whole = join(dir, 'tmdb', 'extras-9055801.json')
  writeFileSync(answer, readFileSync(whole))

  const [details] = await fixture.ok(
    filmDetails({ films: [FICHA_VAZIA] }),
    vars,
  )
  // A second request would find nothing.
  rmSync(answer)
  const out = await fixture.ok(filmReleases({ film: FICHA_VAZIA }), vars)

  expect(details!.crew.director).toEqual([
    { id: 'tmdb-person-9055911', name: 'Irene Faria' },
  ])
  expect(details!.studios).toEqual([
    { id: 'tmdb-company-9055807', name: 'Estúdio Ficha' },
  ])
  expect(out.brazil).toEqual({ cinema: '2019-08-01', digital: null })
  expect(out.releases).toMatchObject([
    { code: 'US', country: 'Estados Unidos', date: '2019-06-01', rating: 'R' },
    { code: 'BR', country: 'Brasil', date: '2019-08-01' },
  ])
})

/** What TMDB says of Guardiões' cinema date in Brazil. */
const guardioesOpens = (dir: string, date: string) =>
  writeFileSync(
    join(dir, 'tmdb', 'estreia-64006-BR.json'),
    JSON.stringify({
      results: [
        {
          iso_3166_1: 'BR',
          release_dates: [{ type: 3, release_date: `${date}T00:00:00.000Z` }],
        },
      ],
    }),
  )

/** Guardiões' cinema date on its page and among the Lançamentos. */
const guardioesOn = async (fixture: Fixture, dir: string, today: string) => {
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir, FILMES_HOJE: today }
  const { brazil } = await fixture.ok(filmReleases({ film: GUARDIOES }), vars)
  const { items } = await fixture.ok(releasesOfTheDay({}), vars)
  const listed = items.find(({ filmId }) => filmId === GUARDIOES)
  return [brazil.cinema, listed?.date]
}

test('a date TMDB corrects near the release shows the next day (#4133)', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  await fixture.ok(releases({}), { ...RECORDED, FILMES_GRAVACOES: dir })
  guardioesOpens(dir, '2026-11-22')

  // The same day has the cached answer.
  expect(await guardioesOn(fixture, dir, '2026-11-20')).toEqual([
    '2026-11-20',
    '2026-11-20',
  ])
  expect(await guardioesOn(fixture, dir, '2026-11-21')).toEqual([
    '2026-11-22',
    '2026-11-22',
  ])
})

test('a date stays when TMDB does not answer', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  await fixture.ok(releases({}), { ...RECORDED, FILMES_GRAVACOES: dir })
  writeFileSync(
    join(dir, 'tmdb', 'estreia-64006-BR.falha.json'),
    JSON.stringify({ motivo: 'HTTP 503' }),
  )

  expect((await guardioesOn(fixture, dir, '2026-11-21'))[0]).toBe('2026-11-20')
})

test('dates near today are kept for a day, those ahead or just past for a week', () => {
  const kept = (...dates: ReadonlyArray<readonly [string, string]>) =>
    datesKeptFor(
      dates.map(([country, date]) => ({
        country,
        date,
        type: 3,
        certification: '',
      })),
      '2026-11-20',
    )

  expect(kept(['BR', '2026-11-06'])).toBe(1)
  expect(kept(['BR', '2026-12-04'])).toBe(1)
  expect(kept(['BR', '2026-12-05'])).toBe(7)
  expect(kept(['BR', '2028-01-01'])).toBe(7)
  expect(kept(['BR', '2026-08-22'])).toBe(7)
  expect(kept(['BR', '2026-08-21'])).toBe(182)
  // A film of 1999 back in the cinemas.
  expect(kept(['BR', '1999-05-21'], ['BR', '2026-11-26'])).toBe(1)
  // Another country's date counts only when Brazil has none.
  expect(kept(['BR', '2019-08-01'], ['US', '2026-11-20'])).toBe(182)
  expect(kept(['US', '2026-11-20'])).toBe(1)
  expect(kept()).toBe(182)
})
