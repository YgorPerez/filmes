import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discoverUntil, forgetAddonAnswers } from '../sources'
import { mediafusionAt } from './mediafusion'
import { stremioAddon } from './stremio'

const torrentio = stremioAddon('torrentio', 'https://torrentio.test/')

const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/addons/' + name, import.meta.url),
    'utf8',
  )

beforeEach(() => {
  forgetAddonAnswers()
})

const PUBLIC = 'https://mediafusion.test/public/'
function present<T>(value: T | undefined) {
  if (value === undefined) throw new Error('the address is valid')
  return value
}
const ours = present(mediafusionAt('http://filmes-mediafusion:8000/', PUBLIC))

type Asked = { url: string; configuration: string | null }
/** Torrentio answers from its recording and our MediaFusion as `answer`
 * says. */
function stub(
  answer: (
    signal: AbortSignal,
    configuration: string | null,
  ) => Promise<Response>,
) {
  const asked: Asked[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.test')
      return new Response(recorded('torrentio-movie-tt0063350.json'))
    expect(url.host).toBe('filmes-mediafusion:8000')
    if (!init.signal) throw new Error('MediaFusion is asked with a signal')
    const configuration = new Headers(init.headers).get('encoded_user_data')
    asked.push({
      url: url.host + url.pathname,
      configuration,
    })
    return answer(init.signal, configuration)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const film = { film: 'tt0063350', from: 0 }
const signal = () => AbortSignal.timeout(15000)
const torrentioCount = async () => {
  forgetAddonAnswers()
  return (await discoverUntil(film, signal(), [torrentio])).streams.length
}

test('our MediaFusion is asked with live search on, and its torrents join the others, one per infoHash', async () => {
  const asked = stub(
    async () => new Response(recorded('mediafusion-self-movie-tt0063350.json')),
  )
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    ours,
  ])

  expect(asked).toEqual([
    {
      url: 'filmes-mediafusion:8000/stream/movie/tt0063350.json',
      configuration: expect.any(String),
    },
  ])
  const configuration = asked[0]?.configuration ?? ''
  expect(
    JSON.parse(Buffer.from(configuration, 'base64url').toString()),
  ).toEqual({ lss: true, mxs: 72, mspr: 12 })
  // 8 torrents, 2 of them also Torrentio's.
  expect(found).toHaveLength(alone + 6)
  expect(
    found.find((s) => s.hash === 'fd58c6d6e2a383e63f0b29e5e57d4fbbb50127f1'),
  ).toMatchObject({ resolution: 2160, seeds: 19 })
})

// Synthetic instance defaults, not evidence of a deployed cap. Apply the
// provider's per-resolution limit before its total, without pagination.
function listingOf(groups: [string, number][], defaultLimit: number) {
  return stub(async (_, configuration) => {
    const { mxs, mspr = defaultLimit } = JSON.parse(
      Buffer.from(configuration ?? '', 'base64url').toString(),
    ) as { mxs: number; mspr?: number }
    let id = 0
    const streams = groups.flatMap(([height, dubs], group) => {
      const languages = Array<string>(dubs).fill('🇧🇷')
      if (group === groups.length - 1) languages.push('🇯🇵')
      return languages.slice(0, mspr).map((language) => ({
        infoHash: (++id).toString(16).padStart(40, '0'),
        name: height + ' ' + language,
      }))
    })
    return Response.json({ streams: streams.slice(0, mxs) })
  })
}

test('a full group of dubs leaves room for the original at another resolution in one episode lookup', async () => {
  const episode = { ...film, season: 1, episode: 2 }
  const asked = listingOf(
    [
      ['2160p', 90],
      ['1080p', 0],
    ],
    90,
  )
  const cold = await discoverUntil(episode, signal(), [ours])
  expect(cold.streams).toHaveLength(13)
  expect(cold.streams).toContainEqual(
    expect.objectContaining({ resolution: 1080, audio: ['ja'] }),
  )
  const warm = await discoverUntil(episode, signal(), [ours])
  expect(warm.streams).toEqual(cold.streams)
  expect(asked).toHaveLength(1)
})

test('a smaller instance default does not hide the original behind ten dubs at the same quality', async () => {
  const asked = listingOf([['1080p', 10]], 10)
  const { streams } = await discoverUntil(film, signal(), [ours])
  expect(streams.filter((s) => s.audio.includes('ja'))).toHaveLength(1)
  expect(asked).toHaveLength(1)
})

test('the sixth resolution still reaches discovery after five full groups', async () => {
  const asked = listingOf(
    [
      ['4k', 12],
      ['2160p', 12],
      ['1440p', 12],
      ['1080p', 12],
      ['720p', 12],
      ['576p', 0],
    ],
    10,
  )
  const { streams } = await discoverUntil(film, signal(), [ours])
  expect(streams).toContainEqual(
    expect.objectContaining({ resolution: 576, audio: ['ja'] }),
  )
  expect(asked).toHaveLength(1)
})

test('resolution stops waiting for a cold title, and the request goes on until MediaFusion answers', async () => {
  let answer: (reply: Response) => void = () => {}
  let hungUp = false
  stub(
    (request) =>
      new Promise((resolve) => {
        answer = resolve
        request.addEventListener('abort', () => {
          hungUp = true
        })
      }),
  )
  const cold = present(
    mediafusionAt('http://filmes-mediafusion:8000/', undefined, {
      timeout: 1,
    }),
  )
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    cold,
  ])

  expect(found).toHaveLength(alone)
  expect(hungUp).toBe(false)
  answer(new Response(recorded('mediafusion-self-movie-tt0063350.json')))
})

test('our MediaFusion unreachable leaves the list to the other addons', async () => {
  stub(() => Promise.reject(new TypeError('fetch failed')))
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    ours,
  ])

  expect(found).toHaveLength(alone)
})

test('without our address, or with one that is not an http address ending in a slash, the public one is asked', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(input)
    return Response.json({ streams: [] })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })

  for (const base of [
    undefined,
    '',
    'http://filmes-mediafusion:8000',
    'file:///etc/',
  ])
    await mediafusionAt(base, PUBLIC)?.streams(film, signal())

  expect(asked).toEqual(Array(4).fill(PUBLIC + 'stream/movie/tt0063350.json'))
})

test('without our address and without the public one, MediaFusion is off, and the log names the variable alone', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    warn.mockRestore()
  })

  expect(mediafusionAt(undefined, undefined)).toBeUndefined()
  expect(mediafusionAt(undefined, 'ftp://secret.example/')).toBeUndefined()

  expect(warn.mock.calls).toEqual([
    ['Addon mediafusion is off: FILMES_MEDIAFUSION_PUBLIC_URL is not set.'],
    [
      'Addon mediafusion is off: FILMES_MEDIAFUSION_PUBLIC_URL is not an http(s) address ending in /.',
    ],
  ])
})
