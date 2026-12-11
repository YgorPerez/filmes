// `pnpm embeddings`: the plot embeddings batch (#1412, map #1401, ADR
// 0009). No model runs here: the vectors come from a local open model
// (`Qwen3-Embedding-4B`, fp16) that `embeddings/run.py` runs on a GPU
// machine, between the two steps of this script. The files go between the
// machines over Tailscale (`scp`); `embeddings/README.md` says the steps.
//
//   pnpm embeddings prepare --out <folder> [--model <id>]
//   pnpm embeddings merge --out <folder>
//
// `prepare` (servidor-azul) lists the films that need a vector and have
// none of `--model` in the pinned dump: the film Candidatos of the built
// database (read-only), plus every film with a Nota or on a Watchlist (the
// Parecido references and the Grade de sementes' seeds). Each one's text is
// its English Wikipedia plot, else its TMDB overview (the Tags do modelo's
// fetch, `model-tags.ts`; resumable in `<out>/inputs.jsonl`), plus its TMDB
// keywords. It writes `<out>/texts.jsonl`, one film per line with the
// model id and the text's SHA-256. A film with neither text has no line.
//
// `merge` checks `<out>/vectors.jsonl` (or `.jsonl.gz`), which `run.py`
// wrote, against the texts: each line names a prepared film, its model and
// its text's hash, and has a unit vector the size of the others. Then the
// engine quantizes them to int8 per dimension, merges them with the pinned
// dump (another model id replaces it), writes `embeddings.jsonl.gz` under
// its SHA-256 in `FILMES_CATALOGO` (never in git: the texts derive from
// TMDB's) and pins it in the manifest. `pnpm db:publish --build` loads it.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import {
  EMBEDDINGS_MODEL,
  embeddingsPlan,
  makeEngine,
  mergeEmbeddings,
  type EmbeddingVector,
} from '@filmes/engine'
import {
  fetchInputs,
  readLines,
  type Context,
  type Film,
  type Input,
} from './model-tags.ts'

const USAGE =
  'Usage: pnpm embeddings prepare --out <folder> [--model <id>]\n       pnpm embeddings merge --out <folder>\n(run: frontend/scripts/embeddings/run.py, on the GPU machine; see frontend/scripts/embeddings/README.md)'

/** How far a vector's length may be from 1. */
const NORM_TOLERANCE = 1e-3

/** One line of `texts.jsonl`, which `run.py` reads. */
interface Text {
  readonly tconst: string
  readonly model: string
  readonly text_hash: string
  readonly text: string
}

const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex')

/** The films that need a vector, in id order: the film Candidatos and the
 * films with a Nota or on a Watchlist, minus `leave`. */
const filmsToEmbed = (
  db: DatabaseSync,
  minVotes: number,
  minRating: number,
  leave: ReadonlySet<string>,
): ReadonlyArray<Film> => {
  const qid = db.prepare(
    "SELECT item FROM metadados_wikidata WHERE propriedade = 'P345' AND valor = ? ORDER BY item LIMIT 1",
  )
  return db
    .prepare(
      `SELECT id, titulo, ano FROM filmes f
       WHERE kind = 'film' AND (
         (votos >= ? AND (nota_imdb IS NULL OR nota_imdb >= ?))
         OR EXISTS (SELECT 1 FROM notas n WHERE n.filme_id = f.id)
         OR EXISTS (SELECT 1 FROM watchlist w WHERE w.filme_id = f.id))
       ORDER BY id`,
    )
    .all(minVotes, minRating)
    .filter((row) => !leave.has(String(row['id'])))
    .map((row) => {
      const id = String(row['id'])
      const item = qid.get(id)?.['item']
      return {
        id,
        title: String(row['titulo']),
        year: row['ano'] === null ? null : Number(row['ano']),
        genres: [],
        qid: item === undefined ? undefined : String(item),
      }
    })
}

/** The film's text: the plot or overview, then its TMDB keywords. */
const textOf = (db: DatabaseSync, input: Input): string | undefined => {
  if (input.input === null) return undefined
  const keywords = db
    .prepare(
      'SELECT palavra FROM palavras_chave_tmdb WHERE filme_id = ? ORDER BY palavra',
    )
    .all(input.imdb_id)
    .map((row) => String(row['palavra']))
  return keywords.length === 0
    ? input.text
    : `${input.text}\n\nKeywords: ${keywords.join(', ')}`
}

const prepare = async (
  context: Context,
  options: {
    readonly out: string
    readonly model: string
    readonly database: string
    readonly cache: string | undefined
    readonly minVotes: number
    readonly minRating: number
    readonly pinned: ReadonlyArray<string>
  },
) => {
  const db = new DatabaseSync(options.database, { readOnly: true })
  try {
    const films = filmsToEmbed(
      db,
      options.minVotes,
      options.minRating,
      new Set(options.pinned),
    )
    mkdirSync(options.out, { recursive: true })
    const cache =
      options.cache !== undefined && existsSync(options.cache)
        ? new DatabaseSync(options.cache, { readOnly: true })
        : undefined
    try {
      await fetchInputs(context, options.out, films, cache)
    } finally {
      cache?.close()
    }
    const wanted = new Set(films.map((film) => film.id))
    const texts = readLines(join(options.out, 'inputs.jsonl'))
      .map((line) => JSON.parse(line) as Input)
      .filter((input) => wanted.has(input.imdb_id))
      .flatMap((input): Text[] => {
        const text = textOf(db, input)
        return text === undefined
          ? []
          : [
              {
                tconst: input.imdb_id,
                model: options.model,
                text_hash: sha256(text),
                text,
              },
            ]
      })
    writeFileSync(
      join(options.out, 'texts.jsonl'),
      texts.map((text) => `${JSON.stringify(text)}\n`).join(''),
    )
    return { films: films.length, withText: texts.length, model: options.model }
  } finally {
    db.close()
  }
}

