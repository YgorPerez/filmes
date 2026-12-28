import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { episodeAirDate } from './dates.ts'
import {
  sourceLabel,
  sourceSummary,
  spokenLabel,
  type SourceDetail,
} from './source-details.ts'
import {
  audioTrackLabel,
  episodePlayLabel,
  switchNotice,
  type Switch,
} from './play-labels.ts'

void test('episode cards use the original day and the year relative to Hoje', () => {
  const label = (airDate: string) =>
    episodeAirDate({ airDate, today: '2026-12-31' })
  assert.equal(label('2026-12-31'), 'Estreia hoje · 31 dez')
  assert.equal(label('2027-01-01'), 'Estreia amanhã · 1 jan 2027')
  assert.equal(label('2027-01-02'), 'Estreia em 2 jan 2027')
  assert.equal(label('2026-12-25'), 'Estreou em 25 dez')
  assert.equal(label('2025-12-25'), 'Estreou em 25 dez 2025')
  const today = '2026-12-31'
  assert.equal(episodeAirDate({ year: 2027, today }), 'Data a confirmar · 2027')
  assert.equal(episodeAirDate({ today }), 'Data a confirmar')
  // Nobody read the season's calendar: nothing says that the day is open.
  assert.equal(episodeAirDate({ year: 2008 }), '2008')
  assert.equal(episodeAirDate({}), undefined)
})

void test('the play action warns until the original air day in São Paulo', () => {
  const item = { code: 'T1E1', airDate: '2026-11-21' }
  assert.equal(
    episodePlayLabel({ ...item, today: '2026-11-20' }),
    'Reproduzir T1E1 · Pode ainda não estar disponível',
  )
  assert.equal(
    episodePlayLabel({ ...item, today: '2026-11-21' }),
    'Reproduzir T1E1',
  )
  assert.equal(
    episodePlayLabel({ code: 'T1E1', year: 2027 }),
    'Reproduzir T1E1',
  )
})

// The examples the Android port reads too (PlayLabelsTest.kt): one wording
// for both players (#2097).
const golden = JSON.parse(
  readFileSync(new URL('./play-labels-golden.json', import.meta.url), 'utf8'),
) as {
  sources: {
    detail: SourceDetail
    summary: string
    label: string
  }[]
  spoken: { audio: string[]; label: string }[]
  audioTracks: { track: Parameters<typeof audioTrackLabel>[0]; label: string }[]
  notices: { change: Switch; notice: string }[]
}

void test('each source is numbered, with its picture, size and provider', () => {
  for (const { detail, summary, label } of golden.sources) {
    assert.equal(sourceSummary(detail), summary)
    assert.equal(sourceLabel(detail), label)
  }
})

void test('a source speaks its languages by name', () => {
  for (const { audio, label } of golden.spoken)
    assert.equal(spokenLabel(audio), label)
})

void test('an audio track says its number, language, channels and codec', () => {
  for (const { track, label } of golden.audioTracks)
    assert.equal(audioTrackLabel(track), label)
})

void test('a switch is told in a short notice', () => {
  for (const { change, notice } of golden.notices)
    assert.equal(switchNotice(change), notice)
})

void test('an episode row says what one press does, on every host', () => {
  assert.equal(episodePlayLabel({ code: 'T1E2' }), 'Reproduzir T1E2')
  assert.equal(
    episodePlayLabel({ code: 'T1E2', title: 'Chegada' }),
    'Reproduzir T1E2 · Chegada',
  )
})

void test('phone episode playback announces history separately from the resume point', () => {
  assert.equal(
    episodePlayLabel(
      { code: 'T2E2', title: 'O Farol' },
      { watched: true, position: 44000 },
    ),
    'Continuar T2E2 · O Farol · 0:44 · Já visto',
  )
})

void test('the episode action announces the next episode before playback', () => {
  assert.equal(
    episodePlayLabel({ code: 'T1E2', title: 'Chegada' }, { next: true }),
    'Reproduzir T1E2 · Chegada · A seguir',
  )
})
