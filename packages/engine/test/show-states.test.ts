// Pausado and Larguei (#4190): where a show she put aside goes, and what ends it.
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { expect, test } from 'vite-plus/test'
import {
  type EngineServices,
  exportMyData,
  filmPage,
  importTrakt,
  markEpisodes,
  pairTv,
  personSeen,
  profileShowStates,
  progress,
  recommend,
  restoreMyData,
  type Run,
  type RunOptions,
  setShowHistory,
  setShowState,
  type ShowState,
  showStates,
  signIn,
  toWatch,
  tvPosition,
  tvShelves,
  tvSync,
  unfinishedFilms,
  unmarkEpisodes,
  watchlistAdd,
} from '../src/index.ts'
import { type Fixture, FIXTURE_TODAY, useFixture } from './fixture.ts'
import { addReleases, CHAPTERS, ORIGINAL, RELEASE } from './releases.ts'
import { AS_BRUNO, asBruno, CASA, signUp, VILA } from './households/support.ts'
import { homeEngine } from './households/home-engine.ts'
import { zipOf } from './imports/zip.ts'

const VALE = 'tt9050702'
const FIRST = { episode: CHAPTERS[0]!, season: 1, number: 1 }
const SECOND = { episode: CHAPTERS[1]!, season: 1, number: 2 }
/** When the marks of these tests are made. */
const NOON = `${FIXTURE_TODAY}T15:00:00Z`

const at = <A, E>(
  instant: string,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(instant))
    return yield* effect
  }).pipe(Effect.provide(TestClock.layer()))

/** Bruno, on the TV of his Casa and on the site, with the first Episode of Vila Serena seen. */
async function withBruno(f: Fixture) {
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  await f.ok(
    markEpisodes({
      person: 'bruno',
      show: VILA,
      episodes: [FIRST.episode],
      date: '2026-11-01',
    }),
  )
  const ids = (titles: readonly { readonly id: string }[]) =>
    titles.map(({ id }) => id)
  return {
    f,
    token,
    say: (state: ShowState | null, show = VILA) =>
      f.ok(at(NOON, setShowState({ person: 'bruno', show, state }))),
    /** What each client's Continuar assistindo has. */
    continuing: async () => ({
      site: ids(await asBruno(f, unfinishedFilms())),
      tv: ids((await f.ok(tvShelves(token, 'bruno'))).unfinished),
      list: ids((await asBruno(f, toWatch({ situation: 'started' }))).titles),
      progress: (await f.ok(progress({ person: 'bruno' }))).shows.map(
        ({ show }) => show,
      ),
    }),
    states: async () =>
      (await f.ok(showStates({ person: 'bruno' }))).shows.map(
        ({ show, state }) => [show, state],
      ),
  }
}

const everywhere = (ids: string[]) => ({
  site: ids,
  tv: ids,
  list: ids,
  progress: ids,
})

test.each(['paused', 'left'] as const)(
  '%s leaves Continuar assistindo on every client, and comes back when undone',
  async (state) => {
    const b = await withBruno(useFixture())
    expect(await b.continuing()).toEqual(everywhere([VILA]))

    expect(await b.say(state)).toEqual({
      person: 'bruno',
      show: VILA,
      state,
      previous: null,
      changed: true,
    })
    expect(await b.continuing()).toEqual(everywhere([]))
    const page = await b.f.ok(filmPage({ id: VILA, viewer: 'bruno' }))
    expect(page.viewer).toMatchObject({
      showState: { state, date: FIXTURE_TODAY },
      progress: { watched: [FIRST.episode] },
    })

    expect(await b.say(null)).toMatchObject({ previous: state, changed: true })
    expect(await b.continuing()).toEqual(everywhere([VILA]))
  },
)

test('a show has one state, the same one again writes nothing, and a film has none', async () => {
  const b = await withBruno(useFixture())
  await b.say('paused')
  expect(await b.say('paused')).toMatchObject({ changed: false })
  expect(await b.say('left')).toMatchObject({ previous: 'paused' })
  expect(await b.states()).toEqual([[VILA, 'left']])
  const film = setShowState({
    person: 'bruno',
    show: 'tt9000101',
    state: 'left',
  })
  expect(await b.f.run(film)).toMatchObject({
    output: { error: { code: 'unknown_target' } },
  })
})

