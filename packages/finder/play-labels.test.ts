import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  playingDetails,
  sourceGroups,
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

// The examples the Android port reads too (PlayLabelsTest.kt): one wording
// for both players (#2097).
const golden = JSON.parse(
  readFileSync(new URL('./play-labels-golden.json', import.meta.url), 'utf8'),
) as {
  sources: {
    detail: SourceDetail
    summary: string
    label: string
    badges: string[]
    playing: object
  }[]
  spoken: { audio: string[]; channels?: string; label: string }[]
  audioTracks: { track: Parameters<typeof audioTrackLabel>[0]; label: string }[]
  notices: { change: Switch; notice: string }[]
}

void test('each source is numbered, with its picture, size and provider', () => {
  for (const { detail, summary, label, badges, playing } of golden.sources) {
    assert.equal(sourceSummary(detail), summary)
    assert.equal(sourceLabel(detail), label)
    assert.deepEqual(sourceGroups([detail], 0)[0]?.rows[0]?.badges, badges)
    const listed = { next: detail.next, sources: [detail.next] }
    assert.deepEqual(
      playingDetails({ ...listed, sourceDetails: [detail] }),
      playing,
    )
  }
})

void test('a source speaks its languages by name', () => {
  for (const { audio, channels, label } of golden.spoken)
    assert.equal(spokenLabel(audio, channels), label)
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
