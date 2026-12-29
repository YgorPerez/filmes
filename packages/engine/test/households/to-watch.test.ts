import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  computePredictions,
  dismissPlayback,
  type EngineServices,
  makeEngine,
  markEpisodes,
  pairTv,
  personRate,
  personSeen,
  progress,
  type Run,
  setProfilePin,
  toWatch,
  type ToWatchRequest,
  tvPosition,
  tvShelves,
  unfinishedFilms,
  watchlistAdd,
  watchlistRemove,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { makeAnime } from '../make-anime.ts'
import { addReleases, ORIGINAL, PARTS, RELEASE } from '../releases.ts'
import { tasteWeights } from '../recommendation/support.ts'
import { AS_BRUNO, asBruno, CASA, refuses, signUp, VILA } from './support.ts'

const VALE = 'tt9050702'
/** Films Bruno has not seen, the most voted first. */
const HORAS = 'tt9000104'
const SAL = 'tt9000105'
const VENTO = 'tt9000302'
const MILAGRES = 'tt9000601'
const HOUR = 3_600_000

/** `effect` on the day, as the app would have run it then. */
const on = <A, E>(
  day: string,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(`${day}T15:00Z`))
    return yield* effect
  }).pipe(Effect.provide(TestClock.layer()))

/** Bruno's Casa on a TV, with what he does there. */
async function toWatchCasa(f: Fixture) {
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const read = (request?: ToWatchRequest) => asBruno(f, toWatch(request))
  return {
    f,
    token,
    read,
    ids: async (request?: ToWatchRequest) =>
      (await read(request)).titles.map((title) => title.id),
    list: (film: string, date?: string) =>
      f.ok(watchlistAdd({ person: 'bruno', film, date })),
    play: (film: string, position: number, day: string, revision = 0) =>
      f.ok(
        on(
          day,
          tvPosition(
            token,
            ['bruno'],
            film,
            position,
            [revision],
            '',
            'bruno',
            2 * HOUR,
          ),
        ),
      ),
    watch: (show: string, episodes: string[], date?: string) =>
      f.ok(markEpisodes({ person: 'bruno', show, episodes, date })),
    remove: (film: string) => f.ok(dismissPlayback(token, 'bruno', film)),
    see: (film: string) =>
      f.ok(personRate({ person: 'bruno', ratings: [], seen: [film] })),
  }
}

test('her list and what she started are one list, the latest touched first, a title in both once and as started', async () => {
  const b = await toWatchCasa(useFixture())
  expect(await b.read()).toEqual({ titles: [], total: 0, next: null })
  await b.list(HORAS, '2026-11-02')
  await b.list(SAL, '2026-11-08')
  await b.play(VENTO, HOUR, '2026-11-05')
  await b.play(SAL, HOUR / 2, '2026-11-01')
  // Under 3% she only opened it.
  await b.play('tt9000303', 60_000, '2026-11-09')
  await b.f.ok(watchlistAdd({ person: 'iara', film: MILAGRES }))

  const page = await b.read()
  expect(page).toMatchObject({ total: 3, next: null })
  expect(page.titles).toMatchObject([
    {
      id: SAL,
      kind: 'film',
      started: { household: CASA, position: HOUR / 2, lengthMs: 2 * HOUR },
    },
    { id: VENTO, started: { position: HOUR } },
    { id: HORAS, imdbRating: 7.4 },
  ])
  expect(page.titles[2]).not.toHaveProperty('started')
})

test('a title of an imported Watchlist is there, and one of her list leaves when she watches it', async () => {
  const b = await toWatchCasa(useFixture())
  {
    using db = new DatabaseSync(b.f.database)
    db.exec(
      `INSERT INTO watchlist VALUES ('letterboxd:x', 'bruno', '${VENTO}', '2026-10-01', 'Letterboxd')`,
    )
  }
  await b.list(HORAS)
  expect(await b.ids()).toEqual([HORAS, VENTO])
  await b.see(HORAS)
  expect(await b.ids()).toEqual([VENTO])
})

test('a started film leaves with a Já vi, and one she had seen before is there while she sees it again', async () => {
  const b = await toWatchCasa(useFixture())
  await b.f.ok(
    on(
      '2026-11-01',
      personSeen({ person: 'bruno', film: SAL, date: '2026-11-01' }),
    ),
  )
  await b.play(SAL, HOUR, '2026-11-19')
  await b.play(VENTO, HOUR, '2026-11-20')
  expect(await b.ids()).toEqual([VENTO, SAL])
  await b.see(VENTO)
  expect(await b.ids()).toEqual([SAL])
})

