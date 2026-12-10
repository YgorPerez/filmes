// Já vi em lote (#542): many Já vistos of one Pessoa, with or without a
// Nota, in one commit. The rating screen's Notas (`personRate`) and the
// Quem já viu? list (`sessions/seen-check.ts`) both write through here.

import { Effect } from 'effect'
import { sagaLabel } from '../catalog/sagas.ts'
import { readRating } from '../data/rating.ts'
import {
  dateOf,
  invalidUsage,
  required,
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { targetLabel } from './facts.ts'
import { resolvePerson } from './people.ts'
import { addItem, type Person } from './Person.ts'

/** The Fonte of the Já vistos the Quem já viu? list records. */
export const SEEN_CHECK_SOURCE = 'Quem já viu?'

export interface SeenFilm {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** 1 to 10, as in the Cartaz's Já vi; none is a Já visto with no Nota. */
  readonly rating?: number | null
}

export interface SeenBatchInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** At least one; a film given twice keeps the last. */
  readonly films: ReadonlyArray<SeenFilm>
  /** The Saga (Q...) the films were picked from (#1489): the Fonte is
   * "saga <label>" instead of "Quem já viu?". */
  readonly saga?: string
}

export interface SeenBatchResult {
  readonly person: string
  /** How many Já vistos went into her file; one she had is not new. */
  readonly added: number
}

/** The films by id, each with its Nota on the scale of 5 or null. A film
 * that is not tt... or a Nota off the scale refuses them all. */
const readFilms = (films: ReadonlyArray<SeenFilm>) =>
  Effect.gen(function* () {
    if (films.length === 0)
      return yield* invalidUsage('nenhum filme para gravar')
    const read = new Map<string, number | null>()
    for (const { film, rating } of films) {
      if (!film.startsWith('tt'))
        return yield* invalidUsage(`não é um ID de filme (tt...): ${film}`)
      read.set(
        film,
        rating == null ? null : (yield* readRating(`${rating}/10`)).rating,
      )
    }
    return read
  })

/** Writes the Já vistos with Fonte `source` and today's date, in one
 * commit with `message`. */
export const writeSeenBatch = (
  input: SeenBatchInput,
  source: string,
  message: (count: number) => string,
): Effect.Effect<SeenBatchResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const films = yield* readFilms(input.films)
    return yield* writePerson(input, message(films.size), (db) =>
      Effect.gen(function* () {
        let person: Person = yield* resolvePerson(input.person)
        const date = yield* dateOf(undefined)
        let added = 0
        for (const [film, rating] of films) {
          const label = yield* targetLabel(yield* required(db), film)
          const result = yield* addItem(person, 'seen', {
            date,
            source,
            target: film,
            label,
            rating,
          })
          person = result.person
          if (result.added) added += 1
        }
        if (added > 0) yield* savePersonAndSync(db, person)
        return { person: person.slug, added }
      }),
    )
  })

/** Records that the Pessoa has seen the films, each with her Nota when
 * given, in one commit: the Já vi em lote, with Fonte "Quem já viu?", or
 * "saga <label>" when they came from a Saga. */
export const recordSeenBatch = (
  input: SeenBatchInput,
): Effect.Effect<SeenBatchResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const source =
      input.saga === undefined
        ? SEEN_CHECK_SOURCE
        : `saga ${yield* sagaLabel(input.saga)}`
    return yield* writeSeenBatch(
      input,
      source,
      (count) => `pessoa visto em lote ${input.person}: ${count}`,
    )
  })
