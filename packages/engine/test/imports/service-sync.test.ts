// What comes from a connected service (#4197): Simkl by its API in memory (`sources/simkl-site.ts`), read into her data through
// the engine's edge. No request reaches the network, and the titles are made up.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  dismissWaiting,
  exportSource,
  forgetService,
  importSimkl,
  makeEngine,
  markEpisodes,
  personRate,
  previewImport,
  rebuild,
  removeImport,
  reloadData,
  serviceSummary,
  setShowState,
  showStates,
  simklService,
  syncService,
  syncServices,
  updateAnimeMap,
  type Engine,
  type Outcome,
} from '../../src/index.ts'
import { zipOf } from './zip.ts'
import { ROOT, useFixture } from '../fixture.ts'
import { recordingsCopy } from '../sources/support.ts'
import {
  refusal,
  SimklLogins,
  SimklSite,
  type SimklItem,
} from '../sources/simkl-site.ts'

const HARBOR = 'tt9050701'
const TITAN = 'tt2560140'

/** Vila Serena, from the fixture's Catálogo. */
const harbor: SimklItem = {
  kind: 'shows',
  simkl: 501,
  ids: { imdb: HARBOR, tvdb: '9501' },
  title: 'Quiet Harbor',
  year: 2019,
  status: 'watching',
  watchedAt: '2026-10-02T21:00:00Z',
  episodes: [
    [1, 1, '2026-10-01T21:00:00Z'],
    [1, 2, '2026-10-02T21:00:00Z'],
  ],
}

const tram: SimklItem = {
  kind: 'movies',
  simkl: 601,
  ids: { imdb: 'tt9000202' },
  title: 'The Last Tram',
  year: 2019,
  status: 'completed',
  rating: 9,
  ratedAt: '2026-09-02T10:00:00Z',
  watchedAt: '2026-09-01T21:30:00Z',
}

/** A second half of a season: Simkl's twelfth-of-its-own is the IMDb's 22nd of the third. */
const titan: SimklItem = {
  kind: 'anime',
  simkl: 702,
  ids: { mal: '38524', anilist: '104578' },
  title: 'Titan Season 3 Part 2',
  year: 2019,
  anime_type: 'tv',
  status: 'completed',
  rating: 10,
  ratedAt: '2026-08-10T10:00:00Z',
  watchedAt: '2026-08-09T20:00:00Z',
  episodes: [
    [1, 1, '2026-08-01T20:00:00Z'],
    [1, 2, '2026-08-09T20:00:00Z'],
  ],
}

const lost: SimklItem = {
  kind: 'movies',
  simkl: 602,
  ids: { imdb: 'tt9999901' },
  title: 'Lost Film',
  year: 2001,
  status: 'completed',
}

const engines: Engine[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const engine of engines.splice(0)) await engine.dispose()
})

const useSimkl = (...people: string[]) => {
  const fixture = useFixture()
  const site: SimklSite = new SimklSite().install()
  const logins = new SimklLogins(
    site,
    ...(people.length > 0 ? people : ['teo']),
  )
  const recordings = recordingsCopy(fixture)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: recordings, FILMES_TMDB_CHAVE: 'k' },
    { services: [simklService(logins.connection, 0)] },
  )
  engines.push(engine)
  const run = engine.run
  const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
    const done = await running
    if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
    return done.output
  }
  const rows = (sql: string, ...params: string[]) => {
    using db = new DatabaseSync(fixture.database, { readOnly: true })
    return db
      .prepare(sql)
      .all(...params)
      .map((row) => Object.values(row))
  }
  const facts = (person = 'teo') => ({
    ratings: rows(
      "SELECT filme_id, nota, data FROM notas WHERE pessoa = ? AND fato_id LIKE 'simkl:%' ORDER BY filme_id",
      person,
    ),
    seen: rows(
      "SELECT filme_id, assistida FROM ja_visto WHERE pessoa = ? AND fato_id LIKE 'simkl:%' ORDER BY filme_id",
      person,
    ),
    watchlist: rows(
      "SELECT filme_id FROM watchlist WHERE pessoa = ? AND fato_id LIKE 'simkl:%' ORDER BY filme_id",
      person,
    ).flat(),
    episodes: rows(
      'SELECT episodio_id, data, sem_data, fonte FROM episodios_vistos WHERE pessoa = ? ORDER BY episodio_id',
      person,
    ),
  })
  return {
    fixture,
    site,
    logins,
    run,
    ok,
    facts,
    rows,
    /** What TMDB answers for `key`. */
    tmdb: (key: string, body: unknown) =>
      writeFileSync(
        join(recordings, 'tmdb', `${key}.json`),
        JSON.stringify(body),
      ),
    sync: (asked = true, person = 'teo') =>
      ok(run(syncService({ person, service: 'simkl', asked }))),
    summary: (person = 'teo') =>
      ok(run(serviceSummary({ person, service: 'simkl' }))),
    forget: async (person = 'teo') => {
      logins.people.delete(person)
      logins.records.delete(person)
      return ok(run(forgetService({ person, service: 'simkl' })))
    },
    /** Attack on Titan in the Catálogo, and the anime map of its parts. */
    withTitan: async () => {
      using db = new DatabaseSync(fixture.database)
      db.prepare(
        "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, 'Titan', 2013, 900, 'show')",
      ).run(TITAN)
      const insert = db.prepare(
        'INSERT INTO episodios VALUES (?, ?, ?, ?, ?, 2013, 24)',
      )
      for (const [n, size] of [25, 12, 22, 28].entries())
        for (let number = 1; number <= size; number++)
          insert.run(`tt25${n + 1}${100 + number}`, TITAN, n + 1, number, 'x')
      db.close()
      await ok(run(updateAnimeMap))
    },
  }
}

const EVERY = '?extended=full&episode_watched_at=yes&include_all_episodes=yes'

test('the first read brings films and shows, the activities before the lists and one kind after another', async () => {
  const { site, sync, facts, logins } = useSimkl()
  site.put(harbor, tram, {
    kind: 'movies',
    simkl: 603,
    ids: { imdb: 'tt9000103' },
    title: 'Glass City',
    status: 'plantowatch',
    addedAt: '2026-10-05T10:00:00Z',
  })
  expect(await sync()).toEqual({
    status: 'synced',
    titles: 3,
    episodes: 2,
    unmatched: 0,
  })
  expect(site.asked).toEqual([
    '/sync/activities',
    `/sync/all-items/shows${EVERY}`,
    `/sync/all-items/movies${EVERY}`,
    `/sync/all-items/anime${EVERY}`,
    // Whose account it is, only on the first read of a connection.
    '/users/settings',
  ])
  expect(facts()).toEqual({
    ratings: [['tt9000202', 4.5, '2026-09-01']],
    seen: [],
    watchlist: ['tt9000103'],
    episodes: [
      ['tt9050711', '2026-10-01', 0, 'Simkl de Teo'],
      ['tt9050712', '2026-10-02', 0, 'Simkl de Teo'],
    ],
  })
  expect(logins.records.get('teo')).toMatchObject({ failure: null })
})

