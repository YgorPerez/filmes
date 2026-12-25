import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import type { Addon, Stream } from './addons/stremio'
import { resolveAddon } from './real-debrid'
import { rank } from './sources'

const hashOf = (letter: string) => letter.repeat(40)
const file = (letter: string): Stream => ({
  hash: hashOf(letter),
  index: 0,
  filename: 'film.mp4',
  resolution: 1080,
  audio: ['pt-BR'],
  addons: ['fixture'],
})
const from: Addon[] = [
  { name: 'fixture', streams: async () => [file('a'), file('b')] },
]
const film = { film: 'tt0063350', from: 0 }
const PRIVATE = 'the service says SECRET'

/** Plays through a Real-Debrid that answers the first add with `refusal`. */
async function playAfter(key: string, refusal: Response) {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  let added = 0
  vi.stubGlobal('fetch', async (input: string) => {
    const { host, pathname } = new URL(input)
    expect(host).toBe('api.real-debrid.com')
    if (pathname.endsWith('/torrents')) return Response.json([])
    if (pathname.endsWith('/addMagnet'))
      return ++added === 1 ? refusal : Response.json({ id: 'RD1' })
    if (pathname.endsWith('/info/RD1'))
      return Response.json({
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/FILM'],
      })
    return Response.json({ download: 'https://cdn.example/film.mp4' })
  })
  onTestFinished(() => {
    warned.mockRestore()
    vi.unstubAllGlobals()
  })
  const answer = await resolveAddon(
    film,
    key,
    { language: 'pt-BR' },
    async () => null,
    from,
  )
  return { answer, added, said: JSON.stringify([answer, warned.mock.calls]) }
}

/** The answer when the add is refused with `error_code`, with nothing the
 * service said and no key in it nor in the log. */
async function playAfterCode(error_code: number) {
  const key = `code-${error_code}-key`
  const refusal = { error: PRIVATE, error_code }
  const { said, ...play } = await playAfter(
    key,
    Response.json(refusal, { status: 400 }),
  )
  expect(said).not.toContain('SECRET')
  expect(said).not.toContain(key)
  return play
}

/** Real-Debrid's codes that speak of one file; the rest are the account's. */
const OF_A_FILE = [24, 28, 29, 30, 35]
// 5 and 34 ask for fewer requests: `sources.test.ts` has the wait.
const OF_THE_ACCOUNT = [
  -1, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23, 25, 26, 27, 31, 32, 33, 36, 37,
]

test.each(OF_A_FILE)(
  'code %i is of the file, which gives way to the next',
  async (code) => {
    const { answer, added } = await playAfterCode(code)
    expect(answer).toMatchObject({ url: 'https://cdn.example/film.mp4' })
    expect(added).toBe(2)
  },
)

test.each(OF_THE_ACCOUNT)(
  'code %i is of the account, and ends the play',
  async (code) => {
    const { answer, added } = await playAfterCode(code)
    expect(answer).toMatchObject({
      error: 'provider_unavailable',
      upstreamCode: code,
    })
    expect(added).toBe(1)
  },
)

test('a page counts on the converted version only from a debrid that converts', () => {
  const streams: Stream[] = [
    { ...file('a'), filename: 'dts.mkv', audio: ['de'], audioCodec: 'DTS' },
    { ...file('b'), filename: 'english.mp4', audio: ['en'] },
  ]
  const first = (converts: boolean) =>
    rank(streams, {
      language: 'de',
      browser: true,
      capabilities: { video: ['H.264'], convertLinks: true },
      debrid: { converts },
    })[0]?.filename
  expect(first(true)).toBe('dts.mkv')
  expect(first(false)).toBe('english.mp4')
})
