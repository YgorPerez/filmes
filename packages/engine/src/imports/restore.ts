import { Effect } from 'effect'
import { pyReprStr } from '../compat/text.ts'
import {
  DataStore,
  type Author,
  accountById,
  readAccounts,
  ENGINE_AUTHOR,
} from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isMapping,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  readPeople,
  resolvePerson,
  savePerson,
  favoritesPath,
  mergedFavorites,
  syncFavorites,
  decodePerson,
  personFile,
  readPersonBySlug,
} from '../people/people.ts'
import { type Person, addItem, finderSource, items } from '../people/Person.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import { ownSignIn, type Run } from '../runtime/Run.ts'
import {
  type Connection,
  Sqlite,
  type SqliteError,
  otherReleases,
  releasesIn,
} from '../sqlite/Sqlite.ts'
import { entitiesOf } from '../catalog/tmdb-choices.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { reloadPersonImdb, reloadImdb } from './ratings.ts'
import {
  loadLetterboxd,
  type FactCounts,
  reloadLetterboxd,
} from './letterboxd.ts'
import { reloadPersonSimkl, reloadSimkl } from './backups.ts'
import {
  posixName,
  reloadPersonTrakt,
  requireImportTables,
  reloadTrakt,
} from './trakt.ts'
import { basename } from 'node:path'
import {
  alsoFrom,
  syncEpisodes,
  episodesFile,
  parseHistory,
  readHistory,
  writeHistory,
  type WatchedEpisode,
} from '../episodes/facts.ts'
import {
  isOfPart,
  parsePartRatings,
  partRatingsFile,
  readPartRatings,
  writePartRatings,
} from '../episodes/part-ratings.ts'
import {
  parseShowStates,
  readShowStates,
  showStatesFile,
  writeShowStates,
} from '../episodes/show-states.ts'
import { MY_DATA_VERSION } from '../export/kinds/index.ts'
import { savePersonAndSync } from '../people/actions.ts'
import { groupPickId, seenId, statementId } from '../people/facts.ts'
import {
  decodeDiaryEntry,
  diaryPathParts,
  entrySeen,
} from '../social/diary-migration.ts'
import {
  defaultValues,
  foldAdjustments,
  isEmpty,
} from '../recommendation/choice-settings.ts'
import { mergedPrograms } from '../recommendation/programs.ts'
import { dropFile } from './mal-record.ts'
import { ANIME_LISTS, readServiceList, readUnmatched } from './service-list.ts'
import { bringEntries, type Placing } from './service-sync.ts'
import { remainingSimklSeries } from './simkl-file.ts'
import type { AnimeMapStore } from '../catalog/anime-map.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { Zip } from './zip.ts'

// Removing an import (`importar/remover.py`): its record in the Pessoa's file, the stored file and its Fatos. The
// file is named by the path `pessoa ver` shows in `imports` (`imports/<slug>/...`) or by its name alone. The Fatos
// go by reloading the Pessoa's imports that are left, so a Fato another import also has stays, with that import's
// Fonte. The queue's decisions (imports/letterboxd.md) stay: they hold for every Pessoa.

const FACT_TABLES = [
  ['notas', 'ratings'],
  ['ja_visto', 'seen'],
  ['declarados', 'stated'],
  ['watchlist', 'watchlist'],
] as const

/** The names an import answers to: its path and the path's last part. */
const namesOf = (record: YamlMapping): Set<string> => {
  const file = record.get('file')
  const path = pyTruthy(file) && file !== undefined ? pyStrValue(file) : ''
  return new Set([path, posixName(path)].filter((name) => name !== ''))
}

const countFacts = (
  db: Connection,
  slug: string,
): Effect.Effect<FactCounts, SqliteError> =>
  Effect.gen(function* () {
    const counts: Record<string, number> = {}
    for (const [table, name] of FACT_TABLES) {
      const row = yield* db.get(
        `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND (fato_id LIKE 'letterboxd:%' OR fato_id LIKE 'trakt:%' OR fato_id LIKE 'imdb:%' OR fato_id LIKE 'simkl:%' OR fato_id LIKE 'myanimelist:%' OR fato_id LIKE 'kitsu:%' OR fato_id LIKE 'anilist:%' OR fato_id LIKE 'tvtime:%' OR fato_id LIKE 'csv:%' OR fato_id LIKE 'netflix:%')`,
        slug,
      )
      counts[name] = Number(row?.n ?? 0)
    }
    return counts as FactCounts
  })

