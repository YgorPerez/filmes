import {
  appendFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { Effect } from 'effect'
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import {
  currentEpisode,
  dueNotifications,
  subscribePush,
  episodeCalendar,
  DataStore,
  episodeHistory,
  filmPage,
  importImdb,
  makeEngine,
  markEpisodes,
  markHouseholdEpisodes,
  householdProgress,
  progress,
  rebuild,
  refreshAddedEpisodes,
  seasonPreviews,
  showEpisodes,
  tvPosition,
  pairTv,
  unfinishedFilms,
  unmarkEpisode,
  type Vars,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { AS_BRUNO, asBruno, CASA } from './households/support.ts'
import {
  OFFLINE,
  RECORDED,
  recordFailure,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

// The Episódios TMDB gives an added show (#4083, spec #4076). Luzes do Porto
// (65001) has two in the fixture's answers, with no IMDb id until
// `withImdbIds` or a dump's rows give them one.

const LUZES = 'tt9408201'
/** Their provisional ids: ten digits from a zero, which IMDb never gives. */
const FIRST = 'tt0006500101'
const SECOND = 'tt0006500102'
/** The IMDb ids they get. */
const FIRST_IMDB = 'tt9408211'
const SECOND_IMDB = 'tt9408212'

const kept = Effect.flatMap(DataStore, (store) => store.keptAdditions)

const ids = async (fixture: Fixture, vars: Vars = OFFLINE) =>
  (await fixture.ok(showEpisodes({ show: LUZES }), vars)).episodes.map(
    (e) => e.episode,
  )

/** Recordings where TMDB knows the IMDb ids of `known`. */
const withImdbIds = (
  fixture: Fixture,
  known: Readonly<Record<string, string>>,
): Vars => {
  const recordings = recordingsCopy(fixture)
  for (const [episode, imdb] of Object.entries(known))
    writeFileSync(
      join(recordings, `tmdb/externos-episodio-${episode}.json`),
      JSON.stringify({ id: Number(episode), imdb_id: imdb }),
    )
  return { ...RECORDED, FILMES_GRAVACOES: recordings }
}

const mark = (fixture: Fixture, episodes: string[], rating?: number) =>
  fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: LUZES,
      episodes,
      date: '2026-11-19',
      ...(rating !== undefined && { rating }),
    }),
    OFFLINE,
  )

const marks = async (fixture: Fixture, vars: Vars = OFFLINE) =>
  (await fixture.ok(episodeHistory('bruno'), vars))
    .filter((show) => show.show === LUZES)
    .flatMap((show) => show.seasons)
    .flatMap((season) => season.episodes)
    .map((e) => [e.episode, e.code, e.rating])

