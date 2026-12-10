// The swipe's first-time tutorial (#1341): the Link da Sessão shows it to
// a Pessoa once, ever. Whoever finished or skipped it has the day in her
// file (`swipe_tutorial:`), so no device nor Session shows it again. The
// link writes it as it writes her Votos, signed by the Session's Dono
// (ADR 0005); a logged-in Dono writes her own.

import { Effect } from 'effect'
import { authorOf, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { requestToday } from '../runtime/Run.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
} from './actions.ts'
import { readPersonBySlug, resolvePerson } from './people.ts'

export interface SwipeTutorialInput {
  /** Slug, name or alias of who saw it. */
  readonly person: string
  /** The slug of who signs the write: the Session's Dono on the link,
   * herself when she is logged in; none, the engine. */
  readonly by?: string
}

export interface SwipeTutorialResult {
  readonly person: string
  /** The day kept in her file: today's, or the one already there. */
  readonly date: string
  /** The file changed: she had not seen it yet. */
  readonly new: boolean
}

/** The day she saw the tutorial, or null: the link shows it while null. */
export const swipeTutorialSeen = (person: string) =>
  Effect.map(resolvePerson(person), (p) => p.swipeTutorial ?? null)

/** Keeps that she finished or skipped the tutorial; a second time
 * changes nothing. */
export const swipeTutorialDone = (
  input: SwipeTutorialInput,
): Effect.Effect<SwipeTutorialResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    if (person.swipeTutorial !== undefined)
      return { person: person.slug, date: person.swipeTutorial, new: false }
    const date = yield* requestToday
    const author =
      input.by === undefined
        ? ENGINE_AUTHOR
        : yield* readPersonBySlug(input.by).pipe(
            Effect.map(authorOf),
            Effect.orElseSucceed(() => ENGINE_AUTHOR),
          )
    yield* writePerson(
      { author },
      `pessoa tutorial do swipe ${person.slug}`,
      (db) => savePersonAndSync(db, { ...person, swipeTutorial: date }),
    )
    return { person: person.slug, date, new: true }
  })