export interface ImportRemoval {
  readonly person: string
  /** The record removed, as the Pessoa's file had it. */
  readonly removed: unknown
  readonly facts: FactCounts
  readonly removedFacts: FactCounts
}

export interface ImportRemovalInput {
  /** The stored file's path, or only its name. */
  readonly file: string
  /** Slug, name or alias, to look only at her imports. */
  readonly person?: string | undefined
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** The one import of the candidates that answers to the file; none is
 * `unknown_import`, more than one `ambiguous_import`. */
const findImport = (input: ImportRemovalInput) =>
  Effect.gen(function* () {
    const candidates: readonly Person[] = input.person
      ? [yield* resolvePerson(input.person)]
      : yield* readPeople
    const found = candidates.flatMap((person) =>
      person.imports.flatMap((record, index) =>
        isMapping(record) && namesOf(record).has(input.file)
          ? [{ person, record, index }]
          : [],
      ),
    )
    const [match] = found
    if (match === undefined) {
      const whose = input.person ? ` de ${candidates[0]?.slug ?? ''}` : ''
      return yield* engineError(
        'unknown_import',
        `nenhum import${whose} tem o arquivo ${pyReprStr(input.file)}; veja \`imports\` em \`pessoa ver\``,
      )
    }
    if (found.length > 1)
      return yield* engineError(
        'ambiguous_import',
        `${pyReprStr(input.file)} pode ser mais de um import: ${found
          .map(({ record }) => pyStrValue(record.get('file') ?? null))
          .join(', ')}`,
      )
    return match
  })

/** Saves the Pessoa without the import, reloads her Fatos,
 * counting the Fatos before and after. */
const dropImport = (
  db: Connection,
  removal: {
    readonly person: Person
    readonly record: YamlMapping
    readonly series: readonly Placing[]
  },
) =>
  Effect.gen(function* () {
    const { person, record } = removal
    yield* requireImportTables(db)
    const before = yield* countFacts(db, person.slug)
    yield* savePerson(person)
    const service = [...ANIME_LISTS, 'simkl' as const].find(
      (id) => id === record.get('kind'),
    )
    if (service) {
      const list = yield* readServiceList(person.slug, service)
      const waiting = (yield* readUnmatched(person.slug)).filter(
        (one) => one.service === service,
      )
      const keys = new Set(
        [...list, ...waiting.map((one) => one.entry)]
          .filter((entry) => entry.via === 'file')
          .map((entry) => entry.key),
      )
      yield* bringEntries(db, person, service, 'file', removal.series, keys)
      if (service === 'myanimelist') yield* dropFile(person.slug)
    }
    yield* loadLetterboxd(db)
    yield* reloadPersonTrakt(db, person)
    yield* reloadPersonImdb(db, person)
    yield* reloadPersonSimkl(db, person)
    const after = yield* countFacts(db, person.slug)
    return {
      person: person.slug,
      removed: yamlToJson(record),
      facts: after,
      removedFacts: {
        ratings: before.ratings - after.ratings,
        seen: before.seen - after.seen,
        stated: before.stated - after.stated,
        watchlist: before.watchlist - after.watchlist,
      },
    }
  })

/** Removes an import (`importar --remover`). */
export const removeImport = (
  input: ImportRemovalInput,
): Effect.Effect<
  ImportRemoval,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | DataStore | AnimeMapStore | Tmdb
> =>
  Effect.gen(function* () {
    const match = yield* findImport(input)
    const { record, index } = match
    const file = pyStrValue(record.get('file') ?? null)
    const person: Person = {
      ...match.person,
      imports: match.person.imports.filter((_, at) => at !== index),
    }
    const remaining =
      record.get('kind') === 'simkl'
        ? yield* remainingSimklSeries(
            person,
            { ...person, imports: [record] },
            input.author,
          )
        : { series: [], sanitize: Effect.succeed(person) }
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `remove import ${person.slug}: ${file}`,
      },
      (db) =>
        Effect.gen(function* () {
          // A redacted copy can have exactly the bytes of the file being removed.
          yield* writer.remove(file)
          const updated = yield* remaining.sanitize
          return yield* dropImport(db, {
            person: updated,
            record,
            series: remaining.series,
          })
        }),
    )
  })