describe('an added show has the Episódios of TMDB', () => {
  test('a premiere imported first gets its episodes in the same engine', async () => {
    const fixture = useFixture()
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    try {
      const imported = await engine.run(
        importImdb({
          person: 'bruno',
          original: 'ratings.csv',
          content: new TextEncoder().encode(
            'Const,Your Rating,Date Rated,Title,Title Type\n' +
              LUZES +
              ',8,2026-11-19,Harbour Lights,TV Series\n',
          ),
          author: { name: 'Bruno', email: 'bruno@example.org' },
        }),
      )
      expect(imported.exitCode).toBe(0)
      expect((await engine.run(kept)).output).toContainEqual(
        expect.objectContaining({ tconst: LUZES, episodes: null }),
      )
      for (let read = 0; read < 2; read++) {
        expect((await engine.run(releasesOfTheDay())).exitCode).toBe(0)
        const listed = await engine.run(showEpisodes({ show: LUZES }))
        expect(listed.output).toMatchObject({
          episodes: [{ episode: FIRST }, { episode: SECOND }],
        })
      }
      expect((await engine.run(kept)).output).toContainEqual(
        expect.objectContaining({
          tconst: LUZES,
          episodes: [
            expect.objectContaining({ tmdbId: 6500101 }),
            expect.objectContaining({ tmdbId: 6500102 }),
          ],
        }),
      )
    } finally {
      await engine.dispose()
    }
  })

  test('from the read that joined it, and she marks and rates one', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)

    const calendar = await fixture.ok(seasonPreviews(LUZES, 1), OFFLINE)
    expect(calendar.episodes).toMatchObject([
      { episode: FIRST, airDate: '2026-11-15', today: '2026-11-20' },
      { episode: SECOND, airDate: '2026-11-19' },
    ])
    const listed = await fixture.ok(showEpisodes({ show: LUZES }), OFFLINE)
    expect(listed.episodes).toEqual([
      {
        episode: FIRST,
        season: 1,
        number: 1,
        code: 'T1E1',
        title: 'O Primeiro Apagão',
      },
      {
        episode: SECOND,
        season: 1,
        number: 2,
        code: 'T1E2',
        title: 'Maré Alta',
      },
    ])

    await mark(fixture, [FIRST], 9)
    expect(await marks(fixture)).toEqual([[FIRST, 'T1E1', 9]])
    const { shows } = await fixture.ok(progress({ person: 'bruno' }))
    expect(shows.find((s) => s.show === LUZES)).toMatchObject({
      last: { episode: FIRST },
      next: { episode: SECOND },
    })
  })

  test('and keeps them through a rebuild with no TMDB', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    await mark(fixture, [FIRST], 9)
    const elsewhere = {
      ...OFFLINE,
      FILMES_CACHE: `${fixture.root}/another-cache.sqlite`,
    }

    await fixture.ok(rebuild, elsewhere)

    expect(await ids(fixture, elsewhere)).toEqual([FIRST, SECOND])
    expect(await marks(fixture, elsewhere)).toEqual([[FIRST, 'T1E1', 9]])
  })
})

/** The dumps' folder with the show and these Episódios of it:
 * `[id, season, number, year]`. */
const dumpsWith = (
  fixture: Fixture,
  episodes: ReadonlyArray<readonly [string, number, number, number]>,
): Vars => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  appendFileSync(
    join(catalog, 'filmes.csv'),
    `${LUZES},Harbour Lights,2026,,120,,show,\n`,
  )
  appendFileSync(
    join(catalog, 'episodios.csv'),
    episodes
      .map(
        ([id, s, n, year]) => `${id},${LUZES},${s},${n},IMDb ${n},${year},\n`,
      )
      .join(''),
  )
  return { ...OFFLINE, FILMES_CATALOGO: catalog }
}

test('Continuar assistindo follows early marks, resumes and finishes the season', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const early = { ...OFFLINE, FILMES_HOJE: '2026-11-14' }
  const card = async (vars: Vars = early) =>
    (await fixture.ok(unfinishedFilms(), vars, AS_BRUNO)).find(
      (f) => f.id === LUZES,
    )
  await fixture.ok(
    markEpisodes({ person: 'bruno', show: LUZES, upTo: FIRST }),
    early,
  )
  const navigation = await fixture.ok(
    showEpisodes({ show: LUZES, airDates: true }),
    early,
  )
  expect(navigation.episodes).toMatchObject([
    { episode: FIRST, airDate: '2026-11-15', today: '2026-11-14' },
    { episode: SECOND, airDate: '2026-11-19', today: '2026-11-14' },
  ])
  expect(await card()).toMatchObject({
    position: 0,
    episode: { episode: SECOND, airDate: '2026-11-19', today: '2026-11-14' },
  })
  expect((await card(OFFLINE))?.episode).not.toHaveProperty('airDate')
  const { deviceToken: tv } = await asBruno(fixture, pairTv(CASA))
  await fixture.ok(
    tvPosition(tv, ['bruno'], LUZES, 30_000, [0], SECOND_TARGET),
    early,
  )
  expect(await card()).toMatchObject({
    position: 30_000,
    episode: SECOND_TARGET,
  })
  expect((await card())?.episode).not.toHaveProperty('airDate')
  await fixture.ok(
    tvPosition(tv, ['bruno'], LUZES, 0, [1], {
      ...FIRST_TARGET,
      completed: true,
    }),
    early,
  )
  expect(await card()).toMatchObject({
    position: 30_000,
    episode: SECOND_TARGET,
  })
  await fixture.ok(
    tvPosition(tv, ['bruno'], LUZES, 0, [2], {
      ...SECOND_TARGET,
      completed: true,
    }),
    early,
  )
  expect(await card()).toBeUndefined()
  await fixture.ok(
    tvPosition(tv, ['bruno'], LUZES, 0, [3], {
      ...FIRST_TARGET,
      completed: true,
    }),
    early,
  )
  expect(await card()).toBeUndefined()
})