test('hiding a film only changes Home, and a new position brings it back', async () => {
  const b = await toWatchCasa(useFixture())
  await b.list(SAL)
  await b.play(SAL, HOUR, '2026-11-19')
  await b.play(VENTO, HOUR, '2026-11-20')
  await b.remove(SAL)
  await b.remove(VENTO)
  const { titles } = await b.read()
  expect(titles).toMatchObject([
    { id: VENTO, started: { position: HOUR } },
    { id: SAL, started: { position: HOUR } },
  ])
  const home = () => asBruno(b.f, unfinishedFilms())
  expect(await home()).toEqual([])
  await b.play(SAL, HOUR + 1000, '2026-11-20', 1)
  expect(await home()).toMatchObject([{ id: SAL, position: HOUR + 1000 }])
})

test('a série is there while it has an episode to continue with', async () => {
  const b = await toWatchCasa(useFixture())
  const [first, ...rest] = [
    'tt9050711',
    'tt9050712',
    'tt9050713',
    'tt9050714',
    'tt9050715',
  ]
  await b.watch(VILA, [first!], '2026-11-03')
  expect((await b.read()).titles).toMatchObject([
    { id: VILA, kind: 'show', started: { episode: { code: 'T1E2' } } },
  ])
  await asBruno(b.f, dismissPlayback(null, 'bruno', VILA))
  const home = () => asBruno(b.f, unfinishedFilms())
  expect(await home()).toEqual([])
  expect(await b.ids({ situation: 'started' })).toEqual([VILA])
  await b.list(VILA)
  expect(await b.ids({ situation: 'list' })).toEqual([])
  await b.watch(VILA, [rest[0]!])
  expect(await home()).toMatchObject([{ id: VILA, episode: { code: 'T2E1' } }])
  await b.watch(VILA, rest)
  expect(await b.ids()).toEqual([])
})

test('a Já vi of the whole série takes it away, until she sees another episode', async () => {
  const b = await toWatchCasa(useFixture())
  await b.list(VILA, '2026-11-01')
  await b.watch(VILA, ['tt9050711'], '2026-11-03')
  await b.f.ok(personSeen({ person: 'bruno', film: VILA, date: '2026-11-04' }))
  expect(await b.ids()).toEqual([])
  await b.watch(VILA, ['tt9050712'], '2026-11-06')
  expect(await b.ids()).toEqual([VILA])
})

test('two releases of a work are one card, the one she plays', async () => {
  const b = await toWatchCasa(addReleases(useFixture()))
  await b.list(ORIGINAL)
  expect(await b.ids()).toEqual([ORIGINAL])
  await b.watch(RELEASE, [PARTS[0]!])
  const page = await b.read()
  expect(page.total).toBe(1)
  expect(page.titles).toMatchObject([{ id: RELEASE, started: {} }])
})

test('the situation and the kinds narrow it, and the total is of what is left', async () => {
  const b = await toWatchCasa(useFixture())
  makeAnime(b.f, VENTO)
  await b.list(HORAS, '2026-11-01')
  await b.list(VENTO, '2026-11-02')
  await b.list(VALE, '2026-11-03')
  await b.play(SAL, HOUR, '2026-11-04')
  const both = async (request: ToWatchRequest) => {
    const { titles, total } = await b.read(request)
    expect(total).toBe(titles.length)
    return titles.map((title) => title.id)
  }
  expect(await both({ situation: 'started' })).toEqual([SAL])
  expect(await both({ situation: 'list' })).toEqual([VALE, VENTO, HORAS])
  expect(await both({ kinds: { include: ['show', 'anime'] } })).toEqual([
    VALE,
    VENTO,
  ])
  expect(
    await both({
      situation: 'list',
      kinds: { include: ['film'], exclude: ['anime'] },
    }),
  ).toEqual([HORAS])
  await refuses(b.f.run(toWatch({ situation: 'x' as 'all' }), {}, AS_BRUNO))
  await refuses(b.f.run(toWatch({ sort: 'votes' as 'title' }), {}, AS_BRUNO))
})

test('the shortest and the title order it, a title with none last', async () => {
  const b = await toWatchCasa(useFixture())
  {
    using db = new DatabaseSync(b.f.database)
    db.exec(
      `UPDATE filmes SET duracao_min = 90 WHERE id IN ('${VENTO}', '${SAL}');
       UPDATE filmes SET duracao_min = NULL WHERE id = '${VALE}';
       UPDATE filmes SET chave_titulo = 'b' WHERE id = '${HORAS}';
       UPDATE filmes SET chave_titulo = 'a' WHERE id = '${VALE}';
       UPDATE filmes SET chave_titulo = 'c' WHERE id IN ('${VENTO}', '${SAL}')`,
    )
  }
  for (const id of [VALE, VENTO, SAL, HORAS]) await b.list(id)
  expect(await b.ids({ sort: 'shortest' })).toEqual([SAL, VENTO, HORAS, VALE])
  expect(await b.ids({ sort: 'title' })).toEqual([VALE, HORAS, SAL, VENTO])
})

