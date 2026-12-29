// What may leave her list on a service at once (#4232): a mass deletion stops that service and waits for her.
import { Effect } from 'effect'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  Fetch,
  forgetService,
  makeEngine,
  personSeen,
  personSeenOf,
  serviceSummary,
  recommendSession,
  syncAttendeesTrakt,
  syncService,
  syncServices,
  syncTrakt,
  SourceFailure,
  type ServiceChange,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'
import { traktPage } from '../sources/trakt-paging.ts'
import {
  at,
  expectTitles,
  FILMS,
  ok,
  person,
  rated,
  titles,
  unwatched,
  useTwo,
  watched,
} from './two-services.ts'

const AUTHOR = { name: 'Teo', email: 'teo@example.org' }

/** Both services with the same films, agreed. */
const agreed = async (
  two: ReturnType<typeof useTwo>,
  films: readonly string[],
) => {
  two.simkl.connect(
    person,
    films.map((id) => watched(id)),
  )
  two.kitsu.connect(person)
  two.mal.connect(person)
  await two.sync()
  await two.sync()
  expectTitles(two.kitsu, films)
  const written = () =>
    [two.simkl, two.kitsu, two.mal].map((fake) => fake.written.length)
  return { ...two, written, before: written() }
}

test.each([
  ['one of two', 2, 1, null],
  ['the only one', 1, 1, null],
  ['two of forty, which is 5%', 40, 2, null],
  ['three of forty', 40, 3, { titles: 3, of: 40 }],
  ['two of three', 3, 2, { titles: 2, of: 3 }],
])('%s gone at once', async (_, had, gone, stopped) => {
  const films = FILMS.slice(0, had)
  const { simkl, kitsu, summary, sync, seen } = await agreed(useTwo(), films)
  simkl.does(person, ...films.slice(0, gone).map(unwatched))
  await sync()
  const { stopped: is } = await summary('simkl')
  expect(is && { titles: is.titles, of: is.of }).toEqual(stopped)
  const left = stopped ? had : had - gone
  expect(titles(kitsu)).toHaveLength(left)
  expect(await seen()).toBe(left)
})

test('of a long list, ten may go and eleven stop, whatever part they are', async () => {
  const known = FILMS.slice(0, 12)
  // Titles of hers with no place in the Catálogo count too.
  const others = Array.from({ length: 250 }, (_, i) => `tt8${100_000 + i}`)
  const { simkl, sync, summary, seen } = useTwo()
  simkl.connect(
    person,
    [...known, ...others].map((id) => watched(id)),
  )
  await sync()
  simkl.does(person, ...others.slice(0, 10).map(unwatched))
  await sync()
  expect((await summary('simkl')).stopped).toBeNull()
  simkl.does(person, ...others.slice(10, 21).map(unwatched))
  await sync()
  expect((await summary('simkl')).stopped).toMatchObject({
    titles: 11,
    of: 252,
  })
  expect(await seen()).toBe(12)
})

test('an empty answer where she had a list stops only that service, and deletes nothing anywhere', async () => {
  const films = FILMS.slice(0, 12)
  const [next] = FILMS.slice(12)
  const { simkl, kitsu, mal, sync, summary, seen, before, written, engine } =
    await agreed(useTwo(), films)
  kitsu.empties(person)
  for (let i = 0; i < 3; i++) await sync()
  expect(written()).toEqual(before)
  expectTitles(simkl, films)
  expect(await seen()).toBe(12)
  expect((await summary('kitsu')).stopped).toMatchObject({
    titles: 12,
    of: 12,
  })
  expect((await summary('simkl')).stopped).toBeNull()

  // The others go on, both ways, and the stopped one gets nothing.
  simkl.does(person, watched(next!))
  await engine.run(
    personSeen({ person, film: FILMS[13]!, watched: at.slice(0, 10) }),
  )
  await sync()
  expect(await seen()).toBe(14)
  expect(titles(simkl)).toContain(FILMS[13])
  expect(titles(mal)).toEqual([FILMS[13], next].toSorted())
  expect(titles(kitsu)).toEqual([])
})

