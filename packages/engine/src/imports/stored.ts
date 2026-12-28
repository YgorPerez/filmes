import { Effect } from 'effect'
import {
  EngineError,
  engineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { createHash } from 'node:crypto'
import { DataStore } from '../data/DataStore.ts'
import {
  checkImportsQuota,
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { shownIdSql } from '../catalog/shown-entry.ts'
import { titleAndYear } from '../catalog/search.ts'
import { type Named, type SecondTitle, searchKey } from '../catalog/title.ts'
import type { LetterboxdRow } from './backups.ts'

/** Runs a reader that throws the `EngineError` of a bad file (as Python
 * raised it) as an Effect that fails with it; anything else stays a defect. */
export const attempt = <A>(f: () => A): Effect.Effect<A, EngineError> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(f())
    } catch (error) {
      if (error instanceof EngineError) return Effect.fail(error)
      throw error
    }
  })

// The original files of the imports, kept in filmes-dados (`importar/ arquivos.py`):
// `imports/<slug>/<kind>-<sha256>.<ext>`, recorded in the Pessoa's `imports:` with the day, the original name and
// the hash.

/** The kind of the snapshots of her Trakt profile read by the API (#269):
 * each holds her whole history, so only the latest one counts. A new
 * Session reads it, so it is no import of the day's quota (#527). */
export const TRAKT_API_KIND = 'trakt-api'

/** The Pessoa's import records of a kind. */
const recordsOf = (person: Person, kind: string): YamlMapping[] =>
  person.imports.filter(
    (record): record is YamlMapping =>
      isMapping(record) && record.get('kind') === kind,
  )

/** Reads each stored file of the Pessoa's imports of a kind, in the order
 * recorded (`arquivos.registrados`); a recorded file missing from
 * filmes-dados is `invalid_data`. */
export const storedImports = <A>(
  person: Person,
  kind: string,
  read: (
    path: string,
    content: Buffer,
    importedOn: string,
    file: string,
  ) => Effect.Effect<A, EngineError>,
): Effect.Effect<A[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const results: A[] = []
    for (const record of recordsOf(person, kind)) {
      const file = pyStrValue(record.get('file') ?? null)
      const content = yield* store.readBytes(file)
      if (content === null)
        return yield* engineError(
          'invalid_data',
          `people/${person.slug}.md registra o import ${file}, que não está no repo de dados`,
        )
      results.push(
        yield* read(
          yield* store.locate(file),
          Buffer.from(content.buffer, content.byteOffset, content.byteLength),
          pyStrValue(record.get('date') ?? null),
          file,
        ),
      )
    }
    return results
  })

export interface Stored {
  /** The Pessoa with the new record, or as she was. */
  readonly person: Person
  /** Relative to filmes-dados. */
  readonly file: string
  readonly new: boolean
}

const uploads = (record: YamlMapping) => {
  const hashes = record.get('upload_sha256')
  return isSequence(hashes) ? hashes : []
}

const importedOn = (record: YamlMapping) =>
  pyStrValue(record.get('date') ?? null)

/** The days of the copies that became this one. */
const mergedDays = (record: YamlMapping) => {
  const days = record.get('merged_dates')
  return isSequence(days) ? days.map(pyStrValue) : []
}

/** One place per copy the Pessoa ever stored, in order of day: a copy that
 * merged into a later one still says what she had on its own day. */
export const copiesOf = (
  records: readonly YamlMapping[],
): { index: number; day: string }[] => {
  const copies = records.map((record, index) => ({
    index,
    day: importedOn(record),
    merged: false,
  }))
  for (const [index, record] of records.entries())
    for (const day of mergedDays(record)) {
      const at = copies.findIndex(
        (copy) => copy.day > day || (copy.index === index && !copy.merged),
      )
      copies.splice(at, 0, { index, day, merged: true })
    }
  return copies
}

// Once equal, two copies are one. It keeps the place and the day of the
// later, whose values win over those of the copies between them.
const mergedInto = (later: YamlMapping, earlier: YamlMapping): YamlMapping => {
  const record = new Map([...earlier, ...later])
  const days = new Set([
    ...mergedDays(earlier),
    ...mergedDays(later),
    importedOn(earlier),
  ])
  days.delete(importedOn(later))
  if (days.size) record.set('merged_dates', [...days].sort())
  const [before, now] = [earlier.get('tmdb'), later.get('tmdb')]
  if (isMapping(before) && isMapping(now))
    record.set('tmdb', new Map([...before, ...now]))
  return record
}

