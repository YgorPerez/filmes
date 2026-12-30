// The anime id map (#4184), over slices of AniBridge's and Fribb's files recorded on 2026-12-27
// (`tests/fixture/gravacoes/anime`). The shows are real ids; each test writes the Catálogo's seasons of them.

import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { CREDITS, type OutsideEpisode } from '../src/index.ts'
import {
  episodeId,
  NARUTO,
  TITAN,
  TITAN_SEASONS,
  tmdbNaruto,
  useAnime,
} from './anime-shows.ts'
import { recordFailure } from './sources/support.ts'

const FLEET = 'tt0303022'
const SPIRITED = 'tt0245429'

const at = (show: string, season: number, number: number) => ({
  status: 'resolved',
  title: show,
  kind: 'show',
  episodes: [{ id: episodeId(show, season, number), season, number }],
})

test('a season split in two outside resolves both ways, on every site', async () => {
  const { add, update, resolve, back, entries } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  expect(await resolve({ site: 'anilist', id: 104578, episode: 1 })).toEqual(
    at(TITAN, 3, 13),
  )
  expect(await resolve({ site: 'mal', id: 48583, episode: 12 })).toEqual(
    at(TITAN, 4, 28),
  )
  expect(await resolve({ site: 'anilist', id: 104578 })).toEqual({
    status: 'resolved',
    title: TITAN,
    kind: 'show',
    episodes: [],
  })

  const third = { first: 1, last: 1, season: 3, from: 13, to: 13 }
  const [part, ...others] = await back(TITAN, 3, 13)
  expect(others).toEqual([])
  expect(part!.format).toBe('TV')
  expect(part!.sites.map(({ site }) => site)).toEqual([
    'anilist',
    'mal',
    'anidb',
    'kitsu',
    'simkl',
  ])
  for (const { site, id, ranges } of part!.sites) {
    expect(ranges).toEqual([third])
    expect(await resolve({ site, id, episode: 1 })).toEqual(at(TITAN, 3, 13))
  }

  const seasons = (await entries(TITAN)).filter(({ format }) => format === 'TV')
  expect(seasons.map(({ sites }) => sites[0]!.ranges)).toEqual([
    [{ first: 1, last: 25, season: 1, from: 1, to: 25 }],
    [{ first: 1, last: 12, season: 2, from: 1, to: 12 }],
    [{ first: 1, last: 12, season: 3, from: 1, to: 12 }],
    [{ first: 1, last: 10, season: 3, from: 13, to: 22 }],
    [{ first: 1, last: 16, season: 4, from: 1, to: 16 }],
    [{ first: 1, last: 12, season: 4, from: 17, to: 28 }],
  ])
  expect(seasons.map(({ unresolved }) => unresolved)).toEqual(
    seasons.map(() => null),
  )
})

test('the seasons outside are read once for a title, not for each episode (#5546)', async () => {
  const { add, update, entries } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
  onTestFinished(() => prepare.mockRestore())
  expect(await entries(TITAN)).not.toEqual([])
  const reads = prepare.mock.calls.filter(([sql]) =>
    sql.includes('FROM anime_seasons'),
  )
  // One for each show of TMDB and TheTVDB, in each of the two passes at most.
  expect(reads.length).toBeGreaterThan(0)
  expect(reads.length).toBeLessThanOrEqual(4)
})

test('a film resolves both ways', async () => {
  const { add, update, resolve, back } = useAnime()
  add(SPIRITED)
  await update()
  const film = {
    status: 'resolved',
    title: SPIRITED,
    kind: 'film',
    episodes: [],
  }
  expect(await resolve({ site: 'mal', id: 199, episode: 1 })).toEqual(film)
  expect(await resolve({ site: 'kitsu', id: 176 })).toEqual(film)
  expect(await resolve({ site: 'mal', id: 199, episode: 2 })).toEqual({
    status: 'unresolved',
    reason: 'no_episode',
    title: SPIRITED,
  })
  const [entry] = await back(SPIRITED)
  expect(entry!.sites.map(({ site, id }) => [site, id])).toEqual([
    ['anilist', 199],
    ['mal', 199],
    ['anidb', 112],
    ['kitsu', 176],
    ['simkl', 39079],
  ])
})

