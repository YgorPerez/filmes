import { Effect, Schema } from 'effect'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { SLIDERS, type SliderName, resolveMoods } from './preferences.ts'
import { readConstraints } from './constraints/index.ts'
import type { RecommendRequest } from './recommend.ts'
import { pyJoinWords } from '../compat/text.ts'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import { phraseOf } from '../reading/reader.ts'
import { Owner, ownerOf } from '../runtime/Run.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

// The Painel [panel] (#481, map #455): sliders of 5 steps that nudge the order, never remove a film.
// `config/panel.toml` gives each slider its steps (the label and the number the engine uses) and its default step;
// the sliders in `preferences.ts` apply those numbers. The request asks for a step per slider (1 to 5), and the Session
// keeps only the steps off the default.

export type PanelStepNumber = 1 | 2 | 3 | 4 | 5

/** The panel a request asks for: a step per slider, the rest at the
 * default. */
export type Panel = Readonly<Partial<Record<SliderName, PanelStepNumber>>>

export interface PanelStep {
  readonly step: PanelStepNumber
  readonly label: string
  /** The number the engine uses at this step. */
  readonly value: number
}

export interface PanelSlider {
  readonly name: SliderName
  /** The name on screen, with both ends. */
  readonly label: string
  readonly defaultStep: PanelStepNumber
  /** From the left end to the right. */
  readonly steps: ReadonlyArray<PanelStep>
}

const STEPS = 5

/** Sliders the Painel had and lost: a version, a Programa or a Casa that
 * kept a step of one reads it as the default. Parecidos entre si ↔
 * Variados went with the Diversidade (#998, map #985). */
const RETIRED: ReadonlySet<string> = new Set(['variety'])

/** `panel` without the steps of retired sliders. */
export const withoutRetired = <P extends Readonly<Record<string, unknown>>>(
  panel: P,
): P =>
  Object.fromEntries(
    Object.entries(panel).filter(([name]) => !RETIRED.has(name)),
  ) as P

const PanelToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.String,
    default: Schema.Int,
    steps: Schema.Array(
      Schema.Struct({ label: Schema.String, value: Schema.Finite }),
    ),
  }),
)

const isStep = (value: unknown): value is PanelStepNumber =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= STEPS

const refuse = (why: string) =>
  engineError('invalid_config', `panel.toml: ${why}`)

/** Every slider, in the panel's order, as `panel.toml` gives it. A slider
 * without its table, a table of no slider or a slider without 5 steps is
 * `invalid_config`. */
export const panelSliders: Effect.Effect<
  ReadonlyArray<PanelSlider>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig('panel', PanelToml)
  const names: ReadonlyArray<string> = SLIDERS.map((s) => s.name)
  for (const name of Object.keys(table))
    if (!names.includes(name))
      return yield* refuse(`a régua '${name}' não existe no motor`)
  const sliders: PanelSlider[] = []
  for (const { name } of SLIDERS) {
    const slider = table[name]
    if (slider === undefined) return yield* refuse(`falta a régua '${name}'`)
    if (slider.steps.length !== STEPS)
      return yield* refuse(`a régua '${name}' precisa de ${STEPS} passos`)
    if (!isStep(slider.default))
      return yield* refuse(`o passo padrão de '${name}' vai de 1 a ${STEPS}`)
    sliders.push({
      name,
      label: slider.label,
      defaultStep: slider.default,
      steps: slider.steps.map((s, i) => ({
        step: (i + 1) as PanelStepNumber,
        label: s.label,
        value: s.value,
      })),
    })
  }
  return sliders
})

/** The panel asked for, checked: `invalid_usage` on a slider the panel does
 * not have or a step outside 1 to 5; a retired slider's step is dropped,
 * so what was kept before it went reads as the default. Gives the steps
 * off the default
 * (what the Session keeps) and every slider's number. */
