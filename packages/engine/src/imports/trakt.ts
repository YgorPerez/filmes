// The Trakt import (`importar/trakt.py`): the Notas, Já vistos and
// watchlist of a Pessoa's Raw Export, by the ids the export carries
// (`film-ids.ts`). The rest is reported, not queued.
//
// Fatos have a `trakt:...` fato_id and Fonte "Trakt de <name>". Every
// change reloads the Pessoa's Trakt Fatos from all her stored exports, so
// the database can always be rebuilt from filmes-dados. The watchlist is
// the latest export's that has one (`withLatestWatchlist`).
//
// The Séries de TV of an export (#514) load the same way: a show's rating
// is a Nota of her on its tconst and a show on her watchlist is in her
// watchlist, by the show's IMDb id only (a TMDB id of a show is a tv id).
// Its episodes go into her episode history (#513) when the ZIP is
// imported, as the file's lines, so the same episode is one Fato.
import { attempt } from './attempt.ts'
import { basename } from 'node:path'
import { Effect } from 'effect'
import { factId, pyFloat } from '../compat/fact-id.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { applyTraktEdits } from '../people/trakt-edits.ts'
import {
  TRAKT_ATTRIBUTION,
  type Attribution,
} from '../recommendation/attributions.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  leftOutFilm,
  resolveFilmIds,
  resolveRows,
  type FilmResolution,
  type LeftOutFilm,
  type ResolvedBy,
} from './film-ids.ts'
import { storedImports, storeImport, TRAKT_API_KIND } from './stored.ts'
import {
  hasTraktWatchlist,
  readTraktExport,
  readTraktSnapshot,
  readTraktSnapshotTv,
  readTraktTv,
  type TraktEpisodeRow,
  type TraktFilm,
  type TraktRow,
} from './trakt-export.ts'
import { withLatestWatchlist, type ExportRows } from './watchlist.ts'
import { mergeImportedEpisodes } from '../episodes/merge.ts'
import { syncEpisodes } from '../episodes/facts.ts'
import {
  resolveTraktEpisodes,
  type TraktUnresolvedEpisode,
} from './trakt-episodes.ts'
import { tasteChange, tasteSnapshot, type TasteChange } from './taste-change.ts'

/** The kind of a Pessoa's `imports:` records this module reads. */
export const TRAKT_KIND = 'trakt'

const FACT_TABLES = ['notas', 'ja_visto', 'watchlist'] as const

/** Refuses a database built before the imports (`abrir_escrita`). */
export const requireImportTables = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const current = yield* db.get(
      "SELECT 1 FROM sqlite_master WHERE name = 'itens_letterboxd'",
    )
    if (current === undefined)
      return yield* engineError(
        'outdated_database',
        'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
      )
  })

/** An export's film rows, its show rows, and whether it has a watchlist
 * file. */
interface TraktExportRows extends ExportRows<TraktRow> {
  readonly shows: readonly TraktRow[]
}

const readExport = (
  name: string,
  content: Uint8Array,
): Effect.Effect<TraktExportRows, EngineError> =>
  attempt(() => {
    const rows = readTraktExport(name, content)
    return {
      rows,
      shows: readTraktTv(content).shows,
      hasWatchlist: hasTraktWatchlist(content),
    }
  })

/** Her Trakt rows: the films', and the Séries de TV's (#514). */
interface PersonTraktRows {
  readonly films: readonly TraktRow[]
  readonly shows: readonly TraktRow[]
}

/** The rows of every export the Pessoa has stored, in record order, then
 * those of her latest API snapshot, which has her whole profile; the
 * watchlist only from the latest of them with one. The shows come the same
 * way (#515); a snapshot read before them has no show watchlist. */