test('by Nota prevista, a title she has rated or with none comes last, by votes', async () => {
  const b = await toWatchCasa(useFixture())
  const DESERTO = 'tt9000701'
  for (const id of [HORAS, VALE, DESERTO, MILAGRES]) await b.list(id)
  // Bruno gave it a 4 before.
  await b.play('tt9000301', HOUR, '2026-11-20')
  const vars = tasteWeights(b.f, 3, 5)
  await b.f.ok(computePredictions({ person: 'bruno' }), vars)
  const read = (cursor?: string) =>
    b.f.ok(toWatch({ sort: 'predicted', limit: 2, cursor }), vars, AS_BRUNO)
  const first = await read()
  // Whoever rates as Bruno does likes one and not the other.
  expect(first.titles).toMatchObject([
    { id: MILAGRES, predicted: { value: expect.any(Number) } },
    { id: DESERTO, predicted: { value: expect.any(Number) } },
  ])
  expect(first).not.toHaveProperty('computing')
  const second = await read(first.next!)
  const last = await read(second.next!)
  const rest = [...second.titles, ...last.titles]
  expect(rest.map((title) => title.id)).toEqual([HORAS, VALE, 'tt9000301'])
  expect(rest.every((title) => title.predicted === undefined)).toBe(true)
})

test('before her first Notas previstas it goes by votes, and says so', async () => {
  const b = await toWatchCasa(useFixture())
  for (const id of [HORAS, SAL, VENTO]) await b.list(id)
  const asked: string[] = []
  const engine = makeEngine(b.f.vars, { predictions: (who) => asked.push(who) })
  onTestFinished(engine.dispose)
  const outcome = await engine.run(
    toWatch({ sort: 'predicted', limit: 1 }),
    AS_BRUNO,
  )
  if (outcome.exitCode !== 0) throw new Error('refused')
  const first = outcome.output
  expect(first.computing).toBe(true)
  expect(asked).toEqual(['bruno'])
  // The set arrives between two pages: the order she began in goes on.
  await b.f.ok(computePredictions({ person: 'bruno' }))
  const rest = await b.read({ sort: 'predicted', cursor: first.next! })
  expect(rest.computing).toBe(true)
  const votes = [first, rest].flatMap((page) => page.titles.map((t) => t.id))
  expect(votes).toEqual([HORAS, SAL, VENTO])
})

test('a title that leaves between two pages neither repeats nor skips another', async () => {
  const b = await toWatchCasa(useFixture())
  const listed = [HORAS, SAL, VENTO, VALE, MILAGRES]
  for (const [n, id] of listed.entries()) await b.list(id, `2026-11-0${n + 1}`)
  const first = await b.read({ limit: 2 })
  expect(first.titles.map((t) => t.id)).toEqual([MILAGRES, VALE])
  expect(first.total).toBe(5)
  await b.f.ok(watchlistRemove({ person: 'bruno', film: VALE }))
  const second = await b.read({ limit: 2, cursor: first.next! })
  expect(second.titles.map((t) => t.id)).toEqual([VENTO, SAL])
  const last = await b.read({ limit: 2, cursor: second.next! })
  expect(last).toMatchObject({ titles: [{ id: HORAS }], total: 4, next: null })
  await refuses(
    b.f.run(toWatch({ sort: 'title', cursor: first.next! }), {}, AS_BRUNO),
  )
})

test('a device reads it for a profile of its Casa, within the age of the youngest child there', async () => {
  const b = await toWatchCasa(useFixture())
  const of = (person: string, attendees?: string[]) =>
    toWatch({ profile: { access: b.token, person, attendees } })
  const ids = async (person: string, attendees?: string[]) =>
    (await b.f.ok(of(person, attendees))).titles.map((title) => title.id)
  // As Horas Lentas is for 12 and over; Maré Baixa is for everyone.
  const FREE = 'tt9000102'
  await b.f.ok(watchlistAdd({ person: 'iara', film: HORAS }))
  await b.f.ok(watchlistAdd({ person: 'iara', film: FREE, date: '2026-11-01' }))
  await b.f.ok(watchlistAdd({ person: 'teo', film: HORAS }))
  expect(await ids('iara')).toEqual([HORAS, FREE])
  await asBruno(b.f, childBirthYearSet({ person: 'teo', birthYear: 2018 }))
  expect(await ids('teo')).toEqual([])
  expect(await ids('iara', ['iara', 'teo'])).toEqual([FREE])
  expect(await ids('iara')).toEqual([HORAS, FREE])

  await refuses(b.f.run(of('vera')))
  await refuses(b.f.run(of('iara', ['teo'])))
  await refuses(b.f.run(of('iara', ['iara', 'vera'])))
  await refuses(b.f.run(toWatch({ profile: { access: 'x', person: 'iara' } })))
  // With no profile it is the logged-in Pessoa's, and a request of no one has none.
  await refuses(b.f.run(toWatch()))
})

