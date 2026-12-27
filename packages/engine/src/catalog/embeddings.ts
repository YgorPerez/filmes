import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { isIsoDate } from '../compat/text.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import type { PinnedDump } from './update.ts'
import { dumpPath, EMBEDDINGS, writeManifest, type Dump } from './dumps.ts'

// The plot embeddings (#1412, map #1401, ADR 0009): one vector per film, from its English Wikipedia plot (else the
// TMDB overview) and its TMDB keywords, written by a local open model on a GPU machine. No model runs here:
// `frontend/scripts/embeddings.ts` prepares the texts and merges the vectors `frontend/scripts/embeddings/run.py`
// wrote, and this module holds the dump's format, the merge and the load.
//
// The dump is a gzip JSONL in the catalog folder, never in git (the texts derive from TMDB's): a header, then one
// line per film sorted by IMDb id.
//
//   {"model":"Qwen/Qwen3-Embedding-4B","dims":1024,"scales":[0.21,...],"date":"2026-12-11"}
//   {"tconst":"tt…","text_hash":"<sha256 of the text>","date":"2026-12-11","vector":"<base64 of int8>"}
//
// Each dimension is quantized to int8 on its own: its scale is the largest magnitude any film has there, and a
// value is round(value / scale × 127), so `value ≈ int8 / 127 × scale`. Every film of the dump has the same model:
// a merge with another model id replaces them all, and one with the same model adds or replaces films, quantizing
// them again together. The rebuild loads `vetores_do_enredo` and `modelos_de_vetor` for the films of the Catálogo.

/** The model the map chose (#1401): fp16, cut to 1024 dimensions by
 * `embeddings run`. */
export const EMBEDDINGS_MODEL = 'Qwen/Qwen3-Embedding-4B'

const IMDB_ID = /^tt[0-9]+$/

/** One film's vector as `embeddings run` wrote it: unit length, floats. */
export interface EmbeddingVector {
  readonly tconst: string
  /** The SHA-256 of the text the vector came from. */
  readonly textHash: string
  readonly vector: ReadonlyArray<number>
}

/** One film of the dump. */
interface DumpFilm {
  readonly tconst: string
  readonly textHash: string
  /** When its vector was merged. */
  readonly date: string
  readonly values: Int8Array
}

/** The whole dump. */
interface EmbeddingsDump {
  readonly model: string
  readonly dims: number
  /** Each dimension's largest magnitude. */
  readonly scales: ReadonlyArray<number>
  readonly date: string
  readonly films: ReadonlyArray<DumpFilm>
}

const invalid = (message: string) => engineError('invalid_usage', message)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The dump's text as a dump; a line out of the format throws. */
const parseDump = (source: string): EmbeddingsDump => {
  const lines = source.split('\n').filter((line) => line.trim() !== '')
  const where = (index: number) => `${EMBEDDINGS}, linha ${index + 1}`
  const header: unknown = JSON.parse(lines[0] ?? 'null')
  if (
    !isRecord(header) ||
    typeof header['model'] !== 'string' ||
    header['model'] === '' ||
    !Number.isInteger(header['dims']) ||
    !Array.isArray(header['scales']) ||
    header['scales'].length !== header['dims'] ||
    !header['scales'].every((s) => typeof s === 'number' && s >= 0) ||
    typeof header['date'] !== 'string' ||
    !isIsoDate(header['date'])
  )
    throw new Error(`${where(0)}: cabeçalho inválido`)
  const dims = header['dims'] as number
  const films = lines.slice(1).map((line, at): DumpFilm => {
    const film: unknown = JSON.parse(line)
    if (
      !isRecord(film) ||
      typeof film['tconst'] !== 'string' ||
      !IMDB_ID.test(film['tconst']) ||
      typeof film['text_hash'] !== 'string' ||
      typeof film['date'] !== 'string' ||
      !isIsoDate(film['date']) ||
      typeof film['vector'] !== 'string'
    )
      throw new Error(`${where(at + 1)}: filme inválido`)
    const bytes = Buffer.from(film['vector'], 'base64')
    if (bytes.length !== dims)
      throw new Error(`${where(at + 1)}: vetor de ${bytes.length} dimensões`)
    return {
      tconst: film['tconst'],
      textHash: film['text_hash'],
      date: film['date'],
      values: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length),
    }
  })
  return {
    model: header['model'] as string,
    dims,
    scales: header['scales'] as number[],
    date: header['date'] as string,
    films,
  }
}

const formatDump = (dump: EmbeddingsDump): string =>
  [
    JSON.stringify({
      model: dump.model,
      dims: dump.dims,
      scales: dump.scales,
      date: dump.date,
    }),
    ...[...dump.films]
      .sort((a, b) => Number(a.tconst > b.tconst) - Number(a.tconst < b.tconst))
      .map((film) =>
        JSON.stringify({
          tconst: film.tconst,
          text_hash: film.textHash,
          date: film.date,
          vector: Buffer.from(
            film.values.buffer,
            film.values.byteOffset,
            film.values.length,
          ).toString('base64'),
        }),
      ),
  ]
    .map((line) => `${line}\n`)
    .join('')

