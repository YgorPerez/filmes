import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import {
  type AddedExtras,
  CATALOG_ADDITIONS_PATH,
  type CatalogAddition,
  type KeptAddition,
} from '../data/catalog-additions.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import {
  CREW_ROLES,
  type Extras,
  Tmdb,
  type TmdbMovie,
} from '../sources/Tmdb.ts'
import { CLASSIND_PROPERTIES, insertAgeRating } from './credits.ts'
import { TMDB_PT_BR_TITLE, tmdbCertification } from './film-details.ts'
import { indexEntryNames } from './tmdb-choices.ts'
import { writeTmdbCredits } from './tmdb-credits.ts'

// The Filmes acrescentados (#2459, ADR 0018): a Lançamento with a tconst that the Catálogo lacks joins it when the
// releases list is read, under the dumps' vote floor. One transaction writes its row into the served database,
// through the engine's one write connection, and puts it on the durable list of the DataStore with the minimal row
// it joined with, so a rebuild keeps it and a deploy's swap loses none. The row is the minimal one: the titles TMDB's
// list gave, the year of its Brazilian date, no votes (so it is a Candidato only once a rebuild gives it the
// `[catalog]` votes), kind film; TMDB's details come when its page opens. It is searchable at once. Its BR
// certification in TMDB's details goes in with it (#2496), as `rebuild` loads a Candidato's (`21_extras_tmdb`), so
// a child profile's limit applies to it like any film; a film TMDB gives none stays out of her rows, as any film
// with no rating. The same answer has its cast, crew and studios, which put it on their pages (#3819). The entry on
// the list keeps both, so a rebuild with no TMDB key (`db:publish --build`) writes the same Fatos.
//
// What an import names by its tconst joins the same way (#4185), a film or a Série de TV, whatever its votes, when TMDB
// knows it (`titlesToJoin`, `joinTitles`). A Série de TV takes its Episódios from the next rebuild. An adult title
// never joins: neither one of `adultos` nor one TMDB flags, and a rebuild leaves out one on the list that the IMDb
// flags since.

/** TMDB's extras of the film, null with no answer (TMDB out, no key): the
 * film then joins unrated and with no credits. */
const extrasOf = (tconst: string) =>
  Effect.flatMap(Tmdb, (tmdb) => tmdb.extras(tconst)).pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(
          `TMDB: no age rating nor credits for ${tconst}`,
          error,
        ),
        null,
      ),
    ),
  )

/** What the list keeps of TMDB's extras; null when they say nothing, so the
 * film is asked for again. */
const toKeep = (extras: Extras | null | undefined): AddedExtras | null => {
  if (!extras) return null
  const { cast, crew, studios, certificationBr } = extras
  const says =
    cast.length > 0 ||
    studios.length > 0 ||
    certificationBr !== null ||
    CREW_ROLES.some((role) => (crew[role] ?? []).length > 0)
  return says
    ? {
        cast: cast.map(({ tmdbId, name }) => ({ tmdbId, name })),
        crew,
        studios,
        certificationBr,
      }
    : null
}

