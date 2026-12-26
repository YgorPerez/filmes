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
