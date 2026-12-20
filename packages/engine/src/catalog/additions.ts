import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { CatalogAddition } from '../data/catalog-additions.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { Tmdb, type TmdbFilm } from '../sources/Tmdb.ts'
import { insertAgeRating } from './credits.ts'
import { TMDB_PT_BR_TITLE, tmdbCertification } from './film-details.ts'

// The Filmes acrescentados (#2459, ADR 0018): a Lançamento with a tconst that the Catálogo lacks joins it when the
// releases list is read, under the dumps' vote floor. One transaction writes its row into the served database,
// through the engine's one write connection, and puts it on the durable list of the DataStore, so a rebuild keeps
// it and a deploy's swap loses none. The row is the minimal one: the titles TMDB's list gave, the year of its
// Brazilian date, no votes (so it is a Candidato only once a rebuild gives it the `[catalog]` votes), kind film;
// TMDB's details come when its page opens. It is searchable at once. Its BR certification in TMDB's details goes in
// with it (#2496), as `rebuild` loads a Candidato's (`21_extras_tmdb`), so a child profile's limit applies to it
// like any film; a film TMDB gives none stays out of her rows, as any film with no rating.

/** TMDB's BR certification of the film, null with none or with no answer
 * (TMDB out, no key): the film then joins unrated. */
const certificationOf = (tconst: string) =>
  Effect.flatMap(Tmdb, (tmdb) => tmdb.extras(tconst)).pipe(
    Effect.map((extras) => extras?.certificationBr ?? null),
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(`TMDB: sem a classificação de ${tconst}`, error),
        null,
      ),
    ),
  )

const certificationsOf = (tconsts: ReadonlyArray<string>) =>
  Effect.map(
    Effect.forEach(
      tconsts,
      (tconst) =>
        Effect.map(
          certificationOf(tconst),
          (rating) => [tconst, rating] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    ),
    (pairs) => new Map(pairs),
  )

/** The Fonte of the original title TMDB gives a Filme acrescentado. */
const TMDB_ORIGINAL_TITLE = 'TMDB original'

/** A film to add: its tconst, TMDB's id, the titles of TMDB's list and the
 * year of its date. */
export interface FilmToAdd {
  readonly tconst: string
  readonly tmdbId: number
  /** TMDB's title in pt-BR. */
  readonly title: string
  /** TMDB's original title; the same as `title` when TMDB gives only one. */
  readonly originalTitle: string
  readonly year: number | null
}

/** Writes the minimal Catálogo row of a Filme acrescentado, with its titles
 * and its search keys. A tconst already in the Catálogo is left alone;
 * false then. */
const insertAddedFilm = (
  db: Connection,
  film: FilmToAdd,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const inserted = yield* db.run(
      `INSERT OR IGNORE INTO filmes
         (id, titulo, titulo_original, titulo_br, ano, votos, kind, chave_titulo)
       VALUES (?1, ?2, ?2, ?3, ?4, 0, 'film', search_key(?2))`,
      film.tconst,
      film.originalTitle,
      film.title === film.originalTitle ? null : film.title,
      film.year,
    )
    if (Number(inserted.changes) === 0) return false
    yield* db.runMany(
      `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte, chave)
       VALUES (?1, ?2, ?3, search_key(?2))`,
      [
        [film.tconst, film.title, TMDB_PT_BR_TITLE],
        [film.tconst, film.originalTitle, TMDB_ORIGINAL_TITLE],
      ],
    )
    const keys = yield* db.all(
      `INSERT INTO titulos_busca (filme_id, chave, votos, ano)
       SELECT DISTINCT filme_id, chave, 0, ?2 FROM titulos
       WHERE filme_id = ?1 AND chave <> ''
       RETURNING rowid, chave`,
      film.tconst,
      film.year,
    )
    yield* db.runMany(
      'INSERT INTO titulos_busca_fts (rowid, chave) VALUES (?, ?)',
      keys.map((row) => [Number(row['rowid']), String(row['chave'])]),
    )
    return true
  })

const missingFrom = (db: Connection, films: ReadonlyArray<FilmToAdd>) =>
  Effect.map(
    db.all(
      'SELECT value FROM json_each(?) WHERE value NOT IN (SELECT id FROM filmes)',
      JSON.stringify(films.map((film) => film.tconst)),
    ),
    (rows) => {
      const missing = new Set(rows.map((row) => String(row['value'])))
      return films.filter((film) => missing.has(film.tconst))
    },
  )

/** Adds to the Catálogo the films it lacks, and puts them on the list of
 * the Filmes acrescentados, in one transaction by the engine (no Conta's
 * write limit: reading a list is no write of hers). A write that fails
 * (maintenance, a busy store) adds nothing and goes to the log: the list is
 * read as it is, and the next reading adds them. */