test('a later read asks only for what moved', async () => {
  const { site, sync, facts } = useSimkl()
  site.put(harbor, tram)
  await sync()
  site.asked.length = 0

  // Nothing moved.
  await sync()
  expect(site.asked).toEqual(['/sync/activities'])
  site.asked.length = 0

  // One list of one kind.
  const all = '2026-11-01T10:02:00Z'
  site.put({
    ...harbor,
    episodes: [...harbor.episodes!, [2, 1, '2026-11-01T09:00:00Z']],
  })
  expect(await sync()).toMatchObject({ episodes: 1 })
  expect(site.asked).toEqual([
    '/sync/activities',
    `/sync/all-items/shows${EVERY}&date_from=${all}`,
  ])
  expect(facts().episodes).toHaveLength(3)
  site.asked.length = 0

  // A rating is in no list of changes.
  site.rate(601, 6)
  await sync()
  expect(site.asked).toEqual([
    '/sync/activities',
    '/sync/ratings/movies?date_from=2026-11-01T10:03:00Z',
  ])
  expect(facts().ratings).toEqual([['tt9000202', 3, '2026-09-01']])
  site.rate(601, null)
  await sync()
  expect(facts()).toMatchObject({
    ratings: [],
    seen: [['tt9000202', '2026-09-01']],
  })
  site.asked.length = 0

  // Nor is a removal: her numbers there say what left.
  site.remove(601)
  await sync()
  expect(site.asked).toEqual([
    '/sync/activities',
    '/sync/all-items?extended=simkl_ids_only',
  ])
  expect(facts()).toMatchObject({ ratings: [], seen: [] })
  expect(facts().episodes).toHaveLength(3)
})

test("an anime's part goes to the Episódios it is, and its score to the show", async () => {
  const { site, sync, facts, withTitan } = useSimkl()
  await withTitan()
  site.put(titan)
  expect(await sync()).toMatchObject({ titles: 1, unmatched: 0 })
  expect(facts()).toMatchObject({
    ratings: [[TITAN, 5, '2026-08-10']],
    episodes: [
      ['tt253113', '2026-08-01', 0, 'Simkl de Teo'],
      ['tt253114', '2026-08-09', 0, 'Simkl de Teo'],
    ],
  })
})

test('a show finished in one go has no days, which Simkl makes up', async () => {
  const { site, sync, facts } = useSimkl()
  const last = '2026-07-01T10:00:00Z'
  site.put({
    ...harbor,
    status: 'completed',
    watchedAt: last,
    episodes: [
      [1, 1, last],
      [1, 2, last],
    ],
  })
  await sync()
  expect(facts().episodes.map(([id, , undated]) => [id, undated])).toEqual([
    ['tt9050711', 1],
    ['tt9050712', 1],
  ])
})

test('what has no match waits and is tried again', async () => {
  const { fixture, site, sync, summary, facts } = useSimkl()
  site.put(lost, {
    ...harbor,
    episodes: [...harbor.episodes!, [9, 1, '2026-10-03T21:00:00Z']],
  })
  expect(await sync()).toMatchObject({ titles: 1, episodes: 2, unmatched: 2 })
  const { waiting } = await summary()
  expect(waiting).toEqual([
    // Nobody could say what it is: only its number is kept.
    {
      key: 'simkl:501',
      kind: 'show',
      name: 'Quiet Harbor',
      year: 2019,
      number: '501',
      page: 'https://simkl.com/tv/501/quiet-harbor',
      reason: 'no_episode',
      episodes: 1,
      title: 'tt9050701',
      via: 'account',
      dismissed: false,
    },
    {
      key: 'simkl:602',
      kind: 'film',
      name: null,
      year: 2001,
      number: '602',
      page: 'https://simkl.com/movies/602/',
      reason: 'not_in_catalog',
      episodes: 0,
      title: 'tt9999901',
      via: 'account',
      dismissed: false,
    },
  ])
  expect(fixture.docs.read('unmatched/teo.json')).not.toMatch(/lost/i)

  {
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES ('tt9999901', 'Perdido', 2001, 900, 'film')",
    ).run()
  }
  // With nothing new there.
  expect(await sync()).toMatchObject({ titles: 2, unmatched: 1 })
  expect(facts().seen).toEqual([['tt9999901', null]])
})

test('a title she dismisses stays dismissed while its reason is the same', async () => {
  const { fixture, site, sync, summary, run, ok } = useSimkl()
  const special = {
    ...harbor,
    episodes: [
      ...harbor.episodes!,
      [9, 1, '2026-10-03T21:00:00Z'],
    ] as SimklItem['episodes'],
  }
  site.put(lost, special)
  await sync()
  const dismiss = (key: string) =>
    ok(run(dismissWaiting({ person: 'teo', service: 'simkl', key })))
  expect(await dismiss('simkl:501')).toEqual({ dismissed: 1 })
  expect(await dismiss('simkl:501')).toEqual({ dismissed: 0 })
  expect(await dismiss('simkl:999')).toEqual({ dismissed: 0 })
  const rows = async () =>
    (await summary()).waiting
      .map(({ key, reason, dismissed }) => [key, reason, dismissed])
      .toSorted(([a], [b]) => String(a).localeCompare(String(b)))
  const kept = [
    ['simkl:501', 'no_episode', true],
    ['simkl:602', 'not_in_catalog', false],
  ]
  expect(await rows()).toEqual(kept)
  // Read again as it was, and with a change in the same title.
  await sync()
  site.put({ ...special, rating: 8, ratedAt: '2026-10-04T10:00:00Z' })
  await sync()
  expect(await rows()).toEqual(kept)
  // She dismissed it for another reason: this one is news.
  const path = 'unmatched/teo.json'
  fixture.docs.write(
    path,
    fixture.docs
      .read(path)
      .replace(/("dismissed": *)"no_episode"/, '$1"several_titles"'),
  )
  expect(await rows()).toContainEqual(['simkl:501', 'no_episode', false])
})