const IMDB_IDS = { 6500101: FIRST_IMDB, 6500102: SECOND_IMDB }

const FIRST_TARGET = { episode: FIRST, season: 1, number: 1 }
const SECOND_TARGET = { episode: SECOND, season: 1, number: 2 }

/** Bruno has something under each kind of record that names an Episódio. */
const everyRecord = async (fixture: Fixture) => {
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: LUZES,
      episodes: [FIRST],
      date: '2026-11-19',
      rating: 9,
      receipt: 'a'.repeat(64),
    }),
    OFFLINE,
  )
  const { deviceToken: tv } = await asBruno(fixture, pairTv(CASA))
  const at = (target: typeof FIRST_TARGET, position: number, rev: number) =>
    fixture.ok(
      tvPosition(tv, ['bruno'], LUZES, position, [rev], target),
      OFFLINE,
    )
  await at(FIRST_TARGET, 30_000, 0)
  await at(SECOND_TARGET, 60_000, 1)
  await fixture.ok(
    markHouseholdEpisodes({ household: CASA, show: LUZES, upTo: FIRST }),
    OFFLINE,
    AS_BRUNO,
  )
  fixture.docs.write(
    'sessions/2026-11-19-luzes.md',
    `---\ndate: 2026-11-19\nattendees: [bruno]\nrule: {name: default}\nchosen: ${LUZES}\nfeedback: {recorded_on: 2026-11-19, reactions: [], up_to: ${FIRST}}\n---\n`,
  )
  return tv
}

/** The documents that still have a provisional id. */
const withOldIds = (fixture: Fixture) =>
  fixture.docs
    .list('')
    .filter((path) => /tt0\d{9}/.test(fixture.docs.read(path)))

const expectMoved = async (fixture: Fixture, vars: Vars = OFFLINE) => {
  expect(await ids(fixture, vars)).toEqual([FIRST_IMDB, SECOND_IMDB])
  expect(await marks(fixture, vars)).toEqual([[FIRST_IMDB, 'T1E1', 9]])
  const { shows } = await fixture.ok(progress({ person: 'bruno' }), vars)
  expect(shows.find((s) => s.show === LUZES)).toMatchObject({
    last: { episode: FIRST_IMDB },
    next: { episode: SECOND_IMDB },
    watched: 1,
  })
  const going = await fixture.ok(unfinishedFilms(), vars, AS_BRUNO)
  expect(going.filter((t) => t.id === LUZES)).toMatchObject([
    {
      episode: { episode: SECOND_IMDB },
      position: 60_000,
      places: { [FIRST_IMDB]: 30_000 },
    },
  ])
  const casa = await fixture.ok(
    householdProgress({ household: CASA }),
    vars,
    AS_BRUNO,
  )
  expect(casa.shows).toMatchObject([{ last: { episode: FIRST_IMDB } }])
  expect(withOldIds(fixture)).toEqual([])
}

