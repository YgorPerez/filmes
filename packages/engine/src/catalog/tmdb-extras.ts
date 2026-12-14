// The TMDB extras of the Candidatos (#568): `update` asks TMDB's
// `extras-<id>` lookup (credits, release dates, images, alternative titles,
// keywords, recommendations, collection) for every Candidato, through the
// sources' cache (6 months), and pins the answers as a gzip JSONL dump, one
// line per film TMDB knows:
//
//     {"tconst": "tt0133093", "certification_br": "14", "cast": [...],
//      "backdrop": "https://...", "alternative_titles_br": [...],
//      "keywords": [{"id": 4565, "name": "dystopia"}],
//      "recommendations": ["tt0234215", ...],
//      "collection": {"id": 2344, "name": "Matrix - Coleção",
//                     "films": ["tt0133093", "tt0234215", ...]},
//      "fetched_on": "2026-11-20"}
//
// The recommendations are tconsts in TMDB's order (#1403): a TMDB id a
// Candidato's /find gave is that Candidato, any other is asked of its
// `external_ids`, and a film with no IMDb id is left out. The collection's
// films are the same (#1408): `/collection/<id>` is asked once per
// collection, and its parts go to tconsts by that mapping, so a sequel of
// the Catálogo below the Candidato floor is in the collection too. A cached answer
// from before #1403 (no keywords) is asked again, and `update` says how
// many were.
//
// The dump stays in the catalog folder, never in git, like the titles of
// `tmdb-titles.ts`. The rebuild puts the BR certification in
// `classificacoes` (`TMDB-BR`) for a film without Wikidata's ClassInd, the
// BR alternative titles in `titulos`, and the whole line in `tmdb_extras`,
// which the Ficha técnica reads before asking TMDB. The keywords, the
// recommendations and the collection go in `palavras_chave_tmdb`,
// `recomendacoes_tmdb` and `colecoes_tmdb`.

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import {
  Tmdb,
  TMDB_NAME,
  type Extras,
  type TmdbCollection,
  type TmdbKeyword,
} from '../sources/Tmdb.ts'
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
  readonly keywords: ReadonlyArray<TmdbKeyword>
  /** tconsts, in TMDB's order. */
  readonly recommendations: ReadonlyArray<string>
  readonly collection: CollectionLine | null
  readonly fetched_on: string
}

/** A collection in the dump: its films as tconsts, in TMDB's order; a dump
 * from before #1408 has none, and its film alone joins the collection. */
interface CollectionLine extends TmdbCollection {
  readonly films?: ReadonlyArray<string>
}

/** What the Ficha técnica reads of the extras (#563). */
export type FilmDetailsExtras = Pick<
  Extras,
  'cast' | 'certificationBr' | 'backdrop' | 'alternativeTitlesBr'
>

const lineOf = (
  tconst: string,
  extras: Extras,
  recommendations: ReadonlyArray<string>,
  collection: CollectionLine | null,
  today: string,
): ExtrasLine => ({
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
  keywords: extras.keywords,
  recommendations,
  collection,
  fetched_on: today,
})

const extrasOf = (line: ExtrasLine): FilmDetailsExtras => ({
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

/** The extras `update` pins: the dump's text, and how many answers cached
 * before #1403 were asked again. */
export interface PrefetchedExtras {
  readonly text: string
  readonly refreshed: number
}

/** The films of each collection of the Candidatos (#1408), as TMDB ids,
 * asked once per collection, 8 at a time. */
const collectionParts = (found: ReadonlyArray<readonly [string, Extras]>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const ids = [
      ...new Set(found.flatMap(([, extras]) => extras.collection?.id ?? [])),
    ]
    const parts = yield* Effect.forEach(
      ids,
      (id) =>
        Effect.map(tmdb.collectionParts(id), (films) => [id, films] as const),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return new Map(parts)
  })

/** The tconst of each TMDB id the extras name (the recommendations, the
 * collections' films): the Candidatos' own, then `external_ids` for the
 * rest, 8 at a time. */
const tconstsOfTmdbIds = (
  found: ReadonlyArray<readonly [string, Extras]>,
  named: Iterable<number>,
) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const tconsts = new Map<number, string | undefined>(
      found.map(([tconst, extras]) => [extras.tmdbId, tconst]),
    )
    const others = [...new Set(named)].filter((id) => !tconsts.has(id))
    yield* Effect.forEach(
      others,
      (id) =>
        Effect.map(tmdb.imdbId(id), (tconst) => {
          tconsts.set(id, tconst)
        }),
      { concurrency: ON_DEMAND_CONCURRENCY, discard: true },
    )
    return (ids: ReadonlyArray<number>) => [
      ...new Set(
        ids.map((id) => tconsts.get(id)).filter((id) => id !== undefined),
      ),
    ]
  })

