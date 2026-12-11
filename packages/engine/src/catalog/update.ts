// `atualizar` (`catalogo/atualizacao.py`): downloads the IMDb, Wikidata and
// GroupLens dumps and pins them in the versions manifest, with the Tags do
// modelo the batch left in the config folder (#390). Each dump lands in
// a temporary folder inside the catalog, is checked (a ZIP read to its end,
// the IMDb header, every SPARQL row), and moves to `<catalog>/<sha256>/
// <name>`. The manifest is replaced only when every dump is there, so a
// failure leaves the pinned versions as they were.
//
// With `FILMES_GRAVACOES`, the "network" is `<recordings>/catalogo/<name>`
// (without `.gz`): tests never download.
//
// The TMDB pt-BR titles of the Candidatos (#468) and their extras (#568)
// come last, from the IMDb dumps just pinned, through the sources' cache
// (`tmdb-titles.ts`, `tmdb-extras.ts`).
//
// The gzip files are compressed by Node's zlib, so their bytes (and SHA-256)
// differ from Python's; what they inflate to is the same (a decision of
// #107).

import { createHash } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  existsSync,
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip, type Gzip } from 'node:zlib'
import { Data, Duration, Effect, Fiber } from 'effect'
import { ZipError } from '../imports/zip.ts'
import { isInside, REPOSITORY } from '../rebuild/rebuild.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import {
  buildCompetitions,
  COMPETITIONS,
  EDITIONS_QUERY,
  FESTIVALS,
  parseCompetitions,
  WIKIPEDIA,
  WIKIPEDIA_API,
  type Edition,
} from './competitions.ts'
import {
  MODEL_TAGS_ORIGIN,
  MODEL_TAGS_SOURCE,
  parseModelTags,
} from './model-tags.ts'
import { GROUPLENS_SOURCES, validateZip } from './review.ts'
import { gzipBytes } from './text-source.ts'
import { prefetchTmdbExtras } from './tmdb-extras.ts'
import { prefetchTmdbTitles } from './tmdb-titles.ts'
import {
  GENOME,
  IMDB_AKAS,
  IMDB_BASICS,
  IMDB_PRINCIPALS,
  IMDB_EPISODES,
  IMDB_RATINGS,
  LABELS,
  ML_LATEST,
  MODEL_TAGS,
  MOVIELENS,
  TMDB_EXTRAS,
  TMDB_TITLES,
  wikidataName,
} from './versions.ts'
import {
  GROUPS,
  groupQuery,
  labelsQuery,
  LIST_EDGES,
  QLEVER,
  qid,
  sparqlBindings,
  sparqlRows,
  WDQS,
  type Binding,
} from './wikidata.ts'

const IMDB_URL = 'https://datasets.imdbws.com/'
const AGENT = 'filmes/0.1 (https://github.com/YgorPerez/filmes)'
/** Items per labels query to QLever, and to the WDQS when QLever fails. */
const LABELS_BATCH = 20_000
const WDQS_BATCH = 500
/** How long a connection may stay silent (Python's socket `timeout`). */
const TIMEOUT_MS = 180_000
const TRIES = 3
/** The HTTP answers tried again: the WDQS limit and gateway errors. */
const RETRIED = new Set([429, 502, 503])

/** One pinned dump, as the manifest and the output give it. */
export interface PinnedDump {
  readonly date: string
  readonly sha256: string
  readonly bytes: number
  readonly source: string
  readonly url: string
  /** The labels' WDQS, when some batch fell back to it. */
  readonly fallback?: string
}

/** `atualizar`'s result: the manifest's path and what it now pins. */
export interface Updated {
  readonly versions: string
  readonly dumps: Readonly<Record<string, PinnedDump>>
  /** What was left out: the TMDB titles without the key or with TMDB
   * out. */
  readonly warnings: ReadonlyArray<string>
  /** The Candidatos' TMDB extras cached before #1403 (no keywords) that
   * were asked again. */
  readonly tmdbExtrasRefreshed: number
}

/** A progress event, as `atualizar` wrote it on stderr (in English
 * keys, ADR 0002). `progress` counts steps and may be a
 * fraction inside one. */
export interface UpdateProgress {
  readonly progress: number
  readonly total: number
  readonly message: string
}

