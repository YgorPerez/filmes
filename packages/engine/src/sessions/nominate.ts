// Indicação [nomination] (#506, map #456): any Presente nominates a film
// for the open Session, the Dono on the Cartaz, the others on the Link da
// Sessão. The Session keeps one open nomination per Presente, outside the
// versions, so every redo carries it; a new one replaces hers:
//
//     nominations:
//     - {person: teo, film: tt9000101, date: '2026-11-20'}
//
// Nominating redoes the Session with every film of the screen kept, each
// at its number, and the nominated film after them (`recommendation/
// nomination.ts`). One that a Veto, a Restrição or the IMDb minimum keeps
// out is refused with the reason, and nothing is written; a stored one
// that a later redo keeps out leaves `nominations`. It records no taste.

import { Effect } from 'effect'
import { checkNominator } from './nominations.ts'
import {
  nominationRefusalsFor,
  openSessionFront,
  redoKeepingScreen,
} from './redo.ts'

/** What a Presente nominates. */
export interface NominateRequest {
  /** The Session's id. */
  readonly session: string
  /** Her slug. */
  readonly person: string
  /** The film's IMDb id. */
  readonly film: string
}

/** A Presente nominates a film: the Session is redone with it after the
 * films of the screen, or the nomination is refused with the reason. */
export const nominateFilm = (request: NominateRequest) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(request.session)
    yield* checkNominator(front, request.person)
    return yield* redoKeepingScreen(request.session, front, {
      nominate: { person: request.person, film: request.film },
    })
  })

/** What a Presente asks before nominating (#1077): which films of a
 * search would not enter. */
export interface NominationCheckRequest {
  readonly session: string
  readonly person: string
  /** The films' IMDb ids. */
  readonly films: ReadonlyArray<string>
}

/** Each film of the request that would not enter the open Session if she
 * nominated it, with why ("Veto de Iara a terror", "Teo já viu"); one
 * pass for all of them, and nothing written. */
export const nominationCheck = (request: NominationCheckRequest) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(request.session)
    yield* checkNominator(front, request.person)
    const films = [...new Set(request.films)].filter((id) => /^tt\d+$/.test(id))
    const refused = yield* nominationRefusalsFor(
      request.session,
      front,
      request.person,
      films,
    )
    return {
      refusals: refused.map(({ id, why, reason }) => ({ id, why, reason })),
    }
  })