/** `vectors.jsonl`, or its gzipped copy. */
const readVectors = (out: string): ReadonlyArray<string> | undefined => {
  const plain = join(out, 'vectors.jsonl')
  if (existsSync(plain)) return readLines(plain)
  const zipped = `${plain}.gz`
  if (!existsSync(zipped)) return undefined
  return gunzipSync(readFileSync(zipped))
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/** The vectors, or the problems of the lines that do not match the
 * prepared texts. */
const checkVectors = (
  texts: ReadonlyMap<string, Text>,
  lines: ReadonlyArray<string>,
):
  | { readonly vectors: ReadonlyArray<EmbeddingVector> }
  | { readonly invalid: ReadonlyArray<string> } => {
  const problems: string[] = []
  const vectors: EmbeddingVector[] = []
  const seen = new Set<string>()
  let dims: number | undefined
  for (const [index, line] of lines.entries()) {
    const where = `linha ${index + 1}`
    let record: Record<string, unknown>
    try {
      record = JSON.parse(line) as Record<string, unknown>
    } catch {
      problems.push(`${where}: não é JSON`)
      continue
    }
    const keys = Object.keys(record).sort().join(',')
    if (keys !== 'model,tconst,text_hash,vector') {
      problems.push(`${where}: chaves ${keys}`)
      continue
    }
    const tconst = String(record['tconst'])
    const text = texts.get(tconst)
    if (text === undefined) {
      problems.push(`${where}: ${tconst} não está em texts.jsonl`)
      continue
    }
    if (seen.has(tconst)) problems.push(`${where}: ${tconst} repetido`)
    seen.add(tconst)
    if (record['model'] !== text.model)
      problems.push(`${where}: modelo diferente do texto de ${tconst}`)
    if (record['text_hash'] !== text.text_hash)
      problems.push(`${where}: text_hash diferente do texto de ${tconst}`)
    const vector = record['vector']
    if (
      !Array.isArray(vector) ||
      vector.length === 0 ||
      !vector.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      problems.push(`${where}: vetor de ${tconst} fora do formato`)
      continue
    }
    dims ??= vector.length
    if (vector.length !== dims)
      problems.push(
        `${where}: vetor de ${tconst} com ${vector.length} dimensões, não ${dims}`,
      )
    const norm = Math.hypot(...(vector as number[]))
    if (Math.abs(norm - 1) > NORM_TOLERANCE)
      problems.push(`${where}: vetor de ${tconst} sem norma 1`)
    vectors.push({
      tconst,
      textHash: text.text_hash,
      vector: vector as number[],
    })
  }
  return problems.length > 0 ? { invalid: problems.slice(0, 20) } : { vectors }
}

/** Runs the command `argv` names; returns the exit code. */
export async function runEmbeddings({
  argv,
  env,
  print,
  context,
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  print: (text: string) => void
  context: Omit<Context, 'tmdbKey'>
}): Promise<number> {
  let command: string | undefined
  let values: { out?: string; model?: string }
  try {
    const parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: { out: { type: 'string' }, model: { type: 'string' } },
    })
    command = parsed.positionals[0]
    values = parsed.values
  } catch {
    command = undefined
    values = {}
  }
  if (
    (command !== 'prepare' && command !== 'merge') ||
    values.out === undefined ||
    values.model?.trim() === ''
  ) {
    print(USAGE)
    return 2
  }
  const out = resolve(values.out)
  const engine = makeEngine(env)
  try {
    if (command === 'merge') {
      const textsFile = join(out, 'texts.jsonl')
      const lines = readVectors(out)
      if (!existsSync(textsFile) || lines === undefined) {
        print(`Usage: ${out} needs texts.jsonl and vectors.jsonl`)
        return 2
      }
      const texts = readLines(textsFile).map((line) => JSON.parse(line) as Text)
      const checked = checkVectors(
        new Map(texts.map((text) => [text.tconst, text])),
        lines,
      )
      if ('invalid' in checked) {
        print(JSON.stringify({ invalid: checked.invalid }))
        return 1
      }
      const outcome = await engine.run(
        mergeEmbeddings({
          model: texts[0]?.model ?? '',
          vectors: checked.vectors,
        }),
      )
      if (outcome.exitCode !== 0) {
        print(JSON.stringify(outcome.output))
        return outcome.exitCode
      }
      print(
        JSON.stringify({
          ...outcome.output,
          missing: texts.length - checked.vectors.length,
        }),
      )
      return 0
    }
    const outcome = await engine.run(embeddingsPlan)
    if (outcome.exitCode !== 0) {
      print(JSON.stringify(outcome.output))
      return outcome.exitCode
    }
    const plan = outcome.output
    if (plan.database === undefined) {
      print('Usage: set FILMES_BANCO or [paths] database in local.toml')
      return 2
    }
    const model = values.model ?? EMBEDDINGS_MODEL
    const prepared = await prepare(
      { ...context, tmdbKey: env['FILMES_TMDB_CHAVE'] || undefined },
      {
        out,
        model,
        database: plan.database,
        cache: plan.cache,
        minVotes: plan.minVotes,
        minRating: plan.minRating,
        pinned: plan.pinned?.model === model ? plan.pinned.films : [],
      },
    )
    print(JSON.stringify(prepared))
    return 0
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main)
  process.exitCode = await runEmbeddings({
    argv: process.argv.slice(2),
    env: process.env,
    print: (text) => process.stdout.write(`${text}\n`),
    context: {
      fetch: globalThis.fetch,
      wait: (ms) => sleep(ms),
      log: (text) => process.stderr.write(`${text}\n`),
    },
  })