export const joinCatalog = (
  films: ReadonlyArray<FilmToAdd>,
): Effect.Effect<void, never, Sqlite | DataStore | Tmdb | Run> =>
  Effect.gen(function* () {
    if (films.length === 0) return
    const missing = yield* (yield* Sqlite).read((db) => missingFrom(db, films))
    if (missing.length === 0) return
    const ratings = yield* certificationsOf(missing.map((film) => film.tconst))
    const store = yield* DataStore
    const { today } = yield* Run
    yield* store
      .transaction(
        {
          author: ENGINE_AUTHOR,
          message: `catalog add ${missing.map((film) => film.tconst).join(' ')}`,
        },
        (db) =>
          Effect.gen(function* () {
            const added: CatalogAddition[] = []
            for (const film of yield* missingFrom(db, missing)) {
              if (!(yield* insertAddedFilm(db, film))) continue
              added.push({
                tconst: film.tconst,
                tmdbId: film.tmdbId,
                addedOn: today,
              })
              const rating = yield* tmdbCertification(
                db,
                film.tconst,
                ratings.get(film.tconst) ?? null,
                today,
              )
              if (rating) yield* insertAgeRating(db, rating)
            }
            yield* store.addToCatalog(added)
          }),
      )
      .pipe(Effect.provideService(AccountAccess, null))
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning('Lançamentos: no film joined the Catálogo', error),
    ),
  )

// `21_filmes_acrescentados` (#2460): a rebuild keeps every film on the list. `11_catalogo_real` already loaded the
// ones the pinned IMDb dump has, under its vote floor (`loadImdb`'s `kept`), with the dump's data; this step gives
// the others their row from TMDB's answer for the film, through the sources' cache (6 months), as `insertAddedFilm`
// writes it at runtime, and to every one TMDB's pt-BR title, the first source of the Brazilian title. A film TMDB
// does not answer for (no key, TMDB out) stays out of this database and goes to the log: it stays on the list, so
// the next rebuild brings it back. `22_titulos` and `23_busca` then give it its titles and search keys, as any film,
// and `60_faixas_etarias` converts the BR certification of TMDB's details, dated the day it joined, so its Fato
// has the `fato_id` the join gave it (#2496).

/** TMDB's row of each film on the list, null where TMDB did not answer. */
const tmdbFilms = (additions: ReadonlyArray<CatalogAddition>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    return yield* Effect.forEach(
      additions,
      (addition) =>
        tmdb.film(addition.tmdbId).pipe(
          Effect.catch((error) =>
            Effect.as(
              Effect.logWarning(
                `rebuild: o TMDB não respondeu por ${addition.tconst}`,
                error,
              ),
              null,
            ),
          ),
          Effect.map((film) => [addition, film] as const),
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
  })

/** Writes TMDB's BR certification of each film on the list that this
 * database has, dated the day it joined; `60_faixas_etarias` converts it. */
const rateAddedFilms = (
  db: Connection,
  additions: ReadonlyArray<CatalogAddition>,
  inCatalog: Iterable<string>,
) =>
  Effect.gen(function* () {
    const kept = new Set(inCatalog)
    const rated = additions.filter((addition) => kept.has(addition.tconst))
    const ratings = yield* certificationsOf(
      rated.map((addition) => addition.tconst),
    )
    for (const addition of rated)
      yield* tmdbCertification(
        db,
        addition.tconst,
        ratings.get(addition.tconst) ?? null,
        addition.addedOn,
      )
  })

/** Loads into a rebuild's database the Filmes acrescentados the dumps did
 * not bring, and TMDB's pt-BR title of every one. */
export const keepAddedFilms = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore | Tmdb | Run> =>
  Effect.gen(function* () {
    const additions = yield* (yield* DataStore).catalogAdditions
    if (additions.length === 0) return
    const loaded = new Set(
      (yield* db.all(
        'SELECT id FROM filmes WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(additions.map((addition) => addition.tconst)),
      )).map((row) => String(row['id'])),
    )
    const answered: Array<readonly [CatalogAddition, TmdbFilm]> = []
    for (const [addition, film] of yield* tmdbFilms(additions))
      if (film !== null) answered.push([addition, film])
      else if (!loaded.has(addition.tconst))
        yield* Effect.logWarning(
          `rebuild: ${addition.tconst} fica fora do Catálogo até o TMDB responder`,
        )
    yield* db.runMany(
      `INSERT OR IGNORE INTO filmes (id, titulo, titulo_original, ano, duracao_min, votos, kind)
       VALUES (?, ?, ?, ?, ?, 0, 'film')`,
      answered
        .filter(([addition]) => !loaded.has(addition.tconst))
        .map(([addition, film]) => [
          addition.tconst,
          film.originalTitle,
          film.originalTitle,
          film.year,
          film.runtime,
        ]),
    )
    yield* db.runMany(
      `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)`,
      answered.flatMap(([addition, film]) => [
        [addition.tconst, film.title, TMDB_PT_BR_TITLE],
        ...(loaded.has(addition.tconst)
          ? []
          : [[addition.tconst, film.originalTitle, TMDB_ORIGINAL_TITLE]]),
      ]),
    )
    yield* rateAddedFilms(db, additions, [
      ...loaded,
      ...answered.map(([addition]) => addition.tconst),
    ])
  })
