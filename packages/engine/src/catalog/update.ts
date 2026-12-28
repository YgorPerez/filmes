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
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip, type Gzip } from 'node:zlib'
import { Data, Duration, Effect, Fiber } from 'effect'
import { ZipError } from '../imports/zip.ts'
import { isInside, REPOSITORY } from '../rebuild/rebuild.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import {
  buildCompetitions,
  COMPETITIONS,
  EDITIONS_QUERY,
  FESTIVALS,
  parseCompetitions,
  readCompetitions,
  WIKIPEDIA,
  WIKIPEDIA_API,
  type Edition,
  gzipBytes,
  EMBEDDINGS,
  GENOME,
  IMDB_AKAS,
  IMDB_BASICS,
  IMDB_PRINCIPALS,
  IMDB_EPISODES,
  IMDB_RATINGS,
  keptDump,
  LABELS,
  manifestDumps,
  ML_LATEST,
  MODEL_TAGS,
  MOVIELENS,
  TMDB_EXTRAS,
  TMDB_TITLES,
  wikidataName,
  writeManifest,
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
} from './dumps.ts'
import {
  MODEL_TAGS_ORIGIN,
  MODEL_TAGS_SOURCE,
  parseModelTags,
  GROUPLENS_SOURCES,
  validateZip,
} from './availability.ts'
import { pinsEmbeddings } from './embeddings.ts'
import { prefetchTmdbExtras, prefetchTmdbTitles } from './film-details.ts'

// `atualizar` (`catalogo/atualizacao.py`): downloads the IMDb, Wikidata and GroupLens dumps and pins them in the
// versions manifest, with the Tags do modelo the batch left in the config folder (#390). Each dump lands in a
// temporary folder inside the catalog, is checked (a ZIP read to its end, the IMDb header, every SPARQL row), and
// moves to `<catalog>/<sha256>/ <name>`. The manifest is replaced only when every dump is there, so a failure
// leaves the pinned versions as they were.
//
// A Wikidata group, the Wikipedia competitions, the labels or a TMDB dump that does not come keeps the pin the
// manifest already has, with its date (#4078): `kept` and a warning name it. IMDb and GroupLens have no such
// copy to fall back on: their failure ends the update. An answer with nothing in it, or under half the size of
// the last one, is a failure too.
//
// With `FILMES_GRAVACOES`, the "network" is `<recordings>/catalogo/<name>` (without `.gz`): tests never download.
//
// The TMDB pt-BR titles of the Candidatos (#468) and their extras (#568) come last, from the IMDb dumps just
// pinned, through the sources' cache (`tmdb-titles.ts`, `tmdb-extras.ts`).
//
// The gzip files are compressed by Node's zlib, so their bytes (and SHA-256) differ from Python's; what they
// inflate to is the same (a decision of #107).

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

/** A source that did not come, so its last copy stays pinned (#4078). */
export interface KeptSource {
  /** `wikidata-ids`, `wikipedia-competicoes`, `tmdb-extras`... */
  readonly source: string
  /** The date of the copy that stays. */
  readonly date: string
  /** The kind of the failure (`QLever: HTTP 429; WDQS: timed out`), never
   * an error's own words. */
  readonly reason: string
}

