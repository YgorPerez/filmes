import { pythonError, pyReprStr, pyIsoDate } from '../compat/text.ts'
import {
  createReadStream,
  readFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  fstatSync,
} from 'node:fs'
import { createGunzip, gunzipSync, crc32, createInflateRaw } from 'node:zlib'
import { Effect } from 'effect'
import { createHash } from 'node:crypto'
import { ANIME_COUNTRIES, ANIME_LANGUAGES } from './title-kind.ts'
import { basename, dirname, join } from 'node:path'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Readable } from 'node:stream'
import type { PinnedDump } from './update.ts'
import { badZip, decodeName, ZipError } from '../imports/zip.ts'

// Python's `csv.reader` (default dialect, not strict) over a text stream opened with `newline=""`, fed a chunk at a
// time: the big catalog files (ml-32m's ratings.csv is about 900 MB, the Tag Genome's glmer.csv 370 MB) never sit
// in memory whole. A line without a double quote is split on commas directly, which is what the state machine does
// with it; a quoted line goes through a port of CPython 3.12's `_csv.c` for that dialect (non-strict: a character
// after a closing quote joins the field, and end of data inside quotes keeps it).
//
// Errors carry the text Python's would (`csv.Error` messages); the caller adds the path.

/** A row Python's reader or a column check refused. */
export class CsvLineError extends Error {
  override readonly name = 'CsvLineError'
}

const FIELD_LIMIT = 131_072

/** Splits decoded text into the lines `open(newline="")` iterates: each
 * ends after "\n", "\r" or "\r\n" and keeps it. */
export class LineSplitter {
  private pending = ''

  /** The lines complete so far. A "\r" at the end of the text waits for
   * the next chunk, which may start with its "\n". */
  push(text: string): string[] {
    const lines: string[] = []
    const pending = this.pending + text
    let start = 0
    for (let i = 0; i < pending.length; i++) {
      const c = pending.charCodeAt(i)
      if (c === 10) {
        lines.push(pending.slice(start, i + 1))
        start = i + 1
      } else if (c === 13) {
        if (i + 1 === pending.length) break
        const end = pending.charCodeAt(i + 1) === 10 ? i + 2 : i + 1
        lines.push(pending.slice(start, end))
        start = end
        i = end - 1
      }
    }
    this.pending = pending.slice(start)
    return lines
  }

  /** The last line, when the text did not end with a line break. */
  end(): string[] {
    const last = this.pending
    this.pending = ''
    return last.length > 0 ? [last] : []
  }
}

const tooLarge = () =>
  new CsvLineError(`field larger than field limit (${FIELD_LIMIT})`)

const checkLength = (field: string) => {
  if (field.length > FIELD_LIMIT && Array.from(field).length > FIELD_LIMIT)
    throw tooLarge()
}

type State =
  | 'start_record'
  | 'start_field'
  | 'in_field'
  | 'in_quoted_field'
  | 'quote_in_quoted_field'
  | 'eat_crnl'

/** Thrown by `more` when a quoted record runs past the lines fed so far. */
const NEED_MORE = Symbol('need more lines')

/** The state machine of `_csv.c`, one character at a time; `null` is the
 * end of a line. */
class RecordMachine {
  readonly fields: string[] = []
  field = ''
  state: State = 'start_record'

  save(): void {
    checkLength(this.field)
    this.fields.push(this.field)
    this.field = ''
  }

  private endOfLine(c: string | null): void {
    this.save()
    this.state = c === null ? 'start_record' : 'eat_crnl'
  }

  private startField(c: string | null): void {
    if (c === '\n' || c === '\r' || c === null) this.endOfLine(c)
    else if (c === '"') this.state = 'in_quoted_field'
    else if (c === ',') this.save()
    else {
      this.field += c
      this.state = 'in_field'
    }
  }

  private startRecord(c: string | null, newline: boolean): void {
    if (c === null) return
    if (newline) {
      this.state = 'eat_crnl'
      return
    }
    this.state = 'start_field'
    this.startField(c)
  }

  private inField(c: string | null, newline: boolean): void {
    if (newline || c === null) this.endOfLine(c)
    else if (c === ',') {
      this.save()
      this.state = 'start_field'
    } else this.field += c
  }

  private inQuotedField(c: string | null): void {
    if (c === null) return
    if (c === '"') this.state = 'quote_in_quoted_field'
    else this.field += c
  }

  private quoteInQuotedField(c: string | null, newline: boolean): void {
    if (c === '"') {
      this.field += c
      this.state = 'in_quoted_field'
    } else if (c === ',') {
      this.save()
      this.state = 'start_field'
    } else if (newline || c === null) this.endOfLine(c)
    else {
      this.field += c
      this.state = 'in_field'
    }
  }

  private eatCrnl(c: string | null, newline: boolean): void {
    if (newline) return
    if (c === null) this.state = 'start_record'
    else
      throw new CsvLineError(
        "new-line character seen in unquoted field - do you need to open the file with newline=''?",
      )
  }

  step(c: string | null): void {
    const newline = c === '\n' || c === '\r'
    switch (this.state) {
      case 'start_record':
        return this.startRecord(c, newline)
      case 'start_field':
        return this.startField(c)
      case 'in_field':
        return this.inField(c, newline)
      case 'in_quoted_field':
        return this.inQuotedField(c)
      case 'quote_in_quoted_field':
        return this.quoteInQuotedField(c, newline)
      case 'eat_crnl':
        return this.eatCrnl(c, newline)
    }
  }
}

/** One record through the state machine, from its first line; more lines
 * come from `more` while a quoted field is open (`undefined` = end of
 * data). */
const parseRecord = (
  first: string,
  more: () => string | undefined,
): string[] => {
  const machine = new RecordMachine()
  let line: string | undefined = first
  for (;;) {
    for (const c of line) machine.step(c)
    machine.step(null)
    if (machine.state === 'start_record') return machine.fields
    line = more()
    if (line === undefined) {
      // End of data inside a record: not strict, so the field stays.
      if (machine.field.length > 0 || machine.state === 'in_quoted_field')
        machine.save()
      return machine.fields
    }
  }
}

/** A `csv.reader` row and its `line_num` (physical lines read so far). */
export interface CsvRecord {
  readonly fields: string[]
  readonly line: number
}

/** `csv.reader` fed lines (from a `LineSplitter`) a batch at a time. A
 * blank line is an empty record, as Python's. */
export class CsvRecords {
  private pending: string[] = []
  private line = 0

  /** The records complete in these lines; `final` marks the end of data.
   * A quoted record still open waits for the next batch. */
  push(lines: readonly string[], final = false): CsvRecord[] {
    const buffer = this.pending.length > 0 ? [...this.pending, ...lines] : lines
    this.pending = []
    const out: CsvRecord[] = []
    let at = 0
    while (at < buffer.length) {
      const text = buffer[at]!
      if (!text.includes('"')) {
        at += 1
        this.line += 1
        const body = text.replace(/\r\n$|\r$|\n$/, '')
        const fields = body === '' ? [] : body.split(',')
        for (const field of fields) checkLength(field)
        out.push({ fields, line: this.line })
        continue
      }
      const start = at
      at += 1
      try {
        const fields = parseRecord(text, () => {
          if (at < buffer.length) return buffer[at++]
          if (final) return undefined
          throw NEED_MORE
        })
        this.line += at - start
        out.push({ fields, line: this.line })
      } catch (error) {
        if (error !== NEED_MORE) throw error
        this.pending = buffer.slice(start)
        return out
      }
    }
    return out
  }
}

