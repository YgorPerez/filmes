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
> & {
  /** A Programa's child has an age: turning the Restrição off is the
   * night's, never a Programa's (#1116). */
  readonly child?: number
}

export interface Preset {
  readonly name: string
  readonly fields: PresetFields
}

/** A Programa as a list shows it: a fixed one, or one the Pessoa saved
 * (`own`, #634). `overrides`: hers under a fixed Programa's name, which
 * stands in its place for her (#1154). */
export interface ListedPreset extends Preset {
  readonly own: boolean
  readonly overrides?: true
}

/** The keys of a Programa in `presets.toml` and in a Pessoa's saved file,
 * by the request field each fills. */
const PRESET_KEYS = {
  moods: 'moods',
  noMoods: 'no_moods',
  child: 'child',
  maxDuration: 'max_duration',
  since: 'since',
  until: 'until',
  language: 'language',
  unseen: 'unseen',
  noSlow: 'no_slow',
  noViolence: 'no_violence',
  noSad: 'no_sad',
  onlyOurs: 'only_ours',
  panel: 'panel',
} as const satisfies Record<keyof PresetFields, string>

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

/** The fields a Programa or a Casa fills of a request, by their names, in
 * the file's order (also a Casa's `defaults:`, #489). */
export const PRESET_FIELDS = Object.keys(PRESET_KEYS) as ReadonlyArray<
  keyof PresetFields
>

/** A file's value as the request's: `only_ours: true` is `onlyOurs: {}`
 * (the services to be filled in), `false` asks nothing. */
const fieldValue = (key: keyof PresetToml, value: unknown): unknown =>
  key === 'only_ours' ? (value === true ? {} : undefined) : value

/** The fields of a table with the file's keys; the absent ones left out. */
const fieldsOf = (toml: PresetToml): PresetFields =>
  Object.fromEntries(
    PRESET_FIELDS.flatMap((field) => {
      const value = fieldValue(PRESET_KEYS[field], toml[PRESET_KEYS[field]])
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
  PRESET_FIELDS.flatMap((field) =>
    fields[field] === undefined
      ? []
      : [[PRESET_KEYS[field], tomlValue(field, fields[field])] as const],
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

/** How a Programa that does not decode is refused, by where it is. */
export type Refuse = (name: string, why: string) => EngineError

const refuseConfig: Refuse = (name, why) =>
  engineError('invalid_config', `presets.toml ['${name}']: ${why}`)

/** One Programa, decoded and checked: its keys, its Climas and its
 * Restrições, as a request would be. */
export const presetOf = (
  name: string,
  value: unknown,
  refuse: Refuse = refuseConfig,
): Effect.Effect<Preset, EngineError, Environment> => {
  const why = (message: string) => refuse(name, message)
  return decodePresetToml(value, why).pipe(
    Effect.flatMap((fields) => checkPresetFields(fields, why)),
    Effect.map((fields) => ({ name, fields })),
  )
}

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