test('one she played keeps where she stopped', async () => {
  const b = await withBruno(useFixture())
  const place = { ...SECOND, completed: false }
  const position = (ms?: number, revision?: number[]) =>
    tvPosition(b.token, ['bruno'], VILA, ms, revision, place)
  await b.f.ok(at(`${FIXTURE_TODAY}T10:00:00Z`, position(60_000, [0])))
  await b.say('paused')
  expect(await b.continuing()).toEqual(everywhere([]))
  expect(await b.f.ok(position())).toMatchObject({ position: 60_000 })
})

test('playing another Episode ends it at once', async () => {
  const b = await withBruno(useFixture())
  await b.say('left')
  // Opening it is not watching.
  const play = (instant: string, ms: number, revision: number) =>
    b.f.ok(
      at(instant, tvPosition(b.token, ['bruno'], VILA, ms, [revision], SECOND)),
    )
  await play('2026-11-20T15:10:00Z', 0, 0)
  expect(await b.states()).toEqual([[VILA, 'left']])
  await play('2026-11-20T15:11:00Z', 60_000, 1)
  expect(await b.states()).toEqual([])
  expect(await b.continuing()).toMatchObject({ site: [VILA], tv: [VILA] })
})

test.each([
  ['before', '2026-11-20T14:00:00Z', [[VILA, 'paused']]],
  ['after', '2026-11-20T16:00:00Z', []],
])(
  'an offline device tells late of an Episode finished %s it',
  async (_, instant, left) => {
    const b = await withBruno(useFixture())
    await b.say('paused')
    const event = {
      id: crypto.randomUUID(),
      person: 'bruno',
      film: VILA,
      day: FIXTURE_TODAY,
      at: Date.parse(instant),
      target: SECOND,
      position: 0,
      completed: true,
    }
    await b.f.ok(at('2026-11-20T18:00:00Z', tvSync(b.token, event)))
    expect(await b.states()).toEqual(left)
  },
)

test('a mark she gives ends it, unless the day she says is before it', async () => {
  const b = await withBruno(useFixture())
  const mark = (episode: string, date?: string) =>
    b.f.ok(
      markEpisodes({ person: 'bruno', show: VILA, episodes: [episode], date }),
    )
  await b.say('left')
  await mark(CHAPTERS[1]!, '2026-11-19')
  // The one she had already is not another.
  await mark(CHAPTERS[1]!)
  await b.f.ok(unmarkEpisodes({ person: 'bruno', episodes: [CHAPTERS[1]!] }))
  expect(await b.states()).toEqual([[VILA, 'left']])
  await mark(CHAPTERS[2]!)
  expect(await b.states()).toEqual([])
  expect(await b.continuing()).toEqual(everywhere([VILA]))
})

test.each([
  ['2026-11-20T14:59:00.000Z', [[VILA, 'paused']]],
  ['2026-11-20T15:01:00.000Z', []],
  ['2025-01-02T15:00:00.000Z', [[VILA, 'paused']]],
])('an import that brings a watch of %s', async (watchedAt, left) => {
  const b = await withBruno(useFixture())
  await b.say('paused')
  const play = {
    id: 1,
    watched_at: watchedAt,
    action: 'watch',
    type: 'episode',
    episode: { season: 1, number: 2, title: '', ids: { imdb: SECOND.episode } },
    show: { title: 'Vila Serena', year: 2019, ids: { imdb: VILA } },
  }
  const { episodes } = await b.f.ok(
    importTrakt({
      person: 'bruno',
      original: 'trakt.zip',
      content: zipOf([['watched-history-1.json', JSON.stringify([play])]]),
      author: { name: 'Bruno', email: 'bruno@example.org' },
    }),
  )
  expect(episodes.new).toBe(1)
  expect(await b.states()).toEqual(left)
})

test('a show she left is not recommended to her, nor to a group with her; one she paused is', async () => {
  const f = useFixture()
  const asked = async (attendees: string[]) => {
    const { films } = await f.ok(
      recommend({ attendees, kind: 'show', count: 50, unseen: false }),
    )
    return films.map(({ id }) => id)
  }
  const say = (state: ShowState) =>
    f.ok(setShowState({ person: 'teo', show: VILA, state }))
  expect(await asked(['teo'])).toContain(VILA)
  await say('paused')
  expect(await asked(['teo'])).toContain(VILA)
  await say('left')
  expect(await asked(['teo'])).not.toContain(VILA)
  expect(await asked(['iara', 'teo'])).not.toContain(VILA)
  expect(await asked(['iara'])).toContain(VILA)
})