/** `atualizar`'s result: the manifest's path and what it now pins. */
export interface Updated {
  readonly versions: string
  readonly dumps: Readonly<Record<string, PinnedDump>>
  /** The sources that did not come and stayed at their last copy; empty
   * when everything is new. */
  readonly kept: ReadonlyArray<KeptSource>
  /** What was left out: the TMDB titles without the key or with TMDB
   * out; and each of `kept`, in words. */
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
 * `message` is the kind of the failure (a status, a code, or a text of
 * ours), never a server's words, an address or a path. An HTTP answer carries its status, a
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
  if (error instanceof SyntaxError) return failure('JSON inválido')
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ERR_ENCODING_INVALID_ENCODED_DATA')
    return failure('UTF-8 inválido')
  if (code === 'Z_BUF_ERROR')
    return failure(
      'Compressed file ended before the end-of-stream marker was reached',
    )
  if (code !== undefined && /^[ZE]/.test(code)) return failure(code)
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

/** The code of a connection that failed (`ECONNRESET`): undici puts it in
 * the cause. */
const networkKind = (error: unknown): string => {
  const { cause, code } = error as { cause?: { code?: string }; code?: string }
  return cause?.code ?? code ?? 'sem conexão'
}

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
      ? failure('timed out')
      : failure(networkKind(error))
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
    throw new Failure({
      message: controller.signal.aborted ? 'timed out' : networkKind(error),
      network: true,
    })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new Failure({
      message: `HTTP ${response.status}`,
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
      throw failure('cabeçalho inesperado')
  }
  for await (const chunk of gzipBytes(file))
    if (head.length < header.length) {
      head = Buffer.concat([head, chunk])
      if (head.length >= header.length) check()
    }
  if (head.length < header.length) check()
}

const hasValue = (row: Binding, field: string): boolean => {
  const term = row[field] as unknown
  return typeof term === 'object' && term !== null && 'value' in term
}

/** `first` from QLever, or `second` from the WDQS, given why QLever failed;
 * a failure of both says each one's kind. */
const orWdqs = <A, R, B, S>(
  first: Effect.Effect<A, Failure, R>,
  second: (reason: string) => Effect.Effect<B, Failure, S>,
): Effect.Effect<A | B, Failure, R | S> =>
  first.pipe(
    Effect.catchTag('UpdateFailure', (qlever) =>
      second(qlever.message).pipe(
        Effect.mapError((wdqs) =>
          failure(`QLever: ${qlever.message}; WDQS: ${wdqs.message}`),
        ),
      ),
    ),
  )

interface LabelBatch {
  readonly rows: Binding[]
  /** Why QLever did not answer, when the WDQS did. */
  readonly fallback?: string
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
  return orWdqs(
    Effect.map(ask(QLEVER, items), (rows): LabelBatch => ({ rows })),
    (reason) =>
      Effect.gen(function* () {
        const rows: Binding[] = []
        for (let at = 0; at < items.length; at += WDQS_BATCH)
          rows.push(...(yield* ask(WDQS, items.slice(at, at + WDQS_BATCH))))
        return { rows, fallback: reason } satisfies LabelBatch
      }),
  )
}

type Fraction = (fraction: number, message: string) => Effect.Effect<void>

/** One run of `atualizar` (`_Atualizacao`): the downloads into `folder`,
 * what each pins, and every Wikidata item seen (for the labels). */
interface UpdateRun {
  readonly catalog: string
  /** The manifest, with the last copies until this run replaces it. */
  readonly versions: string
  /** The config folder, where the Tags do modelo wait to be pinned. */
  readonly config: string
  readonly folder: string
  readonly recordings: string | undefined
  readonly today: string
  readonly fetch: typeof globalThis.fetch
  readonly dumps: Record<string, PinnedDump>
  /** The Wikidata items the pinned dumps name, by source. */
  readonly items: Map<string, ReadonlySet<string>>
  readonly kept: Map<string, KeptSource>
  /** How many TMDB extras were asked again (`Updated`). */
  tmdbExtrasRefreshed: number
}

const recording = (run: UpdateRun, name: string) =>
  join(run.recordings!, name.replace(/\.gz$/, ''))

/** The least an answer may be of the last one, in bytes: these sources only
 * grow, so one under it was cut short somewhere. Well below what the WDQS's
 * longer rows compress to against QLever's. */
const LEAST_SHARE = 0.5

/** The bytes the manifest has for these dumps, or undefined when it lacks
 * one. */
const lastBytes = (run: UpdateRun, names: ReadonlyArray<string>) => {
  const dumps = manifestDumps(run.versions)
  const sizes = names.map((name) => {
    const pin = dumps[name] as { readonly bytes?: unknown } | undefined
    return typeof pin?.bytes === 'number' ? pin.bytes : undefined
  })
  return sizes.every((size) => size !== undefined)
    ? sizes.reduce((sum, size) => sum + size, 0)
    : undefined
}

/** Refuses an answer far smaller than the last one. */
const checkSize = (bytes: number, last: number | undefined) => {
  if (last !== undefined && bytes < last * LEAST_SHARE)
    throw failure(`resposta pequena demais (${bytes} de ${last} bytes)`)
}

/** `_guardar`: pins the file under its SHA-256, unless it is far smaller
 * than `last`, by default the pin the manifest has of it. */
const keep = (
  run: UpdateRun,
  name: string,
  pin: { readonly source: string; readonly url: string; readonly date: string },
  last = lastBytes(run, [name]),
) =>
  attempt(async () => {
    const file = join(run.folder, name)
    checkSize(statSync(file).size, last)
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

/** Says which dump failed. */
const named = (name: string) =>
  Effect.mapError((error: Failure) => failure(`${name}: ${error.message}`))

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
  }).pipe(Effect.andThen(keep(run, name, { source, url, date })), named(name))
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
  }).pipe(named(name))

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

