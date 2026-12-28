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
  const { site, trakt, connect, connectTrakt, page } = await appOver(fixture, {
    FILMES_TRAKT_CLIENT_ID: 'public',
  })
  expect(await connectTrakt()).toBe('/trakt')
  await connect()
  // The page comes back before a long send ends, and Trakt's own comes later.
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  await vi.waitFor(
    async () => expect(await page()).toMatchObject({ reading: false }),
    10_000,
  )
  // Her history went to Simkl. To Trakt she said yes only to what she does.
  expect(site.sent.length).toBeGreaterThan(0)
  expect(trakt).toEqual([])
  site.sent.length = 0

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
  const watched = { ids: { imdb: 'tt9050712' } }
  expect(trakt).toEqual([
    {
      path: '/sync/history',
      body: { episodes: [expect.objectContaining(watched)] },
    },
  ])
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
  expect(trakt).toHaveLength(1)
  await appEngine().dispose()
})
