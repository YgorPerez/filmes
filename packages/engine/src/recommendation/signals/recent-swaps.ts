// Trocado recente (#522): a film the Dono or a Presente swapped by choice
// in another Session of the last `[recent_swaps] days`, with one of
// today's Presentes there, loses `weight` from the Regra's score per such
// Session, up to `max_sessions`. A film line about no one, as the IMDb
// rating's: it never removes the film and is not a Fact. A deleted Session
// does not count, nor the swap of a film some Presente of that Session saw
// since it opened (`trocar: já vi`).

import { Effect } from 'effect'
import { factId } from '../../compat/fact-id.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import { recentSwapStrength } from '../../evidence/ruler.ts'
import { pyStrValue, type YamlMapping } from '../../data/yaml.ts'
import { readSession, sessionIds } from '../../sessions/file.ts'
import { everyAttendee, explicitSwapsOf } from '../../sessions/history.ts'
import { text } from '../../sqlite/row.ts'
import type { Round, Signal } from './Signal.ts'

/** The `fato_id` prefix of the line. */
export const RECENT_SWAPS_TABLE = 'trocado_recente'

const DAY = 86_400_000

const withinDays = (date: string, today: string, days: number): boolean => {
  const age = (Date.parse(today) - Date.parse(date)) / DAY
  return Number.isFinite(age) && age >= 0 && age <= days
}

/** The Session's films Trocados by choice among the round's Candidates,
 * when it is recent and shares a Presente with today. */
const swapsOf = (round: Round, front: YamlMapping) =>
  Effect.gen(function* () {
    const date = pyStrValue(front.get('date') ?? null)
    const { days } = round.weights.recent_swaps
    const attendees = [...everyAttendee(front)]
    if (
      !withinDays(date, round.today, days) ||
      !attendees.some((p) => round.attendees.includes(p))
    )
      return []
    const swaps = [...explicitSwapsOf(front)].filter((id) =>
      round.candidates.has(id),
    )
    if (swaps.length === 0) return []
    const seen = yield* round.db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos
        WHERE pessoa IN (SELECT value FROM json_each(?))
          AND filme_id IN (SELECT value FROM json_each(?))
          AND data >= ?`,
      JSON.stringify(attendees),
      JSON.stringify(swaps),
      date,
    )
    const seenIds = new Set(seen.map((row) => text(row, 'filme_id')))
    return swaps.filter((id) => !seenIds.has(id)).map((id) => ({ id, date }))
  })

/** Film → how many recent Sessions Trocaram it, and the latest date. */
const recentSwapCounts = (round: Round) =>
  Effect.gen(function* () {
    const counts = new Map<string, { sessions: number; date: string }>()
    const ids = yield* sessionIds.pipe(Effect.orElseSucceed(() => []))
    for (const id of ids) {
      if (id === round.session) continue
      const session = yield* readSession(id).pipe(
        Effect.orElseSucceed(() => null),
      )
      if (session === null) continue
      for (const swap of yield* swapsOf(round, session.frontmatter)) {
        const before = counts.get(swap.id)
        counts.set(swap.id, {
          sessions: (before?.sessions ?? 0) + 1,
          date:
            before !== undefined && before.date > swap.date
              ? before.date
              : swap.date,
        })
      }
    }
    return counts
  })

const sessionsText = (n: number) =>
  n === 1 ? 'trocado em 1 Sessão recente' : `trocado em ${n} Sessões recentes`

export const recentSwaps: Signal = {
  module: 'trocado_recente',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight, max_sessions } = round.weights.recent_swaps
      if (!weight || round.candidates.size === 0) return []
      const out: Evidence[] = []
      for (const [filmId, { sessions, date }] of yield* recentSwapCounts(round))
        out.push(
          makeEvidence({
            person: null,
            filmId,
            text: sessionsText(sessions),
            source: null,
            date,
            strength: recentSwapStrength(),
            kind: 'metadata',
            factId: factId(RECENT_SWAPS_TABLE, filmId, date),
            base: -weight * Math.min(sessions, max_sessions),
            countsAsFact: false,
          }),
        )
      return out
    }),
}