/** Downloads a dump and pins it; the items it names. Each of these queries
 * has rows, so an answer with none is a failure. */
const sparql = (
  run: UpdateRun,
  name: string,
  endpoint: { readonly source: string; readonly url: string },
  query: string,
  last = lastBytes(run, [name]),
) =>
  Effect.gen(function* () {
    const file = join(run.folder, name)
    const bytes =
      run.recordings === undefined
        ? (yield* open(run.fetch, endpoint.url, query)).bytes
        : fileBytes(recording(run, name))
    yield* attempt(() => compress(bytes, file))
    const seen = yield* itemsIn(file, name)
    if (seen.size === 0) return yield* failure('resposta vazia')
    yield* keep(run, name, { ...endpoint, date: run.today }, last)
    return seen
  })

/** What the festival competitions name. */
const itemsOfEditions = (editions: ReadonlyArray<Edition>) =>
  new Set([...FESTIVALS, ...editions.map((edition) => edition.edition)])

/** A source of Wikidata's items that keeps its last copy when it fails. */
interface WikiSource {
  readonly source: string
  /** The dumps that make it whole: a group is one dump, or one per
   * property. */
  readonly shapes: ReadonlyArray<ReadonlyArray<string>>
}

const groupSource = (
  group: string,
  properties: readonly string[],
): WikiSource => ({
  source: `wikidata-${group}`,
  shapes: [
    [wikidataName(group)],
    properties.map((property) => wikidataName(group, property)),
  ],
})

const COMPETITIONS_SOURCE: WikiSource = {
  source: 'wikipedia-competicoes',
  shapes: [[COMPETITIONS]],
}

const LABELS_SOURCE: WikiSource = {
  source: 'wikidata-rotulos',
  shapes: [[LABELS]],
}

const WIKI_SOURCES: ReadonlyArray<WikiSource> = [
  ...GROUPS.map(([group, properties]) => groupSource(group, properties)),
  COMPETITIONS_SOURCE,
]

/** The pins the manifest has of these dumps, when every file is in the
 * catalog as it was pinned. */
const lastPins = (run: UpdateRun, names: ReadonlyArray<string>) => {
  const pins: Record<string, PinnedDump> = {}
  for (const name of names) {
    const pin = keptDump(run.versions, run.catalog, name)
    if (
      pin === undefined ||
      sha256(join(run.catalog, pin.sha256, name)) !== pin.sha256
    )
      return undefined
    pins[name] = pin
  }
  return pins
}

/** Pins a source's last copy again, and says so. */
const keepPins = (
  run: UpdateRun,
  source: string,
  pins: Readonly<Record<string, PinnedDump>>,
  reason: string,
) =>
  Effect.gen(function* () {
    Object.assign(run.dumps, pins)
    const date = Object.values(pins)
      .map((pin) => pin.date)
      .sort()[0]!
    run.kept.set(source, { source, date, reason })
    yield* (yield* Run).warn(
      `${source} não foi baixado (${reason}); ficou a cópia de ${date}`,
    )
  })

/** The last copy of a source that failed for `reason`, and the items it
 * names; without one, the update fails. */
const lastCopy = (
  run: UpdateRun,
  { source, shapes }: WikiSource,
  reason: string,
) =>
  Effect.gen(function* () {
    const pins = yield* attempt(async () => {
      for (const names of shapes) {
        const found = lastPins(run, names)
        if (found !== undefined) return found
      }
      throw failure(
        `${source} não foi baixado (${reason}), e o catálogo não tem a cópia anterior`,
      )
    })
    const items = new Set<string>()
    for (const [name, pin] of Object.entries(pins)) {
      const file = join(run.catalog, pin.sha256, name)
      const found =
        name === COMPETITIONS
          ? yield* attempt(async () => itemsOfEditions(readCompetitions(file)))
          : yield* itemsIn(file, name)
      for (const item of found) items.add(item)
    }
    return { pins, items }
  })

/** Puts a source back at its last copy, in place of what this run pinned
 * of it. */
