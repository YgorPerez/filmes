// What TMDB says of an episode when it splits the show's seasons in another way than the IMDb (#3397). Vila Serena is
// 1x1, 1x2, 2x1, 2x2 and 3x1 in the Catálogo (2019, 2020 and 2022); each test writes how TMDB splits it.

import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { filmDetails, seasonPreviews } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { addReleases, ORIGINAL, RELEASE } from './releases.ts'
import {
  cacheRows,
  RECORDED,
  recordFailure,
  recordingsCopy,
} from './sources/support.ts'

interface Listed {
  readonly picture: string
  readonly year: number
  /** Its name in Portuguese; `Episódio <n>`, as TMDB fills in, without one. */
  readonly pt?: string
  readonly en?: string
  /** TMDB's number, when the season does not count from 1. */
  readonly number?: number
}

const CHEGADA = { picture: 'chegada', year: 2019, en: 'The Arrival' }
const MARE = { picture: 'mare', year: 2019, en: 'The Tide Turns' }
const INVERNO = { picture: 'inverno', year: 2020, en: 'Winter Comes' }
const FAROL = { picture: 'farol', year: 2020, en: 'The Lighthouse' }
const DESPEDIDA = { picture: 'despedida', year: 2022, en: 'Farewell' }

/** The recordings with Vila Serena split as `seasons` says. */
const split = (
  fixture: Fixture,
  seasons: ReadonlyArray<ReadonlyArray<Listed>>,
) => {
  const dir = recordingsCopy(fixture)
  const write = (key: string, body: unknown) =>
    writeFileSync(join(dir, 'tmdb', `${key}.json`), JSON.stringify(body))
  const extras = join(dir, 'tmdb/extras-tv-9501.json')
  write('extras-tv-9501', {
    ...(JSON.parse(readFileSync(extras, 'utf8')) as object),
    seasons: [
      { season_number: 0, episode_count: 7 },
      ...seasons.map((listed, n) => ({
        season_number: n + 1,
        episode_count: listed.length,
      })),
    ],
  })
  seasons.forEach((listed, n) => {
    for (const language of ['pt-BR', 'en-US'] as const)
      write(`temporada-9501-${n + 1}-${language}`, {
        episodes: listed.map(({ picture, year, pt, en, number }, i) => ({
          season_number: n + 1,
          episode_number: number ?? i + 1,
          name: (language === 'pt-BR' ? pt : en) ?? `Episódio ${i + 1}`,
          overview: `Sinopse de ${picture}`,
          still_path: `/${picture}.jpg`,
          air_date: `${year}-05-01`,
        })),
      })
  })
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

type Recorded = ReturnType<typeof split>

/** The picture and the synopsis of each episode of a season; null without. */
const shown = async (
  fixture: Fixture,
  vars: Recorded,
  season: number,
  show = ORIGINAL,
) =>
  (await fixture.ok(seasonPreviews(show, season), vars)).episodes.map(
    (episode) => {
      const {
        still,
        synopsis,
      }: { code: string | null; still?: string; synopsis?: string } = episode
      return [
        still === undefined ? null : /(\w+)\.jpg$/.exec(still)?.[1],
        synopsis?.replace('Sinopse de ', '') ?? null,
      ]
    },
  )

const both = (...pictures: ReadonlyArray<string | null>) =>
  pictures.map((picture) => [picture, picture])

const asked = (fixture: Fixture) =>
  cacheRows(join(fixture.root, 'filmes-cache.sqlite'))
    .map((row) => String(row['chave']))
    .filter((key) => /^(temporada|extras)/.test(key))

test('with another split and the same total, an episode has what TMDB says of the one in its place in the run', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE, INVERNO],
    [FAROL, DESPEDIDA],
  ])
  expect(await shown(fixture, vars, 1)).toEqual(both('chegada', 'mare'))
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', 'farol'))
  expect(await shown(fixture, vars, 3)).toEqual(both('despedida'))
  const { episodes } = await fixture.ok(seasonPreviews(ORIGINAL, 3), vars)
  expect(episodes[0]).toMatchObject({ code: 'T3E1', title: 'Episódio 2' })
  expect(episodes[0]).not.toHaveProperty('year')
})