test('a title the Catálogo lacks joins it, when TMDB knows it', async () => {
  const { site, sync, facts, tmdb } = useSimkl()
  tmdb('find-tt9999901-pt-BR', {
    movie_results: [
      {
        id: 7701,
        title: 'Perdido',
        original_title: 'Lost Film',
        release_date: '2001-03-01',
        adult: false,
      },
    ],
    tv_results: [],
  })
  site.put(lost)
  expect(await sync()).toMatchObject({ titles: 1, unmatched: 0 })
  expect(facts().seen).toEqual([['tt9999901', null]])
})

test('an adult title is not kept, not even its number', async () => {
  const { fixture, site, sync, summary } = useSimkl()
  site.put(
    {
      kind: 'movies',
      simkl: 666,
      ids: { imdb: 'tt9000301' },
      title: 'Shameful Garden',
      status: 'completed',
      rating: 7,
    },
    tram,
  )
  expect(await sync()).toMatchObject({ titles: 1, unmatched: 0 })
  expect((await summary()).waiting).toEqual([])
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toMatch(/shameful|\b666\b|tt9000301/i)
})

test('TMDB says of a title with no match whether its name may be kept', async () => {
  const { fixture, site, sync, summary, tmdb } = useSimkl()
  tmdb('find-tt9999901-pt-BR', {
    movie_results: [{ id: 1, adult: false }],
    tv_results: [],
  })
  tmdb('find-tt9999902-pt-BR', {
    movie_results: [{ id: 2, adult: true }],
    tv_results: [],
  })
  site.put(lost, {
    ...lost,
    simkl: 667,
    ids: { imdb: 'tt9999902' },
    title: 'Shameful Film',
  })
  expect(await sync()).toMatchObject({ unmatched: 1 })
  expect((await summary()).waiting).toMatchObject([
    { name: 'Lost Film', page: 'https://simkl.com/movies/602/lost-film' },
  ])
  expect(fixture.docs.read('unmatched/teo.json')).not.toMatch(/shameful|667/i)
})

test('the backup and the connection of the same list make each Fato once', async () => {
  const { site, sync, facts, run, ok, forget } = useSimkl('vera')
  const path = join(ROOT, 'tests/fixture/simkl/SimklBackup.json')
  const author = { name: 'Vera', email: 'vera@example.org' }
  await ok(
    run(
      importSimkl({
        person: 'vera',
        original: 'SimklBackup.json',
        content: readFileSync(path),
        author,
      }),
    ),
  )
  const before = facts('vera')
  const backup = JSON.parse(readFileSync(path, 'utf8')) as {
    movies: Record<string, unknown>[]
  }
  for (const item of backup.movies) {
    const { title, year, ids } = item['movie'] as {
      title: string
      year: number
      ids: Record<string, string | number>
    }
    const { simkl, ...others } = ids
    if (simkl === undefined) continue
    site.put({
      kind: 'movies',
      simkl: Number(simkl),
      ids: others as Record<string, string>,
      title,
      year,
      status: item['status'] as SimklItem['status'],
      rating: item['user_rating'] as number | null,
      ratedAt: item['user_rated_at'] as string,
      addedAt: item['added_to_watchlist_at'] as string,
      watchedAt: item['last_watched_at'] as string | null,
    })
  }
  await sync(true, 'vera')
  expect(facts('vera')).toEqual(before)

  // What the file brought stays when the connection goes.
  await forget('vera')
  expect(facts('vera')).toEqual(before)
})

test('a Nota she gave in the Finder is not changed by a read', async () => {
  const { site, sync, facts, run, ok, rows, summary } = useSimkl()
  await ok(
    run(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9000202', rating: 2 }],
      }),
    ),
  )
  site.put(tram)
  await sync()
  expect(facts()).toMatchObject({
    ratings: [],
    seen: [['tt9000202', '2026-09-01']],
  })
  expect(
    rows(
      "SELECT nota FROM notas_vigentes WHERE pessoa = 'teo' AND filme_id = 'tt9000202'",
    ),
  ).toEqual([[1]])
  expect(await summary()).toMatchObject({ own: 1 })
})

test('Pausado and Larguei come with their origin, and hers stays', async () => {
  const { site, sync, run, ok, forget } = useSimkl()
  const stated = async () =>
    (await ok(run(showStates({ person: 'teo' })))).shows.map(
      ({ show, state, date }) => [show, state, date],
    )
  const north: SimklItem = {
    ...harbor,
    simkl: 503,
    ids: { imdb: 'tt9050703' },
    status: 'dropped',
    episodes: [[1, 1, '2026-10-02T21:00:00Z']],
  }
  await ok(
    run(setShowState({ person: 'teo', show: 'tt9050703', state: 'paused' })),
  )
  site.put({ ...harbor, status: 'hold' }, north)
  await sync()
  expect(await stated()).toEqual([
    ['tt9050703', 'paused', '2026-11-20'],
    [HARBOR, 'paused', '2026-10-02'],
  ])
  // Taken out here, it does not come back until Simkl says something new.
  await ok(run(setShowState({ person: 'teo', show: HARBOR, state: null })))
  site.put({ ...harbor, status: 'hold', rating: 5 })
  await sync()
  expect(await stated()).toHaveLength(1)
  site.put({ ...harbor, status: 'dropped' })
  await sync()
  expect((await stated()).map(([show, state]) => [show, state])).toContainEqual(
    [HARBOR, 'left'],
  )
  await forget()
  expect(await stated()).toEqual([['tt9050703', 'paused', '2026-11-20']])
})

test('her data survives a restart and a rebuild', async () => {
  const { fixture, site, sync, facts, run, ok } = useSimkl()
  site.put(harbor, tram)
  await sync()
  const before = facts()
  {
    using db = new DatabaseSync(fixture.database)
    db.exec(
      "DELETE FROM notas WHERE pessoa = 'teo'; DELETE FROM episodios_vistos WHERE pessoa = 'teo'",
    )
  }
  await ok(run(reloadData))
  expect(facts()).toEqual(before)
  await ok(run(rebuild))
  expect(facts()).toEqual(before)
})

test('disconnecting takes what came only from there', async () => {
  const { fixture, site, sync, facts, run, ok, forget } = useSimkl()
  site.put(harbor, tram, lost)
  await sync()
  // She says one of them herself.
  await ok(
    run(markEpisodes({ person: 'teo', show: HARBOR, episodes: ['tt9050711'] })),
  )
  await forget()
  expect(facts()).toEqual({
    ratings: [],
    seen: [],
    watchlist: [],
    episodes: [['tt9050711', '2026-10-01', 0, 'conversa com o Dono']],
  })
  expect(fixture.docs.exists('connected-services/teo')).toBe(false)
  expect(fixture.docs.exists('unmatched/teo.json')).toBe(false)
})

