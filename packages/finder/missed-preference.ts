// A play that is not in the quality or the language she asked for (#4057). The player says so on the screen, or plays
// what there is with nothing said; the report tells which of the two it was, and what was listed instead.

import type { Missed } from './failure-report'
import type { SourceDetail } from './source-details'
import { languageBase as language } from './subtitles.ts'

export type MissedCode = 'missed_quality' | 'missed_audio'

/** The film she watched before what plays is what she gets: a better file, or
 * one in her language, may still take over by itself until then. */
const SETTLED_SECONDS = 30
/** The least of it that says anything when she leaves before that. */
const LEFT_SECONDS = 10
/** More than a film moves between two looks: she jumped. */
const JUMP_SECONDS = 5

const highest = (files: readonly SourceDetail[]) =>
  Math.max(0, ...files.map((file) => file.resolution ?? 0))

/** What plays that is not as asked; no `audio` in `plays` when it is hers, or
 * another code tells it. What is not known is not told. */
export function missedOf(
  asked: { height?: number | undefined; audio?: string | undefined },
  plays: { height?: number | undefined; audio?: string | undefined },
  files: readonly SourceDetail[],
): { code: MissedCode; missed: Missed }[] {
  const { height, audio } = asked
  const sameLanguage = (tag: string) =>
    audio !== undefined && language(tag) === language(audio)
  const missed: Missed = {
    ...(height && { resolution: height }),
    ...(files.length > 0 && { listed: highest(files) }),
    ...(audio &&
      files.length > 0 && {
        inLanguage: highest(files.filter((f) => f.audio?.some(sameLanguage))),
      }),
    ...(plays.audio && { heard: plays.audio }),
  }
  const lower = height && plays.height && plays.height < height
  const other = audio && plays.audio && !sameLanguage(plays.audio)
  return [
    ...(lower ? [{ code: 'missed_quality' as const, missed }] : []),
    ...(other ? [{ code: 'missed_audio' as const, missed }] : []),
  ]
}

/** Follows one title: `judge` looks at the file that plays and gives how to
 * tell what is missing in it. */
export function missedWatch(judge: () => () => void) {
  let watched = 0
  let last: { file: string; at: number } | undefined
  let kept: { file: string; tell: () => void } | undefined
  let settled = false
  function end() {
    settled = true
    kept?.tell()
  }
  return {
    /** The film of `file` is at `at` seconds. */
    look(file: string, at: number) {
      if (settled) return
      const moved = last?.file === file ? at - last.at : 0
      last = { file, at }
      if (moved > 0 && moved < JUMP_SECONDS) watched += moved
      if (watched < LEFT_SECONDS) return
      if (kept?.file !== file) kept = { file, tell: judge() }
      if (watched >= SETTLED_SECONDS) end()
    },
    /** She leaves the title. */
    end: () => {
      if (!settled) end()
    },
  }
}