export interface UpdateRequest {
  readonly onProgress?: (event: UpdateProgress) => Effect.Effect<void>
  /** The network. Default: the global `fetch`; tests pass a fake. */
  readonly fetch?: typeof globalThis.fetch
}

/** A failure Python's `atualizar` catches (`FALHAS`): it ends the update
 * with `update_failed`, or, for a SPARQL group, falls back to the WDQS.
 * `message` is Python's `str(erro)`. An HTTP answer carries its status, a
 * failed connection `network`, so `open` knows what to try again. */
class Failure extends Data.TaggedError('UpdateFailure')<{
  readonly message: string
  readonly status?: number
  readonly retryAfter?: string
  readonly network?: boolean
}> {}

/** Something Python would have crashed on: a defect. */
class Crash extends Data.TaggedError('UpdateCrash')<{
  readonly error: unknown
}> {}

const failure = (message: string) => new Failure({ message })

/** Python's `OSError` text, from Node's: `[Errno 2] No such file or
 * directory: '<path>'`. */
const osErrorText = (error: NodeJS.ErrnoException): string => {
  const strerror = /^[A-Z]+: ([^,]*)/.exec(error.message)?.[1]
  if (strerror === undefined || error.errno === undefined) return error.message
  const text = strerror.charAt(0).toUpperCase() + strerror.slice(1)
  return `[Errno ${-error.errno}] ${text}: '${String(error.path)}'`
}

const PYTHON_PREFIX = /^(ValueError|KeyError): /

/** The failure an error stands for, or a crash where Python would not have
 * caught it. A `KeyError` counts only where Python caught it (a ZIP without
 * a member). */
const classify = (error: unknown, keyError: boolean): Failure | Crash => {
  if (error instanceof Failure) return error
  if (error instanceof ZipError && error.kind === 'bad_zip')
    return failure(error.message)
  if (!(error instanceof Error)) return new Crash({ error })
  const prefix = PYTHON_PREFIX.exec(error.message)?.[1]
  if (prefix === 'ValueError' || (prefix === 'KeyError' && keyError))
    return failure(error.message.slice(prefix.length + 2))
  // A SPARQL row that is not JSON (ijson's JSONError).
  if (error instanceof SyntaxError) return failure(error.message)
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ERR_ENCODING_INVALID_ENCODED_DATA')
    return failure(`'utf-8' codec can't decode: ${error.message}`)
  if (code === 'Z_BUF_ERROR')
    return failure(
      'Compressed file ended before the end-of-stream marker was reached',
    )
  if (code?.startsWith('Z_') === true) return failure(error.message)
  if (code?.startsWith('E') === true)
    return failure(osErrorText(error as NodeJS.ErrnoException))
  return new Crash({ error })
}

/** Runs a promise: a failure fails, anything else is a defect. */
const attempt = <A>(
  run: () => Promise<A>,
  keyError = false,
): Effect.Effect<A, Failure> =>
  Effect.tryPromise({
    try: run,
    catch: (error) => classify(error, keyError),
  }).pipe(Effect.catchTag('UpdateCrash', (crash) => Effect.die(crash.error)))

/** A response body as bytes, failing when the connection stays silent for
 * `TIMEOUT_MS` (a timer per chunk, as Python's socket timeout). */
async function* responseBytes(
  stream: ReadableStream<Uint8Array>,
  controller: AbortController,
): AsyncGenerator<Buffer> {
  const silent = () => setTimeout(() => controller.abort(), TIMEOUT_MS)
  let timer = silent()
  try {
    for await (const chunk of stream) {
      clearTimeout(timer)
      yield Buffer.from(chunk)
      timer = silent()
    }
  } catch (error) {
    throw controller.signal.aborted
      ? failure('The read operation timed out')
      : // undici fails a body read with an Error (`terminated`...).
        failure((error as Error).message)
  } finally {
    clearTimeout(timer)
  }
}

interface Opened {
  readonly headers: Headers
  readonly bytes: AsyncIterable<Buffer>
}