const extrasOfAll = (tconsts: ReadonlyArray<string>) =>
  Effect.map(
    Effect.forEach(
      tconsts,
      (tconst) =>
        Effect.map(
          extrasOf(tconst),
          (extras) => [tconst, toKeep(extras)] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    ),
    (pairs) => new Map(pairs),
  )

/** Writes what TMDB's extras say of the film, dated `day`: its BR
 * certification and its credits (#3819). The Fato of the certification, or
 * null when none was written. */
const writeExtras = (
  db: Connection,
  tconst: string,
  extras: AddedExtras | null | undefined,
  day: string,
) =>
  Effect.gen(function* () {
    if (!extras) return null
    yield* writeTmdbCredits(db, tconst, extras, day)
    return yield* tmdbCertification(db, tconst, extras.certificationBr, day)
  })

/** The Fonte of the original title TMDB gives a Filme acrescentado. */
const TMDB_ORIGINAL_TITLE = 'TMDB original'

/** A film to add: a Filme acrescentado but the day it joins. */
export type FilmToAdd = Omit<CatalogAddition, 'addedOn'>

/** The Catálogo row of a Filme acrescentado: the list's minimal row, with
 * the runtime TMDB's sheet gives a rebuild. */
interface AddedFilmRow extends Omit<FilmToAdd, 'tmdbId' | 'poster'> {
  readonly runtime: number | null
}

/** Writes the Catálogo row of a Filme acrescentado and its titles, at
 * runtime and in a rebuild alike. A tconst the Catálogo already has (the
 * IMDb dump's, in a rebuild) keeps its row and takes only TMDB's pt-BR
 * title; false then. */
const writeAddedFilm = (
  db: Connection,
  film: AddedFilmRow,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const inserted = yield* db.run(
      `INSERT OR IGNORE INTO filmes
         (id, titulo, titulo_original, titulo_br, ano, duracao_min, votos, kind, chave_titulo)
       VALUES (?1, ?2, ?2, ?3, ?4, ?5, 0, ?6, search_key(?2))`,
      film.tconst,
      film.originalTitle,
      film.title === film.originalTitle ? null : film.title,
      film.year,
      film.runtime,
      film.kind ?? 'film',
    )
    const isNew = Number(inserted.changes) > 0
    yield* db.runMany(
      `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte, chave)
       VALUES (?1, ?2, ?3, search_key(?2))`,
      [
        [film.tconst, film.title, TMDB_PT_BR_TITLE],
        ...(isNew
          ? [[film.tconst, film.originalTitle, TMDB_ORIGINAL_TITLE]]
          : []),
      ],
    )
    return isNew
  })

/** Puts the titles of a film written at runtime into the search, as
 * `23_busca` does in a rebuild. */
const indexTitles = (db: Connection, tconst: string, year: number | null) =>
  Effect.gen(function* () {
    const keys = yield* db.all(
      `INSERT INTO titulos_busca (filme_id, chave, votos, ano)
       SELECT DISTINCT filme_id, chave, 0, ?2 FROM titulos
       WHERE filme_id = ?1 AND chave <> ''
       RETURNING rowid, chave`,
      tconst,
      year,
    )
    yield* db.runMany(
      'INSERT INTO titulos_busca_fts (rowid, chave) VALUES (?, ?)',
      keys.map((row) => [Number(row['rowid']), String(row['chave'])]),
    )
  })

/** `writeExtras` in the served database: the names go into the search and the
 * rating is converted, as a rebuild's later steps do. */
const serveExtras = (
  db: Connection,
  tconst: string,
  extras: AddedExtras | null | undefined,
  day: string,
) =>
  Effect.gen(function* () {
    const fact = yield* writeExtras(db, tconst, extras, day)
    yield* indexEntryNames(db, tconst)
    if (fact) yield* insertAgeRating(db, fact)
  })

/** Writes a Filme acrescentado into the served database: its row, its
 * search keys, its credits and its age rating, dated `day`. False when the Catálogo
 * already had it. */
const serveAddedFilm = (
  db: Connection,
  film: FilmToAdd,
  extras: AddedExtras | null | undefined,
  day: string,
) =>
  Effect.gen(function* () {
    if (!(yield* writeAddedFilm(db, { ...film, runtime: null }))) return false
    yield* indexTitles(db, film.tconst, film.year)
    yield* serveExtras(db, film.tconst, extras, day)
    return true
  })

/** The films the Catálogo lacks and may have: no adult one. */
const missingFrom = <F extends Pick<FilmToAdd, 'tconst'>>(
  db: Connection,
  films: ReadonlyArray<F>,
) =>
  Effect.map(
    db.all(
      `SELECT value FROM json_each(?) WHERE value NOT IN (SELECT id FROM filmes)
         AND value NOT IN (SELECT filme_id FROM adultos)`,
      JSON.stringify(films.map((film) => film.tconst)),
    ),
    (rows) => {
      const missing = new Set(rows.map((row) => String(row['value'])))
      return films.filter((film) => missing.has(film.tconst))
    },
  )

