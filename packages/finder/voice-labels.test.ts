import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PREFERRED_AUDIO } from './settings.ts'
import {
  titleVoices,
  voiceName,
  voiceRows,
  type VoiceRow,
  type VoiceTrack,
} from './voice-labels.ts'

// The examples the Android port reads too (PlayLabelsTest.kt).
const { voice } = JSON.parse(
  readFileSync(new URL('./play-labels-golden.json', import.meta.url), 'utf8'),
) as { voice: { tracks: VoiceTrack[]; rows: VoiceRow[] }[] }

void test('a row of Voz says its language, and what differs only when two read the same', () => {
  for (const { tracks, rows } of voice)
    assert.deepEqual(voiceRows(tracks), rows)
})

void test('what the file says a track is for wins over its name', () => {
  assert.deepEqual(
    voiceRows([
      { position: 1, language: 'de', role: 'main' },
      { position: 2, language: 'ger', role: 'commentary' },
    ]),
    [{ label: 'Alemão' }, { label: 'Alemão', note: 'comentário' }],
  )
})

void test('the notice after a switch names the row whole', () => {
  assert.equal(voiceName({ label: 'Alemão' }), 'Alemão')
  assert.equal(
    voiceName({ label: 'Alemão', note: 'comentário' }),
    'Alemão · comentário',
  )
})

const linesOf = (original: readonly string[], asked = 'original') => {
  const { value, choices } = titleVoices(original, asked)
  return { value, labels: choices.map(([, label]) => label) }
}

void test('a title made in one language has one line for it and for the original', () => {
  const { value, labels } = linesOf(['de'], 'de')
  assert.equal(labels[0], 'Áudio original (alemão)')
  assert.ok(!labels.includes('Alemão'))
  assert.equal(labels.length, PREFERRED_AUDIO.length - 1)
  // Who asked for German itself sees that line checked.
  assert.equal(value, 'original')
  assert.equal(linesOf(['de'], 'en').value, 'en')
})

void test('Portuguese is one language, whatever its country', () => {
  const { value, labels } = linesOf(['pt'], 'pt-BR')
  assert.equal(labels[0], 'Áudio original (português)')
  assert.ok(!labels.includes('Português (Brasil)'))
  assert.equal(value, 'original')
})

void test('a title made in several names them all, and each keeps its line', () => {
  const { value, labels } = linesOf(['de', 'en', 'fr'], 'de')
  assert.deepEqual(labels, [
    'Áudio original (alemão, inglês e francês)',
    ...PREFERRED_AUDIO.slice(1).map(([, label]) => label),
  ])
  assert.equal(value, 'de')
})

void test('an original nobody asks for by name is still named', () => {
  const { labels } = linesOf(['sv'])
  assert.equal(labels[0], 'Áudio original (sueco)')
  assert.equal(labels.length, PREFERRED_AUDIO.length)
})

void test('with an unknown original the lines are the profile’s', () => {
  for (const original of [[], ['']])
    assert.deepEqual(titleVoices(original, 'de'), {
      value: 'de',
      choices: PREFERRED_AUDIO,
    })
})
