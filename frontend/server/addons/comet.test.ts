import { readFileSync } from 'node:fs'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { resolveAddon } from '../real-debrid'
import { cometAt } from './comet'
import torrentioLite from './torrentio-lite'

const recorded = (addon: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../tests/fixture/gravacoes/${addon}/movie-tt0063350.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  )

const comet = cometAt('http://filmes-comet:8000/')
if (!comet) throw new Error('the address is valid')

/** Torrentio answers from its recording, Comet as `answer` says, and
 * Real-Debrid has the chosen torrent cached with its one video file. */
function stub(answer: (signal: AbortSignal) => Promise<Response>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'torrentio.strem.fun')
      return Response.json(recorded('torrentio-lite'))
    if (url.host === 'filmes-comet:8000') {
      if (!init.signal) throw new Error('Comet is asked with a signal')
      return answer(init.signal)
    }
    expect(url.host).toBe('api.real-debrid.com')
    if (url.pathname.endsWith('/addMagnet')) {
      asked.push((init.body as URLSearchParams).get('magnet') ?? '')
      return Response.json({ id: 'RD1' })
    }
    if (url.pathname.endsWith('/info/RD1'))
      return Response.json({
        status: 'downloaded',
        files: [{ id: 1, path: '/Night.1968.mkv', selected: 1 }],
        links: ['https://real-debrid.com/d/NOTLD'],
      })
    return Response.json({ download: 'https://cdn.example/notld.mkv' })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const allow = async () => null
const film = (from: number) => ({ film: 'tt0063350', from })

test("Comet's streams come after Torrentio's, numbered on from them", async () => {
  const asked = stub(async () => Response.json(recorded('comet')))

  const resolved = await resolveAddon(film(6), 'fake-key', 1080, allow, [
    torrentioLite,
    comet,
  ])

  expect(asked).toContain('filmes-comet:8000/stream/movie/tt0063350.json')
  expect(asked).toContain(
    'magnet:?xt=urn:btih:ef0cba6572524eff2ac78af0c6702a7091aca7e0',
  )
  expect(resolved).toMatchObject({
    url: 'https://cdn.example/notld.mkv',
    next: 8,
    resolution: 1080,
  })
  const choices = ('choices' in resolved && resolved.choices) || []
  expect(choices.slice(6).map((c) => c.resolution)).toEqual([
    2160, 1080, 1080, 720,
  ])
})

test('Comet unreachable leaves the resolution to Torrentio', async () => {
  stub(() => Promise.reject(new TypeError('fetch failed')))

  const resolved = await resolveAddon(film(0), 'fake-key', 1080, allow, [
    torrentioLite,
    comet,
  ])

  expect(resolved).toMatchObject({ next: 3, resolution: 1080 })
  const choices = ('choices' in resolved && resolved.choices) || []
  expect(choices).toHaveLength(6)
})

test('Comet slower than its time is left out, and Torrentio answers', async () => {
  const slow = cometAt('http://filmes-comet:8000/', 1)
  if (!slow) throw new Error('the address is valid')
  // Comet answers only when the request is given up.
  stub(
    (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
  )

  const resolved = await resolveAddon(film(0), 'fake-key', 1080, allow, [
    torrentioLite,
    slow,
  ])

  expect(resolved).toMatchObject({ next: 3, resolution: 1080 })
})

test('Comet is listed only at an http address ending in a slash', () => {
  expect(cometAt(undefined)).toBeUndefined()
  expect(cometAt('')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000')).toBeUndefined()
  expect(cometAt('file:///etc/')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000/?k=1/')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000/')?.name).toBe('comet')
})