/** Of the films the Catálogo has, those with no credit or no ClassInd rating
 * there while their entry keeps one: a rebuild wrote them before the list kept
 * their extras. */
const bareIn = (db: Connection, films: ReadonlyArray<KeptAddition>) =>
  Effect.map(
    db.all(
      `SELECT j.value ->> 0 AS film FROM json_each(?1) j
       JOIN filmes f ON f.id = j.value ->> 0
       WHERE (j.value ->> 1 AND NOT EXISTS (
                SELECT 1 FROM creditos_tmdb c WHERE c.filme_id = f.id))
          OR (j.value ->> 2 AND NOT EXISTS (
                SELECT 1 FROM classificacoes r WHERE r.filme_id = f.id
                  AND r.propriedade IN (SELECT value FROM json_each(?2))))`,
      JSON.stringify(
        films.flatMap(({ tconst, extras }) =>
          extras === null
            ? []
            : [
                [
                  tconst,
                  extras.cast.length > 0 ||
                    extras.studios.length > 0 ||
                    CREW_ROLES.some((role) => extras.crew[role]?.length),
                  extras.certificationBr !== null,
                ],
              ],
        ),
      ),
      JSON.stringify([...CLASSIND_PROPERTIES]),
    ),
    (rows) => {
      const bare = new Set(rows.map((row) => String(row['film'])))
      return films.filter((film) => bare.has(film.tconst))
    },
  )

/** Gives back to the served database the films on the list it lacks: the
 * ones added after the snapshot a deploy swapped in, or after the start of
 * the rebuild that made it. Each takes the minimal row it joined with, the
 * extras its entry keeps (else TMDB's) and the day it joined; the list does
 * not change. A film it has without them takes the kept ones too. */
const restoreFrom = (listed: ReadonlyArray<KeptAddition>) =>
  Effect.gen(function* () {
    if (listed.length === 0) return
    const sqlite = yield* Sqlite
    const { missing, bare } = yield* sqlite.read((db) =>
      Effect.all({
        missing: missingFrom(db, listed),
        bare: bareIn(db, listed),
      }),
    )
    if (missing.length === 0 && bare.length === 0) return
    const asked = yield* extrasOfAll(
      missing.filter((film) => film.extras === null).map((film) => film.tconst),
    )
    // The list's path, so the Catálogo's memo and cached reads start over
    // as when a film joins.
    yield* sqlite.writeScoped(
      () => [CATALOG_ADDITIONS_PATH],
      (db) =>
        Effect.gen(function* () {
          for (const film of yield* missingFrom(db, missing))
            yield* serveAddedFilm(
              db,
              film,
              film.extras ?? asked.get(film.tconst),
              film.addedOn,
            )
          for (const film of yield* bareIn(db, bare))
            yield* serveExtras(db, film.tconst, film.extras, film.addedOn)
        }),
    )
  })

/** Asks TMDB for the extras of the films that joined before the list kept
 * them, keeps them there and writes them into the served database. The engine
 * runs it once, in the background, since it asks for every such film. */
export const keepMissingExtras = (
  listed: ReadonlyArray<KeptAddition>,
): Effect.Effect<void, never, Sqlite | DataStore | Tmdb | Run> =>
  Effect.gen(function* () {
    const without = listed.filter((film) => film.extras === null)
    if (without.length === 0) return
    const extras = yield* extrasOfAll(without.map((film) => film.tconst))
    const found = without.flatMap((film) => {
      const kept = extras.get(film.tconst) ?? null
      return kept === null ? [] : [{ ...film, extras: kept }]
    })
    if (found.length === 0) return
    const store = yield* DataStore
    yield* store
      .transaction(
        {
          author: ENGINE_AUTHOR,
          message: `catalog extras of ${found.length} films`,
        },
        (db) =>
          Effect.gen(function* () {
            for (const film of yield* bareIn(db, found))
              yield* serveExtras(db, film.tconst, film.extras, film.addedOn)
            yield* store.addToCatalog(found)
          }),
      )
      .pipe(Effect.provideService(AccountAccess, null))
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning(
        'Catálogo: the extras of the added films were not kept',
        error,
      ),
    ),
  )