/** The manifest's raw entries; none without the file. */
const manifestDumps = (versions: string): Record<string, unknown> => {
  if (!existsSync(versions)) return {}
  const parsed: unknown = JSON.parse(readFileSync(versions, 'utf8'))
  return isRecord(parsed) && isRecord(parsed['dumps']) ? parsed['dumps'] : {}
}

/** Whether the manifest pins the dump, with its file or without it. */
export const pinsEmbeddings = (versions: string): boolean =>
  EMBEDDINGS in manifestDumps(versions)

/** The manifest's pin of the dump while its file is in the catalog: what
 * `update` keeps, since no download makes it. */
export const keptEmbeddings = (
  versions: string,
  catalog: string,
): PinnedDump | undefined => {
  const pin = manifestDumps(versions)[EMBEDDINGS]
  if (!isRecord(pin) || typeof pin['sha256'] !== 'string') return undefined
  return existsSync(join(catalog, pin['sha256'], EMBEDDINGS))
    ? (pin as unknown as PinnedDump)
    : undefined
}

/** The pinned dump, without checking its SHA-256 (the rebuild does). */
const readPinned = (
  versions: string,
  catalog: string,
): EmbeddingsDump | undefined => {
  const pin = keptEmbeddings(versions, catalog)
  if (pin === undefined) return undefined
  return parseDump(
    gunzipSync(readFileSync(join(catalog, pin.sha256, EMBEDDINGS))).toString(
      'utf8',
    ),
  )
}

/** What a batch of vectors starts from: the database, the sources' cache,
 * the Candidato minimums of `[catalog]`, today, and which films already
 * have a vector of which model. */
export const embeddingsPlan: Effect.Effect<
  {
    readonly database: string | undefined
    readonly cache: string | undefined
    readonly minVotes: number
    readonly minRating: number
    readonly today: string
    /** The pinned dump's model and films; none without a dump. */
    readonly pinned:
      | { readonly model: string; readonly films: ReadonlyArray<string> }
      | undefined
  },
  EngineError,
  Environment | Run
> = Effect.gen(function* () {
  const environment = yield* Environment
  const catalog = yield* environment.path('catalog')
  const versions = yield* environment.path('versions')
  const pinned = yield* Effect.try({
    try: () => readPinned(versions, catalog),
    catch: (error) => engineError('invalid_catalog', String(error)),
  })
  return {
    database: environment.paths.database,
    cache: environment.paths.cache,
    minVotes: environment.weights.catalog.min_votes,
    minRating: environment.weights.catalog.min_imdb_rating,
    today: (yield* Run).today,
    pinned:
      pinned === undefined
        ? undefined
        : { model: pinned.model, films: pinned.films.map((f) => f.tconst) },
  }
})

/** The vectors, refused when one is out of shape or of another size than
 * the others. */
const checkVectors = (
  model: string,
  vectors: ReadonlyArray<EmbeddingVector>,
): Effect.Effect<number, EngineError> =>
  Effect.gen(function* () {
    if (model.trim() === '') return yield* invalid('modelo vazio')
    if (vectors.length === 0) return yield* invalid('nenhum vetor')
    const dims = vectors[0]!.vector.length
    const seen = new Set<string>()
    for (const { tconst, textHash, vector } of vectors) {
      if (!IMDB_ID.test(tconst))
        return yield* invalid(`ID do IMDb inválido: ${tconst}`)
      if (seen.has(tconst)) return yield* invalid(`${tconst} repetido`)
      seen.add(tconst)
      if (textHash === '') return yield* invalid(`${tconst} sem text_hash`)
      if (
        dims === 0 ||
        vector.length !== dims ||
        !vector.every((value) => Number.isFinite(value))
      )
        return yield* invalid(`vetor de ${tconst} fora do formato`)
    }
    return dims
  })

/** Quantizes the films' float values together, each dimension by its
 * largest magnitude. */
const quantize = (
  dims: number,
  films: ReadonlyArray<{
    readonly tconst: string
    readonly textHash: string
    readonly date: string
    readonly floats: ReadonlyArray<number>
  }>,
): Pick<EmbeddingsDump, 'scales' | 'films'> => {
  const scales = Array.from({ length: dims }, (_, d) =>
    Math.max(0, ...films.map((film) => Math.abs(film.floats[d]!))),
  )
  return {
    scales,
    films: films.map((film) => ({
      tconst: film.tconst,
      textHash: film.textHash,
      date: film.date,
      values: Int8Array.from(film.floats, (value, d) =>
        scales[d] === 0
          ? 0
          : Math.max(
              -127,
              Math.min(127, Math.round((value / scales[d]!) * 127)),
            ),
      ),
    })),
  }
}