test('an OVA with a title of its own resolves both ways', async () => {
  const { add, update, resolve, back } = useAnime()
  add(FLEET, [3])
  await update()
  expect(await resolve({ site: 'simkl', id: 41704, episode: 2 })).toEqual(
    at(FLEET, 1, 2),
  )
  const [entry] = await back(FLEET, 1, 2)
  expect(entry).toMatchObject({ format: 'OVA' })
  expect(entry!.sites[0]).toEqual({
    site: 'anilist',
    id: 1772,
    ranges: [{ first: 2, last: 2, season: 1, from: 2, to: 2 }],
  })
})

test('a show numbered from first to last resolves both ways by the names TMDB gives', async () => {
  const scene = useAnime()
  const { add, update, resolve, back } = scene
  add(NARUTO, [100, 120])
  tmdbNaruto(scene)
  await update()
  expect(await resolve({ site: 'anilist', id: 20, episode: 130 })).toEqual(
    at(NARUTO, 2, 30),
  )
  // AniBridge knows only the first season of TMDB for AniDB.
  expect(await resolve({ site: 'anidb', id: 239, episode: 220 })).toEqual(
    at(NARUTO, 2, 120),
  )
  const [entry] = await back(NARUTO, 2, 30)
  expect(entry!.sites.map(({ ranges }) => ranges)).toEqual(
    entry!.sites.map(() => [
      { first: 130, last: 130, season: 2, from: 30, to: 30 },
    ]),
  )
})

test('a show the IMDb has in one season is the entry with as many episodes, without TMDB', async () => {
  const { add, update, resolve } = useAnime()
  add(NARUTO, [220])
  await update()
  expect(await resolve({ site: 'mal', id: 20, episode: 130 })).toEqual(
    at(NARUTO, 1, 130),
  )
})

test('what does not resolve says why', async () => {
  const { add, update, resolve, recordings, entries } = useAnime()
  const why = async (one: OutsideEpisode) => {
    const answer = await resolve(one)
    return answer!.status === 'unresolved'
      ? [answer.reason, answer.title]
      : answer
  }
  const naruto = { site: 'mal', id: 20, episode: 130 } as const
  expect(await why(naruto)).toEqual(['no_map', null])
  await update()
  expect(await why({ site: 'mal', id: 999999 })).toEqual([
    'unknown_entry',
    null,
  ])
  expect(await why(naruto)).toEqual(['not_in_catalog', NARUTO])
  add(NARUTO, [100, 119])
  recordFailure(recordings, 'tmdb', `find-${NARUTO}-pt-BR`, {
    motivo: 'HTTP 503',
  })
  expect(await why(naruto)).toEqual(['source_unavailable', NARUTO])
  rmSync(join(recordings, `tmdb/find-${NARUTO}-pt-BR.falha.json`))
  expect(await why(naruto)).toEqual(['not_aligned', NARUTO])
  add(TITAN, TITAN_SEASONS)
  expect(await why({ site: 'mal', id: 18397, episode: 1 })).toEqual([
    'special',
    TITAN,
  ])
  expect(await why({ site: 'mal', id: 16498, episode: 26 })).toEqual([
    'no_episode',
    TITAN,
  ])
  const ova = (await entries(TITAN)).find(({ format }) => format === 'OVA')
  expect(ova).toMatchObject({ unresolved: 'special' })
  expect(ova!.sites.every(({ ranges }) => ranges.length === 0)).toBe(true)
  expect(await entries('tt9000101')).toEqual([])
})

