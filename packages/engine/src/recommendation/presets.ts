// Programas [presets] (#402): fixed names in `presets.toml`, each with
// Climas and Restrições. Nova Sessão shows them as chips that fill the form,
// and the Leitura do pedido reads the name. A Programa is only a shorthand:
// the request it fills is the same as the one typed field by field. A
// Casa's defaults (#489) are the same fields, the Painel's steps too
// (#505): `panel`, only the steps off the default.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { readConstraints } from './constraints/index.ts'
import { resolveMoods } from './moods.ts'
import { resolvePanel, type Panel } from './panel.ts'
import type { RecommendRequest } from './recommend.ts'

/** What a Programa fills of a request: Climas, Restrições and the
 * Painel. */
export type PresetFields = Partial<
  Pick<
    RecommendRequest,
    | 'moods'
    | 'noMoods'
    | 'child'
    | 'maxDuration'
    | 'since'
    | 'until'
    | 'language'
    | 'unseen'
    | 'noSlow'
    | 'noViolence'
    | 'noSad'
    | 'onlyOurs'
    | 'panel'
  >
>

export interface Preset {
  readonly name: string
  readonly fields: PresetFields
}

const PresetToml = Schema.Struct({
  moods: Schema.optionalKey(Schema.Array(Schema.String)),
  no_moods: Schema.optionalKey(Schema.Array(Schema.String)),
  child: Schema.optionalKey(Schema.Int),
  max_duration: Schema.optionalKey(Schema.Int),
  since: Schema.optionalKey(Schema.Int),
  until: Schema.optionalKey(Schema.Int),
  language: Schema.optionalKey(Schema.String),
  unseen: Schema.optionalKey(Schema.Boolean),
  no_slow: Schema.optionalKey(Schema.Boolean),
  no_violence: Schema.optionalKey(Schema.Boolean),
  no_sad: Schema.optionalKey(Schema.Boolean),
  // Só o que temos (#500): the services are the Casa's, filled in when
  // the Session opens; in the request, `onlyOurs: {}`.
  only_ours: Schema.optionalKey(Schema.Boolean),
  panel: Schema.optionalKey(Schema.Record(Schema.String, Schema.Int)),
})
type PresetToml = typeof PresetToml.Type

const PresetsToml = Schema.Record(Schema.String, Schema.Unknown)

/** Each field of a Programa and its key in `presets.toml` (and in a Casa's
 * `defaults:`, #489), in the file's order. */
const PRESET_KEYS = [
  ['moods', 'moods'],
  ['noMoods', 'no_moods'],
  ['child', 'child'],
  ['maxDuration', 'max_duration'],
  ['since', 'since'],
  ['until', 'until'],
  ['language', 'language'],
  ['unseen', 'unseen'],
  ['noSlow', 'no_slow'],
  ['noViolence', 'no_violence'],
  ['noSad', 'no_sad'],
  ['onlyOurs', 'only_ours'],
  ['panel', 'panel'],
] as const satisfies ReadonlyArray<
  readonly [keyof PresetFields, keyof PresetToml]
>

/** The fields a Programa or a Casa fills of a request, by their names. */
export const PRESET_FIELDS: ReadonlyArray<keyof PresetFields> = PRESET_KEYS.map(
  ([field]) => field,
)

/** A file's value as the request's: `only_ours: true` is `onlyOurs: {}`
 * (the services to be filled in), `false` asks nothing. */
const fieldValue = (key: keyof PresetToml, value: unknown): unknown =>
  key === 'only_ours' ? (value === true ? {} : undefined) : value

/** The fields of a table with the file's keys; the absent ones left out. */
const fieldsOf = (toml: PresetToml): PresetFields =>
  Object.fromEntries(
    PRESET_KEYS.flatMap(([field, key]) => {
      const value = fieldValue(key, toml[key])
      return value === undefined ? [] : [[field, value]]
    }),
  )

/** A request's value as the file's: any `onlyOurs` is `only_ours: true`,
 * as its services are the Casa's. */
