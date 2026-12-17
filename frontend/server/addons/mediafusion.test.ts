import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discover, forgetAddonAnswers } from '../sources'
import { mediafusionAt, PUBLIC_MEDIAFUSION } from './mediafusion'
import torrentio from './torrentio'

const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/addons/' + name, import.meta.url),
    'utf8',
  )

beforeEach(() => {
  forgetAddonAnswers()
})

const ours = mediafusionAt('http://filmes-mediafusion:8000/')

type Asked = { url: string; configuration: string | null }
/** Torrentio answers from its recording and our MediaFusion as `answer`
 * says. */
function stub(answer: (signal: AbortSignal) => Promise<Response>) {
  const asked: Asked[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.strem.fun')
      return new Response(recorded('torrentio-movie-tt0816692.json'))
    expect(url.host).toBe('filmes-mediafusion:8000')
    if (!init.signal) throw new Error('MediaFusion is asked with a signal')
    const headers = new Headers(init.headers)
    asked.push({
      url: url.host + url.pathname,
      configuration: headers.get('encoded_user_data'),
    })
    return answer(init.signal)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const film = { film: 'tt0816692', from: 0 }
const signal = () => AbortSignal.timeout(15000)
const torrentioCount = async () => {
  forgetAddonAnswers()
  return (await discover(film, signal(), [torrentio])).length
}

test('our MediaFusion is asked with live search on, and its torrents join the others, one per infoHash', async () => {
  const asked = stub(
    async () => new Response(recorded('mediafusion-self-movie-tt0816692.json')),
  )
  const alone = await torrentioCount()

  const found = await discover(film, signal(), [torrentio, ours])

  expect(asked).toEqual([
    {
      url: 'filmes-mediafusion:8000/stream/movie/tt0816692.json',
      configuration: expect.any(String),
    },
  ])
  const configuration = asked[0]?.configuration ?? ''
  expect(
    JSON.parse(Buffer.from(configuration, 'base64url').toString()),
  ).toEqual({ lss: true, mxs: 50 })
  // 8 torrents, 2 of them also Torrentio's.
  expect(found).toHaveLength(alone + 6)
  expect(
    found.find((s) => s.hash === '86bb6ae15a5cec1a3be3cf8b1eba1f15a48b9913'),
  ).toMatchObject({ resolution: 2160, seeds: 19 })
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
  const cold = mediafusionAt('http://filmes-mediafusion:8000/', {
    timeout: 1,
  })
  const alone = await torrentioCount()

  const found = await discover(film, signal(), [torrentio, cold])

  expect(found).toHaveLength(alone)
  expect(hungUp).toBe(false)
  answer(new Response(recorded('mediafusion-self-movie-tt0816692.json')))
})

test('our MediaFusion unreachable leaves the list to the other addons', async () => {
  stub(() => Promise.reject(new TypeError('fetch failed')))
  const alone = await torrentioCount()

  const found = await discover(film, signal(), [torrentio, ours])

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
    await mediafusionAt(base).streams(film, signal())

  expect(asked).toEqual(
    Array(4).fill(PUBLIC_MEDIAFUSION + 'stream/movie/tt0816692.json'),
  )
})