test('a profile with a PIN keeps it closed until the PIN is given', async () => {
  const b = await toWatchCasa(useFixture())
  await signUp(b.f, 'bruno', 'Bruno')
  await asBruno(b.f, setProfilePin('iara', '0482'))
  const profile = { access: b.token, person: 'iara' }
  const refused = await b.f.run(toWatch({ profile }))
  expect(refused.output).toMatchObject({ error: { reason: 'profile_locked' } })
})

test('started pages follow viewing, keeping the unfinished episode even when newer marks suggest another', async () => {
  const b = await toWatchCasa(useFixture())
  await b.play(SAL, HOUR, '2026-11-01')
  await b.list(SAL, '2026-11-20')
  await b.f.ok(
    on(
      '2026-11-02',
      tvPosition(b.token, ['bruno'], VILA, 420_000, [0], {
        episode: 'tt9050713',
        season: 2,
        number: 1,
      }),
    ),
  )
  await b.watch(VILA, ['tt9050711'], '2026-11-18')
  await b.watch(VALE, ['tt9050721'], '2026-11-19')
  for (const film of [
    HORAS,
    VENTO,
    MILAGRES,
    'tt9000106',
    'tt9000201',
    'tt9000202',
    'tt9000203',
    'tt9000303',
  ])
    await b.play(film, HOUR, '2026-11-10')
  const request = { situation: 'started', limit: 10 } as const
  const first = await b.read(request)
  expect(first.total).toBe(11)
  const before = await asBruno(b.f, unfinishedFilms())
  expect(before.slice(0, 10).map((t) => t.id)).toEqual(
    first.titles.map((t) => t.id),
  )
  expect(first.titles.slice(0, 2)).toMatchObject([
    { id: VALE, started: { episode: { code: 'T1E2' }, position: 0 } },
    { id: VILA, started: { episode: { code: 'T2E1' }, position: 420_000 } },
  ])
  await b.remove(VILA)
  expect(await b.read(request)).toEqual(first)
  const home = await asBruno(b.f, unfinishedFilms())
  expect(home.map(({ id }) => id)).not.toContain(VILA)
  expect(home).toHaveLength(10)
  expect(home.at(-1)?.id).toBe(SAL)
  const manual = await asBruno(b.f, progress({ person: 'bruno', home: true }))
  expect(manual.shows.map(({ show }) => show)).not.toContain(VILA)
  expect(new Set(first.titles.map((t) => t.id)).size).toBe(10)
  expect(await b.read({ ...request, cursor: first.next! })).toMatchObject({
    titles: [{ id: SAL }],
    next: null,
    total: 11,
  })
})

test('Home and Para ver advance completed playback with the same sources', async () => {
  const b = await toWatchCasa(useFixture())
  await b.f.ok(
    tvPosition(b.token, ['bruno'], VILA, 0, [0], {
      episode: 'tt9050711',
      season: 1,
      number: 1,
      completed: true,
    }),
  )
  for (const season of [2, 0]) {
    const available = (_household: string, _id: string, s: number) =>
      s === season
    const episode = { code: season ? 'T2E1' : 'T1E2' }
    const card = { id: VILA, episode, ...(!season && { unavailable: true }) }
    const page = await asBruno(
      b.f,
      toWatch({ situation: 'started' }, available),
    )
    expect(page.titles).toMatchObject([{ id: VILA, started: { episode } }])
    expect(await asBruno(b.f, unfinishedFilms(available))).toMatchObject([card])
    expect(
      (await b.f.ok(tvShelves(b.token, 'bruno', available))).unfinished,
    ).toMatchObject([card])
  }
})