export const resolvePanel = (
  asked: Readonly<Record<string, unknown>> | undefined,
): Effect.Effect<
  {
    readonly steps: Panel
    readonly values: ReadonlyMap<SliderName, number>
  },
  EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const sliders = yield* panelSliders
    const known = withoutRetired(asked ?? {})
    for (const [name, step] of Object.entries(known)) {
      if (!sliders.some((s) => s.name === name))
        return yield* engineError(
          'invalid_usage',
          `o Painel não tem a régua '${name}'. As réguas são ${sliders.map((s) => s.name).join(', ')}.`,
        )
      if (!isStep(step))
        return yield* engineError(
          'invalid_usage',
          `a régua '${name}' vai de 1 a ${STEPS}, não ${String(step)}`,
        )
    }
    const steps: Partial<Record<SliderName, PanelStepNumber>> = {}
    const values = new Map<SliderName, number>()
    for (const slider of sliders) {
      const step =
        (known[slider.name] as PanelStepNumber | undefined) ??
        slider.defaultStep
      if (step !== slider.defaultStep) steps[slider.name] = step
      values.set(slider.name, slider.steps[step - 1]?.value ?? 0)
    }
    return { steps, values }
  })

// Programas [presets] (#402): fixed names in `presets.toml`, each with Climas and Restrições. Nova Sessão shows
// them as chips that fill the form, and the Leitura do pedido reads the name. A Programa is only a shorthand: the
// request it fills is the same as the one typed field by field. A Casa's defaults (#489) are the same fields, the
// Painel's steps too (#505): `panel`, only the steps off the default.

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
type Refuse = (name: string, why: string) => EngineError

const refuseConfig: Refuse = (name, why) =>
  engineError('invalid_config', `presets.toml ['${name}']: ${why}`)

/** One Programa, decoded and checked: its keys, its Climas and its
 * Restrições, as a request would be. */
