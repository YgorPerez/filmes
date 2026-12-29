// What starts a sync of her services, and what she does while one runs (#4232).
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  DataStore,
  episodeHistory,
  markEpisodes,
  personRate,
  setShowState,
  syncService,
  syncServices,
  unmarkEpisodes,
  type ServiceChange,
} from '../../src/index.ts'
import { besidesState } from '../sources/fake-service.ts'
import { at, FILMS, person, useTwo, watched, ok } from './two-services.ts'

const SHOW = 'tt9050701'
const EPISODE = 'tt9050711'
const episode: ServiceChange = {
  change: 'watched',
  title: { kind: 'episode', ids: { imdb: SHOW }, season: 1, number: 1 },
  at,
}
const mark = markEpisodes({ person, show: SHOW, episodes: [EPISODE] })
const changed = syncServices({ person, changed: true })

test('what she does in the Finder tells the app, and goes to every service at once; the sync itself does not', async () => {
  const { simkl, kitsu, engine, woken, sync } = useTwo()
  simkl.connect(person)
  kitsu.connect(person)
  await sync()
  expect(woken).toEqual([])
  // The end of an episode in the player is this same mark.
  await ok(engine.run(mark))
  const ratings = [{ film: FILMS[0]!, rating: 8 }]
  await ok(engine.run(personRate({ person, ratings })))
  await ok(engine.run(setShowState({ person, show: SHOW, state: 'paused' })))
  expect(new Set(woken.flat())).toEqual(new Set(['written', person]))
  woken.length = 0

  await ok(engine.run(changed))
  // A film with a Nota was watched too.
  for (const service of [simkl, kitsu])
    expect(
      service
        .list(person)
        .map(({ change }) => change)
        .toSorted(),
    ).toEqual(['rated', 'state', 'watched', 'watched'])
  expect(woken).toEqual([])
  // With nothing new, it asks the services nothing.
  simkl.down()
  await ok(engine.run(changed))
  expect(await simkl.connection.lastSync!(person)).toMatchObject({
    failure: null,
  })
})

test('a service that was out gets what it missed when she next comes', async () => {
  const { simkl, kitsu, engine, sync } = useTwo()
  simkl.connect(person)
  kitsu.connect(person)
  await sync()
  kitsu.down()
  await ok(engine.run(mark))
  await ok(engine.run(changed))
  expect([simkl.list(person).length, kitsu.list(person).length]).toEqual([1, 0])
  kitsu.up()
  await sync()
  expect(kitsu.list(person)).toHaveLength(1)
  expect(simkl.written).toHaveLength(1)
})

test('a child, and who connected nothing, are left alone', async () => {
  const { simkl, engine, fixture } = useTwo()
  await ok(engine.run(mark))
  await ok(engine.run(changed))
  simkl.connect(person)
  const file = `people/${person}.md`
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace('---\n', '---\nbirth_year: 2016\n'),
  )
  await ok(engine.run(changed))
  await ok(engine.run(syncServices({ person, asked: true })))
  expect(simkl.written).toEqual([])
})

test.each(['before the first agreement', 'after it'])(
  'an episode a service brought and she unmarks during a read leaves everywhere, %s',
  async (when) => {
    const during: (() => Promise<unknown>)[] = []
    const { simkl, kitsu, engine, sync } = useTwo((live) =>
      live.id === 'kitsu'
        ? {
            ...live,
            read: (...args) =>
              Effect.andThen(
                Effect.promise(async () => during.pop()?.()),
                live.read!(...args),
              ),
          }
        : live,
    )
    simkl.connect(person, [episode, watched(FILMS[0]!)])
    if (when === 'after it') {
      kitsu.connect(person)
      await sync()
      await sync()
    } else {
      // Simkl alone brought it, with no agreement yet.
      await ok(
        engine.run(syncService({ person, service: 'simkl', asked: true })),
      )
      kitsu.connect(person)
    }
    const history = async () =>
      JSON.stringify(await ok(engine.run(episodeHistory(person))))
    expect(await history()).toContain(EPISODE)
    during.push(() =>
      ok(engine.run(unmarkEpisodes({ person, episodes: [EPISODE] }))),
    )
    for (let i = 0; i < 3; i++) {
      await sync()
      expect(await history()).not.toContain(EPISODE)
      for (const service of [simkl, kitsu])
        expect(besidesState(service.list(person))).toEqual([watched(FILMS[0]!)])
    }
  },
)

test('who is gone wakes nothing, whichever of her files goes last', async () => {
  const { engine, woken } = useTwo()
  const author = { name: 'Bruno', email: 'bruno@example.org' }
  const change = (paths: readonly string[], gone: readonly string[]) =>
    engine.run(
      Effect.flatMap(DataStore, (store) =>
        store.transactionFiles({ author, message: 'test' }, () =>
          Effect.andThen(
            Effect.forEach(paths, (path) => store.write(path, '{}')),
            Effect.forEach(gone, (path) => store.remove(path)),
          ),
        ),
      ),
    )
  const own = 'people/lia.md'
  const episodes = 'episodes/lia.json'
  await change([own, episodes], [own, episodes])
  await change([own, episodes], [episodes, own])
  expect(woken).toEqual([])
  await change([own, episodes], [episodes])
  expect(woken).toEqual([['written', 'lia']])
})