test('an Episódio she took out here does not come back with the next one', async () => {
  const { fixture, site, sync, facts } = useSimkl()
  site.put(harbor)
  await sync()
  const path = 'episodes/teo.md'
  fixture.docs.write(
    path,
    fixture.docs
      .read(path)
      .split('\n')
      .filter((line) => !line.includes('tt9050712'))
      .join('\n'),
  )
  site.put({
    ...harbor,
    episodes: [...harbor.episodes!, [2, 1, '2026-11-01T09:00:00Z']],
  })
  await sync()
  expect(facts().episodes.map(([id]) => id)).toEqual(['tt9050711', 'tt9050713'])
})

test('a failure leaves the next read where the last good one ended', async () => {
  const { site, sync, logins, facts } = useSimkl()
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  site.put(harbor, tram)
  await sync()
  const { cursor } = logins.records.get('teo')!
  site.put({
    ...harbor,
    episodes: [...harbor.episodes!, [3, 1, '2026-11-01T09:00:00Z']],
  })
  site.answers.push(refusal(403, 'forbidden'))
  expect(await sync()).toEqual({ status: 'failed' })
  expect(logins.records.get('teo')).toMatchObject({
    cursor,
    failure: 'HTTP 403 forbidden',
  })
  expect(said.mock.calls.flat().join('\n')).toContain(
    'connected service simkl: read failed: HTTP 403 forbidden',
  )
  await sync()
  expect(facts().episodes).toHaveLength(3)
})

test('the day spent is waited out, whoever asks', async () => {
  const { site, sync, logins } = useSimkl()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  site.answers.push(
    refusal(429, 'user_limit_exceeded', { 'Retry-After': '600' }),
  )
  expect(await sync()).toEqual({ status: 'failed' })
  const until = logins.records.get('teo')!.waitUntil!
  expect(until).toBeGreaterThan(Date.now() + 590_000)
  expect(await sync()).toEqual({ status: 'waiting', until })
  expect(site.asked).toHaveLength(1)
})

test('a refused app stops everybody', async () => {
  const { site, sync } = useSimkl('teo', 'bruno')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  site.answers.push(refusal(412, 'client_id_failed'))
  expect(await sync()).toEqual({ status: 'failed' })
  expect(await sync(true, 'bruno')).toEqual({ status: 'failed' })
  expect(site.asked).toHaveLength(1)
})

test('a token that ended early is renewed once, and one taken back ends the connection', async () => {
  const { site, sync, logins } = useSimkl()
  site.put(tram)
  site.token = 'simkl_at_2'
  expect(await sync()).toMatchObject({ status: 'synced', titles: 1 })
  expect(logins.renewals).toBe(1)
  logins.revoked = true
  expect(await sync()).toEqual({ status: 'revoked' })
  expect(await sync()).toEqual({ status: 'not_connected' })
})

test('a second’s limit is waited out, and a list too long comes in parts', async () => {
  const { site, sync } = useSimkl()
  site.put(harbor, {
    ...harbor,
    simkl: 503,
    ids: { imdb: 'tt9050703' },
    status: 'completed',
  })
  site.answers.push(refusal(429, 'rate_limit'))
  site.tooLong.add('shows').add('completed')
  expect(await sync()).toMatchObject({ titles: 2, episodes: 4 })
  expect(site.asked.slice(2, 8)).toEqual([
    `/sync/all-items/shows${EVERY}`,
    `/sync/all-items/shows/watching${EVERY}`,
    `/sync/all-items/shows/plantowatch${EVERY}`,
    `/sync/all-items/shows/hold${EVERY}`,
    `/sync/all-items/shows/completed${EVERY}`,
    `/sync/all-items/shows/completed${EVERY.replace('episodes=yes', 'episodes=original')}`,
  ])
})

test('who may not, or need not, is not read', async () => {
  const { fixture, site, sync, logins } = useSimkl()
  site.put(tram)
  await sync(false)
  site.asked.length = 0
  expect(await sync(false)).toEqual({ status: 'recent' })
  const lease = await logins.connection.startSync!('teo', 1000)
  expect(await sync()).toEqual({ status: 'running' })
  await logins.connection.endSync!('teo', lease!)
  expect(await sync(true, 'bruno')).toEqual({ status: 'not_connected' })
  const file = 'people/teo.md'
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace('name: Teo', 'name: Teo\nbirth_year: 2016'),
  )
  expect(await sync()).toEqual({ status: 'child' })
  expect(site.asked).toEqual([])
})

test('a malformed removal list keeps the cursor and history until an explicit empty answer', async () => {
  const { site, sync, facts, logins } = useSimkl()
  site.put(tram)
  await sync()
  const cursor = logins.records.get('teo')!.cursor
  site.remove(601)
  for (const body of [
    null,
    {},
    { movies: null },
    { movies: [{}] },
    { error: 'oops' },
  ]) {
    site.answers.push(Response.json(site.activities()), Response.json(body))
    expect(await sync()).toEqual({ status: 'failed' })
    expect(logins.records.get('teo')!.cursor).toBe(cursor)
    expect(facts().ratings).toHaveLength(1)
  }
  site.answers.push(
    Response.json(site.activities()),
    Response.json({ movies: [], shows: [], anime: [] }),
  )
  expect(await sync()).toMatchObject({ status: 'synced', titles: 0 })
  expect(facts().ratings).toEqual([])
})

test('a correction changes only the watches that are still from Simkl', async () => {
  const { site, sync, facts, run, ok } = useSimkl()
  site.put(harbor)
  await sync()
  await ok(
    run(markEpisodes({ person: 'teo', show: HARBOR, episodes: ['tt9050711'] })),
  )
  site.put({
    ...harbor,
    episodes: [
      [1, 1, '2026-10-03T21:00:00Z'],
      [1, 2, '2026-10-04T21:00:00Z'],
    ],
  })
  await sync()
  expect(facts().episodes).toEqual([
    ['tt9050711', '2026-10-01', 0, 'conversa com o Dono'],
    ['tt9050712', '2026-10-04', 0, 'Simkl de Teo'],
  ])
})

test('reconnecting while a list comes in leaves the replacement alone', async () => {
  const { site, sync, logins, facts } = useSimkl()
  site.put(tram)
  const activities = site.activities()
  vi.spyOn(site, 'activities').mockImplementationOnce(() => {
    logins.running = 'replacement'
    return activities
  })
  expect(await sync()).toEqual({ status: 'not_connected' })
  expect(logins.running).toBe('replacement')
  expect(logins.records.has('teo')).toBe(false)
  expect(facts().ratings).toEqual([])
})

test('a partial list after completion keeps the episodes Simkl no longer details', async () => {
  const { site, sync, facts } = useSimkl()
  site.put({ ...harbor, status: 'completed' })
  await sync()
  site.put({
    ...harbor,
    status: 'watching',
    episodes: [],
    watched_episodes_count: 2,
  })
  await sync()
  expect(facts().episodes).toHaveLength(2)
})

