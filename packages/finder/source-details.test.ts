import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { audioSources } from './source-details.ts'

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
      current: 'Inglês 5.1',
      others: [
        {
          language: 'pt',
          label: 'Outras fontes com áudio em Português',
          next: 2,
          summary: '720p · H.264',
        },
        {
          language: 'es',
          label: 'Outras fontes com áudio em Espanhol',
          next: 3,
          summary: '4K · HEVC',
        },
      ],
    },
  )
})

void test('a source with dual audio offers only the languages it lacks', () => {
  const { current, others } = audioSources({
    next: 3,
    sources: [1, 2, 3],
    sourceDetails: [english, dubbed, dual],
  })
  assert.equal(current, 'Português · Inglês · Espanhol')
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
