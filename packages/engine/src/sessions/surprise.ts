// Surpreenda-me [surprise] (#652, map #461): on an open Session, a Dono
// among the Presentes gets one film drawn from the current version's list,
// the films no Voto, Trocar or Já vi took out (Hoje é este's list), in its
// order. The film at position k of that list weighs 1/k, so the top of the
// list comes up more often and the whole list stays possible.
//
// The draw is seeded by the Session's id, its version and the films already
// drawn (`after`, which the client sends back), never by the clock: the
// same question gives the same film, nothing is stored, and "Outro" (with
// the drawn film added to `after`) never repeats one. Accepting the film is
// Hoje é este's confirm (`confirmTonight`); refusing records nothing.

import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { yamlToJson } from '../data/yaml.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { attendingOwner } from './attending-owner.ts'
import { currentVersion, readOpenSession, shownFilms } from './file.ts'
import { leaving } from './votes.ts'

export interface SurpriseDrawRequest {
  /** The Session's id. */
  readonly session: string
  /** The films already drawn in this Session, in any order. */
  readonly after: ReadonlyArray<string>
}

/** The drawn film. */
export interface SurpriseDraw {
  readonly film: string
  /** As the screen keeps it; its IMDb id when it has none. */
  readonly title: string
  /** How many films "Outro" may still draw after this one. */
  readonly left: number
}

/** A uniform in [0, 1) from 48 bits of the key's SHA-256. */
const uniform = (key: string): number =>
  createHash('sha256').update(key).digest().readUIntBE(0, 6) / 2 ** 48

/** Draws from `pool` (each film with its weight) at `u` in [0, 1). */
const pick = <T extends { readonly weight: number }>(
  pool: ReadonlyArray<T>,
  u: number,
): T => {
  const total = pool.reduce((sum, item) => sum + item.weight, 0)
  let edge = u * total
  for (const item of pool) {
    edge -= item.weight
    if (edge < 0) return item
  }
  return pool.at(-1)!
}

/** One film drawn from the open Session's current list, without the films
 * of `after`; null when "Outro" has drawn them all. Only a Dono among the
 * Presentes (the logged-in `Owner`) draws. */
export const surpriseDraw = (
  request: SurpriseDrawRequest,
): Effect.Effect<SurpriseDraw | null, EngineError, EngineServices> =>
  Effect.gen(function* () {
    const { front } = yield* readOpenSession(
      request.session,
      'o sorteio é só numa Sessão aberta',
    )
    yield* attendingOwner(front, 'sortear um filme de')
    const current = currentVersion(front)
    const screen = shownFilms(current)
    const drawn = new Set(request.after)
    const pool = leaving(front, screen)
      .keep.map((film, index) => ({ film, weight: 1 / (index + 1) }))
      .filter(({ film }) => !drawn.has(film))
    if (pool.length === 0) return null
    const version = String(yamlToJson(current.get('version') ?? null))
    const seed = [request.session, version, ...[...drawn].sort()].join('\u0000')
    const { film } = pick(pool, uniform(seed))
    const shown = screen.find((f) => f.id === film)
    return { film, title: shown?.title ?? film, left: pool.length - 1 }
  })