test('a session never starts a first read and a storage failure delays the next visit', async () => {
  const { site, run, sync, fixture, logins } = useSimkl()
  site.put(tram)
  const input = { person: 'teo', service: 'simkl' } as const
  await run(syncService({ ...input, incrementalOnly: true }))
  expect(site.asked).toEqual([])
  fixture.docs.write('connected-services/teo/simkl.json', 'invalid')
  expect((await run(syncService(input))).exitCode).not.toBe(0)
  expect(logins.records.get('teo')).toMatchObject({
    cursor: null,
    failure: 'EngineError',
    triedAt: expect.any(Number),
  })
  expect(await sync(false)).toEqual({ status: 'recent' })
})

test('Retry-After starts when Simkl responds even after a long read', async () => {
  const { site, sync, logins } = useSimkl()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const start = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  const reply = start + 240_000
  vi.spyOn(site.answers, 'shift').mockImplementationOnce(() => {
    clock.mockReturnValue(reply)
    return refusal(429, 'user_limit_exceeded', { 'Retry-After': '600' })
  })
  expect(await sync()).toEqual({ status: 'failed' })
  expect(logins.records.get('teo')).toMatchObject({
    triedAt: start,
    waitUntil: reply + 600_000,
  })
  clock.mockReturnValue(start + 600_000)
  expect(await sync()).toEqual({ status: 'waiting', until: reply + 600_000 })
})

test('a connection rejection logs only the known failure type', async () => {
  const { sync, logins } = useSimkl()
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  const connected = vi.spyOn(logins.connection, 'connected')
  connected.mockRejectedValueOnce(
    new Error('private URL', { cause: { code: 'ECONNRESET' } }),
  )
  expect(await sync()).toEqual({ status: 'failed' })
  expect(said.mock.calls.flat().join('\n')).toContain(
    'connected service simkl: read failed: ECONNRESET',
  )
  connected.mockRejectedValueOnce(
    Object.assign(new Error('private URL'), {
      code: 'ESECRET',
      name: 'TimeoutError',
    }),
  )
  expect(await sync()).toEqual({ status: 'failed' })
  connected.mockRejectedValueOnce({ code: 'ESECRET', message: 'private URL' })
  expect(await sync()).toEqual({ status: 'failed' })
  const log = said.mock.calls.flat().join('\n')
  expect(log).toContain('connected service simkl: read failed: no connection')
  expect(log).toContain('connected service simkl: read failed: timed out')
  expect(log).not.toMatch(/private URL|ESECRET/)
})

test('a missing rating timestamp preserves the old cursor for a complete answer with the same all', async () => {
  const { site, sync, facts, logins } = useSimkl()
  site.put({ ...tram, rating: null })
  expect(await sync()).toMatchObject({ status: 'synced' })
  const cursor = logins.records.get('teo')!.cursor
  site.rate(601, 8)
  const incomplete = site.activities()
  Reflect.deleteProperty(incomplete.movies, 'rated_at')
  site.answers.push(Response.json(incomplete))
  expect(await sync()).toEqual({ status: 'failed' })
  expect(logins.records.get('teo')).toMatchObject({
    cursor,
    failure: 'HTTP 200 invalid_response',
  })
  site.asked.length = 0
  expect(await sync()).toMatchObject({ status: 'synced' })
  expect(site.asked).toEqual([
    '/sync/activities',
    '/sync/ratings/movies?date_from=2026-11-01T10:01:00Z',
  ])
  expect(facts().ratings).toEqual([['tt9000202', 4, '2026-09-01']])
})

test('a token rejection records only its safe code', async () => {
  const { sync, logins } = useSimkl()
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(logins.connection, 'accessToken').mockRejectedValueOnce(
    new Error('private token', { cause: { code: 'ECONNRESET' } }),
  )
  expect(await sync()).toEqual({ status: 'failed' })
  expect(logins.records.get('teo')?.failure).toBe('ECONNRESET')
  const log = said.mock.calls.flat().join('\n')
  expect(log).toContain('connected service simkl: read failed: ECONNRESET')
  expect(log).not.toContain('private token')
})

test('the older name of the dropped list still triggers a movie delta', async () => {
  const { site, sync } = useSimkl()
  site.put(tram)
  await sync()
  site.asked.length = 0
  site.put({ ...tram, status: 'dropped' })
  const activities = site.activities()
  const { dropped, ...movies } = activities.movies
  site.answers.push(
    Response.json({
      ...activities,
      movies: { ...movies, notinteresting: dropped },
    }),
  )
  expect(await sync()).toMatchObject({ status: 'synced' })
  expect(site.asked).toEqual([
    '/sync/activities',
    `/sync/all-items/movies${EVERY}&date_from=2026-11-01T10:01:00Z`,
  ])
})

const asBackup = (item: SimklItem) => ({
  status: item.status,
  anime_type: item.anime_type,
  user_rating: item.rating,
  user_rated_at: item.ratedAt,
  last_watched_at: item.watchedAt,
  show: { title: item.title, ids: { simkl: item.simkl, ...item.ids } },
  seasons: [
    {
      number: 1,
      episodes: item.episodes?.map(([, number, watched_at]) => ({
        number,
        watched_at,
      })),
    },
  ],
})

const removeBackup = (file: string) =>
  removeImport({
    file,
    person: 'teo',
    author: { name: 'Teo', email: 'teo@example.org' },
  })

const upload = (json: unknown) =>
  importSimkl({
    person: 'teo',
    original: 'SimklBackup.json',
    content: Buffer.from(JSON.stringify(json)),
    author: { name: 'Teo', email: 'teo@example.org' },
  })

test.each([false, true])(
  'a Simkl backup shares series and anime with the account (connected %s)',
  async (connected) => {
    const { site, sync, run, ok, facts, withTitan, forget } = useSimkl()
    await withTitan()
    const paused = {
      ...harbor,
      status: 'hold' as const,
      rating: 8,
      ratedAt: '2026-10-05T12:00:00Z',
    }
    if (connected) {
      site.put(paused, titan)
      await sync()
    }
    const file = upload({ shows: [asBackup(paused)], anime: [asBackup(titan)] })
    expect(await ok(run(file))).toMatchObject({
      shows: connected ? 0 : 2,
      episodes: connected ? 0 : 4,
      outside: 0,
    })
    const before = facts()
    expect(before.ratings).toEqual([
      [TITAN, 5, '2026-08-10'],
      [HARBOR, 4, '2026-10-05'],
    ])
    expect(before.episodes).toEqual([
      ['tt253113', '2026-08-01', 0, 'Simkl de Teo'],
      ['tt253114', '2026-08-09', 0, 'Simkl de Teo'],
      ['tt9050711', '2026-10-01', 0, 'Simkl de Teo'],
      ['tt9050712', '2026-10-02', 0, 'Simkl de Teo'],
    ])
    expect(await ok(run(file))).toMatchObject({
      newFile: false,
      shows: 0,
      episodes: 0,
    })
    if (connected) await forget()
    expect(facts()).toEqual(before)
    expect((await ok(run(showStates({ person: 'teo' })))).shows).toMatchObject([
      { show: HARBOR, state: 'paused', date: '2026-10-02' },
    ])
  },
)