// Rewrite a stored copy in its original position. Preserve all upload
// identities, including the digest of a previously exported copy.
export const replaceStoredImport = Effect.fnUntraced(function* (
  person: Person,
  kind: string,
  path: string,
  content: Uint8Array,
  extension: string,
) {
  const records = recordsOf(person, kind)
  const legacy = records.find((record) => record.get('file') === path)
  if (!legacy) return yield* engineError('invalid_data', 'Backup ausente')
  const sha = createHash('sha256').update(content).digest('hex')
  const same = records.find((record) => record.get('sha256') === sha)
  if (same === legacy) return { person, file: path, new: false }
  const target =
    same && records.indexOf(same) > records.indexOf(legacy) ? same : legacy
  const other = target === same ? legacy : same
  const file = same
    ? pyStrValue(same.get('file') ?? null)
    : `imports/${person.slug}/${kind}-${sha}.${extension}`
  const clean = new Map(other ? mergedInto(target, other) : target)
  clean.set('upload_sha256', [
    ...new Set([
      ...uploads(same ?? legacy),
      ...uploads(legacy),
      pyStrValue(legacy.get('sha256') ?? null),
    ]),
  ])
  clean.set('file', file).set('sha256', sha)
  const imports = person.imports
    .filter((record) => record !== other)
    .map((record) => (record === target ? clean : record))
  const updated = { ...person, imports }
  const store = yield* DataStore
  if (!same) yield* store.write(file, content)
  yield* savePerson(updated)
  yield* store.remove(path)
  return { person: updated, file, new: false }
})

// What one upload shows to be private leaves the other copies too. The
// upload's own copy is left to `storeImport`, which knows it by its digest.
export const redactOtherImports = Effect.fnUntraced(function* (
  person: Person,
  kind: string,
  upload: Uint8Array,
  redact: (bytes: Uint8Array) => Uint8Array,
) {
  const raw = createHash('sha256').update(upload).digest('hex')
  const store = yield* DataStore
  let updated = person
  for (const record of recordsOf(person, kind)) {
    if (record.get('sha256') === raw || uploads(record).includes(raw)) continue
    const file = pyStrValue(record.get('file') ?? null)
    const bytes = yield* store.readBytes(file)
    if (!bytes) return yield* engineError('invalid_data', 'Backup ausente')
    const clean = yield* attempt(() => redact(bytes))
    if (clean === bytes) continue
    updated = (yield* replaceStoredImport(updated, kind, file, clean, 'json'))
      .person
  }
  return updated
})

/** Keeps the original file and records it in the Pessoa's file
 * (`arquivos.guardar`); the same content of the same kind is kept once. */