export const personTraktRows = (
  person: Person,
): Effect.Effect<PersonTraktRows, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const exports = yield* storedImports(person, TRAKT_KIND, (path, content) =>
      readExport(basename(path), content),
    )
    const snapshots = yield* storedImports(
      person,
      TRAKT_API_KIND,
      (path, content) =>
        attempt(() => ({
          rows: readTraktSnapshot(basename(path), content),
          hasWatchlist: true,
          tv: readTraktSnapshotTv(basename(path), content),
        })),
    )
    const latest = snapshots.at(-1)
    const isWatchlist = (row: TraktRow) => row.watchlist
    const showRows = exports.map((e) => ({
      rows: e.shows,
      hasWatchlist: e.hasWatchlist,
    }))
    return {
      films: withLatestWatchlist(
        latest === undefined ? exports : [...exports, latest],
        isWatchlist,
      ),
      shows: withLatestWatchlist(
        latest === undefined
          ? showRows
          : [
              ...showRows,
              { rows: latest.tv.shows, hasWatchlist: latest.tv.hasWatchlist },
            ],
        isWatchlist,
      ),
    }
  })

const insertFact = (
  db: Connection,
  slug: string,
  source: string,
  film: string,
  row: TraktRow,
): Effect.Effect<unknown, SqliteError> => {
  const day = row.instant.slice(0, 10)
  if (row.watchlist)
    return db.run(
      `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
      factId(TRAKT_KIND, 'watchlist', slug, film, row.instant),
      slug,
      film,
      source,
      day,
    )
  // A history (or last_watched_at) row is an Assistida on its day (#609).
  if (row.rating === null)
    return db.run(
      `INSERT INTO ja_visto (fato_id, pessoa, filme_id, fonte, data, tipo, assistida)
       VALUES (?, ?, ?, ?, ?, 'declarado', ?) ON CONFLICT(fato_id) DO NOTHING`,
      factId(TRAKT_KIND, 'ja_visto', slug, film, row.instant),
      slug,
      film,
      source,
      day,
      day,
    )
  return db.run(
    `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
    factId(TRAKT_KIND, 'notas', slug, film, row.instant, pyFloat(row.rating)),
    slug,
    film,
    source,
    day,
    row.rating,
  )
}

/** A play of her Trakt history (#1745): its film, its instant and its
 * history id on Trakt, when the export gave one. */
export interface TraktPlay {
  readonly film: string
  readonly instant: string
  readonly play: bigint | null
}

/** Her Trakt plays (history rows, films and shows), by the fato_id of the
 * Já visto each loads as. */
export const traktPlays = (
  db: Connection,
  person: Person,
): Effect.Effect<
  ReadonlyMap<string, TraktPlay>,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const rows = yield* personTraktRows(person)
    const films = yield* resolveTraktRows(db, rows.films)
    const shows = yield* resolveShowRows(db, rows.shows)
    const plays = new Map<string, TraktPlay>()
    for (const [row, [film]] of [...films.found, ...shows.found])
      if (!row.watchlist && row.rating === null)
        plays.set(
          factId(TRAKT_KIND, 'ja_visto', person.slug, film, row.instant),
          {
            film,
            instant: row.instant,
            play: row.play ?? null,
          },
        )
    return plays
  })

/** A film the Catalog could not resolve, as the report shows it. */
export interface TraktUnresolved {
  readonly name: string | null
  readonly imdb: string | null
  readonly tmdb: string | null
  /** Python's int; past 2^53 it loses precision here. */
  readonly trakt: number | null
}

export interface TraktReport {
  /** Films resolved by each id; a film some export gave by its IMDb id
   * counts there only. */
  readonly resolved: Readonly<Record<ResolvedBy, number>>
  readonly unresolved: readonly TraktUnresolved[]
  /** The Séries de TV, apart from the films (#514). */
  readonly shows: {
    readonly resolved: number
    readonly unresolved: readonly TraktUnresolved[]
  }
}

const unresolvedOf = (film: TraktFilm): TraktUnresolved => ({
  name: film.name,
  imdb: film.imdb,
  tmdb: film.tmdb,
  trakt: film.trakt === null ? null : Number(film.trakt),
})

const keyOf = (film: TraktFilm) =>
  JSON.stringify([
    film.name,
    film.imdb,
    film.tmdb,
    film.trakt?.toString() ?? null,
  ])

/** Each row whose film the Catálogo has, with its tconst, and the films it
 * does not have, each once. */