// Restaurar de um pacote (#642, map #461): the ZIP of "Baixar meus dados" (#605) brought back into a Conta. It reads the
// manifest's version and takes only the taste of the package's own Pessoa (`self` in `account.json`): her Vetos, elo weights
// (#1300), Declarados, Já vistos with their Notas (her Diário's entries of an older package among them, as the Histórico's
// watches they became, #1744), Escolhas de grupo, her Lista do Finder (#564), her imports, her Programas, her episode
// history, the shows she paused or left (#4190), her Notas of a show's parts (#4189) and her Favoritos (#928). They go into the restoring Conta's own Pessoa and nowhere else; Sessions, the Pessoas
// she kept, the social documents, the Casas and the devices (push subscriptions; the Stremio add-on of
// a package made before #1818) stay out, counted in
// `ignored`.
//
// Merge, never replace: an item she already has stays as it is. A Veto is the same by its target, an elo weight by
// its elo, a Lista do Finder entry by its film (it comes in as hers), an import by its kind and hash, a Programa by
// its name (folded), an episode by its tconst (a connected service’s line becomes hers), a Favorito by its film while she has room
// for one (`FAVORITES_MAX`); the other items by their fato_id as her file would give it. Everything is one change
// (`dryRun` writes nothing and gives the same counts).

export interface RestoreInput {
  /** The logged-in Conta's id: her own Pessoa receives the taste. */
  readonly account: string
  /** The ZIP "Baixar meus dados" gave. */
  readonly zip: Uint8Array
  /** Only the counts; nothing is written. */
  readonly dryRun?: boolean
  readonly author?: Author
}

/** How many items of each kind. */
export interface RestoreCounts {
  readonly vetoes: number
  /** Elo weights of Como o app escolhe (#1300). */
  readonly links: number
  readonly stated: number
  /** Já vistos, with or without a Nota. */
  readonly seen: number
  readonly groupPicks: number
  /** Films of her Lista do Finder (#564). */
  readonly watchlist: number
  readonly imports: number
  readonly programs: number
  /** Watched episodes of her episode history (#513). */
  readonly episodes: number
  readonly favorites: number
  /** Séries de TV she paused or left (#4190). */
  readonly showStates: number
  /** Her Notas of a show's parts (#4189). */
  readonly partRatings: number
}

export interface RestoreReport {
  /** Her own Pessoa, who received the taste. */
  readonly person: string
  /** The package's own Pessoa. */
  readonly from: string
  /** The package is of this same Conta. */
  readonly sameAccount: boolean
  readonly dryRun: boolean
  /** What she did not have. */
  readonly added: RestoreCounts
  /** What she already had, left as it was. */
  readonly kept: RestoreCounts
  /** Documents of the package the restore leaves out. */
  readonly ignored: {
    readonly sessions: number
    /** The other Pessoas' files (the ones she kept). */
    readonly people: number
    /** Her own Listas. */
    readonly lists: number
    /** Seguir, Curtidas, Comentários, Bloqueios and Denúncias. */
    readonly social: number
    /** The Casas she is a member of, with their Coleções. */
    readonly households: number
    /** Her push subscriptions, one browser's: they are made again, not
     * restored. An older package's Stremio add-on (retired in #1818)
     * counts here too. */
    readonly devices: number
    /** Connected lists and unmatched titles need a new connection. */
    readonly services: number
  }
}

const notPackage = (why: string) =>
  engineError(
    'invalid_usage',
    `não é um pacote de "Baixar meus dados": ${why}`,
    'not_my_data',
  )

interface Package {
  readonly zip: Zip
  readonly account: string
  readonly self: string
  readonly files: ReadonlyArray<{
    readonly path: string
    readonly kind: string
  }>
}

