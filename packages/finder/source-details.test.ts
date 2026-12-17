import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { playingDetails } from './source-details.ts'

const sourceDetails = [
  {
    next: 1,
    resolution: 1080,
    release: 'Interestelar.2014.1080p.BluRay.x264',
    codec: 'H.264',
    size: 2_995_739_771,
    audio: ['pt-BR', 'en'],
    channels: '5.1',
    addons: ['torrentio'],
    site: 'Comando',
  },
  {
    next: 2,
    resolution: 2160,
    release: 'Interstellar.2014.2160p.REMUX.HDR10.DV.H265',
    codec: 'HEVC',
    hdr: ['DV', 'HDR10'],
    size: 95_100_000_000,
    audio: ['en'],
    addons: ['torrentio', 'mediafusion'],
  },
]

void test('Detalhes tells the source in play: picture, size, provider, release and audio', () => {
  assert.deepEqual(
    playingDetails({ next: 2, sources: [1, 2], sourceDetails }),
    {
      picture: '4K · HEVC · DV · HDR10 · 88,6 GB',
      provider: 'Torrentio + MediaFusion',
      release: 'Interstellar.2014.2160p.REMUX.HDR10.DV.H265',
      audio: 'EN',
    },
  )
  assert.deepEqual(
    playingDetails({ next: 1, sources: [1, 2], sourceDetails }),
    {
      picture: '1080p · H.264 · 2,8 GB',
      provider: 'Torrentio · Comando',
      release: 'Interestelar.2014.1080p.BluRay.x264',
      audio: 'PT-BR · EN 5.1',
    },
  )
})

void test('a source the server said nothing of is its number', () => {
  assert.deepEqual(playingDetails({ next: 2, sources: [1, 2] }), {
    picture: 'Fonte 2',
  })
})