const goBack = (run: UpdateRun, wiki: WikiSource, reason: string) =>
  Effect.gen(function* () {
    const { pins, items } = yield* lastCopy(run, wiki, reason)
    for (const name of wiki.shapes.flat()) delete run.dumps[name]
    run.items.set(wiki.source, items)
    yield* keepPins(run, wiki.source, pins, reason)
  })

/** Pins what `download` gets of a source, only when all of it comes; its
 * last copy otherwise. */
const orLastCopy = <R>(
  run: UpdateRun,
  wiki: WikiSource,
  download: (run: UpdateRun) => Effect.Effect<Set<string>, Failure, R>,
) => {
  const trial: UpdateRun = { ...run, dumps: {} }
  return download(trial).pipe(
    Effect.map((items) => {
      Object.assign(run.dumps, trial.dumps)
      run.items.set(wiki.source, items)
    }),
    Effect.catchTag('UpdateFailure', (error) =>
      goBack(run, wiki, error.message),
    ),
  )
}

/** Downloads a group into `run`, which has no dump of its own yet. */
const wikidata = (
  run: UpdateRun,
  group: string,
  properties: readonly string[],
  progress: Fraction,
) =>
  Effect.gen(function* () {
    yield* progress(0, `Consultando o QLever (${group})`)
    // The last time may have come the other way, one dump per property.
    const last = groupSource(group, properties)
      .shapes.map((names) => lastBytes(run, names))
      .find((bytes) => bytes !== undefined)
    return yield* orWdqs(
      sparql(
        run,
        wikidataName(group),
        { source: 'QLever', url: QLEVER },
        groupQuery(group, properties),
        last,
      ),
      (reason) =>
        Effect.gen(function* () {
          yield* progress(
            0.1,
            `QLever falhou (${group}): ${reason}. Consultando o WDQS por predicado.`,
          )
          const items = new Set<string>()
          for (const [index, property] of properties.entries()) {
            yield* progress(
              0.1 + (0.9 * (index + 1)) / (properties.length + 1),
              `Consultando o WDQS (${group}, ${property})`,
            )
            const seen = yield* sparql(
              run,
              wikidataName(group, property),
              { source: 'WDQS', url: WDQS },
              groupQuery(group, [property]),
            )
            for (const item of seen) items.add(item)
          }
          yield* attempt(async () =>
            checkSize(
              Object.values(run.dumps).reduce(
                (sum, { bytes }) => sum + bytes,
                0,
              ),
              last,
            ),
          )
          return items
        }),
    )
  })

/** The rows of the editions query, from QLever or else the WDQS. */
const editionRows = (run: UpdateRun, progress: Fraction) => {
  const ask = (url: string) =>
    Effect.gen(function* () {
      const opened = yield* open(run.fetch, url, EDITIONS_QUERY)
      return yield* attempt(async () => {
        const rows: Binding[] = []
        for await (const chunk of sparqlBindings(opened.bytes))
          rows.push(...chunk)
        if (rows.length === 0) throw failure('resposta vazia')
        return rows
      })
    })
  return orWdqs(ask(QLEVER), (reason) =>
    progress(
      0.1,
      `QLever falhou (competições): ${reason}. Consultando o WDQS.`,
    ).pipe(Effect.andThen(ask(WDQS))),
  )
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
        const answer: unknown = JSON.parse(
          Buffer.concat(chunks).toString('utf8'),
        )
        // MediaWiki says it is overloaded with a 200: read as an answer, it
        // would be a dump with no edition.
        if (typeof answer !== 'object' || answer === null || 'error' in answer)
          throw failure('a Wikipedia respondeu com um erro')
        return answer
      })
    })

/** The festival competitions (#411): the editions' articles read from the
 * English Wikipedia, or the recording of the dump. */
const competitions = (run: UpdateRun, progress: Fraction) =>
  Effect.gen(function* () {
    yield* progress(0, 'Lendo as competições na Wikipedia')
    const file = join(run.folder, COMPETITIONS)
    let editions: ReadonlyArray<Edition>
    if (run.recordings === undefined) {
      editions = yield* buildCompetitions(
        yield* editionRows(run, progress),
        wikipediaApi(run),
      )
      if (editions.length === 0) return yield* failure('resposta vazia')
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
    yield* keep(run, COMPETITIONS, {
      source: WIKIPEDIA,
      url: WIKIPEDIA_API,
      date: run.today,
    })
    return itemsOfEditions(editions)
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
    }).pipe(named(MODEL_TAGS))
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
      usedWdqs ||= batch.fallback !== undefined
      for (const row of batch.rows) {
        gzip.write(separator + JSON.stringify(row))
        separator = ','
      }
      yield* progress(
        (index + 1) / (batches.length + 1),
        `Rótulos do Wikidata: lote ${index + 1}/${batches.length}${
          batch.fallback === undefined
            ? ''
            : ` pelo WDQS (QLever: ${batch.fallback})`
        }`,
      )
    }
    return usedWdqs
  })