test('the home of an app that keeps its rows drops a show she left', async () => {
  const { engine, load } = homeEngine(useFixture().vars)
  const titles = async () => JSON.stringify(await load('teo'))
  expect(await titles()).toContain(VILA)
  const said = setShowState({ person: 'teo', show: VILA, state: 'left' })
  expect(await engine.run(said)).toMatchObject({ exitCode: 0 })
  expect(await titles()).not.toContain(VILA)
})

test('Para ver has each by its own situation, and out of the others', async () => {
  const b = await withBruno(useFixture())
  await b.f.ok(watchlistAdd({ person: 'bruno', film: VALE }))
  const read = async (situation?: 'all' | 'list' | 'paused' | 'left') => {
    const { titles, total } = await asBruno(b.f, toWatch({ situation }))
    expect(total).toBe(titles.length)
    return titles.map(({ id, state }) => [id, state])
  }
  await b.say('paused')
  await b.say('left', VALE)
  expect(await read('paused')).toEqual([[VILA, 'paused']])
  expect(await read('left')).toEqual([[VALE, 'left']])
  expect(await read()).toEqual([])
  expect(await read('list')).toEqual([])
  await b.say(null, VALE)
  expect(await read()).toEqual([[VALE, undefined]])
})

test('under the other release of the work it is the same show', async () => {
  const b = await withBruno(addReleases(useFixture()))
  await b.say('paused', RELEASE)
  expect(await b.states()).toEqual([[ORIGINAL, 'paused']])
  expect(await b.continuing()).toEqual(everywhere([]))
  await b.say(null, ORIGINAL)
  expect(await b.states()).toEqual([])
})

test('her Perfil lists them to who sees her Histórico there, without one of hers alone', async () => {
  const f = useFixture()
  const { owner: ana } = await signUp(f, 'sub-ana', 'Ana')
  const as = { owner: ana }
  const say = (show: string, state: ShowState) =>
    f.ok(setShowState({ person: ana, show, state }), {}, as)
  await say(VILA, 'paused')
  await say(VALE, 'left')
  const read = async (viewer: string | null, asked?: 'follower') => {
    const { paused, left } = await f.ok(
      profileShowStates({
        handle: ana,
        viewer,
        ...(asked && { as: asked }),
      }),
    )
    return [paused, left].map((shows) => shows.map(({ show }) => show))
  }
  const both = [[VILA], [VALE]]
  expect(await read(null)).toEqual(both)
  await f.ok(
    personSeen({ person: ana, film: VALE, watched: null, private: true }),
  )
  expect(await read(null)).toEqual([[VILA], []])
  expect(await read(ana, 'follower')).toEqual([[VILA], []])
  expect(await read(ana)).toEqual(both)

  await f.ok(setShowHistory({ person: ana, show: false }), {}, as)
  expect(await read(null)).toEqual([[], []])
  expect(await read(ana)).toEqual(both)
  // Iara has no Conta: she has no Perfil, whatever her keeper asks.
  const closed = profileShowStates({ handle: 'iara', viewer: 'bruno' })
  expect(await f.run(closed, {}, AS_BRUNO)).toMatchObject({
    output: { error: { code: 'not_found' } },
  })
})

test('Baixar meus dados takes them, and restoring brings back what she has not watched since', async () => {
  const f = useFixture()
  const account = async (name: string) => {
    const signed = await f.ok(
      signIn({ sub: name, email: `${name}@example.org`, name }),
    )
    if (signed.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: signed.account,
      owner: signed.login.person,
    }
    return { id: signed.account, person: signed.login.person, as }
  }
  const [ana, beto] = [await account('Ana'), await account('Beto')]
  for (const show of [VILA, VALE])
    await f.ok(
      at(
        '2026-11-20T15:00:00Z',
        setShowState({ person: ana.person, show, state: 'left' }),
      ),
      { FILMES_HOJE: '2026-11-10' },
      ana.as,
    )
  await f.ok(
    markEpisodes({
      person: beto.person,
      show: VALE,
      episodes: ['tt9050721'],
      date: '2026-11-15',
    }),
    {},
    beto.as,
  )
  const { content } = await f.ok(exportMyData({ account: ana.id }), {}, ana.as)
  const restore = () =>
    f.ok(restoreMyData({ account: beto.id, zip: content }), {}, beto.as)
  expect((await restore()).added).toMatchObject({ showStates: 1 })
  const { shows } = await f.ok(showStates({ person: beto.person }))
  expect(shows).toMatchObject([
    { show: VILA, state: 'left', date: '2026-11-10' },
  ])
  expect((await restore()).kept).toMatchObject({ showStates: 1 })
})
