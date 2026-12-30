import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { playbackOutcomeOf } from '../playback-aggregates'
import { discoverUntil, forgetAddonAnswers } from '../sources'
import { withConfigured } from './configured'
import { stremioAddon } from './stremio'

const torrentio = stremioAddon('torrentio', 'https://torrentio.test/')

let warned: string[]
beforeEach(() => {
  forgetAddonAnswers()
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((line: string) => {
    warned.push(line)
  })
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
})

const configured = (...entries: unknown[]) =>
  withConfigured([torrentio], JSON.stringify(entries))

/** Every addon lists one torrent of its own, `late` ones after 100 ms. */
function stub(late: string[] = []) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, { signal }: RequestInit) => {
    asked.push(input)
    const { host } = new URL(input)
    if (late.includes(host))
      await new Promise((done, fail) => {
        setTimeout(done, 100)
        signal?.addEventListener('abort', () => fail(signal.reason))
      })
    const infoHash = Buffer.from(host.padEnd(20)).toString('hex').slice(0, 40)
    return Response.json({ streams: [{ name: '1080p', infoHash }] })
  })
  return asked
}
const listing = async (addons: ReturnType<typeof configured>) => {
  const film = { film: 'tt0063350', from: 0 }
  const { streams } = await discoverUntil(
    film,
    AbortSignal.timeout(15_000),
    addons,
  )
  return streams.flatMap((s) => s.addons)
}

test('an addon is waited for its timeoutMs, or the default time without one', async () => {
  stub(['quick.test', 'plain.test'])

  const found = await listing(
    configured(
      { name: 'quick', url: 'https://quick.test/', timeoutMs: 1 },
      { name: 'plain', url: 'https://plain.test/' },
    ),
  )

  expect(found).toEqual(['torrentio', 'plain'])
})

test('an address is taken as Stremio shows it, with its configuration', async () => {
  const asked = stub()

  await listing(
    configured(
      { name: 'manifest', url: 'https://one.test/a=b%7Cc/manifest.json' },
      { name: 'bare', url: 'http://two.test:8000/config' },
    ),
  )

  expect(asked.slice(1)).toEqual([
    'https://one.test/a=b%7Cc/stream/movie/tt0063350.json',
    'http://two.test:8000/config/stream/movie/tt0063350.json',
  ])
})

test('an addon says whether it may be warmed', () => {
  const addons = configured(
    { name: 'one', url: 'https://one.test/', warm: true },
    { name: 'two', url: 'https://two.test/', warm: false },
    { name: 'three', url: 'https://three.test/' },
  )

  expect(addons.map((a) => a.warm)).toEqual([undefined, true, false, undefined])
})

test('the first addon of a name keeps it, whatever its case and accents', async () => {
  const asked = stub()

  const addons = configured(
    { name: 'Torrentio', url: 'https://other.test/' },
    { name: 'Leão Dublado', url: 'https://one.test/' },
    { name: 'leao-dublado', url: 'https://two.test/' },
  )
  await listing(addons)

  expect(addons.map((a) => a.name)).toEqual(['torrentio', 'leao-dublado'])
  expect(asked.map((url) => new URL(url).host)).toEqual([
    'torrentio.test',
    'one.test',
  ])
  expect(warned).toEqual([
    'FILMES_ADDONS[0] is ignored: another addon has its name.',
    'FILMES_ADDONS[2] is ignored: another addon has its name.',
  ])
})

test('a name keeps its letters and digits, whatever else it has', () => {
  const names = [
    ['AIOStreams (Usenet)', 'aiostreams-usenet'],
    ['  1337x + Rutor!', '1337x-rutor'],
    ['StremThru Torz @ our own server', 'stremthru-torz-our-own-server'],
  ]

  const addons = configured(
    ...names.map(([name], i) => ({ name, url: `https://a${i}.test/` })),
  )

  expect(addons.slice(1).map((a) => a.name)).toEqual(names.map(([, as]) => as))
  expect(warned).toEqual([])
  // The counts of how its files play take the same names.
  for (const [, provider] of names)
    expect(
      playbackOutcomeOf({
        provider,
        route: 'debrid',
        context: { device: 'tv', network: 'wifi' },
        played: false,
      }),
    ).toMatchObject({ provider })
})

const url = 'https://ok.test/SECRET/'
test.each([
  ['no object', 'https://ok.test/SECRET/', 'it is not an object'],
  ['no name', { url }, 'it has no name'],
  ['a blank name', { name: ' ', url }, 'it has no name'],
  ['an address for a name', { name: url, url }, 'its name has a /'],
  ['a name of signs', { name: '(!)', url }, 'its name has no letter'],
  ['a long name', { name: 'a'.repeat(65), url }, 'its name has no letter'],
  ['no url', { name: 'x' }, 'its url is not'],
  ['a relative url', { name: 'x', url: '/SECRET/' }, 'its url is not'],
  ['another protocol', { name: 'x', url: 'ftp://a/SECRET/' }, 'its url is not'],
  ['a user', { name: 'x', url: 'https://u:SECRET@a.test/' }, 'its url is not'],
  ['a query', { name: 'x', url: 'https://a.test/?k=SECRET' }, 'its url is not'],
  [
    'an invalid owner',
    { name: 'x', url, ownerAccount: 'SECRET' },
    'invalid owner account',
  ],
  ['no time', { name: 'x', url, timeoutMs: 0 }, 'its timeoutMs is not'],
  ['a time in text', { name: 'x', url, timeoutMs: '9' }, 'its timeoutMs is'],
  ['a warm in text', { name: 'x', url, warm: 'yes' }, 'its warm is not'],
])(
  'an entry with %s is left out, by its index and why, and the next one stays',
  (_, entry, reason) => {
    const addons = configured(entry, { name: 'fine', url })

    expect(addons.map((a) => a.name)).toEqual(['torrentio', 'fine'])
    expect(warned).toEqual([
      expect.stringContaining(`FILMES_ADDONS[0] is ignored: ${reason}`),
    ])
    expect(warned[0]).not.toMatch(/SECRET|\.test/)
  },
)

test.each([
  ['[{"name":"x","url":"https://ok.test/SECRET/"', 'it is not valid JSON'],
  ['{"name":"x","url":"https://ok.test/SECRET/"}', 'it is not an array'],
])('a value that is no list is ignored whole: %#', (list, reason) => {
  expect(withConfigured([torrentio], list)).toEqual([torrentio])
  expect(warned).toEqual([`FILMES_ADDONS is ignored: ${reason}.`])
})

test.each([undefined, '', ' ', '[]'])(
  'without FILMES_ADDONS the addons are the known ones, and the log says nothing: %j',
  (list) => {
    expect(withConfigured([torrentio], list)).toEqual([torrentio])
    expect(warned).toEqual([])
  },
)