test('she confirms, and the deletion goes everywhere it should', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, kitsu, mal, sync, summary, seen, engine } = await agreed(
    useTwo(),
    films,
  )
  simkl.empties(person)
  await sync()
  expect(mal.written).toEqual([])
  const { id } = (await summary('simkl')).stopped!
  await ok(
    engine.run(
      answerServiceStop({
        person,
        service: 'simkl',
        stop: id,
        answer: 'confirm',
      }),
    ),
  )
  await sync()
  expect((await summary('simkl')).stopped).toBeNull()
  expect(titles(kitsu)).toEqual([])
  expect(await seen()).toBe(0)
  await sync()
  expect([titles(simkl), titles(kitsu)]).toEqual([[], []])
})

test('she keeps, and the service gets back what it lost, once', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, kitsu, sync, summary, seen, engine, before, written } =
    await agreed(useTwo(), films)
  simkl.does(person, rated(films[0]!, 8))
  await sync()
  const list = simkl.list(person)
  simkl.empties(person)
  await sync()
  const { id } = (await summary('simkl')).stopped!
  await ok(
    engine.run(
      answerServiceStop({ person, service: 'simkl', stop: id, answer: 'keep' }),
    ),
  )
  await sync()
  const key = (change: ServiceChange) =>
    JSON.stringify([change.title.ids, change.change])
  expect(simkl.list(person).map(key).toSorted()).toEqual(
    list.map(key).toSorted(),
  )
  expect(await seen()).toBe(12)
  expectTitles(kitsu, films)
  const sent = written()
  for (let i = 0; i < 2; i++) await sync()
  expect(written()).toEqual(sent)
  expect(sent[0]).toBe(before[0]! + 1)
  expect((await summary('simkl')).stopped).toBeNull()
  // From then on, its loss is a new one.
  simkl.does(person, unwatched(films[3]!))
  await sync()
  expect(titles(kitsu)).not.toContain(films[3])
})

test('what she keeps goes back even when the service refuses it at first', async () => {
  const films = FILMS.slice(0, 12)
  const refused = { on: false }
  const { simkl, sync, summary, seen, engine } = await agreed(
    useTwo((live) => ({
      ...live,
      write: (...args) =>
        refused.on
          ? Effect.fail(
              new SourceFailure({ reason: 'HTTP 503', transient: false }),
            )
          : live.write(...args),
    })),
    films,
  )
  simkl.empties(person)
  await sync()
  const { id } = (await summary('simkl')).stopped!
  await ok(
    engine.run(
      answerServiceStop({ person, service: 'simkl', stop: id, answer: 'keep' }),
    ),
  )
  // Only the send fails: the read before it has already taken her answer.
  refused.on = true
  await sync()
  expect(titles(simkl)).toEqual([])
  expect(await seen()).toBe(12)
  await sync()
  refused.on = false
  await sync()
  expectTitles(simkl, films)
  expect(await seen()).toBe(12)
})

test('a list that is there again needs no answer, and an old question takes none', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, kitsu, sync, summary, engine, seen } = await agreed(
    useTwo(),
    films,
  )
  simkl.does(person, ...films.slice(0, 6).map(unwatched))
  await sync()
  const first = (await summary('simkl')).stopped!
  await sync()
  expect((await summary('simkl')).stopped).toEqual(first)
  simkl.does(person, unwatched(films[6]!))
  await sync()
  const second = (await summary('simkl')).stopped!
  expect(second.titles).toBe(7)
  expect(second.id).not.toBe(first.id)
  const old = answerServiceStop({
    person,
    service: 'simkl',
    stop: first.id,
    answer: 'confirm',
  })
  expect((await engine.run(old)).exitCode).not.toBe(0)
  await sync()
  expect(await seen()).toBe(12)
  simkl.does(person, ...films.map((id) => watched(id)))
  await sync()
  expect((await summary('simkl')).stopped).toBeNull()
  expectTitles(kitsu, films)
})