/** Every item the pinned dumps name. */
const itemsUsed = (run: UpdateRun): Set<string> =>
  new Set([...run.items.values()].flatMap((items) => [...items]))

const labels = (run: UpdateRun, progress: Fraction) =>
  Effect.gen(function* () {
    yield* progress(0, 'Consultando o QLever (rótulos)')
    if (run.recordings !== undefined)
      return yield* Effect.asVoid(
        sparql(run, LABELS, { source: 'QLever', url: QLEVER }, ''),
      )
    const sorted = [...itemsUsed(run)].sort()
    const batches: string[][] = []
    for (let at = 0; at < sorted.length; at += LABELS_BATCH)
      batches.push(sorted.slice(at, at + LABELS_BATCH))
    const gzip = createGzip({ level: 3 })
    const written = pipeline(gzip, createWriteStream(join(run.folder, LABELS)))
    gzip.write(
      '{"head":{"vars":["valor","pt","ptbr","en","mul","codigo"]},"results":{"bindings":[',
    )
    const usedWdqs = yield* writeLabelBatches(
      run,
      batches,
      gzip,
      progress,
    ).pipe(
      // The run goes on without them, so the file is closed here.
      Effect.onError(() =>
        Effect.promise(() => {
          gzip.destroy()
          // Its only failure is this end before the last byte; the batch
          // that failed gives the reason.
          return written.catch(() => undefined)
        }),
      ),
    )
    gzip.end(']}}')
    yield* attempt(() => written)
    yield* keep(run, LABELS, {
      source: usedWdqs ? 'QLever e WDQS' : 'QLever',
      url: QLEVER,
      date: run.today,
    })
    if (usedWdqs) run.dumps[LABELS] = { ...run.dumps[LABELS]!, fallback: WDQS }
  })

/** Without new labels, the last ones serve while they name every item in
 * use. They name last time's items, so a group that brought a new one goes
 * back to its last copy with them. */
const lastLabels = (run: UpdateRun, reason: string) =>
  Effect.gen(function* () {
    const { pins, items } = yield* lastCopy(run, LABELS_SOURCE, reason)
    const covered = () => [...itemsUsed(run)].every((item) => items.has(item))
    if (!covered())
      for (const wiki of WIKI_SOURCES)
        if (!run.kept.has(wiki.source))
          yield* goBack(run, wiki, `rótulos: ${reason}`)
    if (!covered())
      return yield* failure(
        `${LABELS_SOURCE.source} não foi baixado (${reason}), e a cópia anterior não cobre os itens em uso`,
      )
    yield* keepPins(run, LABELS_SOURCE.source, pins, reason)
  })

/** Where the TMDB titles are asked, for the manifest. */
const TMDB_FIND_URL = 'https://api.themoviedb.org/3/find'

/** Where the TMDB extras are asked, for the manifest. */
const TMDB_MOVIE_URL = 'https://api.themoviedb.org/3/movie'

/** Pins what `ask` gets of TMDB as the dump `name`; whether it did. With
 * the key missing, TMDB out, or far less than the last time, the last dump
 * stays: the answers the cache has are only some of it. With no last dump,
 * those answers are pinned, or nothing without the key. */
