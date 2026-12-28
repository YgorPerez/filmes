// What starts a sync in the app itself (#4232): over its own engine, with Simkl and Trakt in memory. No request reaches the network.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store, as in production.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { markEpisodes } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appOver } from '../../test/service-app'
import { appEngine } from './engine'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('an episode she finishes goes to her Trakt and to her Simkl, once each, with nobody waiting', async () => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout'],
    shouldAdvanceTime: true,
  })
  onTestFinished(() => void vi.useRealTimers())
  const fixture = useFixture()
  // One the Finder has no record of yet gets no play in the first hour.
  fixture.docs.write(
    'connected-services/vera/trakt-limits.json',
    '{"since":0}\n',
  )
  const { site, trakt, connect, connectTrakt, view } = await appOver(fixture, {
    FILMES_TRAKT_CLIENT_ID: 'public',
  })
  // It lists what it is sent, as Simkl does.
  site.applies = true
  expect(await connectTrakt()).toBe('/servicos?servico=trakt')
  await connect()
  // The page comes back before a long send ends, and Trakt's own comes later.
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  await vi.waitFor(
    async () => expect(await view('simkl')).toMatchObject({ syncing: false }),
    10_000,
  )
  // Her history went to both (#4196).
  expect(site.sent.length).toBeGreaterThan(0)
  expect(trakt.plays.length).toBeGreaterThan(0)
  const plays = trakt.plays.length
  site.sent.length = 0
  trakt.sent.length = 0

  // As the player does at the end (`households.ts`).
  const marked = await appEngine().run(
    markEpisodes({
      person: 'vera',
      show: 'tt9050701',
      episodes: ['tt9050712'],
      source: 'Finder',
    }),
  )
  expect(marked.exitCode).toBe(0)
  expect(site.sent).toEqual([])
  // Only the sync of the services sends it, so no play goes twice.
  expect(trakt.sent).toEqual([])
  const sent = [
    {
      path: '/sync/history',
      body: {
        shows: [
          expect.objectContaining({
            ids: { imdb: 'tt9050701' },
            seasons: [
              { number: 1, episodes: [expect.objectContaining({ number: 2 })] },
            ],
          }),
        ],
      },
    },
  ]
  await vi.advanceTimersByTimeAsync(20_000)
  await vi.waitFor(() => expect(site.sent).toEqual(sent), 10_000)
  // Nor does the sync wake itself, or send to Trakt what is there.
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(site.sent).toEqual(sent)
  expect(trakt.sent.map(({ path }) => path)).toEqual(['history'])
  expect(trakt.plays).toHaveLength(plays + 1)
  expect(trakt.of('tt9050712')).toHaveLength(1)
  await appEngine().dispose()
})