/** Python's `csv.DictReader` over `CsvRecords`: the first row names the
 * columns, a blank row is skipped, a short row's missing columns are
 * `null` (`restval`). */
export class CsvDictRows {
  private columns: ReadonlyMap<string, number> | undefined

  /** The rows of these records as column lookups. A column the header
   * does not name throws Python's `KeyError`. */
  push(
    records: readonly CsvRecord[],
  ): Array<(column: string) => string | null> {
    const rows: Array<(column: string) => string | null> = []
    for (const { fields } of records) {
      if (this.columns === undefined) {
        this.columns = new Map(fields.map((name, i) => [name, i] as const))
        continue
      }
      if (fields.length === 0) continue
      const columns = this.columns
      rows.push((column) => {
        const at = columns.get(column)
        if (at === undefined) throw pythonError('KeyError', pyReprStr(column))
        return fields[at] ?? null
      })
    }
    return rows
  }
}

// The catalog's files as streams of text lines, a batch per chunk, so a dump of gigabytes never sits in memory
// whole: gzip as Python's `gzip.open(path, "rt", encoding="utf-8", newline="")`, any byte stream (a ZIP member) as
// `TextIOWrapper(..., encoding="utf-8", newline="")`. The steps consume the batches inside an Effect with
// `forEachBatch`.

/** The decompressed bytes of a gzip file (every member, as Python's). */
export async function* gzipBytes(path: string): AsyncGenerator<Buffer> {
  const source = createReadStream(path, { highWaterMark: 1 << 20 })
  const gunzip = createGunzip({ chunkSize: 1 << 20 })
  source.on('error', (error) => gunzip.destroy(error))
  try {
    for await (const chunk of source.pipe(gunzip)) yield chunk as Buffer
  } finally {
    source.destroy()
    gunzip.destroy()
  }
}

/** UTF-8 text, a decoded chunk at a time; invalid UTF-8 throws, as
 * Python's strict decoding does. The BOM stays (`utf-8`, not `utf-8-sig`). */
export async function* utf8Text(
  bytes: AsyncIterable<Buffer>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  for await (const chunk of bytes) yield decoder.decode(chunk, { stream: true })
  const rest = decoder.decode()
  if (rest.length > 0) yield rest
}

/** The lines of a text stream (each with its line break), a batch per
 * chunk. */
export async function* lineBatches(
  text: AsyncIterable<string>,
): AsyncGenerator<string[]> {
  const splitter = new LineSplitter()
  for await (const chunk of text) {
    const lines = splitter.push(chunk)
    if (lines.length > 0) yield lines
  }
  const last = splitter.end()
  if (last.length > 0) yield last
}

/** Runs `use` on each batch of an async source, in order. A source that
 * throws is a defect (Python's uncaught exception: `internal`); the source
 * is closed on any exit. */
export const forEachBatch = <A, E, R>(
  source: AsyncIterable<A>,
  use: (batch: A) => Effect.Effect<void, E, R>,
): Effect.Effect<void, E, R> =>
  Effect.suspend(() => {
    const iterator = source[Symbol.asyncIterator]()
    const loop: Effect.Effect<void, E, R> = Effect.gen(function* () {
      for (;;) {
        const next = yield* Effect.promise(() => iterator.next())
        if (next.done === true) return
        yield* use(next.value)
      }
    })
    return loop.pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          await iterator.return?.()
        }),
      ),
    )
  })

// The Wikidata side of the Catalog (`catalogo/wikidata.py`): which properties become edges and age ratings, the
// dump groups of the manifest, and the SPARQL JSON results read as a stream (Python's `ijson`), since the ids dump
// inflates to almost 300 MB.

/** Wikidata property → edge predicate. */
export const EDGES: ReadonlyMap<string, string> = new Map([
  ['P57', 'diretor'],
  ['P161', 'elenco'],
  ['P136', 'genero'],
  ['P495', 'pais'],
  ['P364', 'idioma'],
  ['P921', 'tema'],
  ['P144', 'baseado_em'],
  ['P179', 'serie'],
  ['P58', 'roteiro'],
  ['P86', 'musica'],
  ['P344', 'fotografia'],
  ['P162', 'produtor'],
  ['P272', 'estudio'],
  ['P840', 'local_da_narrativa'],
  ['P166', 'premio'],
  ['P1411', 'indicacao'],
  ['P750', 'distribuidora'],
  ['P170', 'criador'],
  ['P1040', 'montador'],
  ['P2515', 'figurinista'],
  ['P2554', 'diretor_de_arte'],
])

/** A Série de TV's creator (#509): an edge of `EDGES` asked in a group of
 * its own, so a manifest from before it still rebuilds. */
const CREATOR = 'P170'

/** The film editor, the costume designer and the production designer
 * (#3811), in a group of their own for the same reason. */
const CREW = ['P1040', 'P2515', 'P2554']

/** TMDB's number of a person and of a company (#3819), by the kind they have
 * in `itens_tmdb`. */
export const TMDB_NUMBERS: ReadonlyMap<string, string> = new Map([
  ['P4985', 'person'],
  ['P11806', 'company'],
])

/** The edges of the people and the studios a title's page links to. */
const CREDITED = [
  'P57',
  'P161',
  'P58',
  'P86',
  'P344',
  'P162',
  'P272',
  CREATOR,
  ...CREW,
]

/** The properties of `EDGES` that other groups ask for. */
const OWN_GROUP: ReadonlySet<string> = new Set(['P161', CREATOR, ...CREW])

/** The Criterion Collection (#411), the target of the `colecao` edge. */
const CRITERION = 'Q1204187'

/** Wikidata property with a literal value (an id, a spine number) → the
 * edge it becomes: a film with any of them is on the list (#411). */
export const LIST_EDGES: ReadonlyMap<string, readonly [string, string]> =
  new Map([
    ['P9584', ['colecao', CRITERION]],
    ['P12279', ['colecao', CRITERION]],
  ])

/** The age-rating properties (Python's `CLASSIFICACOES`). */
export const RATING_PROPERTIES: ReadonlySet<string> = new Set([
  'P2758',
  'P1981',
  'P2684',
  'P5970',
  'P2756',
  'P1657',
  'P2747',
  'P3306',
  'P2363',
  'P3216',
  'P2637',
  'P2629',
  'P3156',
  'P3402',
  'P3834',
  'P7573',
  'P5150',
  'P3650',
  'P6658',
  'P5201',
  'P3818',
  'P3428',
  'P4437',
  'P8889',
  'P9086',
  'P7327',
  'P8874',
  'P5152',
  'P6452',
  'P10994',
  'P11611',
])

/** The manifest's Wikidata dump groups and their properties, in Python's
 * order (a group is one dump, or one dump per property). */
export const GROUPS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['ids', ['P345', 'P4947', 'P6127', 'P4983', 'P577', 'P4835']],
  ['elenco', ['P161']],
  [
    'conteudo',
    [
      ...[...EDGES.keys()].filter((p) => !OWN_GROUP.has(p)),
      ...RATING_PROPERTIES,
    ],
  ],
  ['atores', ['P345']],
  ['series', ['P31']],
  ['subgeneros', ['P279']],
  ['colecao', [...LIST_EDGES.keys()]],
  ['criador', [CREATOR]],
  ['equipe', CREW],
  ['tmdb', [...TMDB_NUMBERS.keys()]],
]

