// The values a list ranks with (#1000): the Presentes' Como o app escolhe,
// read from their files and merged by `mergeValues`, and each one's elo
// weights apart (#1300).

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { decodePerson, personFile } from '../people/people.ts'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import {
  defaultValues,
  foldAdjustments,
  linksOffDefault,
  mergeValues,
  valuesOf,
  type ChoiceValues,
} from './choice-settings.ts'

/** The values a list of `attendees` (slugs) ranks with: each one's over
 * the defaults, merged, and the elo weights off the default of each one
 * (`links`). A slug without a file (the MovieLens users of the
 * `evaluate`) counts with the defaults. */
export const attendeeValues = (
  attendees: ReadonlyArray<string>,
): Effect.Effect<
  {
    readonly values: ChoiceValues
    readonly defaults: ChoiceValues
    readonly links: ReadonlyMap<string, Readonly<Record<string, number>>>
  },
  EngineError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const defaults = defaultValues((yield* Environment).weights)
    const store = yield* DataStore
    const each = new Map<string, ChoiceValues>()
    for (const slug of attendees) {
      const text = yield* store
        .read(personFile(slug))
        .pipe(Effect.orElseSucceed(() => null))
      const person =
        text === null ? null : yield* decodePerson(personFile(slug), text)
      each.set(
        slug,
        valuesOf(
          defaults,
          person === null
            ? undefined
            : foldAdjustments(defaults, person.settings, person.adjustments),
        ),
      )
    }
    return {
      values: mergeValues(defaults, [...each.values()]),
      defaults,
      links: linksOffDefault(defaults, each),
    }
  })