test('shows alone identify a Simkl backup and adult entries stay out of the kept copy', async () => {
  const { fixture, run, ok, facts } = useSimkl()
  const shows = [
    { ...asBackup(harbor), show: { ids: { imdb: HARBOR } } },
    {
      ...asBackup(harbor),
      show: { title: 'Shameful', ids: { simkl: 666, imdb: 'tt9000301' } },
    },
    { ...asBackup(titan), is_adult: true },
  ]
  expect(exportSource(Buffer.from(JSON.stringify({ shows: [shows[0]] })))).toBe(
    'simkl',
  )
  const result = await ok(run(upload({ shows })))
  expect(result).toMatchObject({ shows: 1, episodes: 2, adult: 2 })
  expect(await ok(run(previewImport(upload({ shows }))))).toMatchObject({
    newFile: false,
    shows: 0,
    episodes: 0,
    adult: 2,
  })
  expect(facts().episodes).toHaveLength(2)
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toMatch(
      /shameful|tt9000301|Titan Season/i,
    )
  await ok(run(removeBackup(result.file)))
  expect(facts().episodes).toEqual([])
})

test('removing the latest backup restores the earlier score and waiting episodes', async () => {
  const { run, ok, facts, summary } = useSimkl()
  const first = asBackup({ ...harbor, rating: 8 })
  first.seasons[0]!.episodes!.push({
    number: 999,
    watched_at: '2026-10-03T21:00:00Z',
  })
  expect(await ok(run(upload({ shows: [first] })))).toMatchObject({
    shows: 1,
    episodes: 2,
    unresolvedEpisodes: 1,
  })
  const before = facts()
  const latest = await ok(
    run(upload({ shows: [asBackup({ ...harbor, rating: 6 })] })),
  )
  expect((await summary()).waiting).toHaveLength(0)
  expect(facts().ratings).not.toEqual(before.ratings)
  await ok(run(removeBackup(latest.file)))
  expect(facts()).toEqual(before)
  expect((await summary()).waiting).toHaveLength(1)
})

test('an IMDb-only backup keeps its score for after disconnecting', async () => {
  const { site, sync, run, ok, facts, forget } = useSimkl()
  site.put({ ...harbor, rating: 10, ratedAt: '2026-10-04T12:00:00Z' })
  await sync()
  const connected = facts()
  const file = upload({
    shows: [
      {
        ...asBackup({ ...harbor, rating: 4, ratedAt: '2026-09-01T12:00:00Z' }),
        show: { ids: { imdb: HARBOR } },
      },
    ],
  })
  for (const operation of [previewImport(file), file]) {
    expect(await ok(run(operation))).toMatchObject({ shows: 0, episodes: 0 })
    expect(facts()).toEqual(connected)
  }
  await forget()
  expect(facts().ratings).toEqual([[HARBOR, 2, '2026-09-01']])
  expect(facts().episodes).toEqual(connected.episodes)
})

test('a MAL-only backup of the same anime part waits for disconnect', async () => {
  const { site, sync, run, ok, facts, withTitan, forget } = useSimkl()
  await withTitan()
  site.put(titan)
  await sync()
  const connected = facts()
  const file = upload({
    anime: [
      {
        ...asBackup({ ...titan, rating: 4, ratedAt: '2026-07-01T12:00:00Z' }),
        show: { ids: { mal: '38524' } },
      },
    ],
  })
  for (const operation of [previewImport(file), file]) {
    expect(await ok(run(operation))).toMatchObject({ shows: 0, episodes: 0 })
    expect(facts()).toEqual(connected)
  }
  await ok(run(reloadData))
  expect(facts()).toEqual(connected)
  await forget()
  expect(facts().ratings).toEqual([[TITAN, 2, '2026-07-01']])
  expect(facts().episodes).toEqual(connected.episodes)
})

test('two separately scored anime parts still contribute to the show', async () => {
  const { site, sync, run, ok, facts, withTitan } = useSimkl()
  await withTitan()
  site.put(titan)
  await sync()
  const first = asBackup({
    ...titan,
    simkl: 694485,
    ids: { mal: '35760' },
    rating: 6,
    episodes: [],
  })
  expect(await ok(run(upload({ anime: [first] })))).toMatchObject({
    shows: 1,
  })
  expect(facts().ratings).toEqual([[TITAN, 4, '2026-08-10']])
})

test.each([false, true])(
  'anime parts sharing an IMDb number survive backup restore (connected %s)',
  async (connected) => {
    const { site, sync, run, ok, facts, withTitan, forget } = useSimkl()
    await withTitan()
    if (connected) {
      site.put({ ...titan, rating: 8 })
      await sync()
    }
    const part = (mal: string, rating: number) => ({
      ...asBackup({ ...titan, rating }),
      show: { ids: { imdb: TITAN, mal } },
    })
    const file = upload({ anime: [part('35760', 6), part('38524', 10)] })
    const before = facts()
    const counts = {
      shows: connected ? 1 : 2,
      episodes: connected ? 2 : 4,
    }
    expect(await ok(run(previewImport(file)))).toMatchObject(counts)
    expect(facts()).toEqual(before)
    expect(await ok(run(file))).toMatchObject(counts)
    const expected = {
      ratings: [[TITAN, connected ? 3.5 : 4, '2026-08-10']],
      episodes: [
        ['tt253101', '2026-08-01', 0, 'Simkl de Teo'],
        ['tt253102', '2026-08-09', 0, 'Simkl de Teo'],
        ['tt253113', '2026-08-01', 0, 'Simkl de Teo'],
        ['tt253114', '2026-08-09', 0, 'Simkl de Teo'],
      ],
    }
    expect(facts()).toMatchObject(expected)
    const latest = await ok(run(upload({ anime: [part('35760', 2)] })))
    expect(facts().ratings).not.toEqual(expected.ratings)
    await ok(run(removeBackup(latest.file)))
    await ok(run(reloadData))
    expect(facts()).toMatchObject(expected)
    if (connected) await forget()
    expect(facts()).toMatchObject({
      ...expected,
      ratings: [[TITAN, 4, '2026-08-10']],
    })
  },
)

