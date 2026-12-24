import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discoverUntil, forgetAddonAnswers } from '../sources'
import { cometAt } from './comet'
import { mediafusionAt } from './mediafusion'
import { stremioAddon } from './stremio'

// What a Fonte de reprodução is, read from the release names the addons
// gave when recorded (#2046): no network.
const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/addons/' + name, import.meta.url),
    'utf8',
  )

beforeEach(() => {
  forgetAddonAnswers()
})

const torrentio = stremioAddon('torrentio', 'https://torrentio.test/')
const comet = cometAt('http://filmes-comet:8000/')
const mediafusion =
  mediafusionAt('http://filmes-mediafusion:8000/', undefined) ??
  expect.fail('the address is valid')
if (!comet) throw new Error('the address is valid')

/** Each addon answers its recording for `film`; the others list nothing. */
function stub(film: string) {
  vi.stubGlobal('fetch', async (input: string) => {
    const host = new URL(input).host
    const file = {
      'torrentio.test': 'torrentio-movie-' + film + '.json',
      'filmes-mediafusion:8000': 'mediafusion-self-movie-' + film + '.json',
      'filmes-comet:8000': 'comet-movie-' + film + '.json',
    }[host]
    try {
      return new Response(recorded(file ?? ''))
    } catch {
      return Response.json({ streams: [] })
    }
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

async function found(film: string) {
  stub(film)
  const { streams } = await discoverUntil(
    { film, from: 0 },
    AbortSignal.timeout(15000),
    [torrentio, mediafusion, comet as NonNullable<typeof comet>],
  )
  return (hash: string) => {
    const stream = streams.find((s) => s.hash.startsWith(hash))
    if (!stream) throw new Error('no ' + hash)
    const { codec, hdr, size, channels, addons, release } = stream
    return { codec, hdr, size, channels, addons, release }
  }
}

const GB = 1024 ** 3

test("Torrentio's release names say the codec, HDR, size and channels", async () => {
  const of = await found('tt0063350')
  expect(of('a17a711e')).toEqual({
    codec: 'HEVC',
    hdr: ['HDR'],
    size: Math.round(33.34 * GB),
    channels: '5.1',
    addons: ['torrentio'],
    release:
      'Night.of.the.Living.Dead.1968.2160p.UHD.BluRay.x265.10bit.HDR.DTS-HD.MA.5.1-NEBLiNA',
  })
  expect(of('a5c0707d')).toMatchObject({
    codec: undefined,
    hdr: undefined,
    channels: '5.1',
    release:
      'A Noite dos Mortos Vivos (1968) BRrip IMAX Blu-Ray 1080p 5.1 Ch Dublado - BetoFIC',
  })
  expect(of('6eca3454')).toMatchObject({ codec: 'HEVC', channels: '5.1' })
  // A size in the title is not a channel layout.
  expect(of('096b4795')).toMatchObject({
    size: Math.round(3.1 * GB),
    channels: undefined,
  })
})

test('A torrent two addons list keeps both names, and HDR10 and Dolby Vision from either', async () => {
  const of = await found('tt0063350')
  expect(of('fbeed7f1')).toEqual({
    codec: 'HEVC',
    hdr: ['DV', 'HDR10'],
    size: Math.round(88.57 * GB),
    channels: '7.1',
    addons: ['torrentio', 'mediafusion'],
    release:
      'Night.of.the.Living.Dead.1968.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-LUA',
  })
  expect(of('dd752ad2')).toMatchObject({ hdr: ['DV', 'HDR10+'] })
})

test("MediaFusion's release is its file name, and its tags say the rest", async () => {
  const of = await found('tt0063350')
  expect(of('d9df2b4a')).toMatchObject({
    codec: 'HEVC',
    hdr: undefined,
    size: Math.round(84.1 * GB),
    channels: '5.1',
    addons: ['mediafusion'],
  })
  expect(of('d9df2b4a').release).toMatch(/^Night\.of\.the\.Living\.Dead/)
  expect(of('c04f79f9')).toMatchObject({ hdr: ['DV', 'HDR'], size: undefined })
})

test("Comet's release line, codec and stereo track", async () => {
  const of = await found('tt0063350')
  expect(of('c81c0233')).toEqual({
    codec: 'H.264',
    hdr: undefined,
    size: Math.round(6.3 * GB),
    channels: '2.0',
    addons: ['comet'],
    release: 'Night of the Living Dead 1968 1080p MAX WEB-DL DDP2 0 H 264-DUNA',
  })
  expect(of('6826f773')).toMatchObject({ codec: 'HEVC', channels: '1.0' })
})
