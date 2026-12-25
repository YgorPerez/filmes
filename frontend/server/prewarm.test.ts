// The addons' listings are asked for before a play (#3605). `fetch` is
// stubbed: each address answers when the test says so.
import { setImmediate as turn } from 'node:timers/promises'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { cometAt } from './addons/comet'
import { withConfigured } from './addons/configured'
import { mediafusionAt } from './addons/mediafusion'
import { stremioAddon, type Addon } from './addons/stremio'
import { asPlay } from './play-first'
import { prewarmer } from './prewarm'
import { discoverUntil, forgetAddonAnswers } from './sources'

const HOUR = 60 * 60_000

const present = (addon?: Addon) => {
  if (!addon) throw new Error('the addon is off')
  return addon
}
const torrentio = stremioAddon('torrentio', 'https://torrentio.test/')
const comet = present(cometAt('http://comet:8000/', 1))
const ours = present(mediafusionAt('http://mediafusion:8000/', undefined))
const theirs = present(
  mediafusionAt(undefined, 'https://mediafusion.test/public/'),
)

type Asked = {
  host: string
  title: string
  signal: AbortSignal
  answer: (reply: Response) => void
}
let asked: Asked[]
let logged: string[]
/** Which requests wait for the test instead of answering at once. */
let holds: (host: string) => boolean

const one = () =>
  Response.json({ streams: [{ name: '1080p', infoHash: 'a'.repeat(40) }] })
const titles = () => asked.map(({ host, title }) => host + ' ' + title)
const allow = async () => true
/** Lets everything that waits for no answer go on. */
async function settled() {
  for (let turns = 0; turns < 20; turns++) await turn()
}

beforeEach(() => {
  forgetAddonAnswers()
  asked = []
  logged = []
  holds = () => false
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  vi.stubGlobal(
    'fetch',
    (input: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((answer, fail) => {
        const { hostname, pathname } = new URL(input)
        const title = pathname.replace(/^.*\/stream\/|\.json$/g, '')
        signal.addEventListener('abort', () => fail(signal.reason))
        asked.push({ host: hostname, title, signal, answer })
        if (!holds(hostname)) answer(one())
      }),
  )
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
})

const play = (film: string, from: Addon[]) =>
  discoverUntil({ film, from: 0 }, new AbortController().signal, from)

test('only our Comet, our MediaFusion and the entries with warm are asked', async () => {
  const from = withConfigured(
    [torrentio, theirs, ours, comet],
    JSON.stringify([
      { name: 'mico', url: 'https://mico.test/', warm: true },
      { name: 'other', url: 'https://other.test/' },
    ]),
  )

  prewarmer(from)([{ film: 'tt1' }], allow)

  await vi.waitFor(() => expect(asked).toHaveLength(3))
  expect(titles().sort()).toEqual([
    'comet movie/tt1',
    'mediafusion movie/tt1',
    'mico.test movie/tt1',
  ])
})

test('a series is asked for by its first episode', async () => {
  prewarmer([comet])([{ film: 'tt1', show: true }], allow)
  await vi.waitFor(() => expect(titles()).toEqual(['comet series/tt1:1:1']))
})

test('a listing slower than a play waits is there for two hours', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  // Each deadline ends when the test says so.
  const deadlines: { ms: number; end: () => void }[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const deadline = new AbortController()
    deadlines.push({ ms, end: () => deadline.abort() })
    return deadline.signal
  })
  holds = () => true
  prewarmer([comet])([{ film: 'tt1' }], allow)
  await vi.waitFor(() => expect(asked).toHaveLength(1))
  // Longer than the 1 ms a play gives this Comet.
  for (const { ms, end } of deadlines) if (ms <= 60_000) end()
  expect(asked[0]!.signal.aborted).toBe(false)
  vi.setSystemTime(60_000)
  asked[0]!.answer(one())

  await settled()
  vi.setSystemTime(60_000 + 2 * HOUR - 1)
  asked = []
  expect((await play('tt1', [comet])).streams).toHaveLength(1)
  expect(asked).toEqual([])

  vi.setSystemTime(60_000 + 2 * HOUR)
  holds = () => false
  await play('tt1', [comet])
  expect(asked).toHaveLength(1)
})

