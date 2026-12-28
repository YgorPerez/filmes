import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished } from 'vite-plus/test'
import {
  makeEngine,
  personSeenOf,
  serviceSummary,
  syncServices,
  type LiveService,
  type Outcome,
  type ServiceChange,
  type ServiceId,
} from '../../src/index.ts'
import { ROOT, useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'

// Teo on two services that are read and one the Finder only writes to (#4232).

export const person = 'teo'
export const at = '2026-10-02T21:00:00Z'

/** The films of the fixture's Catálogo, but an adult one. */
export const FILMS = readFileSync(
  join(ROOT, 'tests/fixture/catalogo/filmes.csv'),
  'utf8',
)
  .split('\n')
  .filter((row) => row.includes(',film,') && !row.startsWith('tt9000301'))
  .map((row) => row.slice(0, row.indexOf(',')))

export const film = (imdb: string) => ({ kind: 'film', ids: { imdb } }) as const
export const watched = (imdb: string, on: string | null = at) =>
  ({
    change: 'watched',
    title: film(imdb),
    at: on,
  }) satisfies ServiceChange
export const rated = (imdb: string, rating: number, on = at) =>
  ({
    change: 'rated',
    title: film(imdb),
    rating,
    at: on,
  }) satisfies ServiceChange
export const unwatched = (imdb: string) =>
  ({ change: 'unwatched', title: film(imdb) }) satisfies ServiceChange

export const liveOf = (fake: FakeService): LiveService => ({
  id: fake.id,
  name: fake.name,
  numbers: fake.numbers,
  scale: fake.scale,
  connection: fake.connection,
  read: fake.read,
  write: fake.write,
  account: fake.account,
  ...(fake.oneEntry && { oneEntry: fake.oneEntry }),
})

/** What the operation gave; throws when it failed. */
export const ok = async <A>(done: Promise<Outcome<A>>) => {
  const outcome = await done
  if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome.output))
  return outcome.output
}

/** `oneEntry`: whether her Kitsu keeps a title as Simkl does. */
export const useTwo = (
  over?: (live: LiveService) => LiveService,
  oneEntry = false,
) => {
  const fixture = useFixture()
  const simkl = new FakeService({ id: 'simkl' })
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false, oneEntry })
  const mal = new FakeService({ id: 'myanimelist', writeOnly: true })
  const woken: string[][] = []
  const engine = makeEngine(fixture.vars, {
    services: [simkl, kitsu, mal].map((fake) => {
      const live = liveOf(fake)
      return over ? over(live) : live
    }),
    wake: (people, why) => woken.push([why, ...people]),
  })
  onTestFinished(() => engine.dispose())
  const summary = (service: ServiceId) =>
    ok(engine.run(serviceSummary({ person, service })))
  return {
    fixture,
    simkl,
    kitsu,
    mal,
    engine,
    /** What the app was told to sync, and why. */
    woken,
    summary,
    sync: () => ok(engine.run(syncServices({ person, asked: true }))),
    /** How many of these films she has seen, in the Finder. */
    seen: async (films: readonly string[] = FILMS) =>
      Object.keys(await ok(engine.run(personSeenOf({ person, films })))).length,
  }
}

/** The titles in a list there, sorted. */
export const titles = (fake: FakeService) =>
  [
    ...new Set(fake.list(person).map(({ title }) => title.ids.imdb ?? 'none')),
  ].toSorted()

export const expectTitles = (fake: FakeService, ids: readonly string[]) =>
  expect(titles(fake)).toEqual([...ids].toSorted())
