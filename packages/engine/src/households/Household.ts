import { Effect, Result } from 'effect'
import { pyInt } from '../compat/text.ts'
import {
  DataStore,
  eraseHouseholds,
  eraseWithin,
  namesSlug,
} from '../data/DataStore.ts'
import { collectionFile, householdOffersFile } from './collection-file.ts'
import {
  formatMarkdown,
  parseMarkdown,
  isMapping,
  isPyDate,
  isPyInt,
  isSequence,
  pyDate,
  pyReprValue,
  pyStrValue,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  decodePresetToml,
  presetToml,
  type PresetFields,
} from '../recommendation/programs.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

// A Casa (`Household`, #485): a named group of Pessoas that lasts between Sessions. Its document is
// `households/<slug>.md` in filmes-dados, only frontmatter, read and written through `DataStore`:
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
//       panel:
//         popularity: 4
//     services: [8, 307]
//     list:
//     - {film: tt9000301, added_by: iara, added_on: 2026-11-20}
//     episodes:
//     - {show: tt9050701, episode: tt9050712, date: 2026-11-20, source: Sessão 2026-11-20-bruno}
//     - {show: tt9050701, episode: tt9050713, date: 2026-11-21, source: pela Casa, by: iara}
//     arrivals: {tt9000105: 2026-11-28}
//     tv_devices:
//       3f2a9c0d1e4b5a68: {hash: <sha-256 of the device token>, paired_on: 2026-11-20}
//     newcomers: {iara: bruno}
//     ---
//
// `defaults` (#489) are the Programa fields of `presets.toml`, with its keys, the Painel's steps off the default
// too (#505), that a Session started from the Casa takes; absent when there are none. `services` are its Serviços
// (#494), TMDB provider ids, absent with none. `list` is the Lista da Casa (#502), the films the Casa wants to see,
// in the order they went in; it is written only when it has a film. `episodes` is where the Casa stopped in each
// Série de TV (#526, `episodes.ts`): one entry per night watched with every member, or marked "pela Casa", in the
// order they came; written only when it has one. `arrivals` (#657) are the films the Chegou already told the Casa
// about, with the day: once per film and Casa, ever. `tv_devices` (#1810, ADR 0014) are its paired Finder TVs by
// public id: the SHA-256 of each device token, receiver permission and pairing day, kept with the other keys in `rest`. `newcomers` (#3671), there
// too, are who was put in the Casa and not told yet, with who did it. The keys this version does not know are kept as they are and
// written back after these.

const HOUSEHOLDS_FOLDER = 'households'

const householdFile = (slug: string): string =>
  `${HOUSEHOLDS_FOLDER}/${slug}.md`

/** Every document of the Casa. */
const householdFiles = (slug: string): readonly string[] => [
  householdFile(slug),
  collectionFile(slug),
  householdOffersFile(slug),
]

/** The key in `rest` that tells this membership from an earlier one. */
export const membership = (person: string) => 'membership_' + person

/** Which membership hers is now: '' for who created the Casa. */
export const membershipOf = (h: Household, person: string) => {
  const value = h.rest.get(membership(person))
  return typeof value === 'string' ? value : ''
}

const NEWCOMERS = 'newcomers'

/** Who someone else put in the Casa and was not told yet (#3671), with who
 * did: the Aviso takes them. */
export const newcomersOf = (h: Household): ReadonlyMap<string, string> => {
  const kept = h.rest.get(NEWCOMERS)
  return new Map(
    isMapping(kept)
      ? [...kept].map(([slug, by]) => [pyStrValue(slug), pyStrValue(by)])
      : [],
  )
}

export const withNewcomers = (
  h: Household,
  newcomers: ReadonlyMap<string, string>,
): Household => {
  const rest = new Map(h.rest)
  if (newcomers.size === 0) rest.delete(NEWCOMERS)
  else rest.set(NEWCOMERS, new Map(newcomers))
  return { ...h, rest }
}