const jsonOf = (zip: Zip, name: string): unknown => {
  if (!zip.names().includes(name)) return undefined
  try {
    return JSON.parse(zip.read(name).toString('utf8')) as unknown
  } catch {
    return undefined
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The package's manifest, Conta and own Pessoa; anything else refuses. */
const readPackage = (bytes: Uint8Array): Effect.Effect<Package, EngineError> =>
  Effect.gen(function* () {
    const zip = yield* Effect.try({
      try: () => new Zip(Buffer.from(bytes)),
      catch: () => notPackage('o arquivo não é um ZIP'),
    })
    const manifest = jsonOf(zip, 'manifest.json')
    const account = jsonOf(zip, 'account.json')
    if (!isObject(manifest) || !isObject(account))
      return yield* notPackage('faltam manifest.json e account.json')
    if (manifest['version'] !== MY_DATA_VERSION)
      return yield* engineError(
        'invalid_usage',
        `pacote de uma versão que o Finder não conhece: ${String(manifest['version'])}`,
        'unknown_version',
      )
    const access = Array.isArray(account['access']) ? account['access'] : []
    const self = access.find(
      (a): a is { person: string } =>
        isObject(a) && a['role'] === 'self' && typeof a['person'] === 'string',
    )?.person
    const files = (
      Array.isArray(manifest['files']) ? manifest['files'] : []
    ).filter(
      (f): f is { path: string; kind: string } =>
        isObject(f) &&
        typeof f['path'] === 'string' &&
        typeof f['kind'] === 'string' &&
        zip.names().includes(f['path']),
    )
    if (
      self === undefined ||
      typeof account['id'] !== 'string' ||
      !files.some((f) => f.path === personFile(self))
    )
      return yield* notPackage('falta a Pessoa da conta')
    return { zip, account: account['id'], self, files }
  })

const HOUSEHOLDS = new Set(['households', 'household-collections'])
const SERVICES = new Set(['connected-services', 'unmatched'])
const DEVICES = new Set(['push', 'stremio'])
/** The kinds that are not the social ones of map #459. */
const NOT_SOCIAL = new Set([
  'people',
  'imports',
  'sessions',
  'programs',
  'episodes',
  'favorites',
  'show-states',
  ...SERVICES,
  'part-ratings',
  'diary',
  'lists',
  'release-notices',
  'episode-notices',
  ...HOUSEHOLDS,
  ...DEVICES,
])

/** Documents of the package the restore leaves out, by what they are. */
const ignoredOf = (pack: Package) => {
  const count = (keep: (f: Package['files'][number]) => boolean) =>
    pack.files.filter(keep).length
  return {
    sessions: count((f) => f.kind === 'sessions'),
    people: count(
      (f) => f.kind === 'people' && f.path !== personFile(pack.self),
    ),
    lists: count((f) => f.kind === 'lists'),
    social: count((f) => !NOT_SOCIAL.has(f.kind)),
    households: count((f) => HOUSEHOLDS.has(f.kind)),
    services: count((f) => SERVICES.has(f.kind)),
    devices: count((f) => DEVICES.has(f.kind)),
  }
}

interface Merge {
  person: Person
  /** The names of a title she reads (#4187) came with the package. */
  tookNames?: boolean
  readonly added: Record<keyof RestoreCounts, number>
  readonly kept: Record<keyof RestoreCounts, number>
  /** Import files to write, at her paths. */
  readonly files: Array<{ readonly path: string; readonly content: Buffer }>
}

const zero = (): Record<keyof RestoreCounts, number> => ({
  vetoes: 0,
  links: 0,
  stated: 0,
  seen: 0,
  groupPicks: 0,
  watchlist: 0,
  imports: 0,
  programs: 0,
  episodes: 0,
  favorites: 0,
  showStates: 0,
  partRatings: 0,
})

/** Counts `item` as added or kept, and adds it when it is new. */
const tally = (merge: Merge, kind: keyof RestoreCounts, isNew: boolean) => {
  if (isNew) merge.added[kind] += 1
  else merge.kept[kind] += 1
  return isNew
}

/** The body items of `from`, each added to her when its fato_id (as her
 * file would give it) is not hers yet. */
const mergeBody = (merge: Merge, from: Person) =>
  Effect.gen(function* () {
    const slug = merge.person.slug
    const sections = [
      ['stated', 'stated', (i) => statementId('declarados', slug, i)],
      ['seen', 'seen', (i) => seenId(slug, i)],
      ['group_picks', 'groupPicks', (i) => groupPickId(slug, i)],
    ] as const satisfies ReadonlyArray<
      readonly [string, keyof RestoreCounts, (item: never) => string]
    >
    for (const [section, kind, id] of sections) {
      const idOf = id as (item: unknown) => string
      const hers = new Set((yield* items(merge.person, section)).map(idOf))
      for (const item of yield* items(from, section)) {
        if (!tally(merge, kind, !hers.has(idOf(item)))) continue
        hers.add(idOf(item))
        merge.person = (yield* addItem(
          merge.person,
          section,
          item as never,
        )).person
      }
    }
  })

/** Her Diário's entries in an older package (#1744), as the watches of her Histórico they became: each one a Já visto, the
 * same by its fato_id. Into another Pessoa than the package's, the watch leaves the entry's id behind: its Curtidas and
 * comments stayed with the other one. */
const mergeDiary = (merge: Merge, pack: Package) =>
  Effect.gen(function* () {
    const slug = merge.person.slug
    const hers = new Set(
      (yield* items(merge.person, 'seen')).map((i) => seenId(slug, i)),
    )
    for (const file of pack.files) {
      const parts = diaryPathParts(file.path)
      if (parts === null || parts.author !== pack.self) continue
      const entry = yield* decodeDiaryEntry(
        parts.author,
        parts.id,
        pack.zip.read(file.path).toString('utf8'),
      ).pipe(Effect.mapError(() => notPackage(`${file.path} não se lê`)))
      const { entry: id, ...rest } = entrySeen(entry)
      const seen = slug === pack.self ? { ...rest, entry: id } : rest
      if (!tally(merge, 'seen', !hers.has(seenId(slug, seen)))) continue
      hers.add(seenId(slug, seen))
      merge.person = (yield* addItem(merge.person, 'seen', seen)).person
    }
  })

/** Her imports with `from`'s she lacks (by kind and hash), the files
 * copied under her folder, the records in date order. */
const mergeImports = (merge: Merge, from: Person, zip: Zip) => {
  const records = from.imports.filter(isMapping)
  const key = (r: YamlMapping) =>
    `${pyStrValue(r.get('kind') ?? null)} ${pyStrValue(r.get('sha256') ?? null)}`
  const hers = new Set(merge.person.imports.filter(isMapping).map(key))
  const added: YamlMapping[] = []
  for (const record of records) {
    const file = pyStrValue(record.get('file') ?? null)
    if (!zip.names().includes(file)) continue
    if (!tally(merge, 'imports', !hers.has(key(record)))) continue
    hers.add(key(record))
    const path = `imports/${merge.person.slug}/${basename(file)}`
    merge.files.push({ path, content: zip.read(file) })
    added.push(new Map([...record, ['file', path]]))
  }
  if (added.length === 0) return
  const dateOf = (r: YamlValue) =>
    isMapping(r) ? pyStrValue(r.get('date') ?? null) : ''
  merge.person = {
    ...merge.person,
    imports: [...merge.person.imports, ...added].toSorted((a, b) =>
      dateOf(a).localeCompare(dateOf(b)),
    ),
  }
}

/** Her Pessoa with the package's taste merged in, and what it took. */
const merged = (pack: Package, slug: string, releases: OtherReleases) =>
  Effect.gen(function* () {
    const hers = yield* readPersonBySlug(slug)
    const from = yield* decodePerson(
      personFile(pack.self),
      pack.zip.read(personFile(pack.self)).toString('utf8'),
    ).pipe(Effect.mapError(() => notPackage('a Pessoa da conta não se lê')))
    const merge: Merge = {
      person: hers,
      added: zero(),
      kept: zero(),
      files: [],
    }
    yield* mergePreferences(merge, from)
    yield* mergeBody(merge, from)
    yield* mergeDiary(merge, pack)
    mergeImports(merge, from, pack.zip)
    const programsFile = `programs/${pack.self}.json`
    const programs = pack.zip.names().includes(programsFile)
      ? yield* mergedPrograms(
          hers.slug,
          pack.self,
          pack.zip.read(programsFile).toString('utf8'),
        )
      : null
    merge.added.programs = programs?.added ?? 0
    merge.kept.programs = programs?.kept ?? 0
    const favoritesFile = favoritesPath(pack.self)
    const favorites = pack.zip.names().includes(favoritesFile)
      ? yield* mergedFavorites(
          releases,
          hers.slug,
          pack.self,
          pack.zip.read(favoritesFile).toString('utf8'),
        ).pipe(Effect.mapError(() => notPackage(`${favoritesFile} não se lê`)))
      : null
    merge.added.favorites = favorites?.added ?? 0
    merge.kept.favorites = favorites?.kept ?? 0
    const episodes = yield* mergedEpisodes(merge, pack)
    const states = yield* mergedShowStates(
      merge,
      pack,
      releases,
      episodes ?? (yield* readHistory(slug)),
    )
    const parts = yield* mergedPartRatings(merge, pack, releases)
    return { merge, programs, favorites, episodes, states, parts }
  })

const mergePreferences = Effect.fnUntraced(function* (
  merge: Merge,
  from: Person,
) {
  const hers = merge.person
  // A Veto on one entity under either of its ids is one (#3820).
  const all = [...hers.vetoes, ...from.vetoes].map((v) => v.target)
  const entities = yield* Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) => entitiesOf(db, all)),
  )
  const targets = new Set(hers.vetoes.map((v) => entities.get(v.target)))
  const vetoes = from.vetoes.filter((v) =>
    tally(merge, 'vetoes', !targets.has(entities.get(v.target))),
  )
  const defaults = defaultValues((yield* Environment).weights)
  const mine = foldAdjustments(defaults, hers.settings, hers.adjustments)
  const theirs = foldAdjustments(defaults, from.settings, from.adjustments)
  const links = Object.entries(theirs.links ?? {}).filter(([link]) =>
    tally(merge, 'links', mine.links?.[link] === undefined),
  )
  const settings = {
    ...mine,
    ...(links.length > 0 && {
      links: { ...mine.links, ...Object.fromEntries(links) },
    }),
  }
  const { settings: _settings, ...rest } = merge.person
  const films = new Set(hers.watchlist.map((e) => e.film))
  const watchlist = from.watchlist
    .filter((e) => tally(merge, 'watchlist', !films.has(e.film)))
    .map((e) => ({ ...e, addedBy: hers.slug }))
  merge.tookNames =
    hers.titleNames === undefined && from.titleNames !== undefined
  merge.person = {
    ...rest,
    ...(!isEmpty(settings) && { settings }),
    ...(merge.tookNames && { titleNames: from.titleNames }),
    vetoes: [...hers.vetoes, ...vetoes],
    adjustments: [],
    watchlist: [...hers.watchlist, ...watchlist],
  }
})