export const storeImport = (
  person: Person,
  kind: string,
  original: string,
  filtered: Uint8Array,
  suffix: string,
  unfiltered?: {
    content: Uint8Array
    extension: string
    redact?: ((bytes: Uint8Array) => Uint8Array) | undefined
  },
): Effect.Effect<Stored, EngineError, DataStore | Environment | Run> =>
  Effect.gen(function* () {
    let content = filtered
    let extension = suffix
    let sha = createHash('sha256').update(content).digest('hex')
    const records = recordsOf(person, kind)
    // Classification may change between uploads. Identify the original
    // bytes by digest while keeping only the filtered copy.
    const raw =
      unfiltered && unfiltered.content !== content
        ? createHash('sha256').update(unfiltered.content).digest('hex')
        : sha
    const originalRecord =
      unfiltered && records.find((r) => uploads(r).includes(raw))
    if (originalRecord) {
      const file = pyStrValue(originalRecord.get('file') ?? null)
      const redact = unfiltered?.redact
      if (!redact) return { person, file, new: false }
      const bytes = yield* (yield* DataStore).readBytes(file)
      if (!bytes) return yield* engineError('invalid_data', 'Backup ausente')
      content = yield* attempt(() => redact(bytes))
      if (content === bytes) return { person, file, new: false }
      sha = createHash('sha256').update(content).digest('hex')
      extension = 'json'
    }
    const same = records.find((record) => record.get('sha256') === sha)
    const prefix = `imports/${person.slug}/${kind}-`
    const file = `${prefix}${sha}.${extension}`
    // Earlier importers kept the upload verbatim. Replace its bytes and
    // digest in the original slot, keeping the date and resolution data.
    if (unfiltered && (originalRecord || raw !== sha)) {
      const path = originalRecord
        ? pyStrValue(originalRecord.get('file') ?? null)
        : `${prefix}${raw}.${unfiltered.extension}`
      const legacy =
        originalRecord ??
        records.find(
          (record) =>
            record.get('sha256') === raw && record.get('file') === path,
        )
      if (legacy && legacy !== same)
        return yield* replaceStoredImport(
          person,
          kind,
          path,
          content,
          extension,
        )
    }
    if (same !== undefined && raw === sha)
      return { person, file: pyStrValue(same.get('file') ?? null), new: false }
    if (same !== undefined && same === records.at(-1)) {
      // A ZIP and JSON upload may produce the same filtered copy.
      const alias = new Map(same).set('upload_sha256', [...uploads(same), raw])
      const imports = person.imports.map((record) =>
        record === same ? alias : record,
      )
      const updated = { ...person, imports }
      yield* savePerson(updated)
      const stored = pyStrValue(same.get('file') ?? null)
      return { person: updated, file: stored, new: false }
    }
    const { today } = yield* Run
    if (kind !== TRAKT_API_KIND) yield* checkImportsQuota(today, TRAKT_API_KIND)
    // Another upload may be left with an older filtered copy. It is still
    // the latest, and says what she has now.
    const stored = same && pyStrValue(same.get('file') ?? null)
    if (!stored) yield* (yield* DataStore).write(file, content)
    const record = new Map<string, YamlValue>([
      ['kind', kind],
      ['file', stored ?? file],
      ['date', today],
      ['original', original],
      ['sha256', sha],
    ])
    if (raw !== sha)
      record.set('upload_sha256', [...(same ? uploads(same) : []), raw])
    const updated: Person = {
      ...person,
      imports: [
        ...person.imports.filter((one) => one !== same),
        same ? mergedInto(record, same) : record,
      ],
    }
    yield* savePerson(updated)
    return { person: updated, file: stored ?? file, new: true }
  })

// Python's `json.loads(bytes)` for the Trakt export, keeping the Python types the reader looks at: an int is a
// `bigint`, a float a `number`, an object a `Map`. `JSON.parse` would make 9 and 9.0 the same number and refuse NaN
// and Infinity, which Python takes.

export type PyJson =
  | null
  | boolean
  | string
  | bigint
  | number
  | PyJson[]
  | Map<string, PyJson>

/** Python's text of a JSON document, or null where `json.loads` raises
 * (`ValueError`, `UnicodeError`). */
export const pyJsonLoads = (bytes: Uint8Array): { value: PyJson } | null => {
  const text = decode(bytes)
  if (text === null) return null
  try {
    return { value: new Parser(text).document() }
  } catch (error) {
    if (error instanceof JsonError) return null
    throw error
  }
}

// --- decoding (`json.detect_encoding`, errors="surrogatepass") ---------------

const decode = (b: Uint8Array): string | null => {
  const starts = (...prefix: number[]) =>
    prefix.every((byte, i) => b[i] === byte)
  if (starts(0, 0, 0xfe, 0xff)) return utf32(b.subarray(4), false)
  if (starts(0xff, 0xfe, 0, 0)) return utf32(b.subarray(4), true)
  if (starts(0xfe, 0xff)) return utf16(b.subarray(2), false)
  if (starts(0xff, 0xfe)) return utf16(b.subarray(2), true)
  if (starts(0xef, 0xbb, 0xbf)) return utf8(b.subarray(3))
  if (b.length >= 4) {
    if (!b[0]) return b[1] ? utf16(b, false) : utf32(b, false)
    if (!b[1]) return b[2] || b[3] ? utf16(b, true) : utf32(b, true)
  } else if (b.length === 2) {
    if (!b[0]) return utf16(b, false)
    if (!b[1]) return utf16(b, true)
  }
  return utf8(b)
}

const utf16 = (b: Uint8Array, little: boolean): string | null => {
  if (b.length % 2 !== 0) return null
  const units: number[] = []
  for (let i = 0; i < b.length; i += 2) {
    const x = b.at(i) ?? 0
    const y = b.at(i + 1) ?? 0
    units.push(little ? x | (y << 8) : (x << 8) | y)
  }
  return chunked(units, (part) => String.fromCharCode(...part))
}