describe('when the IMDb id arrives, everything under the provisional one moves', () => {
  test('by TMDB, and a second read changes nothing', async () => {
    const fixture = useFixture()
    await everyRecord(fixture)
    const known = withImdbIds(fixture, IMDB_IDS)

    expect(await fixture.ok(refreshAddedEpisodes(), known)).toBe(true)

    await expectMoved(fixture)
    expect(
      (await fixture.ok(seasonPreviews(LUZES, 1), OFFLINE)).episodes,
    ).toMatchObject([
      { episode: FIRST_IMDB, airDate: '2026-11-15' },
      { episode: SECOND_IMDB, airDate: '2026-11-19' },
    ])
    expect(fixture.docs.read('sessions/2026-11-19-luzes.md')).toContain(
      `up_to: ${FIRST_IMDB}`,
    )
    const since = fixture.trackChanges()
    await fixture.ok(refreshAddedEpisodes(), known)
    expect(since()).toEqual([])
    await expectMoved(fixture)
  })

  test('by a rebuild whose dumps have it, at the next start', async () => {
    const fixture = useFixture()
    await everyRecord(fixture)
    const dumps = dumpsWith(fixture, [
      [FIRST_IMDB, 1, 1, 2026],
      [SECOND_IMDB, 1, 2, 2026],
    ])

    await fixture.ok(rebuild, dumps)

    await expectMoved(fixture, dumps)
    const since = fixture.trackChanges()
    await expectMoved(fixture, dumps)
    expect(since()).toEqual([])
  })

  test('and a rebuild with no id of it later keeps the one TMDB gave', async () => {
    const fixture = useFixture()
    await everyRecord(fixture)
    await fixture.ok(refreshAddedEpisodes(), withImdbIds(fixture, IMDB_IDS))

    await fixture.ok(rebuild, OFFLINE)

    expect(await ids(fixture)).toEqual([FIRST_IMDB, SECOND_IMDB])
    await expectMoved(fixture)
  })

  test('marks on both ids become one, with the first day and the newest rating', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const line = (day: string, id: string, rating: number) =>
      `- ${day} · conversa com o Dono · Luzes do Porto (${LUZES}) · T1E1 O Primeiro Apagão (${id}) · nota ${rating}\n`
    fixture.docs.write(
      'episodes/bruno.md',
      `## Episódios vistos\n\n${line('2026-11-16', FIRST, 6)}${line('2026-11-18', FIRST_IMDB, 8)}`,
    )

    await fixture.ok(refreshAddedEpisodes(), withImdbIds(fixture, IMDB_IDS))

    expect(fixture.docs.read('episodes/bruno.md')).toContain(
      line('2026-11-16', FIRST_IMDB, 8).trim(),
    )
    expect(await marks(fixture)).toEqual([[FIRST_IMDB, 'T1E1', 8]])
  })

  test('a device that still says the old id marks, plays and unmarks the new one', async () => {
    const fixture = useFixture()
    const tv = await everyRecord(fixture)
    await fixture.ok(refreshAddedEpisodes(), withImdbIds(fixture, IMDB_IDS))

    await fixture.ok(
      tvPosition(tv, ['bruno'], LUZES, 70_000, [2], SECOND_TARGET),
      OFFLINE,
    )
    await mark(fixture, [SECOND])
    expect((await marks(fixture)).map(([id]) => id)).toEqual([
      FIRST_IMDB,
      SECOND_IMDB,
    ])
    await fixture.ok(
      unmarkEpisode({ person: 'bruno', episode: SECOND }),
      OFFLINE,
    )

    await expectMovedPosition(fixture, 70_000)
    expect(await fixture.ok(currentEpisode(SECOND), OFFLINE)).toBe(SECOND_IMDB)
    expect((await marks(fixture)).map(([id]) => id)).toEqual([FIRST_IMDB])
    expect(withOldIds(fixture)).toEqual([])
  })
})

const expectMovedPosition = async (fixture: Fixture, position: number) =>
  expect(
    (await fixture.ok(unfinishedFilms(), OFFLINE, AS_BRUNO)).filter(
      (t) => t.id === LUZES,
    ),
  ).toMatchObject([{ episode: { episode: SECOND_IMDB }, position }])

afterEach(() => {
  vi.restoreAllMocks()
})

/** What the engine logs from now on. */
const logged = () => {
  const lines: string[] = []
  for (const method of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation((...args) => {
      lines.push(args.map(String).join(' '))
    })
  return () => lines.join('\n')
}

describe('a mark it cannot place stays, and the log says why', () => {
  test.each([
    {
      name: 'IMDb has an episode of another year in its place',
      rows: [[FIRST_IMDB, 1, 1, 2020]],
      reason: 'IMDb has another episode in its place',
    },
    {
      name: 'IMDb splits the seasons in another way',
      rows: [
        [FIRST_IMDB, 2, 1, 2026],
        [SECOND_IMDB, 2, 2, 2026],
      ],
      reason: 'IMDb splits the seasons in another way',
    },
  ] as const)('$name', async ({ rows, reason }) => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    await mark(fixture, [FIRST], 9)
    const dumps = dumpsWith(fixture, rows)
    await fixture.ok(rebuild, dumps)
    const log = logged()

    expect((await marks(fixture, dumps)).map(([id, , r]) => [id, r])).toEqual([
      [FIRST, 9],
    ])
    expect(fixture.docs.read('episodes/bruno.md')).toContain(FIRST)
    expect(log()).toContain(`${FIRST} stay on it: ${reason}`)
    expect(log()).not.toContain('bruno')
  })
})