test.each(['completed', 'hold'] as const)(
  'removing a newer %s backup restores the original pause date',
  async (status) => {
    const { run, ok } = useSimkl()
    const states = async () =>
      (await ok(run(showStates({ person: 'teo' })))).shows
    const pause = asBackup({ ...harbor, status: 'hold' })
    await ok(run(upload({ shows: [pause] })))
    const original = await states()
    expect(original).toMatchObject([
      { show: HARBOR, state: 'paused', date: '2026-10-02' },
    ])
    const latest = await ok(
      run(
        upload({
          shows: [
            asBackup({ ...harbor, status, watchedAt: '2026-11-05T21:00:00Z' }),
          ],
        }),
      ),
    )
    expect(await states()).toMatchObject(
      status === 'hold'
        ? [{ show: HARBOR, state: 'paused', date: '2026-11-05' }]
        : [],
    )
    await ok(run(removeBackup(latest.file)))
    await ok(run(reloadData))
    expect(await states()).toEqual(original)
  },
)

test.each(['left', null] as const)(
  'a backup with a different pause date respects a Finder change to %s',
  async (state) => {
    const { run, ok } = useSimkl()
    const pause = asBackup({ ...harbor, status: 'hold' })
    await ok(run(upload({ shows: [pause] })))
    await ok(run(setShowState({ person: 'teo', show: HARBOR, state })))
    const states = async () =>
      (await ok(run(showStates({ person: 'teo' })))).shows
    const local = await states()
    const latest = await ok(
      run(
        upload({
          shows: [{ ...pause, last_watched_at: '2026-11-05T21:00:00Z' }],
        }),
      ),
    )
    expect(await states()).toEqual(local)
    await ok(run(removeBackup(latest.file)))
    expect(await states()).toEqual(local)
  },
)

test('a file pause keeps its day alongside a connected completed part', async () => {
  const { site, sync, run, ok, withTitan } = useSimkl()
  await withTitan()
  site.put(titan)
  await sync()
  const part = {
    ...titan,
    simkl: 694485,
    ids: { mal: '35760' },
    watchedAt: '2026-10-02T21:00:00Z',
  }
  const states = async () =>
    (await ok(run(showStates({ person: 'teo' })))).shows
  await ok(run(upload({ anime: [asBackup({ ...part, status: 'hold' })] })))
  expect(await states()).toMatchObject([
    { show: TITAN, state: 'paused', date: '2026-10-02' },
  ])
  const latest = await ok(
    run(
      upload({
        anime: [asBackup({ ...part, watchedAt: '2026-11-05T21:00:00Z' })],
      }),
    ),
  )
  expect(await states()).toEqual([])
  await ok(run(removeBackup(latest.file)))
  expect(await states()).toMatchObject([
    { show: TITAN, state: 'paused', date: '2026-10-02' },
  ])
})

test('reimporting an older backup cannot displace the newer episodes', async () => {
  const { run, ok, facts } = useSimkl()
  const first = upload({
    shows: [asBackup({ ...harbor, episodes: harbor.episodes!.slice(0, 1) })],
  })
  await ok(run(first))
  const original = facts()
  const latest = await ok(run(upload({ shows: [asBackup(harbor)] })))
  const both = facts()
  expect(both.episodes).toHaveLength(2)
  expect(await ok(run(previewImport(first)))).toMatchObject({ newFile: false })
  expect(await ok(run(first))).toMatchObject({ newFile: false, episodes: 0 })
  await ok(run(reloadData))
  expect(facts()).toEqual(both)
  await ok(run(removeBackup(latest.file)))
  expect(facts()).toEqual(original)
})

test('restoring an undated score uses the day its backup was imported', async () => {
  const { fixture, ok, facts } = useSimkl()
  const october = makeEngine({ ...fixture.vars, FILMES_HOJE: '2026-10-08' })
  const undated = {
    ...asBackup({ ...harbor, rating: 8, episodes: [] }),
    last_watched_at: null,
  }
  try {
    await ok(october.run(upload({ shows: [undated] })))
  } finally {
    await october.dispose()
  }
  expect(facts().ratings).toEqual([[HARBOR, 4, '2026-10-08']])
  const november = makeEngine(fixture.vars)
  engines.push(november)
  const other = await ok(november.run(upload({ shows: [asBackup(lost)] })))
  await ok(november.run(removeBackup(other.file)))
  expect(facts().ratings).toEqual([[HARBOR, 4, '2026-10-08']])
})

test('restore respects the last occurrence across Simkl and IMDb keys', async () => {
  const { run, ok, facts } = useSimkl()
  const both = (rating: number) => asBackup({ ...harbor, rating })
  const imdb = { ...both(4), show: { ids: { imdb: HARBOR } } }
  for (const item of [both(6), imdb, both(10)])
    await ok(run(upload({ shows: [item] })))
  const before = facts()
  expect(before.ratings).toEqual([[HARBOR, 5, '2026-10-02']])
  const other = await ok(run(upload({ shows: [asBackup(lost)] })))
  await ok(run(removeBackup(other.file)))
  await ok(run(reloadData))
  expect(facts()).toEqual(before)
})

test('a mixed backup kept by the movie-only importer gains its episodes once', async () => {
  const { fixture, ok, facts } = useSimkl()
  const file = upload({
    movies: [
      {
        movie: { ids: tram.ids },
        status: 'completed',
        last_watched_at: tram.watchedAt,
      },
    ],
    shows: [{ ...asBackup({ ...harbor, rating: 8 }), last_watched_at: null }],
  })
  const october = makeEngine({ ...fixture.vars, FILMES_HOJE: '2026-10-08' })
  try {
    await ok(october.run(file))
  } finally {
    await october.dispose()
  }
  // The old importer kept the bytes and film facts but no series documents.
  fixture.docs.remove('connected-services/teo/simkl.json')
  fixture.docs.remove('episodes/teo.md')
  const november = makeEngine(fixture.vars)
  engines.push(november)
  const run = november.run
  await ok(run(reloadData))
  const movies = facts().seen
  expect(movies).toHaveLength(1)
  expect(await ok(run(previewImport(file)))).toMatchObject({
    newFile: false,
    episodes: 2,
  })
  expect(await ok(run(file))).toMatchObject({ newFile: false, episodes: 2 })
  const upgraded = facts()
  expect(upgraded.episodes).toHaveLength(2)
  expect(upgraded.ratings).toEqual([[HARBOR, 4, '2026-10-08']])
  expect(upgraded.seen).toEqual(movies)
  expect(await ok(run(file))).toMatchObject({ newFile: false, episodes: 0 })
  await ok(run(reloadData))
  expect(facts()).toEqual(upgraded)
  const newer = await ok(
    run(
      upload({
        shows: [
          {
            ...asBackup({ ...harbor, rating: 6 }),
            show: { ids: { imdb: HARBOR } },
          },
        ],
      }),
    ),
  )
  expect(await ok(run(file))).toMatchObject({ newFile: false, episodes: 0 })
  expect(facts().ratings).toEqual([[HARBOR, 3, '2026-10-02']])
  await ok(run(removeBackup(newer.file)))
  expect(facts()).toEqual(upgraded)
})