const utf32 = (b: Uint8Array, little: boolean): string | null => {
  if (b.length % 4 !== 0) return null
  const points: number[] = []
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 0; i < b.length; i += 4) {
    const point = view.getUint32(i, little)
    if (point > 0x10ffff) return null
    points.push(point)
  }
  return chunked(points, (part) => String.fromCodePoint(...part))
}

const chunked = (
  values: number[],
  make: (part: number[]) => string,
): string => {
  let text = ''
  for (let i = 0; i < values.length; i += 8192)
    text += make(values.slice(i, i + 8192))
  return text
}

/** Strict UTF-8 that lets encoded surrogates through (surrogatepass). */
const utf8 = (b: Uint8Array): string | null => {
  const points: number[] = []
  let i = 0
  const cont = (at: number) => {
    const byte = b[at]
    return byte !== undefined && (byte & 0xc0) === 0x80 ? byte & 0x3f : null
  }
  while (i < b.length) {
    const lead = b[i] ?? 0
    if (lead < 0x80) {
      points.push(lead)
      i += 1
      continue
    }
    if (lead >= 0xc2 && lead <= 0xdf) {
      const c1 = cont(i + 1)
      if (c1 === null) return null
      points.push(((lead & 0x1f) << 6) | c1)
      i += 2
      continue
    }
    if (lead >= 0xe0 && lead <= 0xef) {
      const c1 = cont(i + 1)
      const c2 = cont(i + 2)
      if (c1 === null || c2 === null) return null
      const point = ((lead & 0x0f) << 12) | (c1 << 6) | c2
      if (point < 0x800) return null
      points.push(point)
      i += 3
      continue
    }
    if (lead >= 0xf0 && lead <= 0xf4) {
      const c1 = cont(i + 1)
      const c2 = cont(i + 2)
      const c3 = cont(i + 3)
      if (c1 === null || c2 === null || c3 === null) return null
      const point = ((lead & 0x07) << 18) | (c1 << 12) | (c2 << 6) | c3
      if (point < 0x10000 || point > 0x10ffff) return null
      points.push(point)
      i += 4
      continue
    }
    return null
  }
  return chunked(points, (part) => String.fromCodePoint(...part))
}

// --- parsing (`json.decoder`, strict) ----------------------------------------

class JsonError extends Error {}

const WHITESPACE = new Set([' ', '\t', '\n', '\r'])
const NUMBER = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][-+]?[0-9]+)?/y
const ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
}
/** CPython's limit on the digits of an int read from text. */
const MAX_INT_DIGITS = 4300

class Parser {
  private at = 0
  private readonly text: string
  constructor(text: string) {
    this.text = text
  }

  document(): PyJson {
    const value = this.value()
    this.space()
    if (this.at !== this.text.length) throw new JsonError('Extra data')
    return value
  }

  private space() {
    while (WHITESPACE.has(this.text[this.at] ?? '')) this.at++
  }

  private literal(word: string): boolean {
    if (!this.text.startsWith(word, this.at)) return false
    this.at += word.length
    return true
  }

  private value(): PyJson {
    this.space()
    const c = this.text[this.at]
    if (c === '"') return this.string()
    if (c === '{') return this.object()
    if (c === '[') return this.array()
    if (this.literal('null')) return null
    if (this.literal('true')) return true
    if (this.literal('false')) return false
    NUMBER.lastIndex = this.at
    const number = NUMBER.exec(this.text)
    if (number !== null) {
      this.at += number[0].length
      if (number[1] === undefined && number[2] === undefined) {
        if (number[0].replace('-', '').length > MAX_INT_DIGITS)
          throw new JsonError('Exceeds the limit for integer string conversion')
        return BigInt(number[0])
      }
      return Number(number[0])
    }
    if (this.literal('NaN')) return Number.NaN
    if (this.literal('Infinity')) return Number.POSITIVE_INFINITY
    if (this.literal('-Infinity')) return Number.NEGATIVE_INFINITY
    throw new JsonError('Expecting value')
  }