/** The extras of each Candidato TMDB knows, asked 8 at a time through the
 * cache. `undefined` without the TMDB key (the titles already warn). */
export const prefetchTmdbExtras = (
  dumps: ImdbDumps,
): Effect.Effect<
  PrefetchedExtras | undefined,
  EngineError | SqliteError,
  Environment | Run | Tmdb
> =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) return undefined
    const { today } = yield* Run
    const tmdb = yield* Tmdb
    const films = yield* candidateIds(dumps)
    let refreshed = 0
    const asked = yield* Effect.forEach(
      films,
      (tconst) =>
        Effect.gen(function* () {
          const stale = yield* tmdb.staleExtras(tconst)
          const extras = yield* tmdb.extras(tconst)
          if (extras === null) return null
          if (stale) refreshed += 1
          return [tconst, extras] as const
        }),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const found = asked.filter((entry) => entry !== null)
    const parts = yield* collectionParts(found)
    const tconstsOf = yield* tconstsOfTmdbIds(found, [
      ...found.flatMap(([, extras]) => extras.recommendations),
      ...[...parts.values()].flatMap((films) => films ?? []),
    ])
    const collectionOf = (extras: Extras): CollectionLine | null => {
      if (extras.collection === null) return null
      const films = parts.get(extras.collection.id)
      return films == null
        ? extras.collection
        : { ...extras.collection, films: tconstsOf(films) }
    }
    const text = found
      .map(([tconst, extras]) =>
        lineOf(
          tconst,
          extras,
          tconstsOf(extras.recommendations),
          collectionOf(extras),
          today,
        ),
      )
      .map((line) => `${JSON.stringify(line)}\n`)
      .join('')
    return { text, refreshed }
  })

const parseLines = (text: string): ExtrasLine[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const record = JSON.parse(line) as Partial<ExtrasLine>
      if (typeof record.tconst !== 'string' || !Array.isArray(record.cast))
        throw new Error(`linha ${index + 1} sem tconst ou elenco`)
      // A dump from before #1403 has none of the similarity data.
      return {
        keywords: [],
        recommendations: [],
        collection: null,
        ...record,
      } as ExtrasLine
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

/** A row of `table` with its Fonte and its day, and a `fato_id` from all
 * of it. */
const insertFact = (
  db: Connection,
  table: string,
  columns: ReadonlyArray<string>,
  values: ReadonlyArray<string | number>,
  day: string,
) => {
  const row = [...values, TMDB_NAME, day]
  return db.run(
    `INSERT OR IGNORE INTO ${table} (fato_id, ${columns.join(', ')}, fonte, data)
     VALUES (?, ${row.map(() => '?').join(', ')})`,
    factId(table, ...row.map(String)),
    ...row,
  )
}

/** The similarity data of #1403: the keywords, the recommendations in the
 * Catálogo at their place in TMDB's list, and the collection, with each of
 * its films in the Catálogo (#1408); a film in two lines' collections stays
 * in the first. */
const loadSimilarity = (
  db: Connection,
  films: ReadonlySet<string>,
  line: ExtrasLine,
) =>
  Effect.gen(function* () {
    const day = line.fetched_on
    for (const keyword of line.keywords)
      yield* insertFact(
        db,
        'palavras_chave_tmdb',
        ['filme_id', 'palavra_id', 'palavra'],
        [line.tconst, keyword.id, keyword.name],
        day,
      )
    for (const [index, film] of line.recommendations.entries())
      if (films.has(film) && film !== line.tconst)
        yield* insertFact(
          db,
          'recomendacoes_tmdb',
          ['filme_id', 'recomendado_id', 'posicao'],
          [line.tconst, film, index + 1],
          day,
        )
    const { collection } = line
    if (collection !== null)
      for (const film of new Set([line.tconst, ...(collection.films ?? [])]))
        if (films.has(film))
          yield* insertFact(
            db,
            'colecoes_tmdb',
            ['filme_id', 'colecao_id', 'nome'],
            [film, collection.id, collection.name],
            day,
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
      yield* loadSimilarity(db, films, line)
      for (const title of line.alternative_titles_br)
        yield* db.run(
          'INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)',
          line.tconst,
          title,
          TMDB_ALT_BR_TITLE,
        )
    }
  })

/** Prefetched extras by film, absent when the dump had none. */
export const storedExtras = (db: Connection, films: readonly string[]) =>
  Effect.map(
    db.all(
      'SELECT filme_id,json FROM tmdb_extras WHERE filme_id IN (SELECT value FROM json_each(?))',
      JSON.stringify(films),
    ),
    (rows) =>
      new Map(
        rows.map((row) => [
          text(row, 'filme_id'),
          JSON.parse(text(row, 'json')) as FilmDetailsExtras,
        ]),
      ),
  )