const presetOf = (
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

// Programa pessoal [personal preset] (#634): a Pessoa's own named Programas, with the keys of `presets.toml`, in
// filmes-dados as `programs/<slug>.json` (a list, in the order she saved them). They behave as the fixed ones:
// chosen, they go under what the request says, and the Session never records them. Only she sees them: listed after
// the fixed ones, read by the Leitura do pedido when she is the Dono, applied by name. A name equal, folded, to
// another of hers is refused. One equal to a fixed Programa's is her version of it (#1154): it takes the fixed
// one's place for her, in the list, the reading and `recommend`. She also hides a fixed one (`hidden_presets` of
// the same file), and `programRestore` undoes both.

/** The most letters a Programa's name has. */
const NAME_MAX_LENGTH = 40

const pathOf = (slug: string) => `programs/${slug}.json`

/** A name as compared: no case, no accent, only its words. */
const keyOf = (name: string) => phraseOf(name).join(' ')

const StoredPrograms = Schema.Array(
  Schema.Record(Schema.String, Schema.Unknown),
)

/** The file: her list alone, or, once she hid a fixed Programa (#1154),
 * the list with the names she hid. */
const Stored = Schema.Union([
  StoredPrograms,
  Schema.Struct({
    programs: StoredPrograms,
    hidden_presets: Schema.Array(Schema.String),
  }),
])

/** What `programs/<slug>.json` holds: her Programas, in her order, and
 * the fixed ones she hid, by name. */
interface Own {
  readonly programs: ReadonlyArray<Preset>
  readonly hidden: ReadonlyArray<string>
}

const NOTHING: Own = { programs: [], hidden: [] }

const refuseUsage: Refuse = (name, why) =>
  engineError('invalid_usage', `Programa '${name}': ${why}`)

const refuseStored =
  (slug: string): Refuse =>
  (name, why) =>
    engineError('invalid_data', `${pathOf(slug)} ['${name}']: ${why}`)

/** Whose Programas: `viewer` when given, else the request's Dono. */
const viewerOf = (viewer: string | null | undefined) =>
  Effect.gen(function* () {
    if (viewer !== undefined) return viewer
    const owner = yield* Owner
    if (owner !== null) return owner
    return yield* (yield* Sqlite).read(ownerOf)
  })

/** What a `programs/<slug>.json` text holds. */
const parseOwn = (slug: string, text: string) =>
  Effect.gen(function* () {
    const invalid = (why: string) =>
      engineError('invalid_data', `${pathOf(slug)}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    const stored = yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
    const [list, hidden] =
      'programs' in stored
        ? [stored.programs, stored.hidden_presets]
        : [stored, []]
    const programs = yield* Effect.forEach(list, ({ name, ...value }) =>
      typeof name === 'string'
        ? presetOf(name, value, refuseStored(slug))
        : Effect.fail(invalid('um Programa sem nome')),
    )
    return { programs, hidden } satisfies Own
  })

/** Her file as saved; nothing without one. */
const readOwn = (
  slug: string,
): Effect.Effect<Own, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(pathOf(slug))
    return text === null ? NOTHING : yield* parseOwn(slug, text)
  })

const keysOf = (names: ReadonlyArray<string>) => new Set(names.map(keyOf))

/** What a package's Programas (#642) add to hers: the ones whose name
 * (folded) none of hers has, after hers. One named as a fixed Programa
 * comes in as her version of it (#1154), unless she hid that one; what the
 * package hid stays out. `file` is her new `programs/<slug>.json`, null
 * when none is added. */
export const mergedPrograms = (slug: string, from: string, text: string) =>
  Effect.gen(function* () {
    const { programs: incoming } = yield* parseOwn(from, text)
    const own = yield* readOwn(slug)
    const taken = keysOf([...own.programs.map((p) => p.name), ...own.hidden])
    const added: Preset[] = []
    for (const preset of incoming) {
      if (taken.has(keyOf(preset.name))) continue
      taken.add(keyOf(preset.name))
      added.push(preset)
    }
    return {
      path: pathOf(slug),
      file:
        added.length > 0
          ? fileOf({ ...own, programs: [...own.programs, ...added] })
          : null,
      added: added.length,
      kept: incoming.length - added.length,
    }
  })

/** The fixed Programas, then the viewer's own (#634). Her version of a
 * fixed one stands in its place (`overrides`), and one she hid is left out
 * (#1154). `viewer` is a Pessoa's slug, or null for only the fixed ones;
 * the request's Dono when absent. */
export const presets = (options: { readonly viewer?: string | null } = {}) =>
  Effect.gen(function* () {
    const fixed = yield* readPresets
    const viewer = yield* viewerOf(options.viewer)
    const own = viewer === null ? NOTHING : yield* readOwn(viewer)
    const hers = new Map(own.programs.map((p) => [keyOf(p.name), p]))
    const hidden = keysOf(own.hidden)
    const fixedKeys = keysOf(fixed.map((p) => p.name))
    return [
      ...fixed.flatMap((preset): ListedPreset[] => {
        const mine = hers.get(keyOf(preset.name))
        if (mine !== undefined) return [{ ...mine, own: true, overrides: true }]
        return hidden.has(keyOf(preset.name)) ? [] : [{ ...preset, own: false }]
      }),
      ...own.programs
        .filter((preset) => !fixedKeys.has(keyOf(preset.name)))
        .map((preset) => ({ ...preset, own: true })),
    ] satisfies ReadonlyArray<ListedPreset>
  })

/** The fixed Programas the viewer changed (#1154), by the fixed one's
 * name, in `presets.toml`'s order: the ones she has her own version of and
 * the ones she hid. "Restaurar padrões" is offered when there is any. */
export const programChanges = (
  options: { readonly viewer?: string | null } = {},
) =>
  Effect.gen(function* () {
    const fixed = yield* readPresets
    const viewer = yield* viewerOf(options.viewer)
    const own = viewer === null ? NOTHING : yield* readOwn(viewer)
    return changesOf(fixed, own)
  })

const changesOf = (fixed: ReadonlyArray<Preset>, own: Own) => {
  const hers = keysOf(own.programs.map((p) => p.name))
  const hidden = keysOf(own.hidden)
  const names = (keys: ReadonlySet<string>, but?: ReadonlySet<string>) =>
    fixed
      .map((p) => p.name)
      .filter((name) => keys.has(keyOf(name)) && !but?.has(keyOf(name)))
  return { overridden: names(hers), hidden: names(hidden, hers) }
}

const unknownProgram = (name: string) =>
  engineError('unknown_program', `Programa desconhecido: ${name}`)

/** The Programa named `name` (folded) that the viewer may use. */
const findPreset = (name: string, viewer?: string | null) =>
  Effect.gen(function* () {
    const key = keyOf(name)
    const found = (yield* presets({ viewer })).find(
      (preset) => keyOf(preset.name) === key,
    )
    return found ?? (yield* unknownProgram(name))
  })

/** `request` over Programa `name`'s fields: a Clima list joined to the
 * Programa's, any other field the request's when it has one. Fails with
 * `unknown_program` when the Dono has no such Programa. */
export const withProgram = <R extends Pick<PresetFields, 'moods' | 'noMoods'>>(
  name: string,
  request: R,
) =>
  Effect.map(findPreset(name), ({ fields }): R => {
    const joined = (key: 'moods' | 'noMoods') => {
      const mine = fields[key]
      const asked = request[key]
      return mine && asked ? { [key]: [...new Set([...mine, ...asked])] } : {}
    }
    return {
      ...fields,
      ...request,
      ...joined('moods'),
      ...joined('noMoods'),
    } as R
  })

/** A name as said, one space between words; refused when empty or too
 * long. */
const nameOf = (said: string) => {
  const name = pyJoinWords(said)
  if (keyOf(name) === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'o Programa precisa de um nome',
        'name_required',
      ),
    )
  if (Array.from(name).length > NAME_MAX_LENGTH)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o nome do Programa tem mais de ${NAME_MAX_LENGTH} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(name)
}

/** The fields with the keys of `presets.toml`. */
const tomlOf = (fields: PresetFields): Record<string, unknown> =>
  Object.fromEntries(presetToml(fields))

/** The file's text: her list alone while she hid nothing. */
const fileOf = (own: Own) => {
  const programs = own.programs.map((preset) => ({
    name: preset.name,
    ...tomlOf(preset.fields),
  }))
  return `${JSON.stringify(own.hidden.length === 0 ? programs : { programs, hidden_presets: own.hidden }, null, 2)}\n`
}

/** The request's Dono, who owns what is saved; none is `invalid_usage`. */
const ownerSlug = viewerOf(undefined).pipe(
  Effect.filterOrFail(
    (slug): slug is string => slug !== null,
    () => engineError('invalid_usage', 'só um Dono tem Programas próprios'),
  ),
)

export interface ProgramSaveInput {
  readonly author?: Author
  readonly name: string
  readonly fields: PresetFields
  /** The name of hers it replaces (a rename or an edit), in its place. */
  readonly previous?: string
}

/** Her list with `preset` in: in the place of `previous`, or at the end.
 * A `previous` that is a fixed Programa she sees (`fixed`) and has no
 * version of is edited for the first time: hers goes at the end. */
const placed = (
  own: ReadonlyArray<Preset>,
  preset: Preset,
  previous: string | undefined,
  fixed: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    if (previous === undefined) return [...own, preset]
    const at = own.findIndex((p) => keyOf(p.name) === keyOf(previous))
    if (at >= 0) return own.map((p, i) => (i === at ? preset : p))
    if (fixed.has(keyOf(previous))) return [...own, preset]
    return yield* unknownProgram(previous)
  })

/** Refuses a name another Programa of hers already has. */
const checkFree = (
  name: string,
  taken: ReadonlyArray<Preset>,
  previous: string | undefined,
) => {
  const key = keyOf(name)
  const clash = taken.find(
    (p) =>
      keyOf(p.name) === key &&
      (previous === undefined || keyOf(p.name) !== keyOf(previous)),
  )
  return clash === undefined
    ? Effect.void
    : Effect.fail(
        engineError(
          'invalid_usage',
          `já existe o Programa ${clash.name}`,
          'program_name_taken',
        ),
      )
}

/** Saves a Programa of the request's Dono (#634): its Climas and
 * Restrições are checked as a request's would be. Under a fixed
 * Programa's name it is her version of that one, shown again if she had
 * hidden it; saved over a fixed one (`previous`) under another name, it
 * hides the fixed one: for her, it was renamed (#1154). */
export const programSave = (input: ProgramSaveInput) =>
  Effect.gen(function* () {
    const name = yield* nameOf(input.name)
    const value = tomlOf(input.fields)
    if (Object.keys(value).length === 0)
      return yield* engineError(
        'invalid_usage',
        'o Programa precisa de um Clima ou de uma Restrição',
        'empty_program',
      )
    const preset = yield* presetOf(name, value, refuseUsage)
    const slug = yield* ownerSlug
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `programa ${slug}: ${name}`,
      },
      () =>
        Effect.gen(function* () {
          const own = yield* readOwn(slug)
          const fixed = yield* readPresets
          const key = keyOf(name)
          const hiddenNow = keysOf(own.hidden)
          const fixedSeen = keysOf(
            fixed.map((p) => p.name).filter((n) => !hiddenNow.has(keyOf(n))),
          )
          yield* checkFree(name, own.programs, input.previous)
          const programs = yield* placed(
            own.programs,
            preset,
            input.previous,
            fixedSeen,
          )
          const left = fixed.find(
            (p) =>
              input.previous !== undefined &&
              keyOf(p.name) === keyOf(input.previous) &&
              keyOf(p.name) !== key,
          )
          const hidden = [
            ...own.hidden.filter((n) => keyOf(n) !== key),
            ...(left !== undefined && !hiddenNow.has(keyOf(left.name))
              ? [left.name]
              : []),
          ]
          yield* store.write(pathOf(slug), fileOf({ programs, hidden }))
          return {
            ...preset,
            own: true,
            ...(fixed.some((p) => keyOf(p.name) === key) && {
              overrides: true as const,
            }),
          } satisfies ListedPreset
        }),
    )
  })

/** Writes her file, or takes it out once it holds nothing. */
const writeOwn = (slug: string, own: Own) =>
  Effect.gen(function* () {
    const data = yield* DataStore
    yield* own.programs.length === 0 && own.hidden.length === 0
      ? data.remove(pathOf(slug))
      : data.write(pathOf(slug), fileOf(own))
  })

/** Removes a Programa of the request's Dono, by its name (folded). A
 * fixed one, or her version of it, is hidden for her (#1154). */
export const programRemove = (input: {
  readonly author?: Author
  readonly name: string
}) =>
  Effect.gen(function* () {
    const slug = yield* ownerSlug
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `programa ${slug}: tirar ${input.name}`,
      },
      () =>
        Effect.gen(function* () {
          const own = yield* readOwn(slug)
          const key = keyOf(input.name)
          const mine = own.programs.find((p) => keyOf(p.name) === key)
          const fixed = keysOf(own.hidden).has(key)
            ? undefined
            : (yield* readPresets).find((p) => keyOf(p.name) === key)
          const gone = mine ?? fixed
          if (gone === undefined) return yield* unknownProgram(input.name)
          yield* writeOwn(slug, {
            programs: own.programs.filter((p) => p !== mine),
            hidden:
              fixed === undefined ? own.hidden : [...own.hidden, fixed.name],
          })
          return { removed: gone.name }
        }),
    )
  })

/** "Restaurar padrões" (#1154): takes out the request's Dono's versions
 * of the fixed Programas and shows the ones she hid. Gives the fixed ones
 * it brought back, in `presets.toml`'s order; none changes nothing. */
export const programRestore = (input: { readonly author?: Author } = {}) =>
  Effect.gen(function* () {
    const slug = yield* ownerSlug
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `programa ${slug}: restaurar padrões`,
      },
      () =>
        Effect.gen(function* () {
          const own = yield* readOwn(slug)
          const fixed = yield* readPresets
          const { overridden, hidden } = changesOf(fixed, own)
          const restored = fixed
            .map((p) => p.name)
            .filter((n) => overridden.includes(n) || hidden.includes(n))
          if (own.hidden.length === 0 && overridden.length === 0)
            return { restored }
          const fixedKeys = keysOf(fixed.map((p) => p.name))
          yield* writeOwn(slug, {
            programs: own.programs.filter((p) => !fixedKeys.has(keyOf(p.name))),
            hidden: [],
          })
          return { restored }
        }),
    )
  })
