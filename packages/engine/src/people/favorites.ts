// Favorito [favorite] (#660): up to 4 films a Pessoa picks, in her order,
// in filmes-dados as `favorites/<slug>.json` (a list of tconsts). They show
// on her page and nowhere in the Recomendação: no Fato, no Evidência, no
// semente, and a Favorito without a Nota is no Já visto.

import { Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import type { WrittenBy } from './actions.ts'
import { resolvePerson } from './people.ts'

/** The most Favoritos a Pessoa has. */
export const FAVORITES_MAX = 4

/** Where her Favoritos live in filmes-dados. */
export const favoritesPath = (slug: string) => `favorites/${slug}.json`

const Stored = Schema.Array(Schema.String)

/** A Favorito as her page shows it. */
export interface FavoriteJson {
  readonly film: string
  readonly title: string
  readonly year: number | null
}

/** Her Favoritos' ids as saved, in her order; none without a file. */
const readFavorites = (
  slug: string,
): Effect.Effect<ReadonlyArray<string>, EngineError, DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(favoritesPath(slug))
    if (text === null) return []
    const invalid = (why: string) =>
      engineError('invalid_data', `${favoritesPath(slug)}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })

const favoriteOf = (db: Connection, film: string) =>
  Effect.map(
    db.get('SELECT titulo, ano FROM filmes WHERE id = ?', film),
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
          return { person: person.slug, favorites }
        }),
    )
  })