/** What a merge did. */
interface EmbeddingsMerged {
  readonly model: string
  readonly dims: number
  /** Films whose vector came in this merge. */
  readonly added: number
  /** Films in the dump now. */
  readonly total: number
  /** Whether a dump of another model was replaced. */
  readonly replaced: boolean
  readonly sha256: string
}

/** The kept films of the pinned dump, dequantized, without the ones the
 * new vectors replace, then the new vectors dated today. */
const mergedFilms = (
  kept: ReturnType<typeof readPinned> | undefined,
  vectors: ReadonlyArray<EmbeddingVector>,
  today: string,
) => {
  const incoming = new Set(vectors.map((v) => v.tconst))
  return [
    ...(kept?.films ?? [])
      .filter((film) => !incoming.has(film.tconst))
      .map((film) => ({
        tconst: film.tconst,
        textHash: film.textHash,
        date: film.date,
        floats: Array.from(
          film.values,
          (value, d) => (value / 127) * kept!.scales[d]!,
        ),
      })),
    ...vectors.map((vector) => ({
      tconst: vector.tconst,
      textHash: vector.textHash,
      date: today,
      floats: vector.vector,
    })),
  ]
}

/** Writes the dump under its SHA-256 in the catalog and pins it. */
const writeAndPin = (dump: {
  readonly catalog: string
  readonly versions: string
  readonly bytes: Buffer
  readonly sha256: string
  readonly today: string
  readonly model: string
}) => {
  const file = join(dump.catalog, dump.sha256, EMBEDDINGS)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, dump.bytes)
  const pin: PinnedDump = {
    date: dump.today,
    sha256: dump.sha256,
    bytes: dump.bytes.length,
    source: dump.model,
    url: `https://huggingface.co/${dump.model}`,
  }
  writeManifest(dump.versions, {
    ...manifestDumps(dump.versions),
    [EMBEDDINGS]: pin,
  })
}

/** Merges the vectors with the pinned dump, writes the new dump under its
 * SHA-256 in the catalog and pins it in the manifest. */
export const mergeEmbeddings = (request: {
  readonly model: string
  readonly vectors: ReadonlyArray<EmbeddingVector>
}): Effect.Effect<EmbeddingsMerged, EngineError, Environment | Run> =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const { today } = yield* Run
    const catalog = yield* environment.path('catalog')
    const versions = yield* environment.path('versions')
    const dims = yield* checkVectors(request.model, request.vectors)
    const previous = yield* Effect.try({
      try: () => readPinned(versions, catalog),
      catch: (error) => engineError('invalid_catalog', String(error)),
    })
    const kept = previous?.model === request.model ? previous : undefined
    if (kept !== undefined && kept.dims !== dims)
      return yield* invalid(
        `${request.model} tem ${kept.dims} dimensões no dump, e os vetores têm ${dims}`,
      )
    const films = mergedFilms(kept, request.vectors, today)
    const bytes = gzipSync(
      formatDump({
        model: request.model,
        dims,
        date: today,
        ...quantize(dims, films),
      }),
    )
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    yield* Effect.try({
      try: () =>
        writeAndPin({
          catalog,
          versions,
          bytes,
          sha256,
          today,
          model: request.model,
        }),
      catch: (error) => engineError('update_failed', String(error)),
    })
    return {
      model: request.model,
      dims,
      added: request.vectors.length,
      total: films.length,
      replaced: previous !== undefined && kept === undefined,
      sha256,
    }
  })

/** Loads the pinned dump for the films of the Catálogo. Without the dump,
 * the rebuild goes on with a warning in the log. */
export const loadEmbeddings = (
  db: Connection,
  catalog: string,
  dump: Dump | undefined,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (dump === undefined)
      return yield* Effect.logWarning(
        `${EMBEDDINGS} ausente no manifesto: o rebuild segue sem os vetores do enredo`,
      )
    const parsed = yield* Effect.try({
      try: () =>
        parseDump(
          gunzipSync(
            readFileSync(dumpPath(catalog, EMBEDDINGS, dump)),
          ).toString('utf8'),
        ),
      catch: (error) =>
        engineError(
          'invalid_catalog',
          error instanceof Error ? error.message : String(error),
        ),
    })
    const films = new Set(
      (yield* db.all("SELECT id FROM filmes WHERE kind = 'film'")).map((row) =>
        text(row, 'id'),
      ),
    )
    yield* db.run(
      'INSERT INTO modelos_de_vetor (modelo, dimensoes, escalas) VALUES (?, ?, ?)',
      parsed.model,
      parsed.dims,
      new Uint8Array(Float32Array.from(parsed.scales).buffer),
    )
    yield* db.runMany(
      'INSERT INTO vetores_do_enredo (filme_id, modelo, vetor) VALUES (?, ?, ?)',
      (function* () {
        for (const film of parsed.films)
          if (films.has(film.tconst))
            yield [
              film.tconst,
              parsed.model,
              new Uint8Array(
                film.values.buffer,
                film.values.byteOffset,
                film.values.length,
              ),
            ]
      })(),
    )
  })
