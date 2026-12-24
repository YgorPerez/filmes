import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { audioSources, playingDetails } from './source-details.ts'

const sourceDetails = [
  {
    next: 1,
    resolution: 1080,
    release: 'A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.x264',
    codec: 'H.264',
    size: 2_995_739_771,
    audio: ['pt-BR', 'en'],
    channels: '5.1',
    addons: ['torrentio'],
  },
  {
    next: 2,
    resolution: 2160,
    release: 'Night.of.the.Living.Dead.1968.2160p.REMUX.HDR10.DV.H265',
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
      picture: 'Fonte 2 · 4K · HEVC · DV · HDR10 · 88,6 GB',
      provider: 'Torrentio + MediaFusion',
      release: 'Night.of.the.Living.Dead.1968.2160p.REMUX.HDR10.DV.H265',
      audio: 'Inglês',
    },
  )
  assert.deepEqual(
    playingDetails({ next: 1, sources: [1, 2], sourceDetails }),
    {
      picture: 'Fonte 1 · 1080p · H.264 · 2,8 GB',
      provider: 'Torrentio',
      release: 'A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.x264',
      audio: 'Português e Inglês 5.1',
    },
  )
})

void test('a source the server said nothing of is its number', () => {
  assert.deepEqual(playingDetails({ next: 2, sources: [1, 2] }), {
    picture: 'Fonte 2',
  })
})

const english = {
  next: 1,
  resolution: 1080,
  codec: 'H.264',
  audio: ['en'],
  channels: '5.1',
}
const dubbed = { next: 2, resolution: 720, codec: 'H.264', audio: ['pt-BR'] }
const dual = {
  next: 3,
  resolution: 2160,
  codec: 'HEVC',
  audio: ['pt-BR', 'en', 'es'],
}

void test('the audio of the source playing, and the best source for each other language', () => {
  assert.deepEqual(
    audioSources({
      next: 1,
      sources: [1, 2, 3],
      sourceDetails: [english, dubbed, dual],
    }),
    {
      current: 'Inglês',
      others: [
        { language: 'pt', label: 'Português', next: 2 },
        { language: 'es', label: 'Espanhol', next: 3 },
      ],
    },
  )
})

void test('a source known to be blocked is not offered, nor a language left with none (#3185)', () => {
  const listed = {
    next: 1,
    sources: [1, 2, 3],
    sourceDetails: [english, dubbed, dual],
  }
  const offered = (blocked: number[]) =>
    audioSources(listed, undefined, new Set(blocked)).others.map(
      ({ label, next }) => [label, next],
    )
  assert.deepEqual(offered([2]), [
    ['Português', 3],
    ['Espanhol', 3],
  ])
  assert.deepEqual(offered([3]), [['Português', 2]])
  assert.deepEqual(offered([2, 3]), [])
})

void test('what plays is said even when its source is blocked now (#3185)', () => {
  const { current } = audioSources(
    { next: 1, sources: [2], sourceDetails: [english, dubbed] },
    undefined,
    new Set([1, 2]),
  )
  assert.equal(current, 'Inglês')
})

void test('a source with dual audio offers only the languages it lacks', () => {
  const { current, others } = audioSources({
    next: 3,
    sources: [1, 2, 3],
    sourceDetails: [english, dubbed, dual],
  })
  assert.equal(current, 'Português, Inglês e Espanhol')
  assert.deepEqual(others, [])
})

void test('without what the server read, the source’s own audio, and nothing to switch to', () => {
  assert.deepEqual(
    audioSources({ next: 1, sources: [1, 2], audio: ['pt-BR'] }),
    { current: 'Português', others: [] },
  )
  assert.deepEqual(audioSources({ next: 1, sources: [1, 2] }), {
    current: undefined,
    others: [],
  })
})

void test('German is one choice across ISO codes and regions', () => {
  const { others } = audioSources({
    next: 1,
    sources: [1, 2, 3],
    sourceDetails: [
      english,
      { next: 2, audio: ['deu'] },
      { next: 3, audio: ['de-AT'] },
    ],
  })
  assert.deepEqual(
    others.map((item) => item.language),
    ['de'],
  )
})
