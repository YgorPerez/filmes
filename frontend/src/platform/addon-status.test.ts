import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvCasa } from '../../test/finder'
import { addonStatusPage } from './addon-status'

// The Stremio addons on Operações (#3606). `FILMES_ADDONS` is read at start,
// so it is set before the app's modules load.
const { logged } = vi.hoisted(() => {
  const logged: string[] = []
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  process.env.FILMES_ADDONS = JSON.stringify([
    { name: 'Mico-Leão Dublado', url: 'https://mico.test/SECRET/' },
    { name: 'files', url: 'ftp://files.test/SECRET/' },
  ])
  return { logged }
})

const ADMIN = { admin: true }

test('an admin reads each active addon by name, resting for the minute after it throttles, and no address', async () => {
  vi.stubGlobal('fetch', async (input: string) =>
    new URL(input).host === 'mico.test'
      ? new Response(null, { status: 429 })
      : Response.json({ streams: [] }),
  )
  onTestFinished(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const healthy = ['torrentio', 'brazuca', 'mediafusion'].map((name) => ({
    name,
    state: 'healthy',
  }))
  expect(addonStatusPage(ADMIN)).toEqual([
    ...healthy,
    { name: 'mico-leao-dublado', state: 'healthy' },
  ])

  const { api, deviceToken } = await pairedDevice(useFixture())
  await api('resolver', deviceToken, {
    household: tvCasa,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  })

  const page = addonStatusPage(ADMIN)
  expect(page).toEqual([
    ...healthy,
    { name: 'mico-leao-dublado', state: 'resting' },
  ])
  expect([JSON.stringify(page), ...logged].join('\n')).not.toMatch(
    /SECRET|https?:|\.test/,
  )

  vi.useFakeTimers({ now: Date.now() + 60_001, toFake: ['Date'] })
  expect(addonStatusPage(ADMIN).map(({ state }) => state)).toEqual(
    Array(4).fill('healthy'),
  )
})

test('anyone but an admin is refused', () => {
  expect(() => addonStatusPage(null)).toThrow('Dono required')
  expect(() => addonStatusPage({ admin: false })).toThrow('admin required')
})