test('a rating of a provisional Episódio goes to Trakt once, when it has its IMDb id', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const known = withImdbIds(fixture, IMDB_IDS)
  const recordings = String(known['FILMES_GRAVACOES'])
  const answerTo = (kind: string, body: unknown) => {
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex')
      .slice(0, 12)
    mkdirSync(join(recordings, 'trakt'), { recursive: true })
    writeFileSync(
      join(recordings, 'trakt', `post-${kind}-${hash}.json`),
      JSON.stringify({
        request: { path: `/sync/${kind}`, body },
        response: { not_found: { episodes: [] } },
      }),
    )
  }
  const at = '2026-11-19T12:00:00.000Z'
  const ofFirst = { ids: { imdb: FIRST_IMDB } }
  answerTo('history', { episodes: [{ ...ofFirst, watched_at: at }] })
  answerTo('ratings', { episodes: [{ ...ofFirst, rating: 9, rated_at: at }] })
  const accessToken = vi.fn<(person: string) => Promise<string>>(
    async () => 'fixture-token',
  )
  const engine = makeEngine(
    { ...fixture.vars, ...known },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  const log = logged()
  try {
    const marked = await engine.run(
      markEpisodes({
        person: 'bruno',
        show: LUZES,
        episodes: [FIRST],
        date: '2026-11-19',
        rating: 9,
      }),
    )
    expect(marked).toMatchObject({ exitCode: 0 })
    expect(marked.output).not.toHaveProperty('warnings')
    expect(accessToken).not.toHaveBeenCalled()

    await engine.run(refreshAddedEpisodes())

    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'bruno',
    ])
    expect(log()).not.toContain('Trakt')
    await engine.run(refreshAddedEpisodes())
    expect(accessToken).toHaveBeenCalledTimes(2)
  } finally {
    await engine.dispose()
  }
})

