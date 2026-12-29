import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  personRate,
  personRatingOf,
  rebuild,
  reloadData,
  serviceSummary,
  simklService,
  syncService,
  type Outcome,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { SimklLogins, SimklSite } from '../sources/simkl-site.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ok = async <A>(running: Promise<Outcome<A>>) => {
  const done = await running
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const person = 'teo'
const film = 'tt9000202'
const account = { person, service: 'simkl' } as const

const useConnectedSimkl = (at: string) => {
  const fixture = useFixture()
  const site = new SimklSite().install()
  const logins = new SimklLogins(site, person)
  site.put({
    kind: 'movies',
    simkl: 601,
    ids: { imdb: film },
    title: 'The Last Tram',
    status: 'completed',
    rating: 9,
    ratedAt: at,
    watchedAt: at,
  })
  return makeEngine(fixture.vars, {
    services: [simklService(logins.connection, 0)],
  })
}

test('a Finder Nota given after the read wins on the same day and survives reload and rebuild', async ({
  onTestFinished,
}) => {
  const engine = useConnectedSimkl('2026-11-20T15:00:00Z')
  onTestFinished(() => engine.dispose())
  const { run } = engine
  const current = () => ok(run(personRatingOf({ person, film })))
  await ok(run(syncService({ ...account, asked: true })))
  expect(await current()).toMatchObject({ rating: 9 })
  await ok(run(personRate({ person, ratings: [{ film, rating: 2 }] })))
  expect(await current()).toMatchObject({ rating: 2 })
  expect(await ok(run(serviceSummary(account)))).toMatchObject({ own: 1 })
  await ok(run(reloadData))
  expect(await current()).toMatchObject({ rating: 2 })
  await ok(run(rebuild))
  expect(await current()).toMatchObject({ rating: 2 })
})

test('a late evening Simkl watch counts on the Finder day in Sao Paulo', async ({
  onTestFinished,
}) => {
  const engine = useConnectedSimkl('2026-11-21T01:30:00Z')
  onTestFinished(() => engine.dispose())
  const { run } = engine
  await ok(run(syncService({ ...account, asked: true })))
  expect(await ok(run(personRatingOf({ person, film })))).toMatchObject({
    date: '2026-11-20',
  })
})
