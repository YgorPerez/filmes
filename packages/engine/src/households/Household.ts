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
//     list:
//     - {film: tt9000301, added_by: iara, added_on: 2026-11-20}
//     ---
//
// `list` is the Lista da Casa (#502), the films the Casa wants to see, in
// the order they went in; it is written only when it has a film.
//
// The keys this version does not know (the defaults, services and list of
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
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const HOUSEHOLDS_FOLDER = 'households'

export const householdFile = (slug: string): string =>
  `${HOUSEHOLDS_FOLDER}/${slug}.md`

/** A film on the Lista da Casa: who put it there, and when. */
export interface HouseholdListEntry {
  /** The IMDb id. */
  readonly film: string
  /** Her slug. */
  readonly addedBy: string
  /** `YYYY-MM-DD`. */
  readonly addedOn: string
}

export interface Household {
  readonly slug: string
  readonly name: string
  /** Pessoa slugs, in the order they came in. */
  readonly members: readonly string[]
  /** The Dono who created it. */
  readonly createdBy: string
  /** `YYYY-MM-DD`. */
  readonly createdOn: string
  /** The Lista da Casa (#502), in the order the films went in. */
  readonly list: readonly HouseholdListEntry[]
  /** The frontmatter keys this version does not read, kept for the
   * next write. */
  readonly rest: YamlMapping
}

const KNOWN = new Set(['name', 'members', 'created_by', 'created_on', 'list'])

const invalid = (message: string) => engineError('invalid_data', message)

const text = (value: YamlValue | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

const dateText = (value: YamlValue | undefined): string | null =>
  value !== undefined && isPyDate(value) ? pyStrValue(value) : text(value)

/** An entry of `list`, or null when it is not one. */
const listEntry = (value: YamlValue): HouseholdListEntry | null => {
  if (!isMapping(value)) return null
  const film = text(value.get('film'))
  const addedBy = text(value.get('added_by'))
  const addedOn = dateText(value.get('added_on'))
  return film === null || addedBy === null || addedOn === null
    ? null
    : { film, addedBy, addedOn }
}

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
    const list = frontmatter.get('list') ?? []
    const entries = isSequence(list) ? list.map(listEntry) : [null]
    if (entries.some((e) => e === null))
      return yield* invalid(
        `${file}: list precisa ser uma lista de {film, added_by, added_on}: ${pyReprValue(list)}`,
      )
    return {
      slug,
      name,
      members: members.map(pyStrValue),
      createdBy,
      createdOn: pyStrValue(createdOn),
      list: entries.filter((e): e is HouseholdListEntry => e !== null),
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
          ...(household.list.length > 0
            ? [
                [
                  'list',
                  household.list.map(
                    (e) =>
                      new Map<string, YamlValue>([
                        ['film', e.film],
                        ['added_by', e.addedBy],
                        ['added_on', pyDate(e.addedOn)],
                      ]),
                  ),
                ] as const,
              ]
            : []),
          ...household.rest,
        ]),
      ),
    ),
  )