test('what goes after her answer is asked again', async () => {
  const films = FILMS.slice(0, 20)
  const { simkl, sync, summary, engine, seen } = await agreed(useTwo(), films)
  simkl.does(person, ...films.slice(0, 5).map(unwatched))
  await sync()
  const { id } = (await summary('simkl')).stopped!
  await ok(
    engine.run(
      answerServiceStop({
        person,
        service: 'simkl',
        stop: id,
        answer: 'confirm',
      }),
    ),
  )
  // Before the answer is taken, the rest goes too.
  simkl.empties(person)
  await sync()
  expect((await summary('simkl')).stopped).toMatchObject({
    titles: 20,
    of: 20,
  })
  expect(await seen()).toBe(20)
})

test('what she took out in the Finder is no mass deletion', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, kitsu, sync, summary, seen } = await agreed(useTwo(), films)
  // It went from Simkl, a few at a time, and from there to Kitsu.
  for (const id of films.slice(0, 9)) {
    simkl.does(person, unwatched(id))
    await sync()
  }
  expect(await seen()).toBe(3)
  expect(titles(kitsu)).toHaveLength(3)
  for (const service of ['simkl', 'kitsu'] as const)
    expect((await summary(service)).stopped).toBeNull()
})

test('a Nota the Finder took out hides no other loss of its title', async () => {
  const films = FILMS.slice(0, 4)
  const { simkl, kitsu, sync, summary, seen } = await agreed(useTwo(), films)
  simkl.does(person, ...films.map((id) => rated(id, 8)))
  // The second one tells what Kitsu took.
  await sync()
  await sync()
  // It goes from Kitsu to Simkl, whose next list comes empty.
  kitsu.does(person, { ...unwatched(films[0]!), change: 'unrated' })
  await sync()
  expect(simkl.list(person)).not.toContainEqual(rated(films[0]!, 8))
  simkl.empties(person)
  await sync()
  expect((await summary('simkl')).stopped).toMatchObject({ titles: 4, of: 4 })
  expect(await seen()).toBe(4)
})

test('no other read goes around it: one service alone, or before a Sessão', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, engine, sync, summary, seen, woken } = await agreed(
    useTwo(),
    films,
  )
  simkl.empties(person)
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => void vi.useRealTimers())
  const later = () => vi.setSystemTime(Date.now() + 16 * 60_000)
  later()
  const session = recommendSession({ attendees: ['Teo'] })
  woken.length = 0
  expect((await ok(engine.run(session))).warnings).toContainEqual(
    expect.stringContaining('Muitos títulos sumiram'),
  )
  expect(woken).toEqual([['session', person]])
  later()
  expect(
    await ok(engine.run(syncService({ person, service: 'simkl' }))),
  ).toEqual({ status: 'stopped' })
  await sync()
  expect(await seen()).toBe(12)
  expect((await summary('simkl')).stopped).not.toBeNull()
})

test('disconnecting ends the question, and another account starts anew', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, kitsu, engine, sync, summary } = await agreed(useTwo(), films)
  simkl.empties(person)
  await sync()
  simkl.disconnect(person)
  await ok(engine.run(forgetService({ person, service: 'simkl' })))
  expect((await summary('simkl')).stopped).toBeNull()
  simkl.connect(person)
  await sync()
  expect((await summary('simkl')).stopped).toBeNull()
  expectTitles(kitsu, films)
  // The Finder has them, from the other one: they go to the new account.
  expectTitles(simkl, films)
})

