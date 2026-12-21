import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discover, forgetAddonAnswers } from '../sources'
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
  const streams = await discover(
    { film, from: 0 },
    AbortSignal.timeout(15000),
    [torrentio, mediafusion, comet as NonNullable<typeof comet>],
  )
  return (hash: string) => {
    const stream = streams.find((s) => s.hash.startsWith(hash))
    if (!stream) throw new Error('no ' + hash)
    const { codec, hdr, size, channels, addons, site, release } = stream
    return { codec, hdr, size, channels, addons, site, release }
  }
}

const GB = 1024 ** 3

test("Torrentio's release names say the codec, HDR, size, channels and the site", async () => {
  const of = await found('tt0816692')
  expect(of('3f42d890')).toEqual({
    codec: 'HEVC',
    hdr: ['HDR'],
    size: Math.round(33.34 * GB),
    channels: '5.1',
    addons: ['torrentio'],
    site: 'RARBG',
    release:
      'Interstellar.2014.2160p.UHD.BluRay.x265.10bit.HDR.DTS-HD.MA.5.1-TERMiNAL',
  })
  expect(of('1b8302c5')).toMatchObject({
    codec: undefined,
    hdr: undefined,
    channels: '5.1',
    site: 'Comando',
    release:
      'Interestelar (2014) BRrip IMAX Blu-Ray 1080p 5.1 Ch Dublado - AndreTPF',
  })
  expect(of('163d2082')).toMatchObject({ codec: 'HEVC', channels: '5.1' })
  // A size in the title is not a channel layout.
  expect(of('b0b87788')).toMatchObject({
    size: Math.round(3.1 * GB),
    channels: undefined,
  })
})

test('A torrent two addons list keeps both names, and HDR10 and Dolby Vision from either', async () => {
  const of = await found('tt0816692')
  expect(of('9c4e8ddf')).toEqual({
    codec: 'HEVC',
    hdr: ['DV', 'HDR10'],
    size: Math.round(88.57 * GB),
    channels: '7.1',
    addons: ['torrentio', 'mediafusion'],
    site: 'ThePirateBay',
    release:
      'Interstellar.2014.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-KC',
  })
  expect(of('d8d05ebe')).toMatchObject({ hdr: ['DV', 'HDR10+'] })
})

test("MediaFusion's release is its file name, and its tags say the rest", async () => {
  const of = await found('tt0816692')
  expect(of('c1b50fdb')).toMatchObject({
    codec: 'HEVC',
    hdr: undefined,
    size: Math.round(84.1 * GB),
    channels: '5.1',
    addons: ['mediafusion'],
    site: 'Knaben',
  })
  expect(of('c1b50fdb').release).toMatch(/^Interstellar/)
  expect(of('cd48aa3b')).toMatchObject({ hdr: ['DV', 'HDR'], size: undefined })
})

test("Comet's release line, codec and stereo track", async () => {
  const of = await found('tt0063350')
  expect(of('ef0cba65')).toEqual({
    codec: 'H.264',
    hdr: undefined,
    size: Math.round(6.3 * GB),
    channels: '2.0',
    addons: ['comet'],
    site: 'The Pirate Bay',
    release: 'Night of the Living Dead 1968 1080p MAX WEB-DL DDP2 0 H 264-GPRS',
  })
  expect(of('d70c3b98')).toMatchObject({ codec: 'HEVC', channels: '1.0' })
})