  private string(): string {
    this.at++
    let out = ''
    for (;;) {
      const c = this.text[this.at]
      if (c === undefined) throw new JsonError('Unterminated string')
      this.at++
      if (c === '"') return out
      if (c < ' ') throw new JsonError('Invalid control character')
      if (c !== '\\') {
        out += c
        continue
      }
      const escape = this.text[this.at]
      this.at++
      if (escape === 'u') {
        const hex = this.text.slice(this.at, this.at + 4)
        if (!/^[0-9a-fA-F]{4}$/.test(hex))
          throw new JsonError('Invalid \\uXXXX escape')
        out += String.fromCharCode(Number.parseInt(hex, 16))
        this.at += 4
        continue
      }
      const plain = escape === undefined ? undefined : ESCAPES[escape]
      if (plain === undefined) throw new JsonError('Invalid \\escape')
      out += plain
    }
  }

  private object(): Map<string, PyJson> {
    this.at++
    const map = new Map<string, PyJson>()
    this.space()
    if (this.literal('}')) return map
    for (;;) {
      this.space()
      if (this.text[this.at] !== '"')
        throw new JsonError('Expecting property name')
      const key = this.string()
      this.space()
      if (!this.literal(':')) throw new JsonError("Expecting ':' delimiter")
      map.set(key, this.value())
      this.space()
      if (this.literal('}')) return map
      if (!this.literal(',')) throw new JsonError("Expecting ',' delimiter")
    }
  }

  private array(): PyJson[] {
    this.at++
    const list: PyJson[] = []
    this.space()
    if (this.literal(']')) return list
    for (;;) {
      list.push(this.value())
      this.space()
      if (this.literal(']')) return list
      if (!this.literal(',')) throw new JsonError("Expecting ',' delimiter")
    }
  }
}

// A film an export names by its ids (Trakt #101, Simkl #299): by its IMDb id when the Catálogo has it; otherwise by
// its TMDB id, when exactly one film of the Catálogo has that id (Letterboxd's slugs table or Wikidata's P4947).
// Offline: nothing here asks TMDB.

export type ResolvedBy = 'imdb' | 'tmdb'

/** The film's tconst and the id that gave it; null when none does. */
export type FilmResolution = readonly [string, ResolvedBy] | null

interface FilmIds {
  readonly imdb: string | null
  readonly tmdb: string | null
}

/** A film of an import that the Catálogo does not have, as the imports
 * page lists it (#348): its title and year when the file gives them, and
 * the id it named, if any. */
export interface LeftOutFilm {
  readonly name: string | null
  readonly year: number | null
  readonly id: string | null
}

/** The left-out film of a file's names and ids: the IMDb id when it has
 * one, else the TMDB id. */
export const leftOutFilm = (film: {
  readonly name: string | null
  readonly year?: number | null
  readonly imdb: string | null
  readonly tmdb?: string | null
}): LeftOutFilm => ({
  name: film.name,
  year: film.year ?? null,
  id: film.imdb ?? film.tmdb ?? null,
})

/** Whether the database has Wikidata's table (a fixture may lack it). */
export const hasWikidata = (
  db: Connection,
): Effect.Effect<boolean, SqliteError> =>
  Effect.map(
    db.get("SELECT 1 FROM sqlite_master WHERE name = 'metadados_wikidata'"),
    (row) => row !== undefined,
  )

/** Whether the Catálogo has the film. */
export const inCatalog = (
  db: Connection,
  tconst: string,
): Effect.Effect<boolean, SqliteError> =>
  Effect.map(
    db.get('SELECT 1 FROM filmes WHERE id = ?', tconst),
    (row) => row !== undefined,
  )

/** The film's tconst and the id that gave it; null when neither does. */
export const resolveFilmIds = (
  db: Connection,
  film: FilmIds,
  wikidata: boolean,
): Effect.Effect<readonly [string, ResolvedBy] | null, SqliteError> =>
  Effect.gen(function* () {
    if (film.imdb && (yield* inCatalog(db, film.imdb)))
      return [film.imdb, 'imdb'] as const
    if (!film.tmdb) return null
    const ids = new Set(
      (yield* db.all(
        'SELECT f.id FROM slugs_letterboxd s JOIN filmes f ON f.id = s.imdb WHERE s.tmdb = ? ORDER BY f.id',
        film.tmdb,
      )).map((row) => String(row.id)),
    )
    if (wikidata)
      for (const row of yield* db.all(
        `SELECT f.id FROM metadados_wikidata t
         CROSS JOIN metadados_wikidata i ON i.item = t.item AND i.propriedade = 'P345'
         CROSS JOIN filmes f ON f.id = i.valor
         WHERE t.propriedade = 'P4947' AND t.valor = ?
         ORDER BY f.id`,
        film.tmdb,
      ))
        ids.add(String(row.id))
    const [only] = ids
    return ids.size === 1 && only !== undefined
      ? ([only, 'tmdb'] as const)
      : null
  })

