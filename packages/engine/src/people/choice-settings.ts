// Como o app escolhe (#1000, map #985): reading and saving a Pessoa's
// settings, and the merged values of a list's Presentes. The rules live in
// `recommendation/choice-settings.ts`; her values live in her file
// (`settings:`), through the `DataStore`.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import {
  checkSettings,
  defaultValues,
  foldAdjustments,
  isEmpty,
  offDefault,
  valuesOf,
  type ChoiceSettings,
  type ChoiceValues,
} from '../recommendation/choice-settings.ts'
import { ShelfCache } from '../recommendation/shelves.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Person } from './Person.ts'
import {
  type PersonServices,
  type WrittenBy,
  type PersonWriteError,
  savePersonAndSync,
  writePerson,
} from './actions.ts'
import { resolvePerson } from './people.ts'

/** Her settings as the screen shows them. */
export interface ChoiceSettingsJson {
  readonly person: string
  /** Her name, for the screen of another Pessoa (#1300). */
  readonly name: string
  /** Every value the app uses for her. */
  readonly values: ChoiceValues
  /** Today's numbers of the config, for "padrão" and "Voltar ao padrão". */
  readonly defaults: ChoiceValues
  /** Only her values off the default, as her file keeps them. */
  readonly settings: ChoiceSettings
}

export interface ChoiceSettingsInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

/** Her settings (#1000). */
export const choiceSettings = (
  input: ChoiceSettingsInput,
): Effect.Effect<ChoiceSettingsJson, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    // Her old Ajustes count as her elo weights (#1300).
    const settings = foldAdjustments(
      defaults,
      person.settings,
      person.adjustments,
    )
    return {
      person: person.slug,
      name: person.name,
      values: valuesOf(defaults, settings),
      defaults,
      settings,
    }
  })

export interface ChoiceSettingsSetInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The whole of her settings: what it leaves out goes back to the
   * default, and `{}` is "Voltar ao padrão". A value equal to the default
   * is not kept, so it follows the config. */
  readonly settings: unknown
}

/** Her file with `settings`; none when it says nothing. Her old Ajustes
 * are in it already (#1300). */
const withSettings = (person: Person, settings: ChoiceSettings): Person => {
  const { settings: _before, ...rest } = person
  const folded = { ...rest, adjustments: [] }
  return isEmpty(settings) ? folded : { ...folded, settings }
}

/** Saves her settings (#1000): anyone who sees her. The elo weights take
 * the place of the old Ajuste (#1300). */
export const choiceSettingsSet = (
  input: ChoiceSettingsSetInput,
): Effect.Effect<
  ChoiceSettingsJson & { readonly new: boolean },
  PersonWriteError,
  PersonServices | ShelfCache
> =>
  Effect.gen(function* () {
    const checked = checkSettings(input.settings)
    if (typeof checked === 'string')
      return yield* engineError('invalid_usage', checked)
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    const settings = offDefault(valuesOf(defaults, checked), defaults)
    const before = foldAdjustments(
      defaults,
      person.settings,
      person.adjustments,
    )
    const result = {
      person: person.slug,
      name: person.name,
      values: valuesOf(defaults, settings),
      defaults,
      settings,
    }
    if (
      JSON.stringify(before) === JSON.stringify(settings) &&
      person.adjustments.length === 0
    )
      return { ...result, new: false }
    yield* writePerson(
      input,
      `pessoa como escolhe ${person.slug}: ${isEmpty(settings) ? 'padrão' : JSON.stringify(settings)}`,
      (db) => savePersonAndSync(db, withSettings(person, settings)),
    )
    // Her Prateleiras are kept by the day: the new values show now.
    ;(yield* ShelfCache).forget(person.slug)
    return { ...result, new: true }
  })
