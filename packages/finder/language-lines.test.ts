import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { subtitleLines, subtitleNote, voiceLines } from './language-lines.ts'
import type { SubtitleOrigin } from './subtitles.ts'
import { UNHEARD_VOICE } from './unheard-voices.ts'

type Line = {
  label: string
  on?: true
  /** The place of the track a tap turns on. */
  track?: number | 'current'
  note?: string
  versions?: string[]
}
type Example = { name: string; list: string[]; only: boolean }
// The examples the Android app is to follow too.
const golden = JSON.parse(
  readFileSync(
    new URL('./language-lines-golden.json', import.meta.url),
    'utf8',
  ),
) as {
  subtitles: (Example & {
    tracks: {
      language: string
      from: SubtitleOrigin
      forced?: boolean
      synced?: boolean
      sameRelease?: boolean
      on?: boolean
    }[]
    lines: (Line & { spoken: string; code?: string })[]
  })[]
  voice: (Example & {
    original: string[]
    tracks?: {
      language: string
      channels?: number
      label?: string
      on?: boolean
    }[]
    said?: string[]
    heard?: string
    asked?: string
    /** The languages of each other file, the best first. */
    sources: string[][]
    opening?: string
    lines: (Line & { source?: number })[]
  })[]
}

const placeOf = (tracks: { on?: boolean }[]) =>
  String(tracks.findIndex((track) => track.on))

const versionsOf = (versions: readonly { label: string; note?: string }[]) =>
  versions.length > 0
    ? {
        versions: versions.map(({ label, note }) =>
          [label, note].filter(Boolean).join(' · '),
        ),
      }
    : {}

for (const { name, list, only, tracks, lines } of golden.subtitles)
  void test('Legenda: ' + name, () => {
    const [subtitleLanguage = '', ...subtitleFallbacks] = list
    const on = placeOf(tracks)
    const listed = tracks.map(({ from: origin, ...track }, index) => ({
      ...track,
      origin,
      value: String(index),
      description: '',
      short: subtitleNote({ origin, ...track }),
    }))
    const profile = {
      subtitleLanguage,
      subtitleFallbacks,
      onlySubtitleLanguages: only,
    }
    assert.deepEqual(
      subtitleLines(listed, profile, on).map((line) => ({
        label: line.label,
        spoken: line.spoken,
        ...(line.mark && { code: line.mark.code }),
        ...(line.value === on && { on: true }),
        track: Number(line.value),
        ...(line.note && { note: line.note }),
        ...versionsOf(line.versions),
      })),
      lines,
    )
  })

for (const {
  name,
  list,
  only,
  tracks = [],
  sources,
  ...example
} of golden.voice)
  void test('Voz: ' + name, () => {
    const { lines, value } = voiceLines({
      ...example,
      tracks: tracks.map((track, index) => ({
        ...track,
        value: String(index),
        position: index + 1,
      })),
      on: placeOf(tracks),
      sources: sources.map((audio, next) => ({ next, audio })),
      profile: {
        audioLanguages: list,
        onlyAudioLanguages: only,
        preferredAudioLanguage: 'en',
        fallbackAudioLanguage: 'en',
      },
    })
    assert.deepEqual(
      lines.map((line) => ({
        label: line.label,
        ...(line.value === value && { on: true }),
        ...(line.search === undefined && {
          track: line.value === 'current' ? 'current' : Number(line.value),
        }),
        ...(line.source !== undefined && { source: line.source }),
        ...(line.note && { note: line.note }),
        ...versionsOf(line.versions),
      })),
      example.lines,
    )
  })

// Only the website plays through the Motor, which marks these (#6109): the
// examples it shares with the app say nothing of them.
void test('Voz: a voice that does not play here', () => {
  const lines = (sources: string[][], ...languages: string[]) =>
    voiceLines({
      tracks: languages.map((tag, index) => ({
        value: String(index),
        position: index + 1,
        language: tag.split(':')[0]!.replace('!', ''),
        label: tag.split(':')[1] ?? '',
        unheard: tag.endsWith('!'),
      })),
      on: '0',
      original: ['ja'],
      sources: sources.map((audio, next) => ({ next: next + 5, audio })),
      profile: {
        audioLanguages: ['original', 'pt-BR'],
        preferredAudioLanguage: 'original',
        fallbackAudioLanguage: 'pt-BR',
      },
    }).lines
  // No other file has it: it stays, and says why it cannot be chosen.
  const [, alone] = lines([['pt-BR']], 'por', 'jpn!')
  assert.deepEqual(alone, {
    value: '1',
    label: 'Japonês (original)',
    note: UNHEARD_VOICE,
    disabled: true,
    versions: [],
  })
  // Another has it: a tap opens that one.
  const [, elsewhere] = lines([['pt-BR'], ['ja']], 'por', 'jpn!')
  assert.equal(elsewhere?.search, 'ja')
  assert.equal(elsewhere?.source, 6)
  assert.equal(elsewhere?.disabled, undefined)
  for (const extra of ['jpn:Commentary', 'jpn:Audio Description']) {
    const [, other] = lines([['ja']], 'por', 'jpn!', extra)
    assert.equal(other?.search, 'ja')
    assert.equal(other?.source, 5)
    const [, here] = lines([], 'por', 'jpn!', extra)
    assert.equal(here?.disabled, true)
  }
  // Of two in one language, a tap turns on the one that plays.
  const [, two] = lines([], 'por', 'jpn!', 'jpn')
  assert.equal(two?.value, '2')
  assert.deepEqual(
    two?.versions.map(({ disabled }) => disabled),
    [true, undefined],
  )
})