type FilmCounts = Readonly<Record<'ratings' | 'seen' | 'watchlist', number>>

export const filmFactDifference = (
  after: FilmCounts,
  before: FilmCounts,
): FilmCounts => ({
  ratings: after.ratings - before.ratings,
  seen: after.seen - before.seen,
  watchlist: after.watchlist - before.watchlist,
})

/** Count each resolved title once, preferring a direct IMDb match. */
export function resolutionCounts(
  found: readonly (readonly [unknown, readonly [string, ResolvedBy]])[],
) {
  const ids = { imdb: new Set<string>(), tmdb: new Set<string>() }
  for (const [, [id, by]] of found) ids[by].add(id)
  for (const id of ids.imdb) ids.tmdb.delete(id)
  return { imdb: ids.imdb.size, tmdb: ids.tmdb.size }
}

/** Each row whose film the Catálogo has, with its tconst and the id that
 * gave it, and the films it does not have, each once: `key` tells two
 * rows of the same film apart, `resolve` finds the film, `unresolved` is
 * how the report shows one left out. */
export const resolveRows = <
  Row extends { readonly film: Film },
  Film,
  Unresolved,
>(
  db: Connection,
  rows: readonly Row[],
  how: {
    readonly key: (film: Film) => string
    readonly resolve: (
      film: Film,
      wikidata: boolean,
    ) => Effect.Effect<FilmResolution, SqliteError>
    readonly unresolved: (film: Film) => Unresolved
  },
): Effect.Effect<
  {
    found: (readonly [Row, readonly [string, ResolvedBy]])[]
    unresolved: Unresolved[]
  },
  SqliteError
> =>
  Effect.gen(function* () {
    const wikidata = yield* hasWikidata(db)
    const resolutions = new Map<string, FilmResolution>()
    const found: (readonly [Row, readonly [string, ResolvedBy]])[] = []
    const unresolved: Unresolved[] = []
    for (const row of rows) {
      const key = how.key(row.film)
      let resolution = resolutions.get(key)
      if (resolution === undefined) {
        resolution = yield* how.resolve(row.film, wikidata)
        resolutions.set(key, resolution)
        if (resolution === null) unresolved.push(how.unresolved(row.film))
      }
      if (resolution !== null) found.push([row, resolution])
    }
    return { found, unresolved }
  })

// The watchlist [watchlist] of the stored exports (#280). Each Letterboxd or Trakt export holds the whole watchlist
// of its day, so the latest one that carries a watchlist file says what she wants to see now: a film she took off
// the list stops counting. The other rows add up across exports.

/** One stored export's rows, and whether it had a watchlist file (an empty
 * one included). */
export interface ExportRows<Row> {
  readonly rows: readonly Row[]
  readonly hasWatchlist: boolean
}

/** The rows of every export, in record order, keeping the watchlist rows of
 * the latest export with a watchlist file only. */
export const withLatestWatchlist = <Row>(
  exports: readonly ExportRows<Row>[],
  isWatchlist: (row: Row) => boolean,
): Row[] => {
  const latest = exports.findLastIndex((e) => e.hasWatchlist)
  return exports.flatMap((e, i) =>
    i === latest ? [...e.rows] : e.rows.filter((row) => !isWatchlist(row)),
  )
}

/** One import's watchlist: its day and, by film, the entry's own day, null
 * when the file gives none. */
interface DayList {
  readonly day: string
  readonly entries: ReadonlyMap<string, string | null>
}

/** The day each film of the last list went on it. An entry without a day has
 * been there since the list before when that one has it too, else since its
 * own import: importing the same list again does not put its films back on it
 * (#3834). */
