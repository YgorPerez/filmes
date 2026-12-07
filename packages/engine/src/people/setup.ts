// The Guia de início [setup guide] of the home (#143, map #140): three steps
// a new Dono takes before a Recomendação is worth much. Meu gosto is done
// with `[rating_percentile] min_ratings` Notas of her own (the count every
// screen shows, #923) or one import; the import, with one Letterboxd or Trakt
// import; the connector, when the Claude app connected with her email, which
// only the app's login database knows, so the caller says it. A step she
// skips goes into her file (`skipped_setup:`), one commit, and holds on
// every device. The guide never blocks anything: it only says what is left.

import { existsSync } from 'node:fs'
import { Effect } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { resolvePerson } from './people.ts'
import { ownRatingCount } from './rating-scale.ts'
import { SETUP_STEPS, type Person, type SetupStep } from './Person.ts'
import type { DataStore } from '../data/DataStore.ts'

export interface SetupStepState {
  readonly step: SetupStep
  readonly done: boolean
  readonly skipped: boolean
}

export interface SetupGuide {
  readonly person: string
  /** In `SETUP_STEPS` order. */
  readonly steps: readonly SetupStepState[]
  /** Her Notas on her scale (`ownRatingCount`: in force, no pairwise
   * answer), the one count every screen shows (#923). */
  readonly ratings: number
  /** `[rating_percentile] min_ratings`: the one goal of Notas, which also
   * does Meu gosto (#923). */
  readonly needed: number
  /** Fewer Notas on her scale than `needed`: the guide calls her to the
   * rating mode (#571). */
  readonly fewRatings: boolean
  /** Every step done or skipped: the home leaves the guide. */
  readonly complete: boolean
}

export interface SetupGuideInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Claude app holds a connection with her email. */
  readonly connected: boolean
}

/** Her Notas on her scale; none without a database. */
const ratingCount = (
  person: Person,
): Effect.Effect<number, EngineError | SqliteError, Environment | Sqlite> =>
  Effect.gen(function* () {
    const path = yield* (yield* Environment).path('database')
    if (!(yield* Effect.sync(() => existsSync(path)))) return 0
    return yield* (yield* Sqlite).read((db) => ownRatingCount(db, person.slug))
  })

/** Where the Pessoa stands in the setup guide. */
export const setupGuide = (
  input: SetupGuideInput,
): Effect.Effect<
  SetupGuide,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const imported = person.imports.length > 0
    const ratings = yield* ratingCount(person)
    const needed = (yield* Environment).weights.rating_percentile.min_ratings
    const done: Record<SetupStep, boolean> = {
      taste: imported || ratings >= needed,
      import: imported,
      connector: input.connected,
    }
    const steps = SETUP_STEPS.map((step) => ({
      step,
      done: done[step],
      skipped: person.skippedSetup.includes(step),
    }))
    return {
      person: person.slug,
      steps,
      ratings,
      needed,
      fewRatings: ratings < needed,
      complete: steps.every((s) => s.done || s.skipped),
    }
  })

export interface SkipSetupInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly step: SetupStep
}

export interface SkipSetupResult {
  readonly person: string
  readonly step: SetupStep
  /** The file changed: it was not skipped yet. */
  readonly new: boolean
}

/** Keeps a step the Pessoa skipped in her file. */
export const skipSetupStep = (
  input: SkipSetupInput,
): Effect.Effect<SkipSetupResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa pular passo ${input.person}: ${input.step}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const result = { person: person.slug, step: input.step }
        if (person.skippedSetup.includes(input.step))
          return { ...result, new: false }
        yield* savePersonAndSync(db, {
          ...person,
          skippedSetup: [...person.skippedSetup, input.step],
        })
        return { ...result, new: true }
      }),
  )