/** A film on the Lista da Casa: who put it there, and when. */
interface HouseholdListEntry {
  /** The IMDb id. */
  readonly film: string
  /** Her slug. */
  readonly addedBy: string
  /** `YYYY-MM-DD`. */
  readonly addedOn: string
}

/** An episode the Casa watched together (#526): a show Sessão with every
 * member (`source` is the Sessão's Fonte), or a marking "pela Casa" (`by`
 * is the member who marked it). */
export interface HouseholdEpisode {
  /** The Série de TV (tt...). */
  readonly show: string
  /** The furthest episode of that night or marking (tt...). */
  readonly episode: string
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly source: string
  readonly by: string | null
}

/** The Fonte of a marking made for the whole Casa. */
export const BY_HOUSEHOLD = 'pela Casa'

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
  /** Its Serviços (#494): TMDB provider ids, in the order they were set. */
  readonly services: readonly number[]
  /** The Lista da Casa (#502), in the order the films went in. */
  readonly list: readonly HouseholdListEntry[]
  /** Where the Casa stopped in each show (#526), in the order they came. */
  readonly episodes: readonly HouseholdEpisode[]
  /** The films the Chegou told it about (#657), with the day. */
  readonly arrivals: ReadonlyMap<string, string>
  /** The frontmatter keys this version does not read, kept for the
   * next write. */
  readonly rest: YamlMapping
}

/** Keys no version reads any more, dropped at the next write: the mark of
 * an activated Real-Debrid key (#3447). */
const RETIRED: ReadonlySet<string> = new Set(['torrentio'])

const KNOWN = new Set([
  'name',
  'members',
  'created_by',
  'created_on',
  'defaults',
  'services',
  'list',
  'episodes',
  'arrivals',
])

const invalid = (message: string) => engineError('invalid_data', message)