/** Groups a manifest from before #35 (atores), #48 (subgeneros), #49
 * (series), #411 (colecao), #509 (criador), #3811 (equipe) or #3819 (tmdb)
 * does not have. */
const OPTIONAL_GROUPS: ReadonlySet<string> = new Set([
  'atores',
  'series',
  'subgeneros',
  'colecao',
  'criador',
  'equipe',
  'tmdb',
])

/** Of the groups this code loads, those `manifest` names no dump of. A build
 * goes on without them, and its database lacks what they give. */
const absentGroups = (manifest: string): string[] => {
  const { dumps } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    dumps?: Record<string, unknown>
  }
  const names = new Set(Object.keys(dumps ?? {}))
  return GROUPS.filter(
    ([group, properties]) =>
      !names.has(wikidataName(group)) &&
      !properties.some((property) => names.has(wikidataName(group, property))),
  ).map(([group]) => `wikidata-${group}`)
}

/** `absentGroups` of the manifest at `path`; a manifest that is not there, or
 * does not read, is for `readVersions` to refuse. */
export const missingGroups = (path: string): string[] => {
  try {
    return absentGroups(path)
  } catch {
    // `readVersions` says why, when the build reads it.
    return []
  }
}

/** A SPARQL term: `{ type, value, ... }`. */
interface Term {
  readonly type?: string
  readonly value: string
  readonly [key: string]: unknown
}

/** One result row: variable → term. */
export type Binding = Readonly<Record<string, Term | undefined>>

const IRI = [
  'http://www.wikidata.org/entity/',
  'https://www.wikidata.org/entity/',
]

/** The QID of a term that is a Wikidata item IRI, or `undefined`. */
export const qid = (term: Term | undefined): string | undefined => {
  if (term === undefined || term.type !== 'uri') return undefined
  const value = term.value
  if (!IRI.some((prefix) => value.startsWith(prefix))) return undefined
  const item = value.slice(value.lastIndexOf('/') + 1)
  return /^Q[0-9]+$/.test(item) ? item : undefined
}

/** The last segment of a term's IRI (Python's `_id`). */
export const lastSegment = (term: Term | undefined): string => {
  if (term === undefined) throw pythonError('KeyError', "'value'")
  return term.value.slice(term.value.lastIndexOf('/') + 1)
}

const OPEN_BRACE = 123
const CLOSE_BRACE = 125
const OPEN_BRACKET = 91
const CLOSE_BRACKET = 93
const QUOTE = 34
const BACKSLASH = 92
const COLON = 58
const COMMA = 44

const incomplete = () =>
  pythonError('ValueError', 'resultado SPARQL ausente ou incompleto')

/** Scans a SPARQL JSON result fed in chunks. Each object of
 * `results.bindings` is cut out by its braces and parsed on its own; the
 * envelope (`results.bindings` and QLever's `meta.result-size-total`) is
 * followed by the keys of the first two levels. */
class SparqlScanner {
  /** The containers open: `{` or `[`, with the key each sits under. */
  private readonly stack: Array<{ kind: number; key: string | undefined }> = []
  private buffer = ''
  private at = 0
  private inString = false
  private escaped = false
  private stringStart = -1
  private lastKey: string | undefined
  private itemStart = -1
  private numberStart = -1
  bindings = false
  count = 0
  expected: number | undefined

  private path(): string {
    return this.stack
      .slice(1)
      .map((frame) => frame.key ?? '')
      .join('.')
  }

  /** Drops the text behind every token still open, and appends `text`. */
  private refill(text: string): void {
    const keep =
      this.itemStart >= 0
        ? this.itemStart
        : this.stringStart >= 0
          ? this.stringStart
          : this.numberStart >= 0
            ? this.numberStart
            : this.at
    this.buffer = this.buffer.slice(keep) + text
    this.at -= keep
    if (this.itemStart >= 0) this.itemStart -= keep
    if (this.stringStart >= 0) this.stringStart -= keep
    if (this.numberStart >= 0) this.numberStart -= keep
  }

  /** A character inside a string; at its end, a kept string is the key. */
  private stringChar(c: number): void {
    if (this.escaped) this.escaped = false
    else if (c === BACKSLASH) this.escaped = true
    else if (c === QUOTE) {
      this.inString = false
      if (this.stringStart >= 0) {
        this.lastKey = JSON.parse(
          this.buffer.slice(this.stringStart, this.at + 1),
        ) as string
        this.stringStart = -1
      }
    }
  }

  /** A number of the first two levels ends: keep QLever's count. */
  private endNumber(): void {
    if (this.numberStart >= 0 && !/[0-9eE+\-.]/.test(this.buffer[this.at]!)) {
      if (this.path() === 'meta' && this.lastKey === 'result-size-total')
        this.expected = Number(this.buffer.slice(this.numberStart, this.at))
      this.numberStart = -1
    }
  }

  private openContainer(c: number, depth: number): void {
    const inBindings =
      c === OPEN_BRACE &&
      depth === 3 &&
      this.stack[2]!.kind === OPEN_BRACKET &&
      this.path() === 'results.bindings'
    if (inBindings) this.itemStart = this.at
    if (
      c === OPEN_BRACKET &&
      depth === 2 &&
      this.path() === 'results' &&
      this.lastKey === 'bindings'
    )
      this.bindings = true
    this.stack.push({
      kind: c,
      key: depth === 0 ? undefined : this.lastKey,
    })
    this.lastKey = undefined
  }

  private closeContainer(out: Binding[]): void {
    this.stack.pop()
    if (this.itemStart >= 0 && this.stack.length === 3) {
      out.push(
        JSON.parse(this.buffer.slice(this.itemStart, this.at + 1)) as Binding,
      )
      this.count += 1
      this.itemStart = -1
    }
    this.lastKey = this.stack.length > 0 ? this.stack.at(-1)!.key : undefined
  }

  push(text: string): Binding[] {
    this.refill(text)
    const out: Binding[] = []
    const buffer = this.buffer
    for (; this.at < buffer.length; this.at++) {
      const c = buffer.charCodeAt(this.at)
      if (this.inString) {
        this.stringChar(c)
        continue
      }
      this.endNumber()
      const depth = this.stack.length
      if (c === QUOTE) {
        this.inString = true
        // Keys and values of the first two levels are short: keep them.
        if (depth <= 2 && this.itemStart < 0) this.stringStart = this.at
      } else if (c === OPEN_BRACE || c === OPEN_BRACKET)
        this.openContainer(c, depth)
      else if (c === CLOSE_BRACE || c === CLOSE_BRACKET)
        this.closeContainer(out)
      else if (c === COMMA || c === COLON) {
        if (c === COMMA && this.stack.at(-1)?.kind === OPEN_BRACE)
          this.lastKey = undefined
      } else if (
        depth <= 2 &&
        this.itemStart < 0 &&
        this.numberStart < 0 &&
        /[0-9-]/.test(buffer[this.at]!)
      )
        this.numberStart = this.at
    }
    return out
  }

  end(): void {
    if (this.numberStart >= 0) {
      this.push(' ')
    }
    if (this.inString || this.stack.length > 0) throw incomplete()
  }
}