test('a season of another show under the same title is not taken for one of its own', async () => {
  const { add, update, resolve, recordings } = useAnime()
  add(TITAN, TITAN_SEASONS)
  const file = join(recordings, 'anime/mappings.json')
  const mappings = JSON.parse(readFileSync(file, 'utf8')) as object
  const spinOff = { 'tmdb_show:77:s1': { '1-25': '1-25' } }
  writeFileSync(
    file,
    JSON.stringify({
      ...mappings,
      'anilist:18397': spinOff,
      'mal:18397': spinOff,
    }),
  )
  await update()
  expect(await resolve({ site: 'mal', id: 18397, episode: 1 })).toEqual({
    status: 'unresolved',
    reason: 'not_aligned',
    title: TITAN,
  })
  expect(await resolve({ site: 'mal', id: 16498, episode: 1 })).toEqual(
    at(TITAN, 1, 1),
  )
})

test('an override wins over both files, on every site of the entry', async () => {
  const { add, update, resolve, back, config } = useAnime()
  add(TITAN, TITAN_SEASONS)
  add(SPIRITED)
  appendFileSync(
    join(config, 'anime_ids.toml'),
    `
[[entries]]
site = "mal"
id = 38524
title = "${TITAN}"
ranges = [{ first = 1, last = 10, season = 4, episode = 1 }]

[[entries]]
site = "anilist"
id = 199

[[entries]]
site = "kitsu"
id = 999999
title = "${SPIRITED}"
`,
  )
  await update()
  expect(await resolve({ site: 'anilist', id: 104578, episode: 2 })).toEqual(
    at(TITAN, 4, 2),
  )
  expect(await back(TITAN, 3, 13)).toEqual([])
  expect(await resolve({ site: 'mal', id: 199, episode: 1 })).toMatchObject({
    reason: 'no_title',
  })
  expect(
    (await back(SPIRITED)).map(({ sites }) => sites.map(({ id }) => id)),
  ).toEqual([[999999]])
})

test('a failed download keeps the last map and says why', async () => {
  const { add, update, resolve, recordings } = useAnime()
  add(TITAN, TITAN_SEASONS)
  expect(await update()).toMatchObject({
    output: { updated: true, fetchedOn: '2026-11-20' },
  })
  expect(await update()).toMatchObject({ output: { updated: false } })
  const tomorrow = { FILMES_HOJE: '2026-11-21' }

  recordFailure(recordings, 'anime', 'anime-lists', { motivo: 'HTTP 503' })
  expect(await update(tomorrow)).toMatchObject({
    exitCode: 1,
    output: {
      error: {
        code: 'source_unavailable',
        message: 'mapa de anime: anime-lists não veio (HTTP 503)',
      },
    },
  })
  rmSync(join(recordings, 'anime/anime-lists.falha.json'))
  const mappings = join(recordings, 'anime/mappings.json')
  const whole = readFileSync(mappings, 'utf8')
  writeFileSync(mappings, '{}')
  expect(await update(tomorrow)).toMatchObject({
    output: {
      error: { message: 'mapa de anime: mappings não veio (outro formato)' },
    },
  })
  expect(await resolve({ site: 'mal', id: 48583, episode: 12 })).toEqual(
    at(TITAN, 4, 28),
  )

  writeFileSync(mappings, whole)
  expect(await update(tomorrow)).toMatchObject({
    output: { updated: true, fetchedOn: '2026-11-21' },
  })
})

test.each([
  ['HTTP 502 private', 'HTTP 502'],
  ['download failed with EXPOSED_SECRET', 'failed'],
  ['connect ECONNRESET private', 'ECONNRESET'],
])(
  'the scheduled failure message reports only %s as %s',
  async (motivo, kind) => {
    const { recordings, update } = useAnime()
    recordFailure(recordings, 'anime', 'mappings', { motivo })
    expect(await update()).toMatchObject({
      exitCode: 1,
      output: {
        error: {
          code: 'source_unavailable',
          message: `mapa de anime: mappings não veio (${kind})`,
        },
      },
    })
  },
)

const meta = { $meta: { schema_version: '3.0.3' } }