const text = (value: YamlValue | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

const dateText = (value: YamlValue | undefined): string | null =>
  value !== undefined && isPyDate(value) ? pyStrValue(value) : text(value)

/** A remote the TV remembers (#3035), by the phone's device id or the
 * browser's (`isBrowserRemote`): who connected it, and the day. */
export interface RemoteGrant {
  readonly person: string
  readonly addedOn: string
}

/** The id of a browser signed in to the site (#3040), which has no grant in
 * the Casa: the app gives one to each login (ADR 0014), from
 * the start of its hash. */
export const browserRemoteId = (loginHash: string) =>
  'browser-' + loginHash.slice(0, 16)
export const isBrowserRemote = (id: string) => /^browser-[\w-]{16}$/.test(id)
/** The start of the login's hash that the id holds. */
export const browserLogin = (id: string) => id.slice('browser-'.length)

/** A paired device (#1810): the SHA-256 of its device token and the pairing
 * day. `target`: it said it is a TV. `remotes`: the phones and
 * browsers a TV remembers. */
export interface TvGrant {
  readonly name?: string
  readonly shared: boolean
  readonly target: boolean
  readonly hash: string
  readonly pairedOn: string
  /** The last day it opened (#3204); absent before it was recorded. */
  readonly usedOn?: string
  /** The hash of what tells one phone from another (#3204), so the same one
   * entering again replaces this entry. Never shown. */
  readonly installation?: string
  readonly remotes: ReadonlyMap<string, RemoteGrant>
}

/** The page of a TV's own browser (#4024), and no app, is told by its id: a
 * version from before it writes the TVs again with the fields it knows and
 * keeps the ids, so a rollback does not make it an app (#4020). */
export const webTvId = (id: string) => 'web-' + id
export const isWebTv = (id: string) => id.startsWith('web-')

function remoteGrants(value: YamlValue | undefined) {
  const remotes = new Map<string, RemoteGrant>()
  for (const [id, item] of isMapping(value) ? value : []) {
    if (!isMapping(item)) continue
    const person = text(item.get('person'))
    const addedOn = dateText(item.get('added_on'))
    if (person && addedOn) remotes.set(id, { person, addedOn })
  }
  return remotes
}

/** The Casa's paired TVs by public id. Removing the Casa removes them,
 * even when a new Casa later takes the same slug. */
export function tvGrants(h: Household): Map<string, TvGrant> {
  const saved = h.rest.get('tv_devices')
  const grants = new Map<string, TvGrant>()
  for (const [id, item] of isMapping(saved) ? saved : []) {
    const hash = isMapping(item) ? text(item.get('hash')) : null
    const pairedOn = isMapping(item) ? dateText(item.get('paired_on')) : null
    if (hash && pairedOn)
      grants.set(id, {
        hash,
        pairedOn,
        name: isMapping(item)
          ? (text(item.get('name')) ?? undefined)
          : undefined,
        shared: isMapping(item) && item.get('shared') === true,
        target: isMapping(item) && item.get('target') === true,
        usedOn: isMapping(item)
          ? (dateText(item.get('used_on')) ?? undefined)
          : undefined,
        installation: isMapping(item)
          ? (text(item.get('installation')) ?? undefined)
          : undefined,
        remotes: remoteGrants(
          isMapping(item) ? item.get('remotes') : undefined,
        ),
      })
  }
  return grants
}

/** The remotes `grant` keeps: the ones still in the Casa, brought by someone
 * who still is. */
const keptRemotes = (
  h: Household,
  grants: ReadonlyMap<string, TvGrant>,
  grant: TvGrant,
) =>
  [...grant.remotes].filter(
    ([id, { person }]) =>
      (grants.has(id) || isBrowserRemote(id)) && h.members.includes(person),
  )

const remotesYaml = (
  remotes: readonly (readonly [string, RemoteGrant])[],
): [string, YamlValue][] =>
  remotes.length === 0
    ? []
    : [
        [
          'remotes',
          new Map(
            remotes.map(([id, { person, addedOn }]) => [
              id,
              new Map<string, YamlValue>([
                ['person', person],
                ['added_on', pyDate(addedOn)],
              ]),
            ]),
          ),
        ],
      ]

/** The Casa with these TVs, for `writeHousehold`. Every way out of the Casa
 * writes through here, so each one forgets the remotes that left. */
export function withTvGrants(
  h: Household,
  grants: ReadonlyMap<string, TvGrant>,
): Household {
  const rest = new Map(h.rest)
  if (grants.size === 0) rest.delete('tv_devices')
  else
    rest.set(
      'tv_devices',
      new Map(
        [...grants].map(([id, g]) => [
          id,
          new Map<string, YamlValue>([
            ['hash', g.hash],
            ...(g.name ? [['name', g.name] as [string, string]] : []),
            ['target', g.target],
            ['shared', g.shared],
            ['paired_on', pyDate(g.pairedOn)],
            ...(g.usedOn
              ? [['used_on', pyDate(g.usedOn)] as [string, YamlValue]]
              : []),
            ...(g.installation
              ? [['installation', g.installation] as [string, YamlValue]]
              : []),
            ...remotesYaml(keptRemotes(h, grants, g)),
          ]),
        ]),
      ),
    )
  return { ...h, rest }
}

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

/** An entry of `episodes`, or null when it is not one. */
const episodeEntry = (value: YamlValue): HouseholdEpisode | null => {
  if (!isMapping(value)) return null
  const show = text(value.get('show'))
  const episode = text(value.get('episode'))
  const date = dateText(value.get('date'))
  const source = text(value.get('source'))
  return show === null || episode === null || date === null || source === null
    ? null
    : { show, episode, date, source, by: text(value.get('by')) }
}

/** The entries of a list key (`list`, `episodes`), each read by `entry`;
 * one that is not an entry refuses the document. */
const entriesOf = <T>(
  file: string,
  frontmatter: YamlMapping,
  key: string,
  entry: (value: YamlValue) => T | null,
  shape: string,
): Effect.Effect<T[], EngineError> => {
  const value = frontmatter.get(key) ?? []
  const read = isSequence(value) ? value.map(entry) : [null]
  const entries = read.filter((e): e is T => e !== null)
  return entries.length === read.length
    ? Effect.succeed(entries)
    : invalid(
        `${file}: ${key} precisa ser uma lista de ${shape}: ${pyReprValue(value)}`,
      )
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
    const defaults = frontmatter.get('defaults') ?? new Map()
    if (!isMapping(defaults))
      return yield* invalid(`${file}: defaults precisa ser um mapa`)
    const ids = yield* serviceIds(file, frontmatter)
    const list = yield* entriesOf(
      file,
      frontmatter,
      'list',
      listEntry,
      '{film, added_by, added_on}',
    )
    const episodes = yield* entriesOf(
      file,
      frontmatter,
      'episodes',
      episodeEntry,
      '{show, episode, date, source}',
    )
    const arrivals = frontmatter.get('arrivals') ?? new Map()
    if (!isMapping(arrivals))
      return yield* invalid(`${file}: arrivals precisa ser um mapa`)
    return {
      slug,
      name,
      members: members.map(pyStrValue),
      createdBy,
      createdOn: pyStrValue(createdOn),
      defaults: yield* decodePresetToml(yamlToJson(defaults), (why) =>
        invalid(`${file}: defaults: ${why}`),
      ),
      services: ids,
      list,
      episodes,
      arrivals: new Map(
        [...arrivals].map(([film, day]) => [film, pyStrValue(day)]),
      ),
      rest: new Map(
        [...frontmatter].filter(
          ([key]) => !KNOWN.has(key) && !RETIRED.has(key),
        ),
      ),
    }
  })