const resolveTraktRows = (db: Connection, rows: readonly TraktRow[]) =>
  resolveRows(db, rows, {
    key: keyOf,
    resolve: (film, wikidata) => resolveFilmIds(db, film, wikidata),
    unresolved: unresolvedOf,
  })

/** A show by its IMDb id: a Série de TV of the Catálogo. */
const resolveShow = (
  db: Connection,
  { imdb }: TraktFilm,
): Effect.Effect<FilmResolution, SqliteError> =>
  imdb === null
    ? Effect.succeed(null)
    : Effect.map(
        db.get("SELECT 1 FROM filmes WHERE id = ? AND kind = 'show'", imdb),
        (row) => (row === undefined ? null : ([imdb, 'imdb'] as const)),
      )

const resolveShowRows = (db: Connection, rows: readonly TraktRow[]) =>
  resolveRows(db, rows, {
    key: keyOf,
    resolve: (film) => resolveShow(db, film),
    unresolved: unresolvedOf,
  })

/** The films of her exports and latest snapshot the Catálogo does not
 * have (#348): what the notice of each import said was left out. */
export const traktLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const { unresolved } = yield* resolveTraktRows(
      db,
      (yield* personTraktRows(person)).films,
    )
    return unresolved.map(leftOutFilm)
  })

/** `_carregar_pessoa`: replaces the Pessoa's Trakt Fatos by those of the
 * rows. */
export const loadPersonTrakt = (
  db: Connection,
  person: Person,
  rows: PersonTraktRows,
): Effect.Effect<TraktReport, SqliteError> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      yield* db.run(
        `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'trakt:%'`,
        person.slug,
      )
    const source = `Trakt de ${person.name}`
    const resolved = { imdb: new Set<string>(), tmdb: new Set<string>() }
    const { found, unresolved } = yield* resolveTraktRows(db, rows.films)
    for (const [row, [id, by]] of found) {
      resolved[by].add(id)
      yield* insertFact(db, person.slug, source, id, row)
    }
    // A direct id wins the count when more than one export has the film.
    for (const id of resolved.imdb) resolved.tmdb.delete(id)
    const shows = yield* resolveShowRows(db, rows.shows)
    for (const [row, [id]] of shows.found)
      yield* insertFact(db, person.slug, source, id, row)
    yield* applyTraktEdits(db, person.slug, source, person.traktEdits ?? [])
    return {
      resolved: { imdb: resolved.imdb.size, tmdb: resolved.tmdb.size },
      unresolved,
      shows: {
        resolved: new Set(shows.found.map(([, [id]]) => id)).size,
        unresolved: shows.unresolved,
      },
    }
  })

/** Redoes every Pessoa's Trakt Fatos (`carregar`): the rebuild. */
export const loadTrakt = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const person of yield* readPeople) {
      const rows = yield* personTraktRows(person)
      if (rows.films.length + rows.shows.length > 0)
        yield* loadPersonTrakt(db, person, rows)
    }
  })

/** Every Trakt Fato wiped and loaded again, in its own write: what the app
 * runs on start (#104). Unlike `loadTrakt`, which a rebuild runs on an
 * empty database, it also drops the Fatos of a Pessoa who has no export
 * left (removed after the database was built). */
export const reloadTrakt: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write((db) =>
    Effect.gen(function* () {
      for (const table of FACT_TABLES)
        yield* db.run(`DELETE FROM ${table} WHERE fato_id LIKE 'trakt:%'`)
      yield* loadTrakt(db)
    }),
  ),
)

/** Redoes the Pessoa's Trakt Fatos from the exports she has now, even none
 * (`recarregar`), and her derived Notas, which a show Nota that left gives
 * back. Her episode history stays: it is her file's. */
export const reloadPersonTrakt = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    yield* loadPersonTrakt(db, person, yield* personTraktRows(person))
    yield* syncEpisodes(db, person.slug)
  })

export type TraktFactCounts = Readonly<
  Record<'ratings' | 'seen' | 'watchlist', number>
>