test.each([
  ['anime-lists', [{}]],
  ['anime-lists', [null]],
  ['anime-lists', [{ mal_id: 199 }]],
  ['mappings', { ...meta, 'mal:199': {} }],
  ['mappings', { ...meta, 'mal:199': { 'anilist:199': { 1: '1' } } }],
  [
    'mappings',
    { ...meta, 'mal:199': { 'imdb_movie:tt0245429': { '2-1': '1' } } },
  ],
  ['anime-lists', [{ mal_id: -1, imdb_id: ['tt0245429'] }]],
  ['anime-lists', [{ kitsu_id: 176, imdb_id: ['private'] }]],
  ['mappings', { ...meta, unknown: 'private' }],
  [
    'mappings',
    { ...meta, 'mal:199': { 'imdb_movie:tt0245429': { 1: 'private' } } },
  ],
  ['mappings', { ...meta, 'mal:bad': { 'anilist:199': { 1: '1' } } }],
] as const)(
  'unusable %s case %# keeps the previous map and allows a retry',
  async (file, body) => {
    const { add, update, resolve, recordings } = useAnime()
    add(TITAN, TITAN_SEASONS)
    await update()
    const tomorrow = { FILMES_HOJE: '2026-11-21' }
    const path = join(recordings, `anime/${file}.json`)
    const whole = readFileSync(path)
    writeFileSync(path, JSON.stringify(body))
    expect(await update(tomorrow)).toMatchObject({
      exitCode: 1,
      output: {
        error: {
          code: 'source_unavailable',
          message: `mapa de anime: ${file} não veio (outro formato)`,
        },
      },
    })
    expect(await update()).toMatchObject({
      output: { fetchedOn: '2026-11-20', updated: false },
    })
    expect(await resolve({ site: 'mal', id: 48583, episode: 12 })).toEqual(
      at(TITAN, 4, 28),
    )
    writeFileSync(path, whole)
    expect(await update(tomorrow)).toMatchObject({
      output: { updated: true, fetchedOn: '2026-11-21' },
    })
  },
)

test('a join without titles keeps the last map until a partial map links a title', async () => {
  const { add, update, resolve, recordings } = useAnime()
  add(TITAN, TITAN_SEASONS)
  add(SPIRITED)
  await update()
  const tomorrow = { FILMES_HOJE: '2026-11-21' }
  const list = join(recordings, 'anime/anime-lists.json')
  const ids = { mal_id: 48583, kitsu_id: 123 }
  writeFileSync(list, JSON.stringify([ids]))
  writeFileSync(
    join(recordings, 'anime/mappings.json'),
    JSON.stringify({
      ...meta,
      'mal:48583': { 'tmdb_show:1429:s4': { '1-12': '17-28' } },
    }),
  )
  expect(await update(tomorrow)).toMatchObject({
    exitCode: 1,
    output: {
      error: {
        code: 'source_unavailable',
        message: 'mapa de anime: mappings e anime-lists sem vínculo com o IMDb',
      },
    },
  })
  expect(await update()).toMatchObject({
    output: { fetchedOn: '2026-11-20', updated: false },
  })
  expect(await resolve({ site: 'mal', id: 48583, episode: 12 })).toEqual(
    at(TITAN, 4, 28),
  )

  const film = { type: 'MOVIE', mal_id: 199, imdb_id: [SPIRITED] }
  writeFileSync(list, JSON.stringify([ids, film]))
  expect(await update(tomorrow)).toMatchObject({
    output: { updated: true, fetchedOn: '2026-11-21', entries: 2 },
  })
  expect(await resolve({ site: 'mal', id: 199 })).toMatchObject({
    status: 'resolved',
    title: SPIRITED,
  })
})

test('the credits name both sources and their licences', () => {
  const notice = (source: string) =>
    CREDITS.find((credit) => credit.source === source)?.notice
  expect(notice('AniBridge')).toContain('MIT')
  expect(notice('Fribb/anime-lists')).toContain('ODbL')
})