const serviceIds = Effect.fnUntraced(function* (
  file: string,
  frontmatter: YamlMapping,
) {
  const services = frontmatter.get('services') ?? []
  const ids = isSequence(services)
    ? services.flatMap((s) =>
        isPyInt(s) && typeof s.int === 'number' ? [s.int] : [],
      )
    : []
  if (!isSequence(services) || ids.length !== services.length)
    return yield* invalid(
      `${file}: services precisa ser uma lista de ids: ${pyReprValue(services)}`,
    )
  return ids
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

const householdSlugs = Effect.gen(function* () {
  const store = yield* DataStore
  const prefix = `${HOUSEHOLDS_FOLDER}/`
  return (yield* store.list(HOUSEHOLDS_FOLDER))
    .filter(
      (path) =>
        path.endsWith('.md') && !path.slice(prefix.length).includes('/'),
    )
    .map((path) => path.slice(prefix.length, -'.md'.length))
})

const present = (found: readonly (Household | null)[]) =>
  found.filter((h): h is Household => h !== null)

/** Every Casa, by slug. */
export const readHouseholds: Effect.Effect<
  readonly Household[],
  EngineError,
  DataStore
> = Effect.flatMap(householdSlugs, (slugs) =>
  Effect.map(Effect.forEach(slugs, readHouseholdFile), present),
)

/** A Casa whose document does not decode. */
export interface UnreadableHousehold {
  readonly slug: string
  /** Its message quotes the document: only its code goes to a log. */
  readonly error: EngineError
  readonly text: string
}

/** Every Casa, by slug, those that cannot be read apart. */
export const sortedHouseholds = Effect.gen(function* () {
  const store = yield* DataStore
  const readable: Household[] = []
  const unreadable: UnreadableHousehold[] = []
  for (const slug of yield* householdSlugs) {
    const read = yield* Effect.result(readHouseholdFile(slug))
    if (Result.isSuccess(read)) {
      if (read.success !== null) readable.push(read.success)
    } else if (read.failure.code === 'invalid_data') {
      const text = (yield* store.read(householdFile(slug))) ?? ''
      unreadable.push({ slug, error: read.failure, text })
    } else return yield* read.failure
  }
  return { readable, unreadable }
})

/** Whether the document of the Casa names the Pessoa. */
export const namesPerson = ({ text }: UnreadableHousehold, person: string) =>
  namesSlug(text, person)

/** The Casas to look for the Pessoas in. One that cannot be read is passed
 * over, unless its text names one of them: only then is it theirs to fail.
 * With `named` as `skip`, that one is passed over too. */
export const householdsAround = (
  people: ReadonlySet<string>,
  named: 'fail' | 'skip' = 'fail',
) =>
  Effect.gen(function* () {
    const { readable, unreadable } = yield* sortedHouseholds
    for (const casa of unreadable) {
      if (
        named === 'fail' &&
        [...people].some((person) => namesPerson(casa, person))
      )
        return yield* casa.error
      // Without its slug, which is made from a name.
      yield* Effect.logWarning('a Casa that cannot be read was skipped')
    }
    return readable
  })

/** A default as YAML: a number is an int (minutes, years, an age); the
 * Painel (#505) a map of slider to step. */
const defaultYaml = (value: unknown): YamlValue =>
  typeof value === 'number'
    ? pyInt(value)
    : Array.isArray(value)
      ? value.map(String)
      : typeof value === 'object' && value !== null
        ? new Map(
            Object.entries(value).map(([k, v]) => [k, defaultYaml(v)] as const),
          )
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

/** The `episodes:` entry, none when the Casa has none. */
const episodesEntry = (
  episodes: readonly HouseholdEpisode[],
): ReadonlyArray<readonly [string, YamlValue]> =>
  episodes.length === 0
    ? []
    : [
        [
          'episodes',
          episodes.map(
            (e) =>
              new Map<string, YamlValue>([
                ['show', e.show],
                ['episode', e.episode],
                ['date', pyDate(e.date)],
                ['source', e.source],
                ...(e.by === null ? [] : [['by', e.by] as const]),
              ]),
          ),
        ],
      ]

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
          ...(household.services.length === 0
            ? []
            : ([
                ['services', household.services.map((id) => pyInt(id))],
              ] as const)),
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
          ...episodesEntry(household.episodes),
          ...(household.arrivals.size === 0
            ? []
            : ([
                [
                  'arrivals',
                  new Map(
                    [...household.arrivals].map(
                      ([film, day]) => [film, pyDate(day)] as const,
                    ),
                  ),
                ],
              ] as const)),
          ...household.rest,
        ]),
      ),
    ),
  )