const requestOnce = async (
  fetch: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
): Promise<Opened> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause
    const reason = controller.signal.aborted
      ? 'timed out'
      : cause instanceof Error
        ? cause.message
        : String(error)
    throw new Failure({ message: `<urlopen error ${reason}>`, network: true })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new Failure({
      message: `HTTP Error ${response.status}: ${response.statusText}`,
      status: response.status,
      retryAfter: response.headers.get('Retry-After') ?? '',
    })
  }
  return {
    headers: response.headers,
    bytes: responseBytes(response.body ?? new Blob().stream(), controller),
  }
}

/** `_abrir`: a GET (with the query in the URL) or a form POST, tried again
 * on 429, 502 and 503 (waiting `Retry-After` up to 60 s, or 1 s then 2 s)
 * and on a failed connection. */
const open = (
  fetch: typeof globalThis.fetch,
  url: string,
  query?: string,
  post = false,
): Effect.Effect<Opened, Failure> => {
  const headers: Record<string, string> = { 'User-Agent': AGENT }
  let target = url
  let body: string | undefined
  if (query) {
    const parameters = new URLSearchParams({ query }).toString()
    headers['Accept'] = 'application/sparql-results+json'
    if (post) {
      body = parameters
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    } else target += `?${parameters}`
  }
  const init: RequestInit = {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body,
  }
  const from = (tried: number): Effect.Effect<Opened, Failure> =>
    attempt(() => requestOnce(fetch, target, init)).pipe(
      Effect.catchTag('UpdateFailure', (error) => {
        const last = tried === TRIES - 1
        const retried =
          error.status === undefined
            ? error.network === true
            : RETRIED.has(error.status)
        if (last || !retried) return Effect.fail(error)
        const seconds =
          error.retryAfter !== undefined && /^[0-9]+$/.test(error.retryAfter)
            ? Math.min(60, Number(error.retryAfter))
            : 2 ** tried
        return Effect.sleep(Duration.seconds(seconds)).pipe(
          Effect.andThen(from(tried + 1)),
        )
      }),
    )
  return from(0)
}

async function* fileBytes(path: string): AsyncGenerator<Buffer> {
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 }))
    yield chunk as Buffer
}

/** Bytes into a file, as they come. */
const save = (bytes: AsyncIterable<Buffer>, file: string) =>
  pipeline(Readable.from(bytes), createWriteStream(file))

/** Bytes into a gzip file (`_comprimir`, level 3). */
const compress = (bytes: AsyncIterable<Buffer>, file: string) =>
  pipeline(
    Readable.from(bytes),
    createGzip({ level: 3 }),
    createWriteStream(file),
  )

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

/** The IMDb dump's first line starts with its header (its first bytes
 * are the header's), checked before the rest inflates, as Python's
 * `readline` then `read`. title.akas names its first column `titleId`. */
