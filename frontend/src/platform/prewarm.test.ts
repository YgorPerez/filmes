import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { setHouseholdPlayback } from '@filmes/engine'
import type { SessionView } from '@filmes/finder/session-view'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { linkKeys, pairedDevice, tvCasa } from '../../test/finder'

// Reading the Prateleiras and an open Sessão has our addons list the first
// titles before a play (#3605). The addons are read at start, so their
// addresses are set before the app's modules load.
const { logged } = vi.hoisted(() => {
  const logged: string[] = []
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  process.env.FILMES_COMET_URL = 'http://comet.test:8000/'
  process.env.FILMES_ADDONS = JSON.stringify([
    { name: 'mico', url: 'https://mico.test/SECRET/', warm: true },
    { name: 'other', url: 'https://other.test/SECRET/' },
  ])
  return { logged }
})

/** Comet lists one torrent of any title, and mico is down. */
function stub() {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const { hostname, pathname } = new URL(input)
    asked.push(hostname + pathname.replace(/^.*\/stream|\.json$/g, ''))
    if (hostname !== 'comet.test') throw new TypeError('failed: ' + pathname)
    const infoHash = 'a'.repeat(40)
    return Response.json({ streams: [{ name: '1080p', infoHash }] })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

/** Each title Comet was asked for, once. */
const ofComet = (asked: string[]) =>
  asked.filter((a) => a.startsWith('comet.test')).map((a) => a.slice(10))

test('the first titles of the Prateleiras are warmed for a Casa that may play, and a play finds them', async () => {
  const fixture = useFixture()
  const asked = stub()
  const { api, deviceToken } = await pairedDevice(fixture)
  const admin = await asAdmin(fixture)
  const letPlay = (enabled: boolean) =>
    fixture.ok(setHouseholdPlayback({ household: tvCasa, enabled }), {}, admin)
  const read = async () => {
    const answer = await api('prateleiras', deviceToken, { person: 'bruno' })
    expect(answer.status).toBe(200)
    return (await answer.json()) as {
      shelves: { films: { id: string; kind?: string }[] }[]
    }
  }
  await letPlay(false)
  await read()
  await letPlay(true)
  expect(asked).toEqual([])

  const { shelves } = await read()
  await read()

  const first = shelves.flatMap(({ films }) => films.slice(0, 3))
  const expected = new Set(
    first.map(({ id, kind }) =>
      kind === 'show' ? `/series/${id}:1:1` : `/movie/${id}`,
    ),
  )
  expect(expected.size).toBeGreaterThan(3)
  await vi.waitFor(() => expect(asked).toHaveLength(2 * expected.size))
  expect(ofComet(asked).sort()).toEqual([...expected].sort())
  expect(new Set(asked.map((a) => a.split('/')[0]))).toEqual(
    new Set(['comet.test', 'mico.test']),
  )

  await vi.waitFor(() =>
    expect(logged.filter((line) => line.includes('mico'))).toHaveLength(
      expected.size,
    ),
  )
  expect(logged).toContain('Pre-warming failed: mico addon_unavailable')
  expect(logged.join('\n')).not.toMatch(/SECRET|(?:comet|mico|other)\.test/)

  asked.length = 0
  const film = first.find(({ kind }) => kind !== 'show')!.id
  const play = await api('resolver', deviceToken, {
    household: tvCasa,
    film,
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  })
  expect(play.status).toBe(200)
  const { sourceDetails } = (await play.json()) as {
    sourceDetails: { addons: string[] }[]
  }
  expect(sourceDetails.map((d) => d.addons)).toEqual([['comet']])
  expect(ofComet(asked)).toEqual([])
})

test('the first five titles of an open Sessão are warmed, and Hoje é este alone once confirmed', async () => {
  // Past the rest of what the test above asked for.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * 60 * 60_000 })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const { api, deviceToken } = await pairedDevice(linkKeys(useFixture()))
  const opened = await api('sessao', deviceToken, {
    attendees: ['bruno', 'iara'],
  })
  const { session } = (await opened.json()) as { session: string }
  const asked = stub()
  const read = async () =>
    (await (
      await api('sessao-ler', deviceToken, { session })
    ).json()) as SessionView

  const { cards } = await read()

  const five = cards.slice(0, 5).map(({ id }) => '/movie/' + id)
  expect(five.length).toBeGreaterThan(1)
  await vi.waitFor(() => expect(asked).toHaveLength(2 * five.length))
  expect(ofComet(asked)).toEqual(five)

  const film = cards.at(-1)!.id
  expect((await api('hoje', deviceToken, { session, film })).status).toBe(200)
  vi.setSystemTime(Date.now() + 3 * 60 * 60_000)
  asked.length = 0
  await read()
  await vi.waitFor(() => expect(asked).toHaveLength(2))
  expect(ofComet(asked)).toEqual(['/movie/' + film])
})
