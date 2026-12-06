// Programa pessoal [personal preset] (#634): a Pessoa's own named
// Programas, with the keys of `presets.toml`, in filmes-dados as
// `programs/<slug>.json` (a list, in the order she saved them). They behave
// as the fixed ones: chosen, they go under what the request says, and the
// Session never records them. Only she sees them: listed after the fixed
// ones, read by the Leitura do pedido when she is the Dono, applied by name.
// A name equal, folded, to a fixed one or to another of hers is refused.

import { Effect, Schema } from 'effect'
import { pyJoinWords } from '../compat/text.ts'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import { phraseOf } from '../reading/words.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Owner, ownerOf } from '../runtime/Owner.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  PRESET_KEYS,
  presetOf,
  readPresets,
  type ListedPreset,
  type Preset,
  type PresetFields,
  type Refuse,
} from './presets.ts'

/** The most letters a Programa's name has. */
const NAME_MAX_LENGTH = 40

const pathOf = (slug: string) => `programs/${slug}.json`

/** A name as compared: no case, no accent, only its words. */
const keyOf = (name: string) => phraseOf(name).join(' ')

const Stored = Schema.Array(Schema.Record(Schema.String, Schema.Unknown))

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

/** The Programas of a `programs/<slug>.json` text, in its order. */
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
    return yield* Effect.forEach(stored, ({ name, ...value }) =>
      typeof name === 'string'
        ? presetOf(name, value, refuseStored(slug))
        : Effect.fail(invalid('um Programa sem nome')),
    )
  })

/** Her Programas as saved, in her order; none without a file. */
const readOwn = (
  slug: string,
): Effect.Effect<ReadonlyArray<Preset>, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(pathOf(slug))
    return text === null ? [] : yield* parseOwn(slug, text)
  })

/** What a package's Programas (#642) add to hers: the ones whose name
 * (folded) no fixed Programa nor one of hers has, after hers. `file` is
 * her new `programs/<slug>.json`, null when none is added. */
export const mergedPrograms = (slug: string, from: string, text: string) =>
  Effect.gen(function* () {
    const incoming = yield* parseOwn(from, text)
    const own = yield* readOwn(slug)
    const taken = new Set(
      [...(yield* readPresets), ...own].map((p) => keyOf(p.name)),
    )
    const added: Preset[] = []
    for (const preset of incoming) {
      if (taken.has(keyOf(preset.name))) continue
      taken.add(keyOf(preset.name))
      added.push(preset)
    }
    return {
      path: pathOf(slug),
      file: added.length > 0 ? fileOf([...own, ...added]) : null,
      added: added.length,
      kept: incoming.length - added.length,
    }
  })

/** The fixed Programas, then the viewer's own (#634). `viewer` is a
 * Pessoa's slug, or null for only the fixed ones; the request's Dono when
 * absent. */
export const presets = (options: { readonly viewer?: string | null } = {}) =>
  Effect.gen(function* () {
    const fixed = yield* readPresets
    const viewer = yield* viewerOf(options.viewer)
    const own = viewer === null ? [] : yield* readOwn(viewer)
    return [
      ...fixed.map((preset) => ({ ...preset, own: false })),
      ...own.map((preset) => ({ ...preset, own: true })),
    ] satisfies ReadonlyArray<ListedPreset>
  })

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
export const withProgram = <R extends PresetFields>(name: string, request: R) =>
  Effect.map(findPreset(name), ({ fields }): R => {
    const joined = (key: 'moods' | 'noMoods') => {
      const mine = fields[key]
      const asked = request[key]
      return mine && asked ? { [key]: [...new Set([...mine, ...asked])] } : {}
    }
    return { ...fields, ...request, ...joined('moods'), ...joined('noMoods') }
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
  Object.fromEntries(
    Object.entries(PRESET_KEYS).flatMap(([field, key]) => {
      const value = fields[field as keyof PresetFields]
      return value === undefined ? [] : [[key, value]]
    }),
  )

const fileOf = (own: ReadonlyArray<Preset>) =>
  `${JSON.stringify(
    own.map((preset) => ({ name: preset.name, ...tomlOf(preset.fields) })),
    null,
    2,
  )}\n`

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

/** Her list with `preset` in: in the place of `previous`, or at the end. */
const placed = (
  own: ReadonlyArray<Preset>,
  preset: Preset,
  previous: string | undefined,
) =>
  Effect.gen(function* () {
    if (previous === undefined) return [...own, preset]
    const at = own.findIndex((p) => keyOf(p.name) === keyOf(previous))
    if (at < 0) return yield* unknownProgram(previous)
    return own.map((p, i) => (i === at ? preset : p))
  })

/** Refuses a name some other Programa she sees already has. */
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
 * Restrições are checked as a request's would be. */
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
          yield* checkFree(name, [...fixed, ...own], input.previous)
          const list = yield* placed(own, preset, input.previous)
          yield* store.write(pathOf(slug), fileOf(list))
          return { ...preset, own: true } satisfies ListedPreset
        }),
    )
  })

/** Removes a Programa of the request's Dono, by its name (folded). */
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
          const gone = own.find((p) => keyOf(p.name) === keyOf(input.name))
          if (gone === undefined) return yield* unknownProgram(input.name)
          const rest = own.filter((p) => p !== gone)
          yield* rest.length === 0
            ? store.remove(pathOf(slug))
            : store.write(pathOf(slug), fileOf(rest))
          return { removed: gone.name }
        }),
    )
  })
