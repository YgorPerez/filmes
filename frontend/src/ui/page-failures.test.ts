// @vitest-environment happy-dom
// What a failure of a page or of an action says of the page itself (#5282),
// from the moment it failed until it leaves.
import { reportFailure } from '@filmes/finder/failure-report'
import type { AnyRouter } from '@tanstack/react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { watchPage } from './page-failures'

const ROUTER = { state: { matches: [{ routeId: '/_owner/' }] } }
let posted: Record<string, unknown>[]

beforeEach(() => {
  posted = []
  localStorage.clear()
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init) return Response.json({ automatic: true })
    const { report } = JSON.parse(init.body as string) as {
      report: Record<string, unknown>
    }
    posted.push(report)
    return new Response(null, { status: 204 })
  })
  watchPage(ROUTER as unknown as AnyRouter)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('says whether the page was hidden and without a connection as it failed, not as it is sent', async () => {
  const hidden = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  reportFailure({ operation: 'action', code: 'network_error' })
  hidden.mockReturnValue('visible')
  online.mockReturnValue(true)
  await vi.waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]).toMatchObject({
    code: 'network_error',
    hidden: true,
    offline: true,
  })

  reportFailure({ operation: 'page', code: 'network_timeout' })
  await vi.waitFor(() => expect(posted).toHaveLength(2))
  expect(posted[1]).toMatchObject({
    code: 'network_timeout',
    hidden: false,
    offline: false,
  })
})

it('says nothing of the page for a play, which has its own steps', async () => {
  reportFailure({ operation: 'playback', code: 'no_source' })
  await vi.waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]).not.toHaveProperty('hidden')
  expect(posted[0]).not.toHaveProperty('offline')
})