/** `resposta`: the rows of a SPARQL JSON result read from `bytes`, a batch
 * per chunk. A result with no `results.bindings`, cut short, or with fewer
 * rows than QLever's `meta.result-size-total` throws Python's
 * `ValueError`. */
export async function* sparqlBindings(
  bytes: AsyncIterable<Buffer>,
): AsyncGenerator<Binding[]> {
  const scanner = new SparqlScanner()
  for await (const text of utf8Text(bytes)) {
    const rows = scanner.push(text)
    if (rows.length > 0) yield rows
  }
  scanner.end()
  if (
    !scanner.bindings ||
    (scanner.expected !== undefined && scanner.expected !== scanner.count)
  )
    throw incomplete()
}

/** `linhas`: the rows of a gzipped SPARQL JSON result, a batch per chunk. */
export const sparqlRows = (path: string): AsyncGenerator<Binding[]> =>
  sparqlBindings(gzipBytes(path))

/** Where `atualizar` asks first, and the per-property fallback. */
export const QLEVER = 'https://qlever.dev/api/wikidata'
export const WDQS = 'https://query.wikidata.org/sparql'

const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>`

/** P179 also points at lists and rankings: a series is an item with P31
 * under one of these classes (film series, media franchise). Only a film
 * series counts for the Série na ordem (#165), so the series dump says
 * which of the two each class falls under (`?raiz`). */
export const FILM_SERIES = 'Q24856'
const MEDIA_FRANCHISE = 'Q196600'
const SERIES = [FILM_SERIES, MEDIA_FRANCHISE]

/** `x` has an IMDb id and one of the items as its `property`. */
const withOneOf = (x: string, property: string, items: readonly string[]) =>
  `{ VALUES ?${property} { ${items.map((item) => `wd:${item}`).join(' ')} } ${x} wdt:P345 [] ; wdt:${property} ?${property} }`

/** `?x` is a film, or a TV series (under Q5398426) with an IMDb id: the
 * Catálogo's Séries de TV get the same edges as films (#509, map #460). An
 * OVA or a special is neither (#4185): what has an IMDb id and a language or
 * a country of the rule of Anime comes too, whatever its class. */
const title = (x: string): string =>
  [
    `{ ${x} wdt:P31 wd:Q11424 }`,
    `{ ${x} wdt:P31/wdt:P279* wd:Q5398426 ; wdt:P345 [] }`,
    withOneOf(x, 'P364', ANIME_LANGUAGES),
    withOneOf(x, 'P495', ANIME_COUNTRIES),
  ].join(' UNION ')

const SCOPES: Readonly<Record<string, string>> = {
  ids: `${title('?item')} UNION { ?item wdt:P6127 ?slug }`,
  atores: `${title('?filme')}\n    ?filme wdt:P161 ?item .`,
  series:
    '?filme wdt:P31 wd:Q11424 ; wdt:P179 ?item .\n' +
    `    ?valor wdt:P279* ?raiz . VALUES ?raiz { ${SERIES.map((q) => `wd:${q}`).join(' ')} }`,
  // The titles' genres and every class above them, so the hierarchy stays
  // whole even where no title uses an intermediate genre.
  subgeneros: `{ SELECT DISTINCT ?item WHERE { ${title('?filme')}\n    ?filme wdt:P136/wdt:P279* ?item . } }`,
  tmdb: `{ SELECT DISTINCT ?item WHERE { ${title('?filme')}\n    VALUES ?papel { ${CREDITED.map((p) => `wdt:${p}`).join(' ')} }\n    ?filme ?papel ?item . } }`,
}

/** The variables a group's scope binds besides `?item ?p ?valor`. */
const EXTRA_VARIABLES: Readonly<Record<string, string>> = {
  series: ' ?raiz',
}

/** `consulta`: the SPARQL query of a group, for some of its properties. */
export const groupQuery = (
  group: string,
  properties: readonly string[],
): string => `${PREFIXES}
SELECT DISTINCT ?item ?p ?valor${EXTRA_VARIABLES[group] ?? ''} WHERE {
    ${SCOPES[group] ?? title('?item')}
    VALUES ?p { ${properties.map((p) => `wdt:${p}`).join(' ')} }
    ?item ?p ?valor .
}`

/** `consulta_rotulos`: the labels and language codes of some items; the
 * `pt-br` label is a source of the Brazilian title (#467). */
export const labelsQuery = (items: readonly string[]): string => `${PREFIXES}
SELECT ?valor ?pt ?ptbr ?en ?mul ?codigo WHERE {
    VALUES ?valor { ${items.map((item) => `wd:${item}`).join(' ')} }
    OPTIONAL { ?valor rdfs:label ?pt FILTER(LANG(?pt) = "pt") }
    OPTIONAL { ?valor rdfs:label ?ptbr FILTER(LANG(?ptbr) = "pt-br") }
    OPTIONAL { ?valor rdfs:label ?en FILTER(LANG(?en) = "en") }
    OPTIONAL { ?valor rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
    OPTIONAL { ?valor wdt:P218 ?codigo }
}`

// The IMDb's gzipped TSVs as Python's `csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)` reads them: no
// quoting, a field ends at a tab, a record at a line break. Only the named columns are cut out of each line:
// title.principals has close to 100 million lines.

const body = (line: string): string => {
  const end = line.endsWith('\r\n')
    ? line.length - 2
    : line.endsWith('\n') || line.endsWith('\r')
      ? line.length - 1
      : line.length
  return line.slice(0, end)
}

/** The fields at `indexes` (ascending order not required) of one line. */
const cut = (
  line: string,
  wanted: readonly number[],
  last: number,
): string[] => {
  const fields: string[] = []
  let start = 0
  for (let field = 0; field <= last; field++) {
    if (start > line.length)
      throw pythonError('IndexError', 'list index out of range')
    let end = line.indexOf('\t', start)
    if (end < 0) end = line.length
    fields.push(line.slice(start, end))
    start = end + 1
  }
  return wanted.map((i) => fields[i]!)
}

/** The named columns of each row after the header, a batch per chunk. */
export async function* tsvColumns(
  path: string,
  columns: readonly string[],
): AsyncGenerator<string[][]> {
  let indexes: number[] | undefined
  let last = 0
  for await (const lines of lineBatches(utf8Text(gzipBytes(path)))) {
    const rows: string[][] = []
    for (const line of lines) {
      const text = body(line)
      if (indexes === undefined) {
        const header = text === '' ? [] : text.split('\t')
        indexes = columns.map((column) => {
          const at = header.indexOf(column)
          if (at < 0)
            throw pythonError(
              'ValueError',
              `${pyReprStr(column)} is not in list`,
            )
          return at
        })
        last = Math.max(...indexes)
        continue
      }
      // A blank line is an empty record: indexing it fails, as in Python.
      if (text === '')
        throw pythonError('IndexError', 'list index out of range')
      rows.push(cut(text, indexes, last))
    }
    if (rows.length > 0) yield rows
  }
}

// The festival competitions dump (#411): the films of the main competition of each Cannes, Berlin and Venice
// edition, read from the edition's article on the English Wikipedia (CC BY-SA). `update` builds it; the `rebuild`
// turns each film into an edge `competicao` → the festival.

/** The dump's name in the manifest; optional, a manifest from before #411
 * does not have it. */
export const COMPETITIONS = 'wikipedia-competicoes.json.gz'

/** The Fonte of the edges. */
export const WIKIPEDIA = 'Wikipedia'

/** One edition: its festival and edition items, the article and revision
 * read, the heading of the section taken (null without one), and the items
 * its film links lead to. A director or a country that comes along is no
 * film of the Catálogo, and the loading drops it. */
export interface Edition {
  readonly festival: string
  readonly edition: string
  readonly article: string
  readonly revision: number
  readonly section: string | null
  readonly items: ReadonlyArray<string>
}

const QID = /^Q[0-9]+$/

const isEdition = (value: unknown): value is Edition => {
  if (typeof value !== 'object' || value === null) return false
  const edition = value as Record<string, unknown>
  return (
    typeof edition['festival'] === 'string' &&
    QID.test(edition['festival']) &&
    typeof edition['edition'] === 'string' &&
    typeof edition['article'] === 'string' &&
    typeof edition['revision'] === 'number' &&
    (edition['section'] === null || typeof edition['section'] === 'string') &&
    Array.isArray(edition['items']) &&
    edition['items'].every((item) => typeof item === 'string' && QID.test(item))
  )
}

/** The editions of a dump's JSON text; a dump of another shape throws
 * Python's `ValueError`. */
export const parseCompetitions = (text: string): ReadonlyArray<Edition> => {
  const parsed: unknown = JSON.parse(text)
  const editions =
    typeof parsed === 'object' && parsed !== null && 'editions' in parsed
      ? parsed.editions
      : undefined
  if (!Array.isArray(editions) || !editions.every(isEdition))
    throw pythonError('ValueError', `${COMPETITIONS} fora do formato`)
  return editions
}

/** The editions of the gzipped dump at `path`. */
export const readCompetitions = (path: string): ReadonlyArray<Edition> =>
  parseCompetitions(gunzipSync(readFileSync(path)).toString('utf8'))

// Building the dump, for `update`.

/** Cannes, Berlin and Venice. */
export const FESTIVALS: ReadonlyArray<string> = ['Q42369', 'Q130871', 'Q49024']

/** The festivals' editions with an English Wikipedia article. */
export const EDITIONS_QUERY = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX schema: <http://schema.org/>
SELECT DISTINCT ?festival ?edition ?article WHERE {
    VALUES ?festival { ${FESTIVALS.map((q) => `wd:${q}`).join(' ')} }
    ?edition wdt:P179 ?festival .
    ?article schema:about ?edition ; schema:isPartOf <https://en.wikipedia.org/> .
}`