const checkImdb = async (file: string, name: string) => {
  const header = Buffer.from(name === IMDB_AKAS ? 'titleId\t' : 'tconst\t')
  let head = Buffer.alloc(0)
  const check = () => {
    if (!head.subarray(0, header.length).equals(header))
      throw failure(`cabeçalho inesperado em ${name}`)
  }
  for await (const chunk of gzipBytes(file))
    if (head.length < header.length) {
      head = Buffer.concat([head, chunk])
      if (head.length >= header.length) check()
    }
  if (head.length < header.length) check()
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
const writeManifest = (path: string, dumps: Record<string, PinnedDump>) => {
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

const hasValue = (row: Binding, field: string): boolean => {
  const term = row[field] as unknown
  return typeof term === 'object' && term !== null && 'value' in term
}

interface LabelBatch {
  readonly rows: Binding[]
  readonly fallback: boolean
}

/** `_buscar_rotulos`: one batch from QLever, or from the WDQS in smaller
 * batches when QLever fails. */
const fetchLabels = (
  fetch: typeof globalThis.fetch,
  items: readonly string[],
): Effect.Effect<LabelBatch, Failure> => {
  const ask = (url: string, batch: readonly string[]) =>
    Effect.gen(function* () {
      const opened = yield* open(fetch, url, labelsQuery(batch), true)
      return yield* attempt(async () => {
        const rows: Binding[] = []
        for await (const chunk of sparqlBindings(opened.bytes))
          rows.push(...chunk)
        const got = new Set(rows.map((row) => qid(row['valor'])))
        if (got.size !== batch.length || batch.some((item) => !got.has(item)))
          throw failure('lote de rótulos do Wikidata incompleto')
        return rows
      })
    })
  return ask(QLEVER, items).pipe(
    Effect.map((rows): LabelBatch => ({ rows, fallback: false })),
    Effect.catchTag('UpdateFailure', () =>
      Effect.gen(function* () {
        const rows: Binding[] = []
        for (let at = 0; at < items.length; at += WDQS_BATCH)
          rows.push(...(yield* ask(WDQS, items.slice(at, at + WDQS_BATCH))))
        return { rows, fallback: true }
      }),
    ),
  )
}

type Fraction = (fraction: number, message: string) => Effect.Effect<void>

/** One run of `atualizar` (`_Atualizacao`): the downloads into `folder`,
 * what each pins, and every Wikidata item seen (for the labels). */
interface UpdateRun {
  readonly catalog: string
  /** The config folder, where the Tags do modelo wait to be pinned. */
  readonly config: string
  readonly folder: string
  readonly recordings: string | undefined
  readonly today: string
  readonly fetch: typeof globalThis.fetch
  readonly dumps: Record<string, PinnedDump>
  readonly items: Set<string>
  /** How many TMDB extras were asked again (`Updated`). */
  tmdbExtrasRefreshed: number
}

const recording = (run: UpdateRun, name: string) =>
  join(run.recordings!, name.replace(/\.gz$/, ''))

/** `_guardar`: pins the file under its SHA-256. */
const keep = (
  run: UpdateRun,
  name: string,
  pin: { readonly source: string; readonly url: string; readonly date: string },
) =>
  attempt(async () => {
    const file = join(run.folder, name)
    const hash = sha256(file)
    const destination = join(run.catalog, hash, name)
    mkdirSync(dirname(destination), { recursive: true })
    run.dumps[name] = {
      date: pin.date,
      sha256: hash,
      bytes: statSync(file).size,
      source: pin.source,
      url: pin.url,
    }
    renameSync(file, destination)
  })

const grouplens = (run: UpdateRun, name: string) => {
  const { source, date, url } = GROUPLENS_SOURCES.get(name)!
  const file = join(run.folder, name)
  return Effect.gen(function* () {
    const bytes =
      run.recordings === undefined
        ? (yield* open(run.fetch, url)).bytes
        : fileBytes(join(run.recordings, name))
    yield* attempt(async () => {
      await save(bytes, file)
      await validateZip(file, name)
    }, true)
  }).pipe(
    Effect.mapError((error) => failure(`${name}: ${error.message}`)),
    Effect.andThen(keep(run, name, { source, url, date })),
  )
}

const imdb = (run: UpdateRun, name: string) =>
  Effect.gen(function* () {
    const url = IMDB_URL + name
    const file = join(run.folder, name)
    let date = run.today
    if (run.recordings === undefined) {
      const opened = yield* open(run.fetch, url)
      date = opened.headers.get('x-amz-meta-run-date') ?? run.today
      yield* attempt(() => save(opened.bytes, file))
    } else yield* attempt(() => compress(fileBytes(recording(run, name)), file))
    yield* attempt(() => checkImdb(file, name))
    yield* keep(run, name, { source: 'IMDb', url, date })
  })

/** Every Wikidata item a SPARQL dump names, checking each row has the
 * fields the dump needs. */
const itemsIn = (file: string, name: string) =>
  attempt(async () => {
    const fields = name === LABELS ? ['valor'] : ['item', 'p', 'valor']
    const found = new Set<string>()
    for await (const rows of sparqlRows(file))
      for (const row of rows) {
        if (fields.some((field) => !hasValue(row, field)))
          throw failure(`linha SPARQL sem os campos esperados em ${name}`)
        for (const field of ['item', 'valor']) {
          const item = qid(row[field])
          if (item !== undefined) found.add(item)
        }
      }
    return found
  })

const sparql = (
  run: UpdateRun,
  name: string,
  endpoint: { readonly source: string; readonly url: string },
  query: string,
) =>
  Effect.gen(function* () {
    const file = join(run.folder, name)
    const bytes =
      run.recordings === undefined
        ? (yield* open(run.fetch, endpoint.url, query)).bytes
        : fileBytes(recording(run, name))
    yield* attempt(() => compress(bytes, file))
    const seen = yield* itemsIn(file, name)
    for (const item of seen) run.items.add(item)
    yield* keep(run, name, { ...endpoint, date: run.today })
  })

const wikidata = (
  run: UpdateRun,
  group: string,
  properties: readonly string[],
  progress: Fraction,
) =>
  Effect.gen(function* () {
    yield* progress(0, `Consultando o QLever (${group})`)
    yield* sparql(
      run,
      wikidataName(group),
      { source: 'QLever', url: QLEVER },
      groupQuery(group, properties),
    ).pipe(
      Effect.catchTag('UpdateFailure', (error) =>
        Effect.gen(function* () {
          yield* progress(
            0.1,
            `QLever falhou (${group}): ${error.message}. Consultando o WDQS por predicado.`,
          )
          for (const [index, property] of properties.entries()) {
            yield* progress(
              0.1 + (0.9 * (index + 1)) / (properties.length + 1),
              `Consultando o WDQS (${group}, ${property})`,
            )
            yield* sparql(
              run,
              wikidataName(group, property),
              { source: 'WDQS', url: WDQS },
              groupQuery(group, [property]),
            )
          }
        }),
      ),
    )
  })

/** The rows of the editions query, from QLever or else the WDQS. */
const editionRows = (run: UpdateRun) => {
  const ask = (url: string) =>
    Effect.gen(function* () {
      const opened = yield* open(run.fetch, url, EDITIONS_QUERY)
      return yield* attempt(async () => {
        const rows: Binding[] = []
        for await (const chunk of sparqlBindings(opened.bytes))
          rows.push(...chunk)
        return rows
      })
    })
  return ask(QLEVER).pipe(Effect.catchTag('UpdateFailure', () => ask(WDQS)))
}

/** One MediaWiki API answer, as JSON. */
const wikipediaApi =
  (run: UpdateRun) => (params: Readonly<Record<string, string>>) =>
    Effect.gen(function* () {
      const opened = yield* open(
        run.fetch,
        `${WIKIPEDIA_API}?${new URLSearchParams(params).toString()}`,
      )
      return yield* attempt(async () => {
        const chunks: Buffer[] = []
        for await (const chunk of opened.bytes) chunks.push(chunk)
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
      })
    })

/** The festival competitions (#411): the editions' articles read from the
 * English Wikipedia, or the recording of the dump. */
const competitions = (run: UpdateRun) =>
  Effect.gen(function* () {
    const file = join(run.folder, COMPETITIONS)
    let editions: ReadonlyArray<Edition>
    if (run.recordings === undefined) {
      editions = yield* buildCompetitions(
        yield* editionRows(run),
        wikipediaApi(run),
      )
      const text = `${JSON.stringify({ editions }, null, 2)}\n`
      yield* attempt(() => compress(Readable.from([Buffer.from(text)]), file))
    } else {
      yield* attempt(() =>
        compress(fileBytes(recording(run, COMPETITIONS)), file),
      )
      editions = yield* attempt(async () => {
        const chunks: Buffer[] = []
        for await (const chunk of gzipBytes(file)) chunks.push(chunk)
        return parseCompetitions(Buffer.concat(chunks).toString('utf8'))
      })
    }
    for (const festival of FESTIVALS) run.items.add(festival)
    for (const edition of editions) run.items.add(edition.edition)
    yield* keep(run, COMPETITIONS, {
      source: WIKIPEDIA,
      url: WIKIPEDIA_API,
      date: run.today,
    })
  })

/** Where the Tags do modelo's source is read, for the manifest. */
const MODEL_TAGS_URL = `https://github.com/YgorPerez/filmes/blob/master/config/${MODEL_TAGS_SOURCE}`

/** The Tags do modelo (#390, ADR 0009): no network makes them. The batch
 * leaves them in the config folder (or the recordings hold them), and this
 * pins a gzipped copy, dated by its latest film. Without the file, nothing
 * is pinned. */
const modelTags = (run: UpdateRun) =>
  Effect.gen(function* () {
    const source =
      run.recordings === undefined
        ? join(run.config, MODEL_TAGS_SOURCE)
        : recording(run, MODEL_TAGS)
    if (!existsSync(source)) return
    const text = readFileSync(source, 'utf8')
    const records = yield* Effect.try({
      try: () => parseModelTags(text),
      catch: (error) => failure((error as Error).message),
    })
    yield* attempt(() =>
      compress(
        Readable.from([Buffer.from(text)]),
        join(run.folder, MODEL_TAGS),
      ),
    )
    const dates = records.map((record) => record.date).sort()
    yield* keep(run, MODEL_TAGS, {
      source: MODEL_TAGS_ORIGIN,
      url: MODEL_TAGS_URL,
      date: dates.at(-1) ?? run.today,
    })
  })

/** Fetches the label batches into `gzip`, two in flight, consumed in order
 * (Python's `pool.map` with two workers); whether any went to the WDQS. */
const writeLabelBatches = (
  run: UpdateRun,
  batches: readonly string[][],
  gzip: Gzip,
  progress: Fraction,
) =>
  Effect.gen(function* () {
    const started: Array<Fiber.Fiber<LabelBatch, Failure>> = []
    const start = (index: number) =>
      index < batches.length && started[index] === undefined
        ? Effect.forkChild(fetchLabels(run.fetch, batches[index]!)).pipe(
            Effect.map((fiber) => {
              started[index] = fiber
            }),
          )
        : Effect.void
    let usedWdqs = false
    let separator = ''
    for (const index of batches.keys()) {
      yield* start(index)
      yield* start(index + 1)
      const batch = yield* Fiber.join(started[index]!)
      usedWdqs ||= batch.fallback
      for (const row of batch.rows) {
        gzip.write(separator + JSON.stringify(row))
        separator = ','
      }
      yield* progress(
        (index + 1) / (batches.length + 1),
        `Rótulos do Wikidata: lote ${index + 1}/${batches.length}`,
      )
    }
    return usedWdqs
  })

const labels = (run: UpdateRun, progress: Fraction) =>
  Effect.gen(function* () {
    yield* progress(0, 'Consultando o QLever (rótulos)')
    if (run.recordings !== undefined)
      return yield* sparql(run, LABELS, { source: 'QLever', url: QLEVER }, '')
    const sorted = [...run.items].sort()
    const batches: string[][] = []
    for (let at = 0; at < sorted.length; at += LABELS_BATCH)
      batches.push(sorted.slice(at, at + LABELS_BATCH))
    const gzip = createGzip({ level: 3 })
    const written = pipeline(gzip, createWriteStream(join(run.folder, LABELS)))
    gzip.write(
      '{"head":{"vars":["valor","pt","ptbr","en","mul","codigo"]},"results":{"bindings":[',
    )
    const usedWdqs = yield* writeLabelBatches(run, batches, gzip, progress)
    gzip.end(']}}')
    yield* attempt(() => written)
    yield* keep(run, LABELS, {
      source: usedWdqs ? 'QLever e WDQS' : 'QLever',
      url: QLEVER,
      date: run.today,
    })
    if (usedWdqs) run.dumps[LABELS] = { ...run.dumps[LABELS]!, fallback: WDQS }
  })

/** Where the TMDB titles are asked, for the manifest. */
const TMDB_FIND_URL = 'https://api.themoviedb.org/3/find'

/** Where the TMDB extras are asked, for the manifest. */
const TMDB_MOVIE_URL = 'https://api.themoviedb.org/3/movie'

/** Pins `text` as the dump `name`, asked of TMDB at `url`; nothing when
 * the key is missing (`undefined`). */
const keepTmdb = (
  run: UpdateRun,
  name: string,
  url: string,
  text: string | undefined,
) =>
  Effect.gen(function* () {
    if (text === undefined) return
    yield* attempt(() =>
      compress(Readable.from([Buffer.from(text)]), join(run.folder, name)),
    )
    yield* keep(run, name, { source: 'TMDB', url, date: run.today })
  })

/** The TMDB pt-BR titles (#468) and extras (#568) of the Candidatos,
 * pinned unless the key is missing. */
const tmdbTitles = (run: UpdateRun) =>
  Effect.gen(function* () {
    const dumps = {
      catalog: run.catalog,
      basics: { ...run.dumps[IMDB_BASICS]! },
      ratings: { ...run.dumps[IMDB_RATINGS]! },
    }
    const titles = yield* prefetchTmdbTitles(dumps).pipe(
      Effect.mapError((error) => failure(error.message)),
    )
    yield* keepTmdb(run, TMDB_TITLES, TMDB_FIND_URL, titles)
    const extras = yield* prefetchTmdbExtras(dumps).pipe(
      Effect.mapError((error) => failure(error.message)),
    )
    yield* keepTmdb(run, TMDB_EXTRAS, TMDB_MOVIE_URL, extras?.text)
    run.tmdbExtrasRefreshed = extras?.refreshed ?? 0
  })

/** The dumps downloaded first, in Python's order. */
const DOWNLOADS = [
  MOVIELENS,
  GENOME,
  ML_LATEST,
  IMDB_BASICS,
  IMDB_RATINGS,
  IMDB_PRINCIPALS,
  IMDB_EPISODES,
  IMDB_AKAS,
]

/** The progress steps: the downloads, the Wikidata groups, the
 * competitions, the labels and the TMDB titles and extras. */
const STEPS = DOWNLOADS.length + GROUPS.length + 3

/** Every download of one run, in Python's order, then the manifest. */
const downloadAll = (
  run: UpdateRun,
  versions: string,
  progress: (event: UpdateProgress) => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    const steps = STEPS
    for (const [position, name] of DOWNLOADS.entries()) {
      yield* progress({
        progress: position,
        total: steps,
        message: `Baixando ${name}`,
      })
      yield* GROUPLENS_SOURCES.has(name)
        ? grouplens(run, name)
        : imdb(run, name)
    }
    for (const [index, [group, properties]] of GROUPS.entries()) {
      const position = DOWNLOADS.length + index
      yield* wikidata(run, group, properties, (fraction, message) =>
        progress({
          progress: position + fraction,
          total: steps,
          message,
        }),
      )
    }
    // The Criterion edge points at the collection's item, which no row
    // names (#411): its label comes with the others.
    for (const [, target] of LIST_EDGES.values()) run.items.add(target)
    yield* progress({
      progress: steps - 3,
      total: steps,
      message: 'Lendo as competições na Wikipedia',
    })
    yield* competitions(run)
    yield* labels(run, (fraction, message) =>
      progress({ progress: steps - 2 + fraction, total: steps, message }),
    )
    yield* modelTags(run)
    yield* progress({
      progress: steps - 1,
      total: steps,
      message: 'Buscando os títulos em português e os extras no TMDB',
    })
    yield* tmdbTitles(run)
    yield* attempt(async () => writeManifest(versions, run.dumps))
    return run
  })

/** `atualizar`: downloads every dump and pins the new versions. */
export const update = (
  request: UpdateRequest = {},
): Effect.Effect<Updated, EngineError, Environment | Run | Tmdb> =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const { today } = yield* Run
    const catalog = yield* environment.path('catalog')
    const versions = yield* environment.path('versions')
    if (isInside(resolve(catalog), REPOSITORY))
      return yield* engineError(
        'invalid_config',
        'ponha FILMES_CATALOGO fora do repositório de código',
      )
    const recordings = environment.paths.recordings
    const progress = request.onProgress ?? (() => Effect.void)
    mkdirSync(catalog, { recursive: true })
    const steps = STEPS
    const { dumps, tmdbExtrasRefreshed } = yield* Effect.acquireUseRelease(
      Effect.sync(() => mkdtempSync(join(catalog, 'tmp'))),
      (folder) =>
        downloadAll(
          {
            catalog,
            config: environment.config,
            folder,
            recordings:
              recordings === undefined
                ? undefined
                : join(recordings, 'catalogo'),
            today,
            fetch: request.fetch ?? globalThis.fetch,
            dumps: {},
            items: new Set(),
            tmdbExtrasRefreshed: 0,
          },
          versions,
          progress,
        ),
      (folder) =>
        Effect.sync(() => rmSync(folder, { recursive: true, force: true })),
    ).pipe(
      Effect.mapError((error) => engineError('update_failed', error.message)),
    )
    yield* progress({
      progress: steps,
      total: steps,
      message: 'Versões do Catálogo gravadas',
    })
    return {
      versions,
      dumps,
      warnings: yield* (yield* Run).warnings,
      tmdbExtrasRefreshed,
    }
  })