test.each(
  ['json', 'zip'].flatMap((extension) =>
    [true, false].map((adult) => ({ extension, adult })),
  ),
)(
  'a $extension backup stays a duplicate when classification changes to adult=$adult',
  async ({ extension, adult }) => {
    const { fixture, run, ok, tmdb, facts } = useSimkl()
    const unknown = {
      status: 'watching',
      show: { title: 'Hidden name', ids: { simkl: 888, imdb: 'tt9999901' } },
    }
    const json = JSON.stringify({
      shows: [
        asBackup({
          ...harbor,
          rating: 6,
          episodes: harbor.episodes!.slice(0, 1),
        }),
        unknown,
      ],
    })
    const file = importSimkl({
      person: 'teo',
      original: 'SimklBackup.' + extension,
      content:
        extension === 'zip'
          ? zipOf([['SimklBackup.json', json]])
          : Buffer.from(json),
      author: { name: 'Teo', email: 'teo@example.org' },
    })
    const offline = makeEngine(fixture.vars)
    engines.push(offline)
    const first = await ok(offline.run(file))
    const other = importSimkl({
      person: 'teo',
      original: 'SimklBackup.' + (extension === 'zip' ? 'json' : 'zip'),
      content:
        extension === 'zip'
          ? Buffer.from(json)
          : zipOf([['SimklBackup.json', json]]),
      author: { name: 'Teo', email: 'teo@example.org' },
    })
    expect(await ok(offline.run(other))).toMatchObject({
      newFile: false,
      file: first.file,
    })
    expect(fixture.docs.read(first.file)).not.toContain('Hidden name')
    const newer = await ok(
      run(upload({ shows: [asBackup({ ...harbor, rating: 10 })] })),
    )
    const before = facts()
    tmdb('find-tt9999901-pt-BR', {
      movie_results: [],
      tv_results: [{ id: 1, adult }],
    })
    await ok(run(reloadData))
    for (const op of [previewImport(file), file, other]) {
      expect(await ok(run(op))).toMatchObject({
        newFile: false,
        adult: adult ? 1 : 0,
        episodes: 0,
      })
      expect(facts()).toEqual(before)
    }
    expect(fixture.docs.list('imports/teo')).toHaveLength(2)
    expect(fixture.docs.exists(first.file)).toBe(!adult)
    for (const path of fixture.docs.list('imports/teo'))
      expect(fixture.docs.read(path)).not.toContain('Hidden name')
    await ok(run(removeBackup(newer.file)))
    expect(facts().episodes).toHaveLength(1)
    expect(facts().ratings).toEqual([[HARBOR, 3, '2026-10-02']])
  },
)

test.each(['file', 'account', 'local'])(
  'a newer backup replaces the episode list across aliases (%s)',
  async (mode) => {
    const { run, ok, site, sync, forget, facts } = useSimkl()
    if (mode === 'account') {
      site.put(harbor)
      await sync()
    }
    await ok(run(upload({ shows: [asBackup(harbor)] })))
    if (mode === 'local')
      await ok(
        run(
          markEpisodes({
            person: 'teo',
            show: HARBOR,
            episodes: ['tt9050712'],
            rating: 8,
          }),
        ),
      )
    const shorter = {
      ...asBackup({ ...harbor, episodes: harbor.episodes!.slice(0, 1) }),
      show: { ids: { imdb: HARBOR } },
    }
    const newer = await ok(run(upload({ shows: [shorter] })))
    await ok(run(reloadData))
    expect(facts().episodes).toHaveLength(mode === 'file' ? 1 : 2)
    if (mode === 'account') await forget()
    expect(facts().episodes).toHaveLength(mode === 'local' ? 2 : 1)
    await ok(run(removeBackup(newer.file)))
    expect(facts().episodes).toHaveLength(2)
  },
)

test('a linked shorter episode list wins until disconnect', async () => {
  const { site, sync, run, ok, facts, forget } = useSimkl()
  site.put({ ...harbor, episodes: harbor.episodes!.slice(0, 1) })
  await sync()
  const file = upload({
    shows: [{ ...asBackup(harbor), show: { ids: { imdb: HARBOR } } }],
  })
  expect(await ok(run(file))).toMatchObject({ episodes: 0 })
  expect(facts().episodes).toHaveLength(1)
  await forget()
  expect(facts().episodes).toHaveLength(2)
})

test.each([{ mal: '38524' }, { anilist: '104578' }])(
  'disjoint ids for the same part respect linked progress %j',
  async (ids) => {
    const { site, sync, run, ok, facts, withTitan, forget } = useSimkl()
    await withTitan()
    site.put({
      ...titan,
      simkl: 931899,
      ids: {},
      episodes: titan.episodes!.slice(0, 1),
    })
    await sync()
    const connected = facts()
    expect(connected.episodes).toHaveLength(1)
    const file = upload({
      anime: [{ ...asBackup({ ...titan, rating: 4 }), show: { ids } }],
    })
    await ok(run(file))
    await ok(run(reloadData))
    expect(facts()).toEqual(connected)
    await forget()
    expect(facts().episodes).toHaveLength(2)
    expect(facts().ratings).toEqual([[TITAN, 2, '2026-08-10']])
  },
)

test('a generic Simkl 429 with Retry-After stops retries and the next explicit sync', async () => {
  const { site, run, ok, logins } = useSimkl()
  const start = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  const sync = () => ok(run(syncServices({ person: 'teo', asked: true })))
  site.answers.push(refusal(429, 'rate_limit', { 'Retry-After': '60' }))
  await sync()
  expect(site.asked).toHaveLength(1)
  expect(logins.records.get('teo')?.waitUntil).toBe(start + 60_000)
  clock.mockReturnValue(start + 59_999)
  await sync()
  expect(site.asked).toHaveLength(1)
  clock.mockReturnValue(start + 60_000)
  await sync()
  expect(site.asked.length).toBeGreaterThan(1)
  expect(logins.records.get('teo')?.failure).toBeNull()
})