/** Takes out every document and row under the slug, inside a transaction:
 * the Casa that goes, or what one before left for a new Casa. The paths. */
export const removeHousehold = (slug: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const paths = householdFiles(slug)
    for (const path of paths) yield* store.remove(path)
    yield* eraseWithin((db) => eraseHouseholds(db, [slug]))
    return paths
  })

/** Writes the Casa with every way in and every key ended, inside a
 * transaction: the Acesso compartilhado, the paired devices, the services. */
export const closeHousehold = (h: Household) =>
  Effect.gen(function* () {
    const rest = new Map(h.rest)
    for (const key of ['household_login', 'tv_devices']) rest.delete(key)
    yield* writeHousehold({ ...h, rest })
    yield* eraseWithin((db) => eraseHouseholds(db, [h.slug]))
  })

/** Keep the original bytes for a Casa without shared credentials. */
export const withoutHouseholdLogin = Effect.fnUntraced(function* (
  path: string,
  content: Uint8Array,
) {
  const { frontmatter, body } = yield* parseMarkdown(
    path,
    new TextDecoder().decode(content),
  )
  if (!isMapping(frontmatter) || !frontmatter.has('household_login'))
    return content
  const fields = new Map(frontmatter)
  fields.delete('household_login')
  return new TextEncoder().encode(formatMarkdown(fields, body))
})