export const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php'

/** Titles per API request: the MediaWiki limit for a client without the
 * bot right. */
const BATCH = 50

/** Articles the heading rule gets wrong: `none`, an edition without a
 * competition (Venice from 1969 to 1979 gave no Golden Lion); `lead`, a
 * competition section whose sub-sections are other sections of the
 * festival, so only its text before them counts. */
const OVERRIDES: ReadonlyMap<string, 'none' | 'lead'> = new Map([
  ...['30th', '31st', '32nd', '33rd', '34th', '35th', '36th'].map(
    (n) => [`${n} Venice International Film Festival`, 'none'] as const,
  ),
  ['66th Berlin International Film Festival', 'lead'],
])

const HEADING = /^(={2,6})\s*(.*?)\s*\1\s*$/gm
const JUDGED = /jur|award|prize|winner/i
const SKIP =
  /out of|short|jury|juries|award|prize|cin[ée]fondation|orizzonti|horizons|first feature|debut|classics|un certain/i
const COMPETITION =
  /competition|concorso|venezia \d+|official selection|feature films|films? (in|selected)/i
const LINK = /\[\[([^|\]#]+)(?:#[^|\]]*)?(?:\|[^\]]*)?\]\]/

/** A heading's text without markup: tags, italics, and links as their
 * label. */
const plain = (text: string): string =>
  text
    .replace(
      /<[^>]+>|''+|\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g,
      (_, label: string | undefined) => label ?? '',
    )
    .trim()

interface Heading {
  readonly start: number
  readonly end: number
  readonly level: number
  readonly text: string
}

const headingsOf = (text: string): ReadonlyArray<Heading> =>
  [...text.matchAll(HEADING)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    level: match[1]!.length,
    text: plain(match[2]!),
  }))

interface Section {
  readonly heading: string
  readonly body: string
}

/** The main competition's section: the first heading that names a
 * competition (or an official selection) outside the juries and awards,
 * and not a side section; an official selection with sub-sections narrows
 * to its competition one. `lead` keeps only the text before the first
 * sub-section. */
const competitionSection = (
  text: string,
  lead = false,
): Section | undefined => {
  const headings = headingsOf(text)
  let parent = ''
  for (const [index, heading] of headings.entries()) {
    if (heading.level === 2) parent = heading.text
    if (JUDGED.test(parent) || JUDGED.test(heading.text)) continue
    if (!COMPETITION.test(heading.text) || SKIP.test(heading.text)) continue
    const next = headings.slice(index + 1)
    const end =
      (lead ? next[0] : next.find((h) => h.level <= heading.level))?.start ??
      text.length
    const body = text.slice(heading.end, end)
    if (!lead && headingsOf(body).length > 0) {
      const inner = competitionSection(body)
      if (inner !== undefined)
        return {
          heading: `${heading.text} > ${inner.heading}`,
          body: inner.body,
        }
    }
    return { heading: heading.text, body }
  }
  return undefined
}

const TABLE_ATTRIBUTES = ['style', 'rowspan', 'class']

/** The film links of a section: links in italics, the link of each table
 * row's first cell, and the first link of each bullet. Links to other
 * namespaces fall out. */
const filmLinks = (body: string): ReadonlyArray<string> => {
  const found = new Set<string>()
  for (const match of body.matchAll(/''+\s*\[\[([^|\]#]+)/g))
    found.add(match[1]!.trim())
  for (const match of body.matchAll(/\[\[([^|\]#]+)[^\]]*\]\]\s*''/g))
    found.add(match[1]!.trim())
  for (const row of body.split(/\n\|-/)) {
    const cells = row.split(/\n\||\|\|/).filter((cell) => cell.trim() !== '')
    const first = cells[0]
    if (first === undefined) continue
    const cell = TABLE_ATTRIBUTES.some((a) => first.trimStart().startsWith(a))
      ? (cells[1] ?? '')
      : first
    const link = LINK.exec(cell)
    if (link) found.add(link[1]!.trim())
  }
  for (const line of body.split('\n'))
    if (line.startsWith('*')) {
      const link = LINK.exec(line)
      if (link) found.add(link[1]!.trim())
    }
  return [...found]
    .filter((title) => title !== '' && !title.includes(':'))
    .map((title) => title.charAt(0).toUpperCase() + title.slice(1))
}

/** One answer's `query`, loosely typed. */
interface QueryPart {
  readonly normalized?: ReadonlyArray<{ from: string; to: string }>
  readonly redirects?: ReadonlyArray<{ from: string; to: string }>
  readonly pages: ReadonlyArray<Record<string, unknown>>
}

/** Every `query` of a request, following `continue`. */
const queryAll = <E>(
  api: (params: Readonly<Record<string, string>>) => Effect.Effect<unknown, E>,
  params: Readonly<Record<string, string>>,
): Effect.Effect<ReadonlyArray<QueryPart>, E> =>
  Effect.gen(function* () {
    const parts: QueryPart[] = []
    let next: Record<string, string> | undefined = {}
    while (next !== undefined) {
      const answer = (yield* api({
        ...params,
        ...next,
        format: 'json',
        formatversion: '2',
      })) as { query?: QueryPart; continue?: Record<string, string> }
      if (answer.query !== undefined) parts.push(answer.query)
      next = answer.continue
    }
    return parts
  })

/** Where each title asked lands: normalized, then redirected. */
const landing = (parts: ReadonlyArray<QueryPart>) => {
  const normalized = new Map<string, string>()
  const redirected = new Map<string, string>()
  for (const part of parts) {
    for (const { from, to } of part.normalized ?? []) normalized.set(from, to)
    for (const { from, to } of part.redirects ?? []) redirected.set(from, to)
  }
  return (title: string) => {
    const name = normalized.get(title) ?? title
    return redirected.get(name) ?? name
  }
}

const batches = <A>(items: ReadonlyArray<A>): A[][] => {
  const out: A[][] = []
  for (let at = 0; at < items.length; at += BATCH)
    out.push(items.slice(at, at + BATCH))
  return out
}

interface Article {
  readonly festival: string
  readonly edition: string
  readonly title: string
}

/** The articles of the editions query's rows, once each, by title. */
const articlesOf = (rows: ReadonlyArray<Binding>): ReadonlyArray<Article> => {
  const byTitle = new Map<string, Article>()
  for (const row of rows) {
    const festival = qid(row['festival'])
    const edition = qid(row['edition'])
    const url = row['article']?.value
    if (festival === undefined || edition === undefined || url === undefined)
      continue
    const title = decodeURIComponent(
      url.slice(url.indexOf('/wiki/') + 6),
    ).replaceAll('_', ' ')
    if (!byTitle.has(title)) byTitle.set(title, { festival, edition, title })
  }
  return [...byTitle.values()].sort((a, b) => compare(a.title, b.title))
}

const compare = (a: string, b: string) => Number(a > b) - Number(a < b)

interface Page {
  readonly revision: number
  readonly text: string
}

/** The wikitext and revision of each article, by the title asked. */
const pagesOf = <E>(
  api: (params: Readonly<Record<string, string>>) => Effect.Effect<unknown, E>,
  titles: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const pages = new Map<string, Page>()
    for (const batch of batches(titles)) {
      const parts = yield* queryAll(api, {
        action: 'query',
        prop: 'revisions',
        rvprop: 'content|ids',
        rvslots: 'main',
        redirects: '1',
        titles: batch.join('|'),
      })
      const byTitle = new Map<string, Page>()
      for (const part of parts)
        for (const page of part.pages) {
          const revision = (
            page['revisions'] as
              | ReadonlyArray<{
                  revid?: number
                  slots?: { main?: { content?: string } }
                }>
              | undefined
          )?.[0]
          const text = revision?.slots?.main?.content
          if (typeof text === 'string' && typeof revision?.revid === 'number')
            byTitle.set(String(page['title']), {
              revision: revision.revid,
              text,
            })
        }
      const land = landing(parts)
      for (const title of batch) {
        const page = byTitle.get(land(title))
        if (page !== undefined) pages.set(title, page)
      }
    }
    return pages
  })

/** The Wikidata item of each title, through its page's `wikibase_item`. */
const itemsOf = <E>(
  api: (params: Readonly<Record<string, string>>) => Effect.Effect<unknown, E>,
  titles: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const items = new Map<string, string>()
    for (const batch of batches(titles)) {
      const parts = yield* queryAll(api, {
        action: 'query',
        prop: 'pageprops',
        ppprop: 'wikibase_item',
        redirects: '1',
        titles: batch.join('|'),
      })
      const byTitle = new Map<string, string>()
      for (const part of parts)
        for (const page of part.pages) {
          const item = (page['pageprops'] as { wikibase_item?: unknown })
            ?.wikibase_item
          if (typeof item === 'string' && QID.test(item))
            byTitle.set(String(page['title']), item)
        }
      const land = landing(parts)
      for (const title of batch) {
        const item = byTitle.get(land(title))
        if (item !== undefined) items.set(title, item)
      }
    }
    return items
  })

/** The dump's editions: each article of the editions query read through
 * `api` (the MediaWiki API, its parameters without the format), its
 * competition section taken, and its film links turned into items. An
 * article the API does not return is left out. */
export const buildCompetitions = <E>(
  rows: ReadonlyArray<Binding>,
  api: (params: Readonly<Record<string, string>>) => Effect.Effect<unknown, E>,
): Effect.Effect<ReadonlyArray<Edition>, E> =>
  Effect.gen(function* () {
    const articles = articlesOf(rows)
    const pages = yield* pagesOf(
      api,
      articles.map((article) => article.title),
    )
    const sections = new Map<string, Section | undefined>()
    for (const article of articles) {
      const page = pages.get(article.title)
      if (page === undefined) continue
      const override = OVERRIDES.get(article.title)
      sections.set(
        article.title,
        override === 'none'
          ? undefined
          : competitionSection(page.text, override === 'lead'),
      )
    }
    const linksOf = new Map(
      [...sections].map(([title, section]) => [
        title,
        section === undefined ? [] : filmLinks(section.body),
      ]),
    )
    const items = yield* itemsOf(
      api,
      [...new Set([...linksOf.values()].flat())].sort(compare),
    )
    return articles.flatMap((article): Edition[] => {
      const page = pages.get(article.title)
      if (page === undefined) return []
      const linked = new Set(
        linksOf.get(article.title)!.flatMap((link) => {
          const item = items.get(link)
          return item === undefined ? [] : [item]
        }),
      )
      return [
        {
          festival: article.festival,
          edition: article.edition,
          article: article.title,
          revision: page.revision,
          section: sections.get(article.title)?.heading ?? null,
          items: [...linked].sort(compare),
        },
      ]
    })
  })

// The versions manifest (`catalogo/versoes.py` `ler`): which dumps a rebuild reads, each pinned by date and SHA-256
// under `<catalog>/<sha256>/<name>`. The manifest is the EN one (`catalog-versions.json`: `source`, `date`).

export const IMDB_BASICS = 'title.basics.tsv.gz'
export const IMDB_RATINGS = 'title.ratings.tsv.gz'
/** Optional: a manifest from before #35 does not have it. */
export const IMDB_PRINCIPALS = 'title.principals.tsv.gz'
/** Optional: a manifest from before #507 does not have it. */
export const IMDB_EPISODES = 'title.episode.tsv.gz'
/** Optional: the titles of each film, the Brazilian one among them (#467). */
export const IMDB_AKAS = 'title.akas.tsv.gz'
export const LABELS = 'wikidata-rotulos.json.gz'
export const MOVIELENS = 'ml-32m.zip'
export const GENOME = 'genome_2021.zip'
/** Optional: its genome fills the films the Tag Genome 2021 lacks (#410). */
export const ML_LATEST = 'ml-latest.zip'
/** Optional, made by `pnpm model-tags` and pinned by `update` (#390). */
export const MODEL_TAGS = 'model-tags.jsonl.gz'
/** Optional: the TMDB pt-BR titles of the Candidatos, prefetched by
 * `update` (#468). Never committed: TMDB's data is not ours to share. */
export const TMDB_TITLES = 'tmdb-titulos-pt-br.jsonl.gz'
/** Optional: the TMDB extras of the Candidatos (BR certification, cast,
 * backdrop, BR alternative titles), prefetched by `update` (#568). Never
 * committed, like the titles. */
export const TMDB_EXTRAS = 'tmdb-extras.jsonl.gz'
/** Optional: the plot embeddings, made by a local model on a GPU machine
 * and pinned by `pnpm embeddings merge` (#1412, ADR 0009). Never
 * committed: the texts come from TMDB. */
export const EMBEDDINGS = 'embeddings.jsonl.gz'
const GROUPLENS = [MOVIELENS, GENOME]

/** One pinned dump. */
export interface Dump {
  /** Absent in a hand-made manifest; only the GroupLens loading reads it. */
  readonly source: string | undefined
  readonly date: string
  readonly sha256: string
}

/** The pinned dumps by file name, in the manifest's order. */
export type Dumps = ReadonlyMap<string, Dump>

/** `nome_wikidata`: a group's dump, or one property's of it. */
export const wikidataName = (group: string, property?: string): string =>
  `wikidata-${group}${property === undefined ? '' : `-${property}`}.json.gz`

/** Where a pinned dump sits. */
export const dumpPath = (catalog: string, name: string, dump: Dump): string =>
  join(catalog, dump.sha256, name)

const sha256 = (path: string): string => {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.allocUnsafe(1 << 22)
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null)
      if (read === 0) break
      hash.update(buffer.subarray(0, read))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

/** The message of a check that failed (Python's `ValueError`). */
class Invalid extends Error {}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

const difference = (a: ReadonlySet<string>, b: Iterable<string>) => {
  const out = new Set(a)
  for (const x of b) out.delete(x)
  return out
}

const subset = (a: Iterable<string>, b: ReadonlySet<string>) =>
  [...a].every((x) => b.has(x))

/** The manifest names every dump the catalog needs, and no other. */
const checkNames = (names: ReadonlySet<string>): void => {
  const required = new Set([IMDB_BASICS, IMDB_RATINGS, LABELS])
  if (GROUPLENS.some((name) => names.has(name))) {
    if (!GROUPLENS.every((name) => names.has(name)))
      throw new Invalid('faltam dumps da GroupLens')
    for (const name of GROUPLENS) required.add(name)
  }
  let rest = difference(names, [
    ...required,
    IMDB_PRINCIPALS,
    IMDB_EPISODES,
    IMDB_AKAS,
    ML_LATEST,
    COMPETITIONS,
    MODEL_TAGS,
    TMDB_TITLES,
    TMDB_EXTRAS,
    EMBEDDINGS,
  ])
  if (!subset(required, names))
    throw new Invalid('faltam os dumps do IMDb ou os rótulos do Wikidata')
  for (const [group, properties] of GROUPS) {
    const main = wikidataName(group)
    const groupNames = names.has(main)
      ? [main]
      : properties.map((p) => wikidataName(group, p))
    if (OPTIONAL_GROUPS.has(group) && !groupNames.some((n) => rest.has(n)))
      continue
    if (!subset(groupNames, rest))
      throw new Invalid(`faltam dumps do Wikidata (${group})`)
    rest = difference(rest, groupNames)
  }
  if (rest.size > 0)
    throw new Invalid(`dumps desconhecidos: ${[...rest].sort().join(', ')}`)
}

/** One dump of the manifest, its file checked against its SHA-256. */
const checkDump = (name: string, value: unknown, catalog: string): Dump => {
  const dump = value as Record<string, unknown>
  if (typeof dump !== 'object' || dump === null)
    throw new Invalid(`${name} is not an object`)
  for (const key of ['sha256', 'date'] as const)
    if (!(key in dump)) throw new Invalid(pyReprStr(key))
  const { sha256: pinned, date, source } = dump
  if (typeof date !== 'string' || pyIsoDate(date) === null)
    throw new Invalid(`Invalid isoformat string: ${pyReprStr(String(date))}`)
  if (typeof pinned !== 'string' || !/^[0-9a-f]{64}$/.test(pinned))
    throw new Invalid(`SHA-256 inválido para ${name}`)
  const entry: Dump = {
    source:
      typeof source === 'string'
        ? source
        : source === undefined
          ? undefined
          : JSON.stringify(source),
    date,
    sha256: pinned,
  }
  const file = dumpPath(catalog, name, entry)
  if (!isFile(file)) throw new Invalid(`dump fixado ausente: ${file}`)
  if (sha256(file) !== pinned) throw new Invalid(`SHA-256 diverge para ${name}`)
  return entry
}

const check = (manifest: string, catalog: string): Dumps => {
  const parsed: unknown = JSON.parse(readFileSync(manifest, 'utf8'))
  const raw =
    typeof parsed === 'object' && parsed !== null && 'dumps' in parsed
      ? parsed.dumps
      : undefined
  if (raw === undefined) throw new Invalid("'dumps'")
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new Invalid('dumps is not an object')
  const entries = Object.entries(raw as Record<string, unknown>)
  checkNames(new Set(entries.map(([name]) => name)))
  const dumps = new Map<string, Dump>()
  for (const [name, value] of entries)
    dumps.set(name, checkDump(name, value, catalog))
  return dumps
}

/** `ler`: the manifest's dumps, each file checked against its SHA-256. */
export const readVersions = (
  manifest: string,
  catalog: string,
): Effect.Effect<Dumps, EngineError> =>
  Effect.gen(function* () {
    if (!isFile(manifest))
      return yield* engineError(
        'missing_versions',
        `manifesto ausente em ${manifest}. Rode atualizar.`,
      )
    return yield* Effect.try({
      try: () => check(manifest, catalog),
      catch: (error) =>
        engineError(
          'invalid_versions',
          `${manifest}: ${error instanceof Error ? error.message : String(error)}`,
        ),
    })
  })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The manifest's raw entries; none without the file. */
export const manifestDumps = (versions: string): Record<string, unknown> => {
  if (!existsSync(versions)) return {}
  const parsed: unknown = JSON.parse(readFileSync(versions, 'utf8'))
  return isRecord(parsed) && isRecord(parsed['dumps']) ? parsed['dumps'] : {}
}

/** The manifest's pin of `name` while its file is in the catalog: what
 * `update` keeps when nothing newer comes. */
export const keptDump = (
  versions: string,
  catalog: string,
  name: string,
): PinnedDump | undefined => {
  const pin = manifestDumps(versions)[name]
  if (!isRecord(pin) || typeof pin['sha256'] !== 'string') return undefined
  return existsSync(join(catalog, pin['sha256'], name))
    ? (pin as unknown as PinnedDump)
    : undefined
}

/** Each key's keys sorted, as `json.dump(..., sort_keys=True)`. */
const sortedKeys = (value: unknown): unknown =>
  typeof value === 'object' && value !== null
    ? Object.fromEntries(
        Object.entries(value)
          // Code-unit order, as Python sorts str keys.
          .sort(([a], [b]) => Number(a > b) - Number(a < b))
          .map(([key, inner]) => [key, sortedKeys(inner)]),
      )
    : value

/** `versoes.gravar`: the manifest, replaced at once. */
export const writeManifest = (
  path: string,
  dumps: Readonly<Record<string, unknown>>,
) => {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = join(dirname(path), `.${basename(path)}.${process.pid}`)
  try {
    writeFileSync(
      temporary,
      `${JSON.stringify(sortedKeys({ dumps }), null, 2)}\n`,
    )
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, { force: true })
  }
}

// One member of a ZIP on disk, streamed: the GroupLens dumps are too big to read whole (genome_2021.zip is 1.9 GB,
// ml-32m's ratings.csv inflates to 900 MB). Python's `ZipFile(path).open(name)`: the central directory read from
// the end of the file (ZIP64 included), the last entry of the name, stored or deflated, and the CRC-32 checked at
// the end of the member.

const EOCD = 0x06054b50
const EOCD64 = 0x06064b50
const EOCD64_LOCATOR = 0x07064b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const EOCD_SIZE = 22
const MAX_COMMENT = 0xffff
const ZIP64_EXTRA = 0x0001

interface Member {
  readonly flags: number
  readonly method: number
  readonly crc: number
  readonly compressedSize: number
  readonly headerOffset: number
}

const read = (fd: number, position: number, length: number): Buffer => {
  const buffer = Buffer.alloc(length)
  const got = readSync(fd, buffer, 0, length, position)
  return buffer.subarray(0, got)
}

/** The sizes and offset of a ZIP64 extra field, for the 32-bit fields that
 * hold 0xFFFFFFFF. */
const zip64 = (
  extra: Buffer,
  sizes: { size: number; compressedSize: number; headerOffset: number },
) => {
  let at = 0
  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at)
    const length = extra.readUInt16LE(at + 2)
    if (id === ZIP64_EXTRA) {
      let field = at + 4
      const next = () => {
        const value = Number(extra.readBigUInt64LE(field))
        field += 8
        return value
      }
      if (sizes.size === 0xffffffff) sizes.size = next()
      if (sizes.compressedSize === 0xffffffff) sizes.compressedSize = next()
      if (sizes.headerOffset === 0xffffffff) sizes.headerOffset = next()
      return
    }
    at += 4 + length
  }
}

/** Where the central directory is: its size, its offset as recorded, and
 * where it ends in the file. */
const locateDirectory = (fd: number) => {
  const fileSize = fstatSync(fd).size
  if (fileSize < EOCD_SIZE) throw badZip('File is not a zip file')
  const tailStart = Math.max(0, fileSize - MAX_COMMENT - EOCD_SIZE)
  const tail = read(fd, tailStart, fileSize - tailStart)
  let end = -1
  for (let at = tail.length - EOCD_SIZE; at >= 0; at--)
    if (tail.readUInt32LE(at) === EOCD) {
      end = at
      break
    }
  if (end < 0) throw badZip('File is not a zip file')
  let size = tail.readUInt32LE(end + 12)
  let offset = tail.readUInt32LE(end + 16)
  let directoryEnd = tailStart + end
  const locator = tailStart + end - 20
  if (locator >= 0) {
    const bytes = read(fd, locator, 20)
    if (bytes.readUInt32LE(0) === EOCD64_LOCATOR) {
      const at = Number(bytes.readBigUInt64LE(8))
      const record = read(fd, at, 56)
      if (record.readUInt32LE(0) !== EOCD64)
        throw badZip('Corrupt zip64 end of central directory locator')
      size = Number(record.readBigUInt64LE(40))
      offset = Number(record.readBigUInt64LE(48))
      directoryEnd = locator - 56
    }
  }
  return { size, offset, directoryEnd }
}

/** The central directory's entry for `name` (the last of that name). */
const findMember = (fd: number, name: string): Member => {
  const { size, offset, directoryEnd } = locateDirectory(fd)
  // The archive may sit after other bytes; zipfile shifts every offset.
  const shift = directoryEnd - size - offset
  if (shift < 0) throw badZip('File is not a zip file')
  const directory = read(fd, directoryEnd - size, size)
  let found: Member | undefined
  let at = 0
  while (at < directory.length) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== CENTRAL)
      throw badZip('Bad magic number for central directory')
    const flags = directory.readUInt16LE(at + 8)
    const nameLength = directory.readUInt16LE(at + 28)
    const extraLength = directory.readUInt16LE(at + 30)
    const commentLength = directory.readUInt16LE(at + 32)
    const entryName = decodeName(
      directory.subarray(at + 46, at + 46 + nameLength),
      (flags & 0x800) !== 0,
    )
    if (entryName === name) {
      const sizes = {
        size: directory.readUInt32LE(at + 24),
        compressedSize: directory.readUInt32LE(at + 20),
        headerOffset: directory.readUInt32LE(at + 42),
      }
      const extraStart = at + 46 + nameLength
      zip64(directory.subarray(extraStart, extraStart + extraLength), sizes)
      found = {
        flags,
        method: directory.readUInt16LE(at + 10),
        crc: directory.readUInt32LE(at + 16),
        compressedSize: sizes.compressedSize,
        headerOffset: sizes.headerOffset + shift,
      }
    }
    at += 46 + nameLength + extraLength + commentLength
  }
  if (found === undefined)
    throw pythonError(
      'KeyError',
      `"There is no item named ${pyReprStr(name)} in the archive"`,
    )
  return found
}

/** Where the member's data starts, after its local header. */
const dataStart = (fd: number, name: string, member: Member): number => {
  const header = read(fd, member.headerOffset, 30)
  if (header.length < 30 || header.readUInt32LE(0) !== LOCAL)
    throw badZip('Bad magic number for file header')
  const nameLength = header.readUInt16LE(26)
  const extraLength = header.readUInt16LE(28)
  const headerName = decodeName(
    read(fd, member.headerOffset + 30, nameLength),
    (member.flags & 0x800) !== 0,
  )
  if (headerName !== name)
    throw badZip(
      `File name in directory ${pyReprStr(name)} and header ${pyReprStr(headerName)} differ.`,
    )
  if (member.flags & 0x1)
    throw new ZipError(
      'runtime',
      `File ${pyReprStr(name)} is encrypted, password required for extraction`,
    )
  return member.headerOffset + 30 + nameLength + extraLength
}

/** The bytes of member `name` of the ZIP at `path`, a chunk at a time. */
export async function* zipMember(
  path: string,
  name: string,
): AsyncGenerator<Buffer> {
  const fd = openSync(path, 'r')
  let member: Member
  let start: number
  try {
    member = findMember(fd, name)
    start = dataStart(fd, name, member)
  } finally {
    closeSync(fd)
  }
  if (member.method !== 0 && member.method !== 8)
    throw new Error(
      'NotImplementedError: That compression method is not supported',
    )
  if (member.compressedSize === 0) {
    if (member.crc !== 0) throw badZip(`Bad CRC-32 for file ${pyReprStr(name)}`)
    return
  }
  const source = createReadStream(path, {
    start,
    end: start + member.compressedSize - 1,
    highWaterMark: 1 << 20,
  })
  let stream: Readable = source
  if (member.method === 8) {
    const inflate = createInflateRaw({ chunkSize: 1 << 20 })
    source.on('error', (error) => inflate.destroy(error))
    stream = source.pipe(inflate)
  }
  // The last chunk waits for the CRC check, as Python's reader fails while
  // reading the member's last block, before its rows reach anyone.
  let crc = 0
  let held: Buffer | undefined
  try {
    for await (const chunk of stream) {
      const bytes = chunk as Buffer
      crc = crc32(bytes, crc)
      if (held !== undefined) yield held
      held = bytes
    }
  } finally {
    source.destroy()
    stream.destroy()
  }
  if (crc !== member.crc) throw badZip(`Bad CRC-32 for file ${pyReprStr(name)}`)
  if (held !== undefined) yield held
}
