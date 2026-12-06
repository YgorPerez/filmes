// A Casa (`Household`, #485): a named group of Pessoas that lasts between
// Sessions. Its document is `households/<slug>.md` in filmes-dados, only
// frontmatter, read and written through `DataStore`:
//
//     ---
//     name: Casa do Bruno
//     members:
//     - bruno
//     - iara
//     created_by: bruno
//     created_on: 2026-11-01
//     defaults:
//       moods: [leve]
//       no_sad: true
//     ---
//
// `defaults` (#489) are the Programa fields of `presets.toml`, with its
// keys, that a Session started from the Casa takes; absent when there are
// none. The keys this version does not know (the services and list of
// later tickets) are kept as they are and written back after these.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { formatMarkdown, parseMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isPyDate,
  isSequence,
  pyDate,
  pyReprValue,
  pyStrValue,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { pyInt } from '../compat/fact-id.ts'
import {
  decodePresetToml,
  presetToml,
  type PresetFields,
} from '../recommendation/presets.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const HOUSEHOLDS_FOLDER = 'households'

export const householdFile = (slug: string): string =>
  `${HOUSEHOLDS_FOLDER}/${slug}.md`

export interface Household {
  readonly slug: string
  readonly name: string
  /** Pessoa slugs, in the order they came in. */
  readonly members: readonly string[]
  /** The Dono who created it. */
  readonly createdBy: string
  /** `YYYY-MM-DD`. */
  readonly createdOn: string
  /** What a Session started from the Casa takes (#489). */
  readonly defaults: PresetFields
  /** The frontmatter keys this version does not read, kept for the
   * next write. */
  readonly rest: YamlMapping
}

const KNOWN = new Set([
  'name',
  'members',
  'created_by',
  'created_on',
  'defaults',
])

const invalid = (message: string) => engineError('invalid_data', message)

const text = (value: YamlValue | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

/** The Casa of a document's text; `file` names it in the errors. */
const decodeHousehold = (
  slug: string,
  file: string,
  content: string,
): Effect.Effect<Household, EngineError> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* parseMarkdown(file, content)
    if (!isMapping(frontmatter))
      return yield* invalid(`${file}: a Casa precisa de um frontmatter`)
    const name = text(frontmatter.get('name'))
    const createdBy = text(frontmatter.get('created_by'))
    const createdOn = frontmatter.get('created_on')
    const members = frontmatter.get('members') ?? []
    if (name === null || createdBy === null)
      return yield* invalid(`${file}: a Casa precisa de name e created_by`)
    if (createdOn === undefined || !(isPyDate(createdOn) || text(createdOn)))
      return yield* invalid(`${file}: created_on inválido`)
    if (!isSequence(members) || !members.every((m) => text(m) !== null))
      return yield* invalid(
        `${file}: members precisa ser uma lista de slugs: ${pyReprValue(members)}`,
      )
    const defaults = frontmatter.get('defaults') ?? new Map()
    if (!isMapping(defaults))
      return yield* invalid(`${file}: defaults precisa ser um mapa`)
    return {
      slug,
      name,
      members: members.map(pyStrValue),
      createdBy,
      createdOn: pyStrValue(createdOn),
      defaults: yield* decodePresetToml(yamlToJson(defaults), (why) =>
        invalid(`${file}: defaults: ${why}`),
      ),
      rest: new Map([...frontmatter].filter(([key]) => !KNOWN.has(key))),
    }
  })

/** The Casa of a slug, or null when there is none. */
export const readHouseholdFile = (
  slug: string,
): Effect.Effect<Household | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null
    const store = yield* DataStore
    const content = yield* store.read(householdFile(slug))
    if (content === null) return null
    return yield* decodeHousehold(
      slug,
      yield* store.locate(householdFile(slug)),
      content.replace(/\r\n?/g, '\n'),
    )
  })

/** Every Casa, by slug. */
export const readHouseholds: Effect.Effect<
  readonly Household[],
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  const prefix = `${HOUSEHOLDS_FOLDER}/`
  const slugs = (yield* store.list(HOUSEHOLDS_FOLDER))
    .filter(
      (path) =>
        path.endsWith('.md') && !path.slice(prefix.length).includes('/'),
    )
    .map((path) => path.slice(prefix.length, -'.md'.length))
  const found = yield* Effect.forEach(slugs, readHouseholdFile)
  return found.filter((h): h is Household => h !== null)
})

/** A default as YAML: a number is an int (minutes, years, an age). */
const defaultYaml = (value: unknown): YamlValue =>
  typeof value === 'number'
    ? pyInt(value)
    : Array.isArray(value)
      ? value.map(String)
      : (value as string | boolean)

/** The `defaults:` entry, none when the Casa has none. */
const defaultsEntry = (
  defaults: PresetFields,
): ReadonlyArray<readonly [string, YamlValue]> => {
  const entries = presetToml(defaults).map(
    ([key, value]) => [key, defaultYaml(value)] as const,
  )
  return entries.length === 0 ? [] : [['defaults', new Map(entries)]]
}

/** Writes the Casa's document. */
export const writeHousehold = (
  household: Household,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      householdFile(household.slug),
      formatMarkdown(
        new Map<string, YamlValue>([
          ['name', household.name],
          ['members', [...household.members]],
          ['created_by', household.createdBy],
          ['created_on', pyDate(household.createdOn)],
          ...defaultsEntry(household.defaults),
          ...household.rest,
        ]),
      ),
    ),
  )
