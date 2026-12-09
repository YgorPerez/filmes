// Favorito [favorite] (#660): up to 4 films a Pessoa picks, in her order,
// in filmes-dados as `favorites/<slug>.json` (a list of tconsts). They show
// on her page and nowhere in the Recomendação: no Fato, no Evidência, no
// semente, and a Favorito without a Nota is no Já visto. The derived table
// `favorites` mirrors the files (the rebuild step, the start-up reload and
// each write), for "Nos Favoritos de" on the film page (#1174).

import { Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { WrittenBy } from './actions.ts'
import { resolvePerson } from './people.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** The most Favoritos a Pessoa has. */
export const FAVORITES_MAX = 4

/** Where her Favoritos live in filmes-dados. */
export const favoritesPath = (slug: string) => `favorites/${slug}.json`

const FAVORITES_FOLDER = 'favorites'

const Stored = Schema.Array(Schema.String)

/** A Favorito as her page shows it. */
export interface FavoriteJson {
  readonly film: string
  readonly title: string
  readonly year: number | null
}

/** The ids of a Favoritos file's text; `path` names it in an error. */
const parseFavorites = (
  path: string,
  text: string,
): Effect.Effect<ReadonlyArray<string>, EngineError> =>
  Effect.gen(function* () {
    const invalid = (why: string) =>
      engineError('invalid_data', `${path}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })

/** Her Favoritos' ids as saved, in her order; none without a file. */
const readFavorites = (
  slug: string,
): Effect.Effect<ReadonlyArray<string>, EngineError, DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(favoritesPath(slug))
    return text === null ? [] : yield* parseFavorites(favoritesPath(slug), text)
  })

/** Her rows of `favorites`, as her file has them. */
export const syncFavorites = (
  db: Connection,
  slug: string,
  films: ReadonlyArray<string>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.run('DELETE FROM favorites WHERE person = ?', slug)
    yield* db.runMany(
      'INSERT INTO favorites (person, position, film) VALUES (?, ?, ?)',
      films.map((film, n) => [slug, n + 1, film]),
    )
  })

/** Every `favorites/` file into the table (the rebuild step and the
 * start-up reload). */
export const loadFavorites = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* db.run('DELETE FROM favorites')
    for (const path of yield* store.list(FAVORITES_FOLDER)) {
      const slug = path.slice(FAVORITES_FOLDER.length + 1, -'.json'.length)
      yield* syncFavorites(db, slug, yield* readFavorites(slug))
    }
  })

/** The start-up reload of `favorites`. */
export const reloadFavorites: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadFavorites))

/** What a package's Favoritos (#928) add to hers: the films she lacks,
 * after hers, while there is room under `FAVORITES_MAX`. `file` is her new
 * `favorites/<slug>.json`, null when none is added, and `films` its list;
 * `kept` counts the ones she already had. */
export const mergedFavorites = (slug: string, from: string, text: string) =>
  Effect.gen(function* () {
    const incoming = yield* parseFavorites(favoritesPath(from), text)
    const own = yield* readFavorites(slug)
    const films = [...own]
    for (const film of incoming)
      if (
        films.length < FAVORITES_MAX &&
        !films.includes(film) &&
        /^tt\d+$/.test(film)
      )
        films.push(film)
    const added = films.length - own.length
    return {
      path: favoritesPath(slug),
      films,
      file: added > 0 ? `${JSON.stringify(films, null, 2)}\n` : null,
      added,
      kept: incoming.filter((film) => own.includes(film)).length,
    }
  })

const favoriteOf = (db: Connection, film: string) =>
  Effect.map(
    db.get(
      `SELECT ${displayTitleSql('filmes')} AS titulo, ano FROM filmes WHERE id = ?`,
      film,
    ),
    (row): FavoriteJson | null =>
      row === undefined
        ? null
        : {
            film,
            title: String(row.titulo),
            year: row.ano === null ? null : Number(row.ano),
          },
  )

/** The films with their title and year, in the order given; a film the
 * Catálogo lacks is `unknown_target`. */
const favoritesJson = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<FavoriteJson[], EngineError | SqliteError> =>
  Effect.forEach(films, (film) =>
    favoriteOf(db, film).pipe(
      Effect.filterOrFail(
        (favorite): favorite is FavoriteJson => favorite !== null,
        () => engineError('unknown_target', `'${film}' não está no Catálogo`),
      ),
    ),
  )

/** Her Favoritos for her page, in her order; one that left the Catálogo
 * is not shown. */
export const favoritesOf = (
  db: Connection,
  slug: string,
): Effect.Effect<FavoriteJson[], EngineError | SqliteError, DataStore> =>
  Effect.flatMap(readFavorites(slug), (films) =>
    Effect.map(
      Effect.forEach(films, (film) => favoriteOf(db, film)),
      (all) => all.filter((favorite) => favorite !== null),
    ),
  )

const refused = (message: string, tooMany = false) =>
  Effect.fail(
    engineError(
      'invalid_usage',
      message,
      tooMany ? 'too_many_favorites' : undefined,
    ),
  )

/** Refuses more than `FAVORITES_MAX`, a film twice, or one not a tconst. */
const checkFilms = (films: ReadonlyArray<string>) => {
  if (films.length > FAVORITES_MAX)
    return refused(`no máximo ${FAVORITES_MAX} Favoritos`, true)
  if (new Set(films).size !== films.length)
    return refused('o mesmo filme duas vezes nos Favoritos')
  const bad = films.find((film) => !/^tt\d+$/.test(film))
  return bad === undefined
    ? Effect.void
    : refused(`'${bad}' não é um filme (tt...)`)
}

export interface FavoritesSetInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** Her Favoritos in her order, the whole list: what it leaves out goes. */
  readonly films: ReadonlyArray<string>
}

/** Replaces her Favoritos (#660); an empty list takes them all out. */
export const favoritesSet = (input: FavoritesSetInput) =>
  Effect.gen(function* () {
    yield* checkFilms(input.films)
    const person = yield* resolvePerson(input.person)
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `favoritos ${person.slug}: ${input.films.join(', ') || 'nenhum'}`,
      },
      (db) =>
        Effect.gen(function* () {
          if (db === null)
            return yield* engineError(
              'missing_database',
              'os Favoritos precisam do banco para achar os filmes',
            )
          const favorites = yield* favoritesJson(db, input.films)
          yield* input.films.length === 0
            ? store.remove(favoritesPath(person.slug))
            : store.write(
                favoritesPath(person.slug),
                `${JSON.stringify(input.films, null, 2)}\n`,
              )
          yield* syncFavorites(db, person.slug, input.films)
          return { person: person.slug, favorites }
        }),
    )
  })