const keepTmdb = <R>(
  run: UpdateRun,
  name: string,
  url: string,
  ask: Effect.Effect<string | undefined, { readonly message: string }, R>,
) =>
  Effect.gen(function* () {
    const request = yield* Run
    const text = yield* ask.pipe(
      Effect.mapError((error) => failure(error.message)),
    )
    const stays = (reason: string) =>
      Effect.gen(function* () {
        const pins = yield* attempt(async () => lastPins(run, [name]))
        if (pins === undefined) return false
        yield* keepPins(run, name.replace(/\.jsonl\.gz$/, ''), pins, reason)
        return true
      })
    // TMDB is the only on-demand source an update asks.
    const reason =
      text === undefined ? 'sem chave de API' : yield* request.failure
    if (reason !== undefined && (yield* stays(reason))) return false
    if (text === undefined) return false
    yield* attempt(() =>
      compress(Readable.from([Buffer.from(text)]), join(run.folder, name)),
    )
    const pin = { source: 'TMDB', url, date: run.today }
    return yield* keep(run, name, pin).pipe(
      Effect.as(true),
      Effect.catchTag('UpdateFailure', (error) =>
        Effect.gen(function* () {
          if (yield* stays(error.message)) return false
          // The file of the last one is gone, so the little there is serves.
          yield* keep(run, name, pin, 0)
          return true
        }),
      ),
    )
  }).pipe(named(name))

/** The TMDB pt-BR titles (#468) and extras (#568) of the Candidatos. */
const tmdbTitles = (run: UpdateRun) =>
  Effect.gen(function* () {
    const dumps = {
      catalog: run.catalog,
      basics: { ...run.dumps[IMDB_BASICS]! },
      ratings: { ...run.dumps[IMDB_RATINGS]! },
    }
    yield* keepTmdb(run, TMDB_TITLES, TMDB_FIND_URL, prefetchTmdbTitles(dumps))
    let refreshed = 0
    const pinned = yield* keepTmdb(
      run,
      TMDB_EXTRAS,
      TMDB_MOVIE_URL,
      prefetchTmdbExtras(dumps).pipe(
        Effect.map((extras) => {
          refreshed = extras?.refreshed ?? 0
          return extras?.text
        }),
      ),
    )
    run.tmdbExtrasRefreshed = pinned ? refreshed : 0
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

/** No network makes the plot embeddings (#1412): the pin `pnpm embeddings
 * merge` wrote stays while its file is in the catalog. */
const keepEmbeddings = (run: UpdateRun) =>
  Effect.gen(function* () {
    const embeddings = keptDump(run.versions, run.catalog, EMBEDDINGS)
    if (embeddings !== undefined) run.dumps[EMBEDDINGS] = embeddings
    else if (pinsEmbeddings(run.versions))
      yield* (yield* Run).warn(
        `${EMBEDDINGS} saiu do manifesto: o arquivo fixado não está no catálogo, e o próximo banco sai sem os vetores do enredo`,
      )
  })

/** Every download of one run, in Python's order, then the manifest. */
const downloadAll = (
  run: UpdateRun,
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
      yield* orLastCopy(run, groupSource(group, properties), (trial) =>
        wikidata(trial, group, properties, (fraction, message) =>
          progress({
            progress: position + fraction,
            total: steps,
            message,
          }),
        ),
      )
    }
    // The Criterion edge points at the collection's item, which no row
    // names (#411): its label comes with the others.
    run.items.set(
      'lists',
      new Set([...LIST_EDGES.values()].map(([, target]) => target)),
    )
    yield* orLastCopy(run, COMPETITIONS_SOURCE, (trial) =>
      competitions(trial, (fraction, message) =>
        progress({ progress: steps - 3 + fraction, total: steps, message }),
      ),
    )
    yield* labels(run, (fraction, message) =>
      progress({ progress: steps - 2 + fraction, total: steps, message }),
    ).pipe(
      Effect.catchTag('UpdateFailure', (error) =>
        lastLabels(run, error.message),
      ),
    )
    yield* modelTags(run)
    yield* progress({
      progress: steps - 1,
      total: steps,
      message: 'Buscando os títulos em português e os extras no TMDB',
    })
    yield* tmdbTitles(run)
    yield* keepEmbeddings(run)
    yield* attempt(async () => writeManifest(run.versions, run.dumps))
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
    const { dumps, kept, tmdbExtrasRefreshed } =
      yield* Effect.acquireUseRelease(
        Effect.sync(() => mkdtempSync(join(catalog, 'tmp'))),
        (folder) =>
          downloadAll(
            {
              catalog,
              versions,
              config: environment.config,
              folder,
              recordings:
                recordings === undefined
                  ? undefined
                  : join(recordings, 'catalogo'),
              today,
              fetch: request.fetch ?? globalThis.fetch,
              dumps: {},
              items: new Map(),
              kept: new Map(),
              tmdbExtrasRefreshed: 0,
            },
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
      kept: [...kept.values()],
      warnings: yield* (yield* Run).warnings,
      tmdbExtrasRefreshed,
    }
  })
