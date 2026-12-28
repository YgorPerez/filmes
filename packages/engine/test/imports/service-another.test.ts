// Another account of the same service (#4196): what came from the one before stays in the Finder, and leaves no other service.
import { beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  type ServiceChange,
  type ServiceId,
} from '../../src/index.ts'
import type { FakeService } from '../sources/fake-service.ts'
import {
  at,
  expectTitles,
  film,
  FILMS,
  ok,
  person,
  rated,
  useTwo,
  watched,
} from './two-services.ts'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  return () => vi.useRealTimers()
})

const HARBOR = { imdb: 'tt9050701' }
/** Two of the first season, two of the second and one of the third. */
const FIVE = [
  [1, 1],
  [1, 2],
  [2, 1],
  [2, 2],
  [3, 1],
] as const
const seenOf = (places: readonly (readonly [number, number])[]) =>
  places.map(
    ([season, number]) =>
      ({
        change: 'watched',
        title: { kind: 'episode', ids: HARBOR, season, number },
        at,
      }) satisfies ServiceChange,
  )

const watchedOn = (fake: FakeService) =>
  fake.list(person).filter(({ change }) => change === 'watched').length

/** Two services, by their id, and the one whose account changes. */
const useChange = (id: ServiceId) => {
  const { simkl, kitsu, engine, sync, seen } = useTwo()
  const [changes, other] = id === 'simkl' ? [simkl, kitsu] : [kitsu, simkl]
  return {
    changes,
    other,
    seen,
    sync: async (times = 3) => {
      for (let i = 0; i < times; i++) {
        await sync()
        vi.setSystemTime(Date.now() + 61 * 60_000)
      }
    },
    here: async () =>
      (await ok(engine.run(episodeHistory(person)))).flatMap(({ seasons }) =>
        seasons.flatMap(({ episodes }) => episodes),
      ).length,
  }
}

test.each(['simkl', 'kitsu'] as const)(
  'another account of %s with fewer episodes of a show takes none out',
  async (id) => {
    const { changes, other, here, sync } = useChange(id)
    changes.connect(person, seenOf(FIVE))
    other.connect(person)
    await sync()
    expect(await here()).toBe(5)
    const had = other.list(person)
    changes.connect(person, seenOf(FIVE.slice(0, 2)))
    await sync(1)
    expect(await here()).toBe(5)
    await sync()
    expect(await here()).toBe(5)
    expect(other.list(person)).toEqual(had)
  },
)

test.each(['simkl', 'kitsu'] as const)(
  'nor does it with %s alone',
  async (id) => {
    const { changes, here, sync } = useChange(id)
    changes.connect(person, seenOf(FIVE))
    await sync()
    changes.connect(person, seenOf(FIVE.slice(0, 2)))
    for (let i = 0; i < 3; i++) {
      await sync(1)
      expect(await here()).toBe(5)
    }
  },
)

test('episodes that only the account before had stay when the one of now gets the show later', async () => {
  const { changes, other, here, sync } = useChange('simkl')
  changes.connect(person, seenOf(FIVE))
  other.connect(person)
  await sync()
  changes.connect(person)
  await sync()
  changes.does(person, ...seenOf(FIVE.slice(0, 1)))
  await sync()
  expect(await here()).toBe(5)
  expect(watchedOn(other)).toBe(5)
})

test('an episode she then takes out on the account of now leaves', async () => {
  const { changes, other, here, sync } = useChange('simkl')
  changes.connect(person, seenOf(FIVE))
  other.connect(person)
  await sync()
  changes.connect(person, seenOf(FIVE.slice(0, 2)))
  await sync()
  const [first] = seenOf(FIVE)
  changes.does(person, { change: 'unwatched', title: first!.title })
  await sync()
  expect(await here()).toBe(4)
  expect(watchedOn(other)).toBe(4)
})

test('a film watched on the account before stays watched, with the Nota of the one of now', async () => {
  const { changes, other, seen, sync } = useChange('simkl')
  const [one, two] = FILMS as [string, string]
  changes.connect(person, [watched(one), watched(two), rated(two, 4)])
  other.connect(person)
  await sync()
  changes.connect(person, [
    { change: 'state', title: film(one), state: 'planned', at },
    rated(two, 8, '2026-10-20T21:00:00Z'),
  ])
  await sync()
  expect(await seen([one, two])).toBe(2)
  expectTitles(other, [one, two])
  expect(other.list(person)).toContainEqual(
    expect.objectContaining({ change: 'rated', rating: 8 }),
  )
})