/** Gives back to the served database every film on the list it lacks, when
 * the engine starts, and gives the list; a failure goes to the log, gives
 * none, and the next run tries again. */
export const restoreAddedFilms: Effect.Effect<
  ReadonlyArray<KeptAddition>,
  never,
  Sqlite | DataStore | Tmdb | Run
> = Effect.flatMap(DataStore, (store) => store.keptAdditions).pipe(
  Effect.tap(restoreFrom),
  Effect.catch((error) =>
    Effect.as(
      Effect.logWarning('Catálogo: the added films were not restored', error),
      [],
    ),
  ),
)

/** The poster a Filme acrescentado joined with; null for a film off the
 * list, or when the list cannot be read. */
export const addedPoster = (
  tconst: string,
): Effect.Effect<string | null, never, DataStore> =>
  Effect.flatMap(DataStore, (store) => store.catalogAdditions).pipe(
    Effect.map(
      (listed) => listed.find((film) => film.tconst === tconst)?.poster ?? null,
    ),
    Effect.orElseSucceed(() => null),
  )

/** Adds to the Catálogo the films it lacks, and puts them on the list of
 * the Filmes acrescentados, in one transaction by the engine (no Conta's
 * write limit: reading a list is no write of hers). The films already on
 * the list that the served database lacks come back first. A write that
 * fails (maintenance, a busy store) adds nothing and goes to the log: the
 * list is read as it is, and the next reading adds them. */
export const joinCatalog = (
  films: ReadonlyArray<FilmToAdd>,
): Effect.Effect<void, never, Sqlite | DataStore | Tmdb | Run> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const listed = yield* store.keptAdditions
    yield* restoreFrom(listed)
    const known = new Set(listed.map((film) => film.tconst))
    const fresh = films.filter((film) => !known.has(film.tconst))
    if (fresh.length === 0) return
    const missing = yield* (yield* Sqlite).read((db) => missingFrom(db, fresh))
    if (missing.length === 0) return
    const extras = yield* extrasOfAll(missing.map((film) => film.tconst))
    const { today } = yield* Run
    yield* store
      .transaction(
        {
          author: ENGINE_AUTHOR,
          message: `catalog add ${missing.map((film) => film.tconst).join(' ')}`,
        },
        (db) =>
          joinTitles(
            db,
            missing.map((film) => ({
              ...film,
              addedOn: today,
              extras: extras.get(film.tconst) ?? null,
            })),
          ),
      )
      .pipe(Effect.provideService(AccountAccess, null))
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning('Lançamentos: no film joined the Catálogo', error),
    ),
  )

/** Writes the titles the Catálogo still lacks and puts them on the list,
 * inside a `DataStore` transaction. How many joined. */
export const joinTitles = (
  db: Connection,
  titles: ReadonlyArray<KeptAddition>,
): Effect.Effect<number, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const missing = yield* missingFrom(db, titles)
    if (missing.length === 0) return 0
    for (const title of missing)
      yield* serveAddedFilm(db, title, title.extras, title.addedOn)
    yield* (yield* DataStore).addToCatalog(missing)
    return missing.length
  })

/** How many titles one import asks TMDB about; the daily pass
 * (`joinImported`) asks for the rest. */
export const IMPORT_JOINS = 200

/** What TMDB says of the tconst, as an entry of the list; null for an adult
 * title, one TMDB does not know, or with no answer. */
const askedTitle = (tconst: string, today: string) =>
  Effect.gen(function* () {
    const found = yield* (yield* Tmdb).found(tconst)
    if (found === null || found.adult) return null
    const { adult: _adult, kind, ...title } = found
    return {
      tconst,
      ...title,
      ...(kind === 'show' && { kind }),
      addedOn: today,
      extras: toKeep(yield* extrasOf(tconst)),
    } satisfies KeptAddition
  }).pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(`TMDB: ${tconst} did not join the Catálogo`, error),
        null,
      ),
    ),
  )