export const listedDays = (
  lists: readonly DayList[],
): ReadonlyMap<string, string> =>
  lists.reduce<ReadonlyMap<string, string>>(
    (before, { day, entries }) =>
      new Map(
        [...entries].map(([film, own]) => [
          film,
          own ?? before.get(film) ?? day,
        ]),
      ),
    new Map(),
  )

// What an import did to the Pessoa's taste, film by film (#274): the films that got their first Nota, the ones
// whose Nota in force changed (a Trakt Nota newer than the Letterboxd one replaces it), the ones it brought with
// the same Nota they had, and the films seen for the first time. The Fato counts of each import say how many rows
// its source holds; these say what she sees on her Notas list, which counts films.

/** Her Notas in force and her seen films, before an import. */
interface TasteSnapshot {
  /** Film id to the Nota in force (0.5 to 5). */
  readonly ratings: ReadonlyMap<string, number>
  readonly seen: ReadonlySet<string>
}

/** A film whose Nota in force changed. */
export interface RatingChange extends SecondTitle {
  readonly film: string
  readonly title: string | null
  readonly year: number | null
  /** 0.5 to 5, as in `notas`. */
  readonly from: number
  readonly to: number
}

export interface TasteChange {
  /** Films with a Nota now and none before. */
  readonly newRatings: number
  /** Films whose Nota in force is another one now. */
  readonly changedRatings: readonly RatingChange[]
  /** Films with a Nota of this import's kind that kept the Nota they had. */
  readonly repeatedRatings: number
  /** Films seen now and not before, without a Nota. */
  readonly newSeen: number
}

/** A Série de TV is not a film here (#514): her Notas list counts films. */
const FILMS = "filme_id NOT IN (SELECT id FROM filmes WHERE kind = 'show')"

/** Her Notas in force and seen films now. */
export const tasteSnapshot = (
  db: Connection,
  slug: string,
): Effect.Effect<TasteSnapshot, SqliteError> =>
  Effect.gen(function* () {
    const ratings = yield* db.all(
      `SELECT filme_id, nota FROM notas_vigentes WHERE pessoa = ? AND ${FILMS}`,
      slug,
    )
    const seen = yield* db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ? AND ${FILMS}`,
      slug,
    )
    return {
      ratings: new Map(
        ratings.map((row) => [String(row.filme_id), Number(row.nota)]),
      ),
      seen: new Set(seen.map((row) => String(row.filme_id))),
    }
  })

/** What changed since `before`, for an import of `kind` (the prefix of its
 * Fatos' ids: `letterboxd`, `trakt`, `imdb`...). */
export const tasteChange = (
  db: Connection,
  slug: string,
  kind: string,
  before: TasteSnapshot,
): Effect.Effect<TasteChange, SqliteError> =>
  Effect.gen(function* () {
    const after = yield* tasteSnapshot(db, slug)
    const brought = new Set(
      (yield* db.all(
        'SELECT DISTINCT filme_id FROM notas WHERE pessoa = ? AND fato_id LIKE ?',
        slug,
        `${kind}:%`,
      )).map((row) => String(row.filme_id)),
    )
    let newRatings = 0
    let repeatedRatings = 0
    const changed: { film: string; from: number; to: number }[] = []
    for (const [film, rating] of after.ratings) {
      const was = before.ratings.get(film)
      if (was === undefined) newRatings += 1
      else if (was !== rating) changed.push({ film, from: was, to: rating })
      else if (brought.has(film)) repeatedRatings += 1
    }
    let newSeen = 0
    for (const film of after.seen)
      if (!before.seen.has(film) && !after.ratings.has(film)) newSeen += 1
    const titles = new Map<string, Named & { year: number | null }>()
    for (const { film } of changed) {
      const known = yield* titleAndYear(db, film)
      if (known !== undefined) titles.set(film, known)
    }
    return {
      newRatings,
      changedRatings: changed
        .toSorted((a, b) => a.film.localeCompare(b.film))
        .map((change) => ({
          ...change,
          ...(titles.get(change.film) ?? { title: null, year: null }),
        })),
      repeatedRatings,
      newSeen,
    }
  })

// A film by its title and year in the Catálogo, offline (#645): any title of the film in `titulos` (the Brazilian,
// the original, IMDb's and the others the sources bring, as the search reads them since #469, #1089) matched whole
// as the Catálogo search matches it (`searchKey`: no case, accents nor punctuation), the year within ± 1 as the
// Letterboxd import takes it, the exact year winning. Two films at the same distance are ambiguous, and the row
// goes on to the resolution chain and its queue.
//
// A row with no year (the Netflix history's, #644) takes the one film of any year with a title that is the row's
// whole, folded: the "exact" match of the Catálogo search. Two films, or none, and it waits in the queue.

interface TitledFilm {
  readonly title: string
  readonly year: number
}

/** The Catálogo's films of the years around the wanted ones, by
 * `<searchKey(title)>|<year>`. */
const filmsAround = (
  db: Connection,
  years: ReadonlySet<number>,
): Effect.Effect<Map<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT DISTINCT ${shownIdSql('f.id')} AS id, t.chave, f.ano FROM filmes f
       JOIN titulos t ON t.filme_id = f.id
       WHERE f.ano IN (SELECT value FROM json_each(?)) AND t.chave <> ''
       ORDER BY id, t.chave`,
      JSON.stringify([...years]),
    ),
    (rows) => {
      const index = new Map<string, string[]>()
      for (const row of rows) {
        const key = `${String(row.chave)}|${String(row.ano)}`
        const ids = index.get(key)
        if (ids) ids.push(String(row.id))
        else index.set(key, [String(row.id)])
      }
      return index
    },
  )

