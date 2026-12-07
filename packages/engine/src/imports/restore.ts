// Restaurar de um pacote (#642, map #461): the ZIP of "Baixar meus dados"
// (#605) brought back into a Conta. It reads the manifest's version and
// takes only the taste of the package's own Pessoa (`self` in
// `account.json`): her Vetos, Ajustes, Declarados, Já vistos with their
// Notas, Escolhas de grupo, her Lista do filmes (#564), her imports and
// her Programas. They go into
// the restoring Conta's own Pessoa and nowhere else; Sessions, the
// Pessoas she kept and the social documents stay out, counted in
// `ignored`.
//
// Merge, never replace: an item she already has stays as it is. A Veto is
// the same by its target, an Ajuste by its elo, a Lista do filmes entry by
// its film (it comes in as hers), an import by its kind and
// hash, a Programa by its name (folded); the other items by their fato_id
// as her file would give it. Everything is one change (`dryRun` writes
// nothing and gives the same counts).

import { basename } from 'node:path'
import { Effect } from 'effect'
import { accountById, readAccounts } from '../data/accounts.ts'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import {
  isMapping,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { MY_DATA_VERSION } from '../export/my-data.ts'
import { savePersonAndSync } from '../people/actions.ts'
import { groupPickId, seenId, statementId } from '../people/facts.ts'
import { decodePerson, personFile, readPersonBySlug } from '../people/people.ts'
import { addItem, items, type Person } from '../people/Person.ts'
import { mergedPrograms } from '../recommendation/programs.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { reloadImdb } from './imdb.ts'
import { reloadLetterboxd } from './letterboxd.ts'
import { reloadSimkl } from './simkl.ts'
import { reloadTrakt } from './trakt.ts'
import { Zip } from './zip.ts'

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
  readonly adjustments: number
  readonly stated: number
  /** Já vistos, with or without a Nota. */
  readonly seen: number
  readonly groupPicks: number
  /** Films of her Lista do filmes (#564). */
  readonly watchlist: number
  readonly imports: number
  readonly programs: number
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
    /** Her own Diário's entries (#926): counted apart, they are hers. */
    readonly diary: number
    /** Her own Listas. */
    readonly lists: number
    /** Seguir, Curtidas, Comentários, Bloqueios and Denúncias. */
    readonly social: number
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
        `pacote de uma versão que o filmes não conhece: ${String(manifest['version'])}`,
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

/** Documents of the package the restore leaves out, by what they are. */
const ignoredOf = (pack: Package) => {
  const count = (keep: (f: Package['files'][number]) => boolean) =>
    pack.files.filter(keep).length
  return {
    sessions: count((f) => f.kind === 'sessions'),
    people: count(
      (f) => f.kind === 'people' && f.path !== personFile(pack.self),
    ),
    diary: count((f) => f.kind === 'diary'),
    lists: count((f) => f.kind === 'lists'),
    social: count(
      (f) =>
        ![
          'people',
          'imports',
          'sessions',
          'programs',
          'diary',
          'lists',
        ].includes(f.kind),
    ),
  }
}

interface Merge {
  person: Person
  readonly added: Record<keyof RestoreCounts, number>
  readonly kept: Record<keyof RestoreCounts, number>
  /** Import files to write, at her paths. */
  readonly files: Array<{ readonly path: string; readonly content: Buffer }>
}

const zero = (): Record<keyof RestoreCounts, number> => ({
  vetoes: 0,
  adjustments: 0,
  stated: 0,
  seen: 0,
  groupPicks: 0,
  watchlist: 0,
  imports: 0,
  programs: 0,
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
const merged = (pack: Package, hers: Person) =>
  Effect.gen(function* () {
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
    const targets = new Set(hers.vetoes.map((v) => v.target))
    const vetoes = from.vetoes.filter((v) =>
      tally(merge, 'vetoes', !targets.has(v.target)),
    )
    const links = new Set(hers.adjustments.map((a) => a.link))
    const adjustments = from.adjustments.filter((a) =>
      tally(merge, 'adjustments', !links.has(a.link)),
    )
    const films = new Set(hers.watchlist.map((e) => e.film))
    const watchlist = from.watchlist
      .filter((e) => tally(merge, 'watchlist', !films.has(e.film)))
      .map((e) => ({ ...e, addedBy: hers.slug }))
    merge.person = {
      ...merge.person,
      vetoes: [...hers.vetoes, ...vetoes],
      adjustments: [...hers.adjustments, ...adjustments],
      watchlist: [...hers.watchlist, ...watchlist],
    }
    yield* mergeBody(merge, from)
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
    return { merge, programs }
  })

const someAdded = (counts: RestoreCounts) =>
  Object.values(counts).some((n) => n > 0)

/** Brings the taste of a "Baixar meus dados" package into the Conta's own
 * Pessoa (#642), in one change. */
export const restoreMyData = (input: RestoreInput) =>
  Effect.gen(function* () {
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
      return report((yield* merged(pack, yield* readPersonBySlug(slug))).merge)
    const store = yield* DataStore
    const merge = yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `restaurar pacote em ${slug}: de ${pack.self}`,
      },
      (db) =>
        Effect.gen(function* () {
          const { merge, programs } = yield* merged(
            pack,
            yield* readPersonBySlug(slug),
          )
          if (!someAdded(merge.added)) return merge
          for (const { path, content } of merge.files)
            yield* store.write(path, content)
          if (programs?.file) yield* store.write(programs.path, programs.file)
          yield* savePersonAndSync(db, merge.person)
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
