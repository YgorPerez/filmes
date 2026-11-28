// The model tags dump (#390, ADR 0009): the tone of the films without a
// genome, as Claude Code subagents read it from the English Wikipedia plot
// or the TMDB overview with the #388 rubric. No model runs here: the dump
// is made outside the engine (`frontend/scripts/model-tags.ts`), kept in the
// config folder beside the manifest (`model-tags.jsonl`), and `update` pins
// a gzipped copy in the catalog like any other dump. The `rebuild` loads it
// into `tags_do_modelo`, only for the films with no genome row.
//
// One JSON object per line, sorted by IMDb id:
//
//   {"imdb_id":"tt…","input":"wikipedia_plot","rubric":"388-v1","date":"2026-11-28","tags":{"dark":0.8}}
//
// `input` null with no tags: a film with neither text, kept so the next
// run does not try it again.

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { readMoods } from '../recommendation/moods.ts'
import { readTagGroups } from '../recommendation/vetoes.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { dumpPath, type Dumps } from './versions.ts'

/** The dump's name in the manifest and the catalog; optional. */
export const MODEL_TAGS = 'model-tags.jsonl.gz'

/** The dump's source in the config folder, beside the manifest. */
export const MODEL_TAGS_SOURCE = 'model-tags.jsonl'

/** The Fonte `update` pins it with. */
export const MODEL_TAGS_ORIGIN = 'Claude Code'

/** The rubric of #388, as each record names it. */
export const MODEL_TAGS_RUBRIC = '388-v1'

export type ModelTagsInput = 'wikipedia_plot' | 'tmdb_overview'

const INPUTS: ReadonlySet<string> = new Set(['wikipedia_plot', 'tmdb_overview'])

/** One film of the dump. */
export interface ModelTagsRecord {
  readonly imdbId: string
  /** `null`: the film had neither text and has no tags. */
  readonly input: ModelTagsInput | null
  readonly rubric: string
  /** When the subagents tagged it. */
  readonly date: string
  /** Tag → confidence, above 0 and up to 1. */
  readonly tags: Readonly<Record<string, number>>
}

const IMDB_ID = /^tt[0-9]+$/

const isConfidence = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= 1

/** One line as a record, or the reason it is not one. */
const recordOf = (value: unknown): ModelTagsRecord | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'não é um objeto'
  const line = value as Record<string, unknown>
  const { imdb_id: imdbId, input, rubric, date, tags } = line
  if (typeof imdbId !== 'string' || !IMDB_ID.test(imdbId))
    return 'imdb_id inválido'
  if (input !== null && !(typeof input === 'string' && INPUTS.has(input)))
    return 'input inválido'
  if (typeof rubric !== 'string' || rubric === '') return 'rubric inválida'
  if (typeof date !== 'string' || !isIsoDate(date)) return 'date inválida'
  if (typeof tags !== 'object' || tags === null || Array.isArray(tags))
    return 'tags inválidas'
  const entries = Object.entries(tags as Record<string, unknown>)
  if (entries.some(([tag, v]) => tag !== tag.trim().toLowerCase() || !isConfidence(v)))
    return 'tag ou confiança inválida'
  if (input === null && entries.length > 0) return 'tags sem input'
  return {
    imdbId,
    input: input as ModelTagsInput | null,
    rubric,
    date,
    tags: Object.fromEntries(entries) as Record<string, number>,
  }
}

/** The records of the dump's text; a line out of the format, or a film
 * twice, throws with the line's number. */
export const parseModelTags = (text: string): ReadonlyArray<ModelTagsRecord> => {
  const out: ModelTagsRecord[] = []
  const seen = new Set<string>()
  for (const [index, raw] of text.split('\n').entries()) {
    if (raw.trim() === '') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error(`${MODEL_TAGS_SOURCE}, linha ${index + 1}: não é JSON`)
    }
    const record = recordOf(parsed)
    if (typeof record === 'string')
      throw new Error(`${MODEL_TAGS_SOURCE}, linha ${index + 1}: ${record}`)
    if (seen.has(record.imdbId))
      throw new Error(
        `${MODEL_TAGS_SOURCE}, linha ${index + 1}: ${record.imdbId} repetido`,
      )
    seen.add(record.imdbId)
    out.push(record)
  }
  return out
}

/** The dump's text: one line per film, sorted by IMDb id, the tags in the
 * order given. */
export const formatModelTags = (
  records: ReadonlyArray<ModelTagsRecord>,
): string =>
  [...records]
    .sort((a, b) => Number(a.imdbId > b.imdbId) - Number(a.imdbId < b.imdbId))
    .map(
      (r) =>
        `${JSON.stringify({ imdb_id: r.imdbId, input: r.input, rubric: r.rubric, date: r.date, tags: r.tags })}\n`,
    )
    .join('')

/** The tags a model may give: those of the Climas (`moods.toml`), then
 * those of the tag groups (`tag_vetoes.toml`), each once, in file order. */
export const modelTagVocabulary: Effect.Effect<
  ReadonlyArray<string>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const moods = yield* readMoods
  const groups = yield* readTagGroups
  return [
    ...new Set([
      ...moods.flatMap((mood) => mood.tags),
      ...[...groups.values()].flatMap((group) =>
        group.tags.map((tag) => tag.toLowerCase()),
      ),
    ]),
  ]
})

/** What the batch reads: the vocabulary, the Candidate minimums of
 * `[catalog]`, the database and the sources' cache, and today. */
export const modelTagsPlan: Effect.Effect<
  {
    readonly vocabulary: ReadonlyArray<string>
    readonly minVotes: number
    readonly minRating: number
    readonly database: string | undefined
    readonly cache: string | undefined
    readonly today: string
  },
  EngineError,
  Environment | Run
> = Effect.gen(function* () {
  const { weights, paths } = yield* Environment
  return {
    vocabulary: yield* modelTagVocabulary,
    minVotes: weights.catalog.min_votes,
    minRating: weights.catalog.min_imdb_rating,
    database: paths.database,
    cache: paths.cache,
    today: (yield* Run).today,
  }
})

/** Loads the pinned dump into `tags_do_modelo`: only films of the Catálogo
 * with no genome row, since the genome wins. */
export const loadModelTags = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const dump = dumps.get(MODEL_TAGS)
    if (dump === undefined) return
    const records = yield* Effect.try({
      try: () =>
        parseModelTags(
          gunzipSync(
            readFileSync(dumpPath(catalog, MODEL_TAGS, dump)),
          ).toString('utf8'),
        ),
      catch: (error) =>
        engineError(
          'invalid_catalog',
          error instanceof Error ? error.message : String(error),
        ),
    })
    const tagged = new Set(
      (yield* db.all(
        `SELECT id FROM filmes WHERE id IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (SELECT 1 FROM genoma WHERE filme_id = id)`,
        JSON.stringify(records.map((r) => r.imdbId)),
      )).map((row) => String(row['id'])),
    )
    yield* db.runMany(
      'INSERT INTO tags_do_modelo (filme_id, tag, confianca) VALUES (?, ?, ?)',
      (function* () {
        for (const record of records)
          if (tagged.has(record.imdbId))
            for (const [tag, confidence] of Object.entries(record.tags))
              yield [record.imdbId, tag, confidence]
      })(),
    )
  })