const only = (ids: readonly string[]): string | null =>
  ids.length === 1 ? String(ids[0]) : null

/** Each wanted film's tconst, when one film alone answers; by
 * `<title>|<year>` as `titledKey` writes it. */
export const filmsByTitle = (
  db: Connection,
  wanted: readonly TitledFilm[],
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const found = new Map<string, string>()
    if (wanted.length === 0) return found
    const years = new Set(
      wanted.flatMap((f) => [f.year - 1, f.year, f.year + 1]),
    )
    const index = yield* filmsAround(db, years)
    for (const film of wanted) {
      const key = searchKey(film.title)
      const at = (year: number) => index.get(`${key}|${year}`) ?? []
      const exact = at(film.year)
      const id =
        exact.length > 0
          ? only(exact)
          : only([...at(film.year - 1), ...at(film.year + 1)])
      if (id !== null) found.set(titledKey(film), id)
    }
    return found
  })

export const titledKey = (film: TitledFilm): string =>
  `${film.title}|${film.year}`

/** Each title's tconst when one film of the Catálogo, of any year, has it
 * among its titles whole, folded (`searchKey`); by `searchKey(title)`. One pass over the
 * Catálogo for all of them. */
const filmsByAnyTitle = (
  db: Connection,
  titles: readonly string[],
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const keys = [...new Set(titles.map(searchKey))].filter((k) => k !== '')
    const found = new Map<string, string>()
    if (keys.length === 0) return found
    const rows = yield* db.all(
      `SELECT DISTINCT filme_id AS id, chave AS k FROM titulos
       WHERE chave IN (SELECT value FROM json_each(?)) ORDER BY filme_id`,
      JSON.stringify(keys),
    )
    const ids = new Map<string, string[]>()
    for (const row of rows) {
      const key = String(row.k)
      ids.set(key, [...(ids.get(key) ?? []), String(row.id)])
    }
    for (const [key, films] of ids) {
      const id = only(films)
      if (id !== null) found.set(key, id)
    }
    return found
  })

/** The rows, those that look first at the Catálogo's titles with the film
 * named when one answers. */
export const withCatalogTitles = (
  db: Connection,
  rows: readonly LetterboxdRow[],
): Effect.Effect<LetterboxdRow[], SqliteError> =>
  Effect.gen(function* () {
    const wanted = rows.flatMap((row) =>
      row.byCatalogTitle && !row.imdb && row.year !== null
        ? [{ title: row.name, year: row.year }]
        : [],
    )
    const found = yield* filmsByTitle(db, wanted)
    const anyYear = yield* filmsByAnyTitle(
      db,
      rows.flatMap((row) => (row.byAnyTitle && !row.imdb ? [row.name] : [])),
    )
    return rows.map((row) => {
      const id = row.imdb
        ? undefined
        : row.byAnyTitle
          ? anyYear.get(searchKey(row.name))
          : row.byCatalogTitle && row.year !== null
            ? found.get(titledKey({ title: row.name, year: row.year }))
            : undefined
      return id === undefined ? row : { ...row, imdb: id }
    })
  })
