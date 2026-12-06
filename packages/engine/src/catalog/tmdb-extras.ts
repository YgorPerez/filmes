// The TMDB extras of the Candidatos (#568): `update` asks TMDB's
// `extras-<id>` lookup (credits, release dates, images, alternative titles)
// for every Candidato, through the sources' cache (6 months), and pins the
// answers as a gzip JSONL dump, one line per film TMDB knows:
//
//     {"tconst": "tt0133093", "certification_br": "14", "cast": [...],
//      "backdrop": "https://...", "alternative_titles_br": [...], "fetched_on": "2026-11-20"}
//
// The dump stays in the catalog folder, never in git, like the titles of
// `tmdb-titles.ts`. The rebuild puts the BR certification in
// `classificacoes` (`TMDB-BR`) for a film without Wikidata's ClassInd, the
// BR alternative titles in `titulos`, and the whole line in `tmdb_extras`,
// which the Ficha técnica reads before asking TMDB.

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { Tmdb, TMDB_NAME, type Extras } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { CLASSIND, TMDB_CLASSIND } from './age-rating.ts'
import { candidateIds, type ImdbDumps } from './tmdb-titles.ts'
import { dumpPath, TMDB_EXTRAS, type Dump } from './versions.ts'

/** The Fonte of a BR alternative title in `titulos`. */
export const TMDB_ALT_BR_TITLE = 'TMDB BR alternativo'

/** One line of the dump. */
interface ExtrasLine {
  readonly tconst: string
  readonly certification_br: Extras['certificationBr']
  readonly cast: ReadonlyArray<{
    readonly tmdb_id: number
    readonly name: string
    readonly character: string | null
    readonly photo: string | null
  }>
  readonly backdrop: string | null
  readonly alternative_titles_br: ReadonlyArray<string>
  readonly fetched_on: string
}

const lineOf = (tconst: string, extras: Extras, today: string): ExtrasLine => ({
  tconst,
  certification_br: extras.certificationBr,
  cast: extras.cast.map((actor) => ({
    tmdb_id: actor.tmdbId,
    name: actor.name,
    character: actor.character,
    photo: actor.photo,
  })),
  backdrop: extras.backdrop,
  alternative_titles_br: extras.alternativeTitlesBr,
  fetched_on: today,
})

const extrasOf = (line: ExtrasLine): Extras => ({
  cast: line.cast.map((actor) => ({
    tmdbId: actor.tmdb_id,
    name: actor.name,
    character: actor.character,
    photo: actor.photo,
  })),
  certificationBr: line.certification_br,
  backdrop: line.backdrop,
  alternativeTitlesBr: line.alternative_titles_br,
})

/** The dump's text: the extras of each Candidato TMDB knows, asked 8 at a
 * time through the cache. `undefined` without the TMDB key (the titles
 * already warn). */
export const prefetchTmdbExtras = (
  dumps: ImdbDumps,
): Effect.Effect<
  string | undefined,
  EngineError | SqliteError,
  Environment | Run | Tmdb
> =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) return undefined
    const { today } = yield* Run
    const tmdb = yield* Tmdb
    const films = yield* candidateIds(dumps)
    const found = yield* Effect.forEach(
      films,
      (tconst) =>
        Effect.map(
          tmdb.extras(tconst),
          (extras) => extras && lineOf(tconst, extras, today),
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return found
      .filter((line) => line !== null)
      .map((line) => `${JSON.stringify(line)}\n`)
      .join('')
  })

const parseLines = (text: string): ExtrasLine[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const record = JSON.parse(line) as Partial<ExtrasLine>
      if (typeof record.tconst !== 'string' || !Array.isArray(record.cast))
        throw new Error(`linha ${index + 1} sem tconst ou elenco`)
      return record as ExtrasLine
    })

const readLines = (catalog: string, dump: Dump) =>
  Effect.try({
    try: () =>
      parseLines(
        gunzipSync(readFileSync(dumpPath(catalog, TMDB_EXTRAS, dump))).toString(
          'utf8',
        ),
      ),
    catch: (error) =>
      engineError(
        'invalid_catalog',
        `${TMDB_EXTRAS}: ${error instanceof Error ? error.message : String(error)}`,
      ),
  })

/** The BR certification of a film of the Catálogo with no Wikidata
 * ClassInd, as a `TMDB-BR` row. */
const loadCertification = (db: Connection, line: ExtrasLine) =>
  Effect.gen(function* () {
    if (line.certification_br === null) return
    const classInd = yield* db.get(
      'SELECT 1 FROM classificacoes WHERE filme_id = ? AND propriedade = ?',
      line.tconst,
      CLASSIND,
    )
    if (classInd !== undefined) return
    const values = [
      line.tconst,
      TMDB_CLASSIND,
      line.certification_br,
      TMDB_NAME,
      line.fetched_on,
    ]
    yield* db.run(
      `INSERT INTO classificacoes (fato_id, filme_id, propriedade, rotulo, fonte, data)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      factId('classificacoes', ...values),
      ...values,
    )
  })

/** Loads the pinned dump for the films of the Catálogo. Without the dump,
 * the rebuild goes on with a warning in the log. */
export const loadTmdbExtras = (
  db: Connection,
  catalog: string,
  dump: Dump | undefined,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (dump === undefined)
      return yield* Effect.logWarning(
        `${TMDB_EXTRAS} ausente no manifesto: o rebuild segue sem os extras do TMDB`,
      )
    const films = new Set(
      (yield* db.all('SELECT id FROM filmes')).map((row) => text(row, 'id')),
    )
    for (const line of yield* readLines(catalog, dump)) {
      if (!films.has(line.tconst)) continue
      yield* db.run(
        'INSERT OR REPLACE INTO tmdb_extras (filme_id, json) VALUES (?, ?)',
        line.tconst,
        JSON.stringify(extrasOf(line)),
      )
      yield* loadCertification(db, line)
      for (const title of line.alternative_titles_br)
        yield* db.run(
          'INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)',
          line.tconst,
          title,
          TMDB_ALT_BR_TITLE,
        )
    }
  })

/** The prefetched extras of a film, or `undefined` when the dump had none. */
export const storedExtras = (
  db: Connection,
  film: string,
): Effect.Effect<Extras | undefined, SqliteError> =>
  Effect.map(
    db.get('SELECT json FROM tmdb_extras WHERE filme_id = ?', film),
    (row) =>
      row === undefined ? undefined : (JSON.parse(text(row, 'json')) as Extras),
  )
