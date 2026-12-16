import { readFileSync } from 'node:fs'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { resolveAddon } from '../real-debrid'
import { AddonFailure } from './stremio'
import torrentioLite from './torrentio-lite'

const recorded = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(
        '../../../tests/fixture/gravacoes/torrentio-lite/' + name,
        import.meta.url,
      ),
      'utf8',
    ),
  )

/** Torrentio answers from the recording; Real-Debrid has the chosen torrent
 * cached, with its one video file already selected. */
function stub(answer: () => Response) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'torrentio.strem.fun') return answer()
    expect(url.host).toBe('api.real-debrid.com')
    if (url.pathname.endsWith('/addMagnet')) {
      const magnet = (init.body as URLSearchParams).get('magnet')
      asked.push(magnet ?? '')
      return Response.json({ id: 'RD1' })
    }
    if (url.pathname.endsWith('/info/RD1'))
      return Response.json({
        status: 'downloaded',
        files: [
          {
            id: 1,
            path: '/Night.Of.The.Living.Dead.1968.1080p.BluRay.x264-[YTS.AM].mp4',
            selected: 1,
          },
        ],
        links: ['https://real-debrid.com/d/NOTLD'],
      })
    return Response.json({ download: 'https://cdn.example/notld.mp4' })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const allow = async () => null

test('Torrentio Lite: a recorded film answer resolves the first stream of the asked resolution through Real-Debrid', async () => {
  const asked = stub(() => Response.json(recorded('movie-tt0063350.json')))
  const resolved = await resolveAddon(
    { film: 'tt0063350', from: 0 },
    'fake-key',
    1080,
    allow,
    [torrentioLite],
  )
  expect(asked).toContain(
    'torrentio.strem.fun/lite/stream/movie/tt0063350.json',
  )
  expect(asked).toContain(
    'magnet:?xt=urn:btih:11ea02584fa6351956f35671962ab46354d99060',
  )
  expect(resolved).toMatchObject({
    url: 'https://cdn.example/notld.mp4',
    next: 3,
    resolution: 1080,
  })
  const choices = 'choices' in resolved ? resolved.choices : undefined
  expect(choices?.map((c) => c.resolution)).toEqual([
    2160,
    2160,
    1080,
    720,
    undefined,
    undefined,
  ])
})

test('Torrentio Lite: an episode asks the series path, and a failing addon is addon_unavailable', async () => {
  const asked = stub(() => new Response(null, { status: 503 }))
  const resolved = await resolveAddon(
    { film: 'tt9050701', season: 1, episode: 2, from: 0 },
    'fake-key',
    undefined,
    allow,
    [torrentioLite],
  )
  expect(asked).toEqual([
    'torrentio.strem.fun/lite/stream/series/tt9050701:1:2.json',
  ])
  expect(resolved).toEqual({ error: 'addon_unavailable' })
})

test('Torrentio Lite: an addon listed before it that fails leaves its streams, numbered after the working ones', async () => {
  const down = {
    name: 'down',
    streams: () => Promise.reject(new AddonFailure('addon_unavailable')),
  }
  stub(() => Response.json(recorded('movie-tt0063350.json')))
  const resolved = await resolveAddon(
    { film: 'tt0063350', from: 3 },
    'fake-key',
    undefined,
    allow,
    [down, torrentioLite],
  )
  expect(resolved).toMatchObject({ next: 4, resolution: 720 })
})