test('one title at a time, each once however many Casas have it', async () => {
  holds = () => true
  const offer = prewarmer([comet, ours])
  offer([{ film: 'tt1' }, { film: 'tt2' }], allow)
  offer([{ film: 'tt2' }, { film: 'tt1' }, { film: 'tt3' }], allow)

  for (const [index, film] of ['tt1', 'tt2', 'tt3'].entries()) {
    await vi.waitFor(() => expect(asked).toHaveLength(2 * index + 2))
    const now = asked.slice(-2)
    expect(now.map((a) => a.title)).toEqual(['movie/' + film, 'movie/' + film])
    now[0]!.answer(one())
    // The next title waits for both addons.
    await settled()
    expect(asked).toHaveLength(2 * index + 2)
    now[1]!.answer(one())
  }
  await settled()
  offer([{ film: 'tt1' }], allow)
  await settled()
  expect(asked).toHaveLength(6)
})

test('a play stops the title being warmed at once, and it goes on after the play', async () => {
  holds = () => true
  prewarmer([comet, ours])([{ film: 'tt1' }], allow)
  await vi.waitFor(() => expect(asked).toHaveLength(2))
  asked[0]!.answer(one())
  await settled()

  const debrid = Promise.withResolvers<void>()
  const playing = asPlay('account', () => debrid.promise)
  // Also the one that otherwise outlives who asked.
  expect(asked[1]!.signal.aborted).toBe(true)
  await settled()
  expect(asked).toHaveLength(2)

  debrid.resolve()
  await playing
  // Comet had answered: only MediaFusion is asked again.
  await vi.waitFor(() =>
    expect(titles().slice(2)).toEqual(['mediafusion movie/tt1']),
  )
  asked[2]!.answer(one())
  await settled()
})

test('a play that searches the addons is one too, until they all answered', async () => {
  holds = () => true
  const offer = prewarmer([ours])
  const searching = play('tt9', [torrentio])
  offer([{ film: 'tt1' }], allow)
  await settled()
  expect(titles()).toEqual(['torrentio.test movie/tt9'])

  asked[0]!.answer(one())
  await searching
  await vi.waitFor(() =>
    expect(titles().slice(1)).toEqual(['mediafusion movie/tt1']),
  )
})

test('a failure is logged by addon and kind, the next title goes on, and it is not asked again at once', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  holds = (host) => host === 'comet'
  const offer = prewarmer([comet, ours])
  offer([{ film: 'tt1' }, { film: 'tt2' }], allow)
  await vi.waitFor(() => expect(asked).toHaveLength(2))
  asked
    .find((a) => a.host === 'comet')!
    .answer(new Response('http://comet:8000/', { status: 500 }))
  await vi.waitFor(() => expect(asked).toHaveLength(4))
  asked.findLast((a) => a.host === 'comet')!.answer(one())

  expect(logged).toEqual(['Pre-warming failed: comet addon_unavailable'])
  offer([{ film: 'tt1' }], allow)
  await settled()
  expect(asked).toHaveLength(4)
  vi.setSystemTime(31 * 60_000)
  offer([{ film: 'tt1' }], allow)
  await vi.waitFor(() => expect(titles().slice(4)).toEqual(['comet movie/tt1']))
})

test('an addon that asked for a pause misses the title only until the pause ends', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  holds = (host) => host === 'comet'
  const offer = prewarmer([comet, ours])
  const both = [{ film: 'tt1' }, { film: 'tt2' }]
  offer(both, allow)
  await settled()
  expect(asked).toHaveLength(2)
  asked
    .find((a) => a.host === 'comet')!
    .answer(new Response(null, { status: 429 }))
  await settled()
  expect(asked).toHaveLength(3)
  expect(titles().at(-1)).toBe('mediafusion movie/tt2')
  await settled()

  vi.setSystemTime(59_999)
  offer(both, allow)
  await settled()
  expect(asked).toHaveLength(3)

  // Only what it missed is asked for.
  holds = () => false
  vi.setSystemTime(60_000)
  offer(both, allow)
  await settled()
  expect(titles().slice(3)).toEqual(['comet movie/tt1', 'comet movie/tt2'])
  await settled()
  vi.setSystemTime(10 * 60_000)
  offer(both, allow)
  await settled()
  expect(asked).toHaveLength(5)
})

test('nothing is asked for who may not play, and a check that fails says only so', async () => {
  const offer = prewarmer([comet])
  offer([{ film: 'tt1' }], async () => false)
  offer([{ film: 'tt2' }], () =>
    Promise.reject(new Error('http://comet:8000/SECRET')),
  )
  await vi.waitFor(() =>
    expect(logged).toEqual(['Pre-warming failed: allowed unexpected Error']),
  )
  expect(asked).toEqual([])
})