describe('what a Trakt that is out did not take', () => {
  /** Trakt's answers, by the kind of the send and its body. */
  const traktSays = (vars: Vars) => {
    const folder = join(String(vars['FILMES_GRAVACOES']), 'trakt')
    mkdirSync(folder, { recursive: true })
    return (kind: 'history' | 'ratings', episode: object) => {
      const body = { episodes: [episode] }
      const hash = createHash('sha256')
        .update(JSON.stringify(body))
        .digest('hex')
        .slice(0, 12)
      writeFileSync(
        join(folder, `post-${kind}-${hash}.json`),
        JSON.stringify({
          request: { path: `/sync/${kind}`, body },
          response: { not_found: { episodes: [] } },
        }),
      )
    }
  }
  const OWED = 'trakt-due/bruno.json'
  const at = '2026-11-19T12:00:00.000Z'
  const ofFirst = { ids: { imdb: FIRST_IMDB } }

  /** One daily read of a process of its own, with Bruno's Trakt connected. */
  const dailyRead = async (fixture: Fixture, vars: Vars) => {
    const accessToken = vi.fn<(person: string) => Promise<string>>(
      async () => 'fixture-token',
    )
    const engine = makeEngine(
      { ...fixture.vars, ...vars },
      { trakt: { clientId: 'fixture', accessToken } },
    )
    try {
      await engine.run(refreshAddedEpisodes())
    } finally {
      await engine.dispose()
    }
    return accessToken.mock.calls.length
  }

  test('is sent by the next process, and then no more', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    await mark(fixture, [FIRST], 9)
    const known = withImdbIds(fixture, IMDB_IDS)
    const log = logged()

    // No recorded answer: the send fails.
    await dailyRead(fixture, known)

    expect(await marks(fixture)).toEqual([[FIRST_IMDB, 'T1E1', 9]])
    expect(JSON.parse(fixture.docs.read(OWED))).toEqual({
      history: [FIRST_IMDB],
      ratings: [FIRST_IMDB],
    })
    expect(log()).toContain('sent again later')
    expect(log()).not.toContain('bruno')

    const answers = traktSays(known)
    answers('history', { ...ofFirst, watched_at: at })
    answers('ratings', { ...ofFirst, rating: 9, rated_at: at })
    expect(await dailyRead(fixture, known)).toBe(2)

    expect(fixture.docs.exists(OWED)).toBe(false)
    expect(await dailyRead(fixture, known)).toBe(0)
  })

  test('has the rating alone when the IMDb id had a mark with none', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const line = (id: string, more = '') =>
      `- 2026-11-19 · conversa com o Dono · Luzes do Porto (${LUZES}) · T1E1 O Primeiro Apagão (${id})${more}\n`
    fixture.docs.write(
      'episodes/bruno.md',
      `## Episódios vistos\n\n${line(FIRST, ' · nota 9')}${line(FIRST_IMDB)}`,
    )
    logged()

    await dailyRead(fixture, withImdbIds(fixture, IMDB_IDS))

    expect(await marks(fixture)).toEqual([[FIRST_IMDB, 'T1E1', 9]])
    expect(JSON.parse(fixture.docs.read(OWED))).toEqual({
      history: [],
      ratings: [FIRST_IMDB],
    })
  })

  test('has the mark when the IMDb id had only a Nota, which stays its service’s (#5081)', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const line = (day: string, id: string, more = '') =>
      `- ${day} · conversa com o Dono · Luzes do Porto (${LUZES}) · T1E1 O Primeiro Apagão (${id})${more}\n`
    const rating = ' · nota 7 · nota de simkl'
    fixture.docs.write(
      'episodes/bruno.md',
      `## Episódios vistos\n\n${line('2026-11-19', FIRST)}${line('2026-11-16', FIRST_IMDB, ` · só nota${rating}`)}`,
    )
    logged()

    await dailyRead(fixture, withImdbIds(fixture, IMDB_IDS))

    expect(fixture.docs.read('episodes/bruno.md')).toContain(
      line('2026-11-19', FIRST_IMDB, rating),
    )
    expect(JSON.parse(fixture.docs.read(OWED))).toEqual({
      history: [FIRST_IMDB],
      ratings: [],
    })
  })
})

describe('TMDB out', () => {
  const FAILURE = { motivo: 'HTTP 503' }

  test('the show joins with no Episódio, and the next read brings them', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    const out = { ...RECORDED, FILMES_GRAVACOES: recordings }
    recordFailure(recordings, 'tmdb', 'episodios-tv-65001-1', FAILURE)

    await fixture.ok(releasesOfTheDay({}), out)

    expect(await ids(fixture)).toEqual([])
    expect(await fixture.ok(refreshAddedEpisodes(), out)).toBe(false)
    expect(await fixture.ok(refreshAddedEpisodes(), RECORDED)).toBe(true)
    expect(await ids(fixture)).toEqual([FIRST, SECOND])
  })

  test('a show that has Episódios keeps them', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const recordings = recordingsCopy(fixture)
    recordFailure(recordings, 'tmdb', 'episodios-tv-65001-1', FAILURE)

    await fixture.ok(refreshAddedEpisodes(), {
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
      FILMES_CACHE: `${fixture.root}/another-cache.sqlite`,
    })

    expect(await ids(fixture)).toEqual([FIRST, SECOND])
    const luzes = (await fixture.ok(kept)).find((e) => e.tconst === LUZES)
    expect(luzes?.episodes?.map((e) => e.tmdbId)).toEqual([6500101, 6500102])
  })
})