const tomlValue = (field: keyof PresetFields, value: unknown): unknown =>
  field === 'onlyOurs' ? true : value

/** The fields with the file's keys, in the file's order. */
export const presetToml = (
  fields: PresetFields,
): ReadonlyArray<readonly [string, unknown]> =>
  PRESET_KEYS.flatMap(([field, key]) =>
    fields[field] === undefined
      ? []
      : [[key, tomlValue(field, fields[field])] as const],
  )

/** The fields of a table with the file's keys, decoded but not checked
 * against `moods.toml`: a Casa's `defaults:` reads even after a Clima of
 * it was renamed. `refuse` says why not. */
export const decodePresetToml = (
  value: unknown,
  refuse: (why: string) => EngineError,
): Effect.Effect<PresetFields, EngineError> =>
  Schema.decodeUnknownEffect(PresetToml, { onExcessProperty: 'error' })(
    value,
  ).pipe(
    Effect.map(fieldsOf),
    Effect.mapError((error) => refuse(error.message)),
  )

/** The fields of a table with the file's keys (a Programa), decoded and
 * checked as a request would be: its Climas are spelled as `moods.toml`
 * does, its Restrições valid. `refuse` says why not. */
const decodePresetFields = (
  value: unknown,
  refuse: (why: string) => EngineError,
): Effect.Effect<PresetFields, EngineError, Environment> =>
  Effect.flatMap(decodePresetToml(value, refuse), (fields) =>
    checkPresetFields(fields, refuse),
  )

/** The Climas of `asked` as `moods.toml` spells them. */
const moodNames = (
  asked: ReadonlyArray<string> | undefined,
  refuse: (why: string) => EngineError,
) =>
  Effect.gen(function* () {
    if (asked === undefined) return undefined
    const { moods, warnings } = yield* resolveMoods(asked)
    if (warnings.length > 0) return yield* refuse(warnings.join(' '))
    return moods.map((mood) => mood.name)
  })

/** The Painel's steps off the default, none when every slider is at it. */
const panelSteps = (
  asked: Panel | undefined,
  refuse: (why: string) => EngineError,
) =>
  Effect.gen(function* () {
    if (asked === undefined) return undefined
    const { steps } = yield* resolvePanel(asked).pipe(
      Effect.mapError((error) => refuse(error.message)),
    )
    return Object.keys(steps).length === 0 ? undefined : steps
  })

/** The fields checked as a request would be, the Climas as `moods.toml`
 * spells them, the Painel only off the default; `refuse` says why not. */
export const checkPresetFields = (
  fields: PresetFields,
  refuse: (why: string) => EngineError,
): Effect.Effect<PresetFields, EngineError, Environment> =>
  Effect.gen(function* () {
    const moods = yield* moodNames(fields.moods, refuse)
    const noMoods = yield* moodNames(fields.noMoods, refuse)
    const panel = yield* panelSteps(fields.panel, refuse)
    const checked: PresetFields = Object.fromEntries(
      Object.entries({ ...fields, moods, noMoods, panel }).filter(
        ([, field]) => field !== undefined,
      ),
    )
    yield* readConstraints(checked).pipe(
      Effect.mapError((error) => refuse(error.message)),
    )
    return checked
  })

const refuse = (name: string) => (why: string) =>
  engineError('invalid_config', `presets.toml ['${name}']: ${why}`)

/** One Programa, decoded and checked: its keys, its Climas and its
 * Restrições, as a request would be. */
const presetOf = (
  name: string,
  value: unknown,
): Effect.Effect<Preset, EngineError, Environment> =>
  Effect.map(decodePresetFields(value, refuse(name)), (fields) => ({
    name,
    fields,
  }))

/** Every Programa, in the file's order. */
export const readPresets: Effect.Effect<
  ReadonlyArray<Preset>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig('presets', PresetsToml)
  return yield* Effect.forEach(Object.entries(table), ([name, value]) =>
    presetOf(name, value),
  )
})