/** Teo's own Trakt over its API, with these films in the history. */
const useTrakt = (films: () => readonly string[]) => {
  const fixture = useFixture()
  const fake = new FakeService({ id: 'trakt' }).connect(person)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    { trakt: fake.connection },
  )
  onTestFinished(() => engine.dispose())
  const fetch: typeof globalThis.fetch = async (url) => {
    const asked = new URL(new Request(url).url)
    return traktPage(
      asked,
      asked.pathname.endsWith('/history/movies')
        ? films().map((imdb, i) => ({
            id: i + 1,
            watched_at: at,
            type: 'movie',
            movie: { title: imdb, year: 2012, ids: { trakt: i + 1, imdb } },
          }))
        : [],
    )
  }
  const run = <A, E>(effect: Parameters<typeof engine.run<A, E>>[0]) =>
    engine.run(effect.pipe(Effect.provideService(Fetch, fetch)))
  const seen = async () => {
    const { output } = await engine.run(personSeenOf({ person, films: FILMS }))
    return Object.keys(output).length
  }
  const stopped = async () => {
    const { output } = await engine.run(
      serviceSummary({ person, service: 'trakt' }),
    )
    return 'stopped' in output ? output.stopped : undefined
  }
  return { run, seen, stopped, fake, engine }
}

test('her Trakt as Importar and a Sessão read it stops too, from its very first read', async () => {
  let films: readonly string[] = FILMS.slice(0, 12)
  const { run, seen, stopped } = useTrakt(() => films)
  const read = syncTrakt({ person, author: AUTHOR })
  expect((await run(read)).exitCode).toBe(0)
  expect(await seen()).toBe(12)
  films = []
  expect((await run(read)).exitCode).not.toBe(0)
  expect((await run(syncAttendeesTrakt(['Teo'], AUTHOR))).output).toHaveLength(
    1,
  )
  expect(await seen()).toBe(12)
  const stop = await stopped()
  expect(stop).toMatchObject({ titles: 12, of: 12 })
  await run(syncServices({ person, asked: true }))
  expect(await seen()).toBe(12)
  await run(
    answerServiceStop({
      person,
      service: 'trakt',
      stop: stop!.id,
      answer: 'confirm',
    }),
  )
  expect((await run(read)).exitCode).toBe(0)
  expect(await seen()).toBe(0)
})

test('what came from a Trakt she disconnected stays, whatever the next account has', async () => {
  let films: readonly string[] = FILMS.slice(0, 5)
  const { run, seen, stopped, fake } = useTrakt(() => films)
  await run(syncServices({ person, asked: true }))
  expect(await seen()).toBe(5)
  fake.disconnect(person)
  expect(
    (await run(forgetService({ person, service: 'trakt' }))).output,
  ).toEqual({ titles: 0 })
  films = FILMS.slice(4, 6)
  fake.connect(person)
  for (let i = 0; i < 2; i++) await run(syncServices({ person, asked: true }))
  expect(await stopped()).toBeNull()
  expect(await seen()).toBe(6)
  // And the new account's own list is guarded from then on.
  films = []
  await run(syncServices({ person, asked: true }))
  expect(await stopped()).toMatchObject({ titles: 2, of: 2 })
})

test('a title only her last snapshot brought is asked about too, but not one already known to be gone', async () => {
  let films: readonly string[] = FILMS.slice(0, 12)
  const { run, seen, stopped } = useTrakt(() => films)
  const snapshot = async () =>
    (await run(syncTrakt({ person, author: AUTHOR }))).exitCode === 0
  const sync = () => run(syncServices({ person, asked: true }))
  await sync()
  expect(await snapshot()).toBe(true)
  // They leave one by one, which each sync hears of: no news to the snapshot.
  for (const left of [11, 10, 9]) {
    films = FILMS.slice(0, left)
    await sync()
  }
  expect(await snapshot()).toBe(true)
  expect(await seen()).toBe(9)
  // The next ones come with a snapshot, and are gone before any sync.
  films = FILMS.slice(0, 14)
  expect(await snapshot()).toBe(true)
  films = FILMS.slice(0, 9)
  expect(await snapshot()).toBe(false)
  expect(await stopped()).toMatchObject({ titles: 5, of: 14 })
  expect(await seen()).toBe(14)
})
