import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  listCreate,
  makeEngine,
  markEpisodes,
  refreshFollowedShows,
  tvPosition,
  tvShelves,
  watchlistAdd,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import {
  cacheRows,
  RECORDED,
  recordFailure,
  recordingsCopy,
} from '../sources/support.ts'
import { viewingFixture, VILA } from './support.ts'

// The badge of new Episódios on the TV's cards (#3961). Today is 2026-11-20, a Friday. Vila Serena has three
// Temporadas in the Catálogo; each test says what TMDB has of it, and the day's read brings it.

const KEY = 'extras-tv-9501'

interface Dates {
  /** The day each Temporada opened, by number. */
  readonly seasons?: Readonly<Record<number, string | null>>
  readonly last?: readonly [season: number, number: number, day: string]
  readonly next?: readonly [season: number, number: number, day: string]
}

const episode = (at: Dates['next']) =>
  at === undefined
    ? null
    : { season_number: at[0], episode_number: at[1], air_date: at[2] }

/** The recordings with what TMDB says of Vila Serena's dates. */
const dated = (f: Fixture, { seasons = {}, last, next }: Dates) => {
  const dir = recordingsCopy(f)
  const file = join(dir, 'tmdb', `${KEY}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      ...(JSON.parse(readFileSync(file, 'utf8')) as object),
      seasons: Object.entries(seasons).map(([season, day]) => ({
        season_number: Number(season),
        episode_count: 8,
        air_date: day,
      })),
      last_episode_to_air: episode(last),
      next_episode_to_air: episode(next),
    }),
  )
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

const OPENED = { 1: '2019-05-01', 2: '2020-05-01', 3: '2022-05-01' }
const PREMIERE = { seasons: { ...OPENED, 4: '2026-11-13' } }

const saw = (f: Fixture, person: string, episodes = ['tt9050711']) =>
  f.ok(markEpisodes({ person, show: VILA, episodes }))

/** What Vila Serena's card says, wherever the home has it. */
const badgeOf = (home: {
  unfinished: readonly { id: string }[]
  shelves: readonly { films: readonly { id: string }[] }[]
}) => {
  const card = [
    ...home.unfinished,
    ...home.shelves.flatMap((row) => row.films),
  ].find(({ id }) => id === VILA)
  expect(card).toBeDefined()
  return (card as { badge?: { kind: string; text: string } }).badge
}

/** The same after the day's read, as `vars` answer it. */
const readBadge = async (
  f: Fixture,
  token: string,
  vars: Record<string, string | undefined>,
  attendees = ['iara'],
) => {
  await f.ok(refreshFollowedShows, vars)
  return badgeOf(
    await f.ok(tvShelves(token, attendees[0]!, undefined, attendees), vars),
  )
}

const NEW_SEASON = { kind: 'episodes', text: 'Nova temporada' }

test('a Série she started says "Nova temporada" for 30 days, until she sees an Episódio of it', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  expect(await readBadge(f, token, dated(f, PREMIERE))).toEqual(NEW_SEASON)
  const on = (FILMES_HOJE: string) => ({ ...dated(f, PREMIERE), FILMES_HOJE })
  expect(await readBadge(f, token, on('2026-12-13'))).toEqual(NEW_SEASON)
  expect(await readBadge(f, token, on('2026-12-14'))).toBeUndefined()
  {
    using db = new DatabaseSync(f.database)
    db.exec(`INSERT INTO episodios (id, serie_id, temporada, numero, titulo)
      VALUES ('tt9050798', '${VILA}', 4, 1, 'Volta'),
             ('tt9050799', '${VILA}', 4, 2, 'Maré')`)
  }
  await saw(f, 'iara', ['tt9050798'])
  expect(await readBadge(f, token, dated(f, PREMIERE))).toBeUndefined()
})

const next = (day: string, season = 3, number = 2): Dates => ({
  seasons: OPENED,
  next: [season, number, day],
})

test('without a new Temporada, it says the day of the next Episódio, until that day is over', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  const friday = dated(f, next('2026-11-27'))
  const NEXT = { kind: 'episodes', text: 'Próximo episódio: sex, 27 nov' }
  expect(await readBadge(f, token, friday)).toEqual(NEXT)
  const kept = async (FILMES_HOJE: string) =>
    badgeOf(await f.ok(tvShelves(token, 'iara'), { ...friday, FILMES_HOJE }))
  expect(await kept('2026-11-27')).toEqual(NEXT)
  expect(await kept('2026-11-28')).toBeUndefined()
})

test('a Temporada still to open says its day, and one she has begun leaves the next Episódio', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara', ['tt9050713'])
  const dates = (opening: Dates) => ({
    ...dated(f, opening),
    FILMES_CACHE: join(f.root, `${opening.next?.[0]}.sqlite`),
  })
  expect(await readBadge(f, token, dates(next('2026-11-27', 4, 1)))).toEqual({
    kind: 'episodes',
    text: 'Nova temporada: sex, 27 nov',
  })
  const weekly = dates({
    seasons: { 1: '2019-05-01', 2: '2026-11-13' },
    next: [2, 3, '2026-11-27'],
  })
  expect(await readBadge(f, token, weekly)).toMatchObject({
    text: 'Próximo episódio: sex, 27 nov',
  })
})

test('only a Série she started or has in a list says it, before who it suits', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const vars = dated(f, PREMIERE)
  await saw(f, 'bruno')
  await f.ok(refreshFollowedShows, vars)
  const card = async (...attendees: string[]) =>
    badgeOf(
      await f.ok(tvShelves(token, attendees[0]!, undefined, attendees), vars),
    )
  expect(await card('bruno')).toEqual(NEW_SEASON)
  // Another's Série is not hers, but in a group it is someone's.
  expect(await card('iara')).toBeUndefined()
  expect(await card('iara', 'bruno')).toEqual(NEW_SEASON)
  // A Lista of hers is enough, as are Minha lista and stopping in its first
  // Episódio.
  await f.ok(listCreate({ title: 'Mar', items: [{ film: VILA }] }), undefined, {
    owner: 'iara',
  })
  expect(await card('iara')).toEqual(NEW_SEASON)
  expect(await card('teo')).toBeUndefined()
  await f.ok(
    tvPosition(token, ['teo'], VILA, 1000, [0], {
      episode: 'tt9050711',
      season: 1,
      number: 1,
    }),
  )
  expect(await card('teo')).toEqual(NEW_SEASON)
})

test('Minha lista is enough for the day to be read, and no date is no badge', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await f.ok(watchlistAdd({ person: 'iara', film: VILA }))
  const vars = (dates: Dates, cache: string) => ({
    ...dated(f, dates),
    FILMES_CACHE: join(f.root, cache),
  })
  expect(await readBadge(f, token, vars({}, 'a.sqlite'))).toBeUndefined()
  expect(await readBadge(f, token, vars(PREMIERE, 'b.sqlite'))).toEqual(
    NEW_SEASON,
  )
})

test('a TMDB that fails leaves the home and the dates it has, for a week', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  const answered = dated(f, next('2026-12-04'))
  await f.ok(refreshFollowedShows, answered)
  recordFailure(answered.FILMES_GRAVACOES, 'tmdb', KEY, { motivo: 'HTTP 503' })
  const later = (FILMES_HOJE: string) =>
    readBadge(f, token, { ...answered, FILMES_HOJE })
  expect(await later('2026-11-27')).toBeDefined()
  // Then that day may have changed.
  expect(await later('2026-11-28')).toBeUndefined()
})

test('the home asks TMDB for no dates, and the day after the read asks again', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  const vars = dated(f, next('2026-11-27'))
  await f.ok(tvShelves(token, 'iara'), vars)
  const readOn = () =>
    cacheRows(join(f.root, 'filmes-cache.sqlite'))
      .filter((row) => row['chave'] === KEY)
      .map((row) => row['obtido_em'])
  expect(readOn()).toEqual([])
  await f.ok(refreshFollowedShows, vars)
  expect(readOn()).toEqual(['2026-11-20'])
  await f.ok(refreshFollowedShows, { ...vars, FILMES_HOJE: '2026-11-21' })
  expect(readOn()).toEqual(['2026-11-21'])
})

test('a home kept in memory loses the badge when its day is over in Brazil', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date('2026-11-27T23:59:00-03:00'),
  })
  onTestFinished(() => void vi.useRealTimers())
  const engine = makeEngine({
    ...f.vars,
    ...dated(f, next('2026-11-27')),
    FILMES_HOJE: undefined,
  })
  onTestFinished(() => engine.dispose())
  const home = async () => {
    const outcome = await engine.run(tvShelves(token, 'iara'))
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return badgeOf(outcome.output)
  }
  await engine.run(refreshFollowedShows)
  expect(await home()).toBeDefined()
  vi.setSystemTime(new Date('2026-11-28T00:01:00-03:00'))
  expect(await home()).toBeUndefined()
})

test('a broken show recording logs only the failure kind and the refresh continues', async () => {
  const { f } = await viewingFixture(useFixture())
  await saw(f, 'iara')
  const vars = dated(f, PREMIERE)
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb', KEY + '.json'),
    'private-recording',
  )
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  onTestFinished(() => {
    log.mockRestore()
  })
  await f.ok(refreshFollowedShows, vars)
  const output = log.mock.calls.flat().join('\n')
  expect(output).toContain('show dates: Die')
  expect(output).not.toContain('private')
  expect(output).not.toContain('SyntaxError')
})