/** Her episode history with the package's episodes she lacks, by the
 * episode's tconst, each line as it came; null when none is added. */
const mergedEpisodes = (merge: Merge, pack: Package) =>
  Effect.gen(function* () {
    const file = episodesFile(pack.self)
    if (!pack.zip.names().includes(file)) return null
    const incoming = yield* parseHistory(
      file,
      pack.zip.read(file).toString('utf8'),
    ).pipe(Effect.mapError(() => notPackage(`${file} não se lê`)))
    const lines: WatchedEpisode[] = [...(yield* readHistory(merge.person.slug))]
    const hers = new Set(lines.map((line) => line.episode))
    for (const line of incoming) {
      if (!tally(merge, 'episodes', !hers.has(line.episode))) continue
      hers.add(line.episode)
      lines.push(alsoFrom(line, finderSource))
    }
    return merge.added.episodes > 0 ? lines : null
  })

/** Her Pausado and Larguei with the package's of the shows she has none of; null when none is added. One she watched
 * after, by the history she ends with, is over. */
const mergedShowStates = (
  merge: Merge,
  pack: Package,
  { same }: OtherReleases,
  history: readonly WatchedEpisode[],
) =>
  Effect.gen(function* () {
    const file = showStatesFile(pack.self)
    if (!pack.zip.names().includes(file)) return null
    const incoming = yield* parseShowStates(
      file,
      pack.zip.read(file).toString('utf8'),
    ).pipe(Effect.mapError(() => notPackage(`${file} não se lê`)))
    const marks = [...(yield* readShowStates(merge.person.slug))]
    for (const mark of incoming) {
      const over = history.some(
        (e) => same(e.show, mark.show) && !e.undated && e.date > mark.date,
      )
      if (over) continue
      const has = marks.some((m) => same(m.show, mark.show))
      if (tally(merge, 'showStates', !has)) {
        const { show, state, date, at } = mark
        marks.push({ show, state, date, at })
      }
    }
    return merge.added.showStates > 0 ? marks : null
  })