test('a season asks only for the TMDB seasons its episodes are in', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA],
    [MARE],
    [INVERNO],
    [FAROL, DESPEDIDA],
  ])
  await fixture.ok(filmDetails({ films: [ORIGINAL] }), vars)
  expect(await shown(fixture, vars, 3)).toEqual(both('despedida'))
  expect(asked(fixture)).toEqual([
    'extras-tv-9501',
    'temporada-9501-4-en-US',
    'temporada-9501-4-pt-BR',
  ])
})

test('the place counts the episodes of a TMDB season that goes on from the number of the last one', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE, INVERNO],
    [
      { ...FAROL, number: 4 },
      { ...DESPEDIDA, number: 5 },
    ],
  ])
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', 'farol'))
})

test('the same total in another order shows only the episodes with the same name', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE, { ...FAROL, en: 'O Farol' }],
    [{ ...INVERNO, en: 'Inverno' }, DESPEDIDA],
  ])
  expect(await shown(fixture, vars, 2)).toEqual(both(null, null))
  // The names of the first season do not say otherwise.
  expect(await shown(fixture, vars, 1)).toEqual(both('chegada', 'mare'))
})

test('an episode of another year is not the one in the same place', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE, INVERNO],
    [{ ...FAROL, year: 2022 }, DESPEDIDA],
  ])
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', null))
})

test('with another total, only the same season, number and name are certain', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE, INVERNO],
    [
      { ...INVERNO, picture: 'outro' },
      { ...FAROL, pt: 'O farol!' },
    ],
    [DESPEDIDA],
  ])
  expect(await shown(fixture, vars, 1)).toEqual(both(null, null))
  expect(await shown(fixture, vars, 2)).toEqual(both(null, 'farol'))
  expect(await shown(fixture, vars, 3)).toEqual(both(null))
})

test('with another total, a season TMDB splits as the IMDb, up to it, keeps what it has', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE],
    [INVERNO, FAROL],
    [DESPEDIDA, { ...DESPEDIDA, picture: 'extra' }],
  ])
  await fixture.ok(filmDetails({ films: [ORIGINAL] }), vars)
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', 'farol'))
  expect(await shown(fixture, vars, 3)).toEqual(both(null))
})

test('a show TMDB splits as the IMDb asks for the season alone, and keeps every episode', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, MARE],
    [INVERNO, FAROL],
    [{ ...DESPEDIDA, year: 2021 }],
  ])
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', 'farol'))
  expect(asked(fixture)).toEqual(['temporada-9501-2-pt-BR'])
  // The page of the show brings the split, whatever year TMDB gives an episode.
  await fixture.ok(filmDetails({ films: [ORIGINAL] }), vars)
  expect(await shown(fixture, vars, 3)).toEqual(both('despedida'))
  expect(asked(fixture)).toEqual([
    'extras-tv-9501',
    'temporada-9501-2-pt-BR',
    'temporada-9501-3-pt-BR',
  ])
})

test('without the split, a season of another size shows only the same names', async () => {
  const fixture = useFixture()
  const vars = split(fixture, [
    [CHEGADA, { ...MARE, pt: 'A maré volta' }, INVERNO],
    [FAROL, DESPEDIDA],
  ])
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', 'extras-tv-9501', {
    motivo: 'HTTP 500',
  })
  expect(await shown(fixture, vars, 1)).toEqual(both(null, 'mare'))
})

test('the other release has the picture of the same place, and only the picture', async () => {
  const fixture = addReleases(useFixture())
  const vars = split(fixture, [[CHEGADA], [MARE, INVERNO, FAROL, DESPEDIDA]])
  expect(await shown(fixture, vars, 1, RELEASE)).toEqual([
    ['chegada', null],
    ['mare', null],
    [null, null],
    ['despedida', null],
  ])
})

test('an episode without a season is in no place', async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    "INSERT INTO episodios VALUES ('tt9050799', ?, NULL, NULL, 'Extra', 2019, 40)",
  ).run(ORIGINAL)
  const vars = split(fixture, [
    [CHEGADA, MARE, INVERNO],
    [FAROL, DESPEDIDA],
  ])
  expect(await shown(fixture, vars, 2)).toEqual(both('inverno', 'farol'))
})