test('its new season is a Lançamento, and opens with the Episódios of TMDB (#4085)', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const recordings = recordingsCopy(fixture)
  const edit = (
    key: string,
    change: (answer: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const path = join(recordings, `tmdb/${key}.json`)
    writeFileSync(
      path,
      JSON.stringify(
        change(
          JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>,
        ),
      ),
    )
  }
  const whole = await fixture.ok(
    markEpisodes({ person: 'bruno', show: LUZES, episodes: [FIRST, SECOND] }),
    { ...OFFLINE, FILMES_HOJE: '2026-11-14' },
  )
  expect(whole.progress).toBeNull()
  const pending = async (vars: Vars) =>
    (await fixture.ok(unfinishedFilms(), vars, AS_BRUNO)).find(
      (film) => film.id === LUZES,
    )
  expect(await pending(OFFLINE)).toBeUndefined()
  const opens = '2027-06-10'
  const show = {
    id: 65001,
    name: 'Luzes do Porto',
    original_name: 'Harbour Lights',
    first_air_date: '2026-11-15',
    popularity: 9,
    genre_ids: [18],
  }
  edit('temporadas-novas-populares', (page) => ({ ...page, results: [show] }))
  edit('temporadas-novas-servicos-BR', (page) => ({ ...page, results: [] }))
  writeFileSync(
    join(recordings, 'tmdb/temporadas-tv-65001.json'),
    JSON.stringify({
      ...show,
      seasons: [{ season_number: 2, air_date: opens, episode_count: 1 }],
      external_ids: { imdb_id: LUZES },
    }),
  )
  const later = {
    ...RECORDED,
    FILMES_GRAVACOES: recordings,
    FILMES_CACHE: `${fixture.root}/later-cache.sqlite`,
    // The day of the week TMDB is asked about it.
    FILMES_HOJE: '2027-06-02',
  }
  const seasonsOf = async () =>
    (
      await fixture.ok(filmPage({ id: LUZES, viewer: 'bruno' }), later)
    ).seasons.map(({ number, episodes }) => [
      number,
      episodes.map((e) => e.episode),
    ])
  const seasonListed = async () =>
    (await fixture.ok(releasesOfTheDay({}), later)).items.find(
      (item) => item.filmId === LUZES,
    )
  // TMDB has the season and none of its Episódios: the page has none to say.
  expect(await seasonListed()).toMatchObject({ kind: 'season', season: 2 })
  expect(await seasonsOf()).toEqual([[1, [FIRST, SECOND]]])

  edit('episodios-tv-65001-1', (answer) => ({
    ...answer,
    seasons: [
      { season_number: 1, episode_count: 2 },
      { season_number: 2, episode_count: 1 },
    ],
    'season/2': {
      episodes: [
        {
          id: 6500201,
          season_number: 2,
          episode_number: 1,
          name: 'A Volta',
          air_date: opens,
          runtime: 50,
        },
      ],
    },
  }))
  await fixture.ok(refreshAddedEpisodes(), later)
  expect(await pending(later)).toMatchObject({
    episode: { code: 'T2E1', airDate: opens, today: '2027-06-02' },
  })

  expect(await seasonListed()).toMatchObject({ kind: 'season', season: 2 })
  expect(await seasonsOf()).toEqual([
    [1, [FIRST, SECOND]],
    [2, ['tt0006500201']],
  ])
})

test('a provisional episode already announced stays claimed after IMDb and a date change', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  await mark(fixture, [FIRST])
  await fixture.ok(
    subscribePush('bruno', {
      endpoint: 'https://push/bruno',
      device: 'Android',
      keys: { p256dh: 'key', auth: 'auth' },
    }),
  )
  expect(
    await fixture.ok(dueNotifications('episode'), {
      ...OFFLINE,
      FILMES_HOJE: '2026-11-19',
    }),
  ).toMatchObject([{ episode: SECOND }])
  const known = withImdbIds(fixture, IMDB_IDS)
  const path = join(
    String(known['FILMES_GRAVACOES']),
    'tmdb/episodios-tv-65001-1.json',
  )
  writeFileSync(
    path,
    readFileSync(path, 'utf8').replace('2026-11-19', '2026-11-20'),
  )
  await fixture.ok(refreshAddedEpisodes(), {
    ...known,
    FILMES_CACHE: join(fixture.root, 'later.sqlite'),
  })
  const { items } = await fixture.ok(episodeCalendar({ view: 'week' }), OFFLINE)
  expect(items).toContainEqual(
    expect.objectContaining({ episode: SECOND_IMDB, date: '2026-11-20' }),
  )
  expect(await fixture.ok(dueNotifications('episode'), OFFLINE)).toEqual([])
})