test('a paused later episode wins over a playable gap after a replay', async () => {
  const b = await toWatchCasa(useFixture())
  const later = { episode: 'tt9050713', season: 2, number: 1 }
  await b.f.ok(
    tvPosition(b.token, ['bruno'], VILA, 420_000, [0], later, 'bruno', HOUR),
  )
  await b.f.ok(
    tvPosition(b.token, ['bruno'], VILA, 0, [1], {
      episode: 'tt9050711',
      season: 1,
      number: 1,
      completed: true,
    }),
  )
  const available = (_household: string, _id: string, s: number) => s === 1
  const started = { episode: later, position: 420_000, lengthMs: HOUR }
  const page = await asBruno(b.f, toWatch({ situation: 'started' }, available))
  expect(page.titles).toMatchObject([{ id: VILA, started }])
  const card = { id: VILA, ...started, unavailable: true }
  expect(await asBruno(b.f, unfinishedFilms(available))).toMatchObject([card])
  expect(
    (await b.f.ok(tvShelves(b.token, 'bruno', available))).unfinished,
  ).toMatchObject([card])
})

test('manual tracking keeps the indicated episode even when only a later one plays', async () => {
  const b = await toWatchCasa(useFixture())
  await b.watch(VILA, ['tt9050711'], '2026-11-18')
  const home = unfinishedFilms((_household, _id, season) => season === 2)
  expect(await asBruno(b.f, home)).toMatchObject([
    { id: VILA, episode: { code: 'T1E2' }, unavailable: true },
  ])
})

test('episode marks belong to their viewer even without a Casa', async () => {
  const b = await toWatchCasa(useFixture())
  await b.f.ok(
    markEpisodes({ person: 'vera', show: VALE, episodes: ['tt9050721'] }),
  )
  const started = toWatch({ situation: 'started' })
  expect(await b.f.ok(unfinishedFilms(), {}, { owner: 'vera' })).toMatchObject([
    { id: VALE, episode: { code: 'T1E2' } },
    { id: 'tt9050703', episode: { code: 'T2E1' } },
  ])
  const vera = { owner: 'vera' }
  const home = async () =>
    (
      await b.f.ok(progress({ person: 'vera', home: true }), {}, vera)
    ).shows.map((s) => s.show)
  expect(await home()).toContain(VALE)
  await b.f.ok(dismissPlayback(null, 'vera', VALE), {}, vera)
  expect(await home()).not.toContain(VALE)
  expect(
    (await b.f.ok(unfinishedFilms(), {}, vera)).map((t) => t.id),
  ).not.toContain(VALE)
  expect((await b.f.ok(started, {}, vera)).titles).toMatchObject([
    { id: VALE, started: { episode: { code: 'T1E2' }, position: 0 } },
    { id: 'tt9050703', started: { episode: { code: 'T2E1' } } },
  ])
  expect(await b.ids({ situation: 'started' })).toEqual([])
})

test('tracking the interrupted episode advances its position, and tracking through the end finishes it', async () => {
  const b = await toWatchCasa(useFixture())
  await b.f.ok(
    tvPosition(b.token, ['bruno'], VILA, 420_000, [0], {
      episode: 'tt9050712',
      season: 1,
      number: 2,
    }),
  )
  expect(
    await asBruno(
      b.f,
      unfinishedFilms(() => false),
    ),
  ).toMatchObject([
    {
      id: VILA,
      episode: { code: 'T1E2' },
      position: 420_000,
      unavailable: true,
    },
  ])
  const track = { person: 'bruno', show: VILA, finishPlayback: true }
  await b.remove(VILA)
  expect(await asBruno(b.f, unfinishedFilms())).toEqual([])
  await b.f.ok(markEpisodes({ ...track, episodes: ['tt9050711'] }))
  expect(await asBruno(b.f, unfinishedFilms())).toMatchObject([
    { id: VILA, episode: { code: 'T1E2' }, position: 420_000 },
  ])
  await b.remove(VILA)
  expect(await asBruno(b.f, unfinishedFilms())).toEqual([])
  const one = await b.f.ok(markEpisodes({ ...track, episodes: ['tt9050712'] }))
  expect(one.marked.map((e) => e.episode)).toEqual(['tt9050712'])
  expect((await b.read({ situation: 'started' })).titles).toMatchObject([
    { id: VILA, started: { episode: { code: 'T2E1' }, position: 0 } },
  ])
  expect(await asBruno(b.f, unfinishedFilms())).toMatchObject([
    { id: VILA, episode: { code: 'T2E1' }, position: 0 },
  ])
  await b.f.ok(markEpisodes({ ...track, upTo: 'tt9050715' }))
  expect(await asBruno(b.f, unfinishedFilms())).toEqual([])
  expect(await b.ids({ situation: 'started' })).toEqual([])
})
