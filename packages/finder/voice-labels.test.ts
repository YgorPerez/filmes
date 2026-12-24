import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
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