/** Her Notas of parts with the package's of the parts she has none of; null when none is added. */
const mergedPartRatings = (
  merge: Merge,
  pack: Package,
  releases: OtherReleases,
) =>
  Effect.gen(function* () {
    const file = partRatingsFile(pack.self)
    if (!pack.zip.names().includes(file)) return null
    const incoming = yield* parsePartRatings(
      file,
      pack.zip.read(file).toString('utf8'),
    ).pipe(Effect.mapError(() => notPackage(`${file} não se lê`)))
    const ratings = [...(yield* readPartRatings(merge.person.slug))]
    for (const rating of incoming) {
      const has = ratings.some(
        (one) =>
          releases.same(one.show, rating.show) &&
          isOfPart(releases, rating.episodes, one),
      )
      if (tally(merge, 'partRatings', !has)) ratings.push(rating)
    }
    return merge.added.partRatings > 0 ? ratings : null
  })

const someAdded = (counts: RestoreCounts) =>
  Object.values(counts).some((n) => n > 0)

/** Brings the taste of a "Baixar meus dados" package into the Conta's own
 * Pessoa (#642), in one change. */
export const restoreMyData = (input: RestoreInput) =>
  Effect.gen(function* () {
    yield* ownSignIn
    const pack = yield* readPackage(input.zip)
    const account = yield* readAccounts((db) => accountById(db, input.account))
    if (account === null)
      return yield* engineError('invalid_usage', 'Conta desconhecida')
    const slug = account.person
    const report = (merge: Merge): RestoreReport => ({
      person: slug,
      from: pack.self,
      sameAccount: pack.account === account.id,
      dryRun: input.dryRun === true,
      added: merge.added,
      kept: merge.kept,
      ignored: ignoredOf(pack),
    })
    if (input.dryRun === true)
      return report((yield* merged(pack, slug, yield* otherReleases)).merge)
    const store = yield* DataStore
    const merge = yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `restaurar pacote em ${slug}: de ${pack.self}`,
      },
      (db) =>
        Effect.gen(function* () {
          const { merge, programs, favorites, episodes, states, parts } =
            yield* merged(pack, slug, releasesIn(db))
          if (!someAdded(merge.added) && !merge.tookNames) return merge
          for (const { path, content } of merge.files)
            yield* store.write(path, content)
          if (programs?.file) yield* store.write(programs.path, programs.file)
          if (favorites?.file) {
            yield* store.write(favorites.path, favorites.file)
            if (db !== null) yield* syncFavorites(db, slug, favorites.films)
          }
          yield* savePersonAndSync(db, merge.person)
          if (states !== null) yield* writeShowStates(slug, states)
          if (parts !== null) yield* writePartRatings(slug, parts)
          if (episodes !== null) yield* writeHistory(slug, episodes)
          // After her Notas: a show Nota of hers beats a derived one.
          if (db !== null && (parts ?? episodes) !== null)
            yield* syncEpisodes(db, slug)
          return merge
        }),
    )
    // Imported files load as an import does, after the change.
    if (merge.added.imports > 0) {
      yield* reloadLetterboxd
      yield* reloadTrakt
      yield* reloadImdb
      yield* reloadSimkl
    }
    return report(merge)
  })
