import { createHash } from 'node:crypto'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { stremioAddon } from './stremio'

const film = { film: 'tt0063350', from: 0 }

/** The streams of an addon that answers with `streams`. */
async function listed(...streams: object[]) {
  vi.stubGlobal('fetch', async () => Response.json({ streams }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return stremioAddon('indexer', 'https://addon.test/').streams(
    film,
    AbortSignal.timeout(1000),
  )
}

test('an NZB is a source of Usenet, by the link the addon gave and what its text says', async () => {
  const nzbUrl =
    'https://indexer.example/getnzb/Night of the Living Dead?id=7&apikey=K%2f'
  const [found, ...others] = await listed({
    name: 'Indexer 1080p',
    title:
      'Night.of.the.Living.Dead.1968.1080p.BluRay.x265.DDP5.1.Dublado\n👤 12 💾 8.5 GB',
    nzbUrl,
    fileIdx: 2,
    sources: ['tracker:udp://tracker.example:80/announce'],
    behaviorHints: { filename: 'Night.of.the.Living.Dead.1968.mkv.nzb' },
  })
  expect(others).toEqual([])
  expect(found).toMatchObject({
    kind: 'usenet',
    // TorBox takes the link at face value.
    hash: createHash('md5').update(nzbUrl).digest('hex'),
    nzb: nzbUrl,
    index: 2,
    filename: 'Night.of.the.Living.Dead.1968.mkv',
    resolution: 1080,
    codec: 'HEVC',
    audioCodec: 'E-AC-3',
    audio: ['pt-BR'],
    addons: ['indexer'],
  })
  // Nobody shares it.
  for (const swarm of ['seeds', 'trackers', 'webTrackers', 'webSeeds'])
    expect(found).not.toHaveProperty(swarm)
})

test('a stream with a torrent too is the torrent', async () => {
  const [found] = await listed({
    infoHash: 'A'.repeat(40),
    nzbUrl: 'https://indexer.example/1.nzb',
  })
  expect(found).toMatchObject({ hash: 'a'.repeat(40) })
  expect(found).not.toHaveProperty('kind')
})

test.each([
  'ftp://indexer.example/1.nzb',
  'https://user:pass@indexer.example/1.nzb',
  'http://127.0.0.1/1.nzb',
  'http://nzbhydra:5076/1.nzb',
  'https://indexer.example/' + 'a'.repeat(2000),
  'not a link',
  7,
])('an NZB nobody else can get is left out: %s', async (nzbUrl) => {
  expect(await listed({ name: '1080p', nzbUrl })).toEqual([])
})

test('an NZB is never a Direct HTTP link, and a link beside it is one', async () => {
  const nzbUrl = 'https://indexer.example/1.nzb'
  const url = 'https://vod.example/film.mp4'
  const found = await listed({ nzbUrl, url }, { url: nzbUrl }, { url })
  expect(found.map(({ kind }) => kind)).toEqual(['usenet', 'direct'])
  expect(found[0]).not.toHaveProperty('direct')
  expect(found[1]).toMatchObject({ direct: { url }, filename: 'film.mp4' })
  expect(found[1]).not.toHaveProperty('nzb')
})