/** Her Trakt Fatos on titles of one kind. */
const countFacts = (
  db: Connection,
  slug: string,
  kind: 'film' | 'show',
  table: (typeof FACT_TABLES)[number],
) =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'trakt:%'
       AND (filme_id IN (SELECT id FROM filmes WHERE kind = 'show')) = ?`,
      slug,
      kind === 'show' ? 1 : 0,
    ),
    (row) => Number(row?.n ?? 0),
  )

/** Her Trakt Fatos on films. */
export const traktFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<TraktFactCounts, SqliteError> =>
  Effect.gen(function* () {
    return {
      ratings: yield* countFacts(db, slug, 'film', 'notas'),
      seen: yield* countFacts(db, slug, 'film', 'ja_visto'),
      watchlist: yield* countFacts(db, slug, 'film', 'watchlist'),
    }
  })

/** Her Trakt Fatos on Séries de TV (#514): Notas and watchlist. */
export type TraktShowCounts = Readonly<Record<'ratings' | 'watchlist', number>>

export const traktShowCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<TraktShowCounts, SqliteError> =>
  Effect.gen(function* () {
    return {
      ratings: yield* countFacts(db, slug, 'show', 'notas'),
      watchlist: yield* countFacts(db, slug, 'show', 'watchlist'),
    }
  })

/** What an export gave to her episode history (#514). */
export interface TraktEpisodesImported {
  /** Episodes that came into her history. */
  readonly new: number
  /** Episode ratings set or changed. */
  readonly rated: number
  readonly unresolved: readonly TraktUnresolvedEpisode[]
}

export interface TraktImport extends TraktReport {
  readonly person: string
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: TraktFactCounts
  readonly newFacts: TraktFactCounts
  /** The same for the Séries de TV (#514). */
  readonly showFacts: TraktShowCounts
  readonly newShowFacts: TraktShowCounts
  readonly episodes: TraktEpisodesImported
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly attributions: readonly Attribution[]
}

export interface TraktImportInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The ZIP's bytes. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Episodes of an export or a snapshot into her history (#514, #515). */
export const mergeTraktEpisodes = (
  db: Connection,
  person: Person,
  rows: readonly TraktEpisodeRow[],
): Effect.Effect<TraktEpisodesImported, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const { episodes, unresolved } = yield* resolveTraktEpisodes(db, rows)
    const merged = yield* mergeImportedEpisodes(
      db,
      person.slug,
      `Trakt de ${person.name}`,
      episodes,
    )
    return { new: merged.added, rated: merged.rated, unresolved }
  })

/** Imports a Pessoa's Trakt Raw Export (`importar --trakt`): keeps the
 * ZIP and reloads her Trakt Fatos from all her exports. */
export const importTrakt = (
  input: TraktImportInput,
): Effect.Effect<
  TraktImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | DataStore
> =>
  Effect.gen(function* () {
    // Read first: a file that does not read is refused before it is kept.
    yield* readExport(input.original, input.content)
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import trakt ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* traktFactCounts(db, person.slug)
          const showsBefore = yield* traktShowCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          // Kept before loading, so the Fatos are those a rebuild gives:
          // the same file imported again stays where it was recorded.
          const kept = yield* storeImport(
            person,
            TRAKT_KIND,
            input.original,
            input.content,
            'zip',
          )
          const report = yield* loadPersonTrakt(
            db,
            kept.person,
            yield* personTraktRows(kept.person),
          )
          const episodes = yield* mergeTraktEpisodes(
            db,
            kept.person,
            yield* attempt(() => readTraktTv(input.content).episodes),
          )
          const after = yield* traktFactCounts(db, person.slug)
          const showsAfter = yield* traktShowCounts(db, person.slug)
          return {
            ...report,
            showFacts: showsAfter,
            newShowFacts: {
              ratings: showsAfter.ratings - showsBefore.ratings,
              watchlist: showsAfter.watchlist - showsBefore.watchlist,
            },
            episodes,
            person: person.slug,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, TRAKT_KIND, taste),
            newFacts: {
              ratings: after.ratings - before.ratings,
              seen: after.seen - before.seen,
              watchlist: after.watchlist - before.watchlist,
            },
            attributions: [TRAKT_ATTRIBUTION],
          }
        }),
    )
  })
