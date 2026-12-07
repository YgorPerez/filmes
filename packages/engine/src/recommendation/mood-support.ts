// What the Climas asked for back (#937, map #919): the Candidates that some
// Clima of the request, or of the Cartaz comments for the open places,
// backs by its tags, its genres or a Tag do modelo, the same lines the
// Clima signal gives (`signals/mood-lines.ts`). A Clima of popularity backs
// no film here: it pulls by the votes, and every film has votes.
//
// The order puts the films some asked Clima backs before the ones none
// backs (`recommend.ts`), so a Clima steers the top and the refills, and a
// nominated film none backs carries "não é leve" (`nomination.ts`).

import { Effect } from 'effect'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import type { Mood } from './moods.ts'
import { moodLines } from './signals/mood-lines.ts'
import type { Round } from './signals/Signal.ts'

export interface MoodSupport {
  /** The request's Climas with tags or genres, in the order asked. */
  readonly moods: ReadonlyArray<Mood>
  /** The Candidates some of them, or a refill Clima, backs. */
  readonly backed: ReadonlySet<string>
}

/** The Climas' backing, or null when the request asks for no Clima with
 * tags or genres. */
export const moodSupport = (
  round: Round,
): Effect.Effect<MoodSupport | null, SqliteError> =>
  Effect.gen(function* () {
    const moods = round.moods.filter((m) => m.popularity === null)
    const refill = (round.refillMoods?.moods ?? []).filter(
      (m) => m.popularity === null && !moods.includes(m),
    )
    if (moods.length === 0 && refill.length === 0) return null
    const backed = new Set<string>()
    for (const m of [...moods, ...refill])
      for (const line of yield* moodLines(round, m)) backed.add(line.filmId)
    return { moods, backed }
  })

/** "leve", "leve nem pra rir": the Climas a film is not, for its line. */
export const notMoods = (moods: ReadonlyArray<Mood>): string =>
  moods.map((m) => m.name).join(' nem ')
