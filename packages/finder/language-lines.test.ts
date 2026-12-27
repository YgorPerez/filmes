import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { subtitleLines, voiceLines } from './language-lines.ts'
import { subtitleNote } from './subtitle-pages.ts'
import type { SubtitleOrigin } from './subtitles.ts'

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