/** The titles among the first `limit` of `tconsts` the Catálogo lacks that
 * may join it, as `joinTitles` takes them. */
export const titlesToJoin = (
  tconsts: ReadonlyArray<string>,
  limit = IMPORT_JOINS,
): Effect.Effect<
  ReadonlyArray<KeptAddition>,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    if (tconsts.length === 0) return []
    const missing = yield* (yield* Sqlite).read((db) =>
      missingFrom(
        db,
        [...new Set(tconsts)].map((tconst) => ({ tconst })),
      ),
    )
    const { today } = yield* Run
    const asked = yield* Effect.forEach(
      missing.slice(0, limit),
      ({ tconst }) => askedTitle(tconst, today),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return asked.filter((title) => title !== null)
  })

// `21_filmes_acrescentados` (#2460): a rebuild keeps every film on the list. `11_catalogo_real` already loaded the
// ones the pinned IMDb dump has, under its vote floor (`loadImdb`'s `kept`), with the dump's data; this step gives
// the others their row, from TMDB's sheet of the film through the sources' cache (6 months) when TMDB answers, else
// from the minimal row the list kept, and to every one TMDB's pt-BR title, the first source of the Brazilian title.
// `22_titulos` and `23_busca` then give it its titles and search keys, as any film, and `60_faixas_etarias`
// converts the BR certification of TMDB's details, dated the day it joined, so its Fato has the `fato_id` the join
// gave it (#2496). With no answer from TMDB, the extras the entry keeps give the same Fatos.

/** TMDB's sheet of each film on the list, by tconst; null where TMDB did
 * not answer. */
const tmdbSheets = (additions: ReadonlyArray<CatalogAddition>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const pairs = yield* Effect.forEach(
      // TMDB's sheet is of films.
      additions.filter((addition) => addition.kind !== 'show'),
      (addition) =>
        tmdb.details(addition.tmdbId).pipe(
          Effect.catch((error) =>
            Effect.as(
              Effect.logWarning(
                `rebuild: no TMDB answer for ${addition.tconst}; it keeps the row it joined with`,
                error,
              ),
              null,
            ),
          ),
          Effect.map((sheet) => [addition.tconst, sheet] as const),
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return new Map<string, TmdbMovie | null>(pairs)
  })

/** A sheet TMDB did not give. */
const NO_SHEET = { title: null, originalTitle: null, year: null, runtime: null }

/** The row a rebuild writes for a film on the list: TMDB's sheet where it
 * says, else the minimal row the film joined with. */
const keptRow = (
  addition: CatalogAddition,
  sheet: Pick<TmdbMovie, keyof typeof NO_SHEET> | null = NO_SHEET,
): AddedFilmRow => {
  const tmdb = sheet ?? NO_SHEET
  return {
    tconst: addition.tconst,
    title: tmdb.title ?? addition.title,
    originalTitle: tmdb.originalTitle ?? addition.originalTitle,
    ...(addition.kind && { kind: addition.kind }),
    year: tmdb.year ?? addition.year,
    runtime: tmdb.runtime,
  }
}

/** Loads into a rebuild's database the Filmes acrescentados the dumps did
 * not bring, and TMDB's pt-BR title of every one, with their BR
 * certification and their credits dated the day each joined. */
export const keepAddedFilms = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore | Tmdb | Run> =>
  Effect.gen(function* () {
    const adults = new Set(
      (yield* db.all('SELECT filme_id FROM adultos')).map((row) =>
        String(row['filme_id']),
      ),
    )
    const additions = (yield* (yield* DataStore).keptAdditions).filter(
      (addition) => !adults.has(addition.tconst),
    )
    if (additions.length === 0) return
    const sheets = yield* tmdbSheets(additions)
    for (const addition of additions)
      yield* writeAddedFilm(db, keptRow(addition, sheets.get(addition.tconst)))
    const extras = yield* extrasOfAll(
      additions.map((addition) => addition.tconst),
    )
    for (const addition of additions)
      yield* writeExtras(
        db,
        addition.tconst,
        extras.get(addition.tconst) ?? addition.extras,
        addition.addedOn,
      )
  })
