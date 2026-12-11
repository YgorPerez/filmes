// The name page (#474): a director's, writer's, actor's, cinematographer's
// or producer's films in the Catálogo, one list per role, newest first.
// For whoever looks, her Nota and Já visto on each film, and her elo weight
// of Como o app escolhe on the name's roles (#1300) and what she said of the
// name, read only. Since #1536, the person's photo, birth and first lines
// of her biography from TMDB, which are not Fatos.

import { Effect } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import { imdbRatingLabel, votesText } from '../billboard/model.ts'
import { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  defaultValues,
  foldAdjustments,
  valuesOf,
} from '../recommendation/choice-settings.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { LINK_PREDICATE } from '../sqlite/vocabulary.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import type { TmdbPerson } from '../sources/TmdbPerson.ts'
import type { Run } from '../runtime/Run.ts'
import { titlesOfRow } from './title.ts'

/** What TMDB says of the name (#1536). */
export type NamePerson = TmdbPerson

export interface NamePageRequest {
  /** The name's Wikidata id (Q...). */
  readonly id: string
  /** The logged-in Pessoa's slug; without it, the page has no `viewer`. */
  readonly viewer?: string
}

/** The roles a name has on a film, in the page's order. */
export const NAME_ROLES = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
] as const
export type NameRole = (typeof NAME_ROLES)[number]

/** One film of the name, in one role. */
export interface NameFilm {
  readonly id: string
  /** The Brazilian title (`titulo_br`), else the original. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
  readonly year: number | null
  readonly imdbRating: number | null
  /** "7,5", or null. */
  readonly imdbRatingText: string | null
  readonly votes: number
  /** "45 mil". */
  readonly votesText: string
  /** In the cast, her place among the IMDb's 3 first acting credits (1 to
   * 3); null out of them and in any other role. */
  readonly billing: number | null
  /** The viewer's Nota (1 to 10) and Já visto on the film. */
  readonly viewer: {
    readonly rating: number | null
    readonly seen: boolean
  } | null
}

export interface NameRoleFilms {
  readonly role: NameRole
  /** Newest first; films without a year last. */
  readonly films: ReadonlyArray<NameFilm>
}

/** What the viewer set about the name: her elo weight on its roles, as a
 * factor of the default (only those off it; #1300), and her Declarados on
 * it. */
export interface NamePageViewer {
  readonly person: string
  readonly links: ReadonlyArray<{
    readonly role: NameRole
    /** Her weight over the default: 0 is Não conta, 0.5 Menos, 1.5 Mais. */
    readonly factor: number
  }>
  readonly statements: ReadonlyArray<{
    readonly text: string
    readonly date: string
    readonly source: string
  }>
}

export interface NamePage {
  readonly id: string
  readonly name: string
  /** Only the roles the name has, in `NAME_ROLES` order. */
  readonly roles: ReadonlyArray<NameRoleFilms>
  readonly viewer: NamePageViewer | null
  /** Her photo, birth and short biography from TMDB (#1536); null when
   * TMDB does not know her, has none of them, or is out. */
  readonly person: NamePerson | null
  /** TMDB's credit when `person` came from it. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

const FILMS_SQL = `
  SELECT a.predicado, f.id, f.titulo, f.titulo_original, f.titulo_br, f.ano,
         f.nota_imdb, f.votos, min(c.ordem) AS ordem,
         (SELECT max(n.nota) FROM notas_vigentes n
           WHERE n.pessoa = ?2 AND n.filme_id = f.id AND n.tipo = 'nota') AS nota,
         EXISTS (SELECT 1 FROM ja_vistos v
           WHERE v.pessoa = ?2 AND v.filme_id = f.id) AS visto
    FROM arestas a
    JOIN filmes f ON f.id = a.filme_id
    LEFT JOIN atores_imdb i ON a.predicado = 'elenco' AND i.item = a.entidade_id
    LEFT JOIN elenco_principal_imdb c ON c.filme_id = f.id AND c.ator_imdb = i.imdb
   WHERE a.entidade_id = ?1 AND a.predicado IN (${NAME_ROLES.map((r) => `'${LINK_PREDICATE[r]}'`).join(', ')})
   GROUP BY a.predicado, f.id
   ORDER BY f.ano IS NULL, f.ano DESC, f.votos DESC, f.id`

const roleOf = (predicate: string): NameRole =>
  NAME_ROLES.find((r) => LINK_PREDICATE[r] === predicate)!

const filmOf = (row: Row, viewer: boolean): NameFilm => {
  const rating = numOrNull(row, 'nota_imdb')
  const nota = numOrNull(row, 'nota')
  return {
    id: text(row, 'id'),
    ...titlesOfRow(row),
    year: numOrNull(row, 'ano'),
    imdbRating: rating,
    imdbRatingText: rating === null ? null : imdbRatingLabel(rating),
    votes: num(row, 'votos'),
    votesText: votesText(num(row, 'votos')),
    billing: numOrNull(row, 'ordem'),
    viewer: viewer
      ? {
          rating: nota === null ? null : nota * 2,
          seen: num(row, 'visto') === 1,
        }
      : null,
  }
}

const rolesOf = (rows: ReadonlyArray<Row>, viewer: boolean): NameRoleFilms[] =>
  NAME_ROLES.flatMap((role) => {
    const films = rows
      .filter((row) => roleOf(text(row, 'predicado')) === role)
      .map((row) => filmOf(row, viewer))
    return films.length === 0 ? [] : [{ role, films }]
  })

/** Her elo weights over the defaults, by elo: 1 is the default. Nothing
 * when her file is gone. */
const linkFactors = (
  person: string,
): Effect.Effect<ReadonlyMap<string, number>, never, Environment | DataStore> =>
  Effect.gen(function* () {
    const defaults = defaultValues((yield* Environment).weights)
    const found = yield* readPersonBySlug(person).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (found === null) return new Map()
    const values = valuesOf(
      defaults,
      foldAdjustments(defaults, found.settings, found.adjustments),
    )
    return new Map(
      Object.entries(values.links).map(([link, weight]) => {
        const base = defaults.links[link] ?? 0
        return [link, base === 0 ? 1 : Math.round((weight / base) * 100) / 100]
      }),
    )
  })

const viewerOf = (
  db: Connection,
  id: string,
  person: string,
  roles: ReadonlyArray<NameRoleFilms>,
  factors: ReadonlyMap<string, number>,
): Effect.Effect<NamePageViewer, SqliteError> =>
  Effect.gen(function* () {
    const statements = yield* db.all(
      `SELECT texto, data, fonte FROM declarados
        WHERE pessoa = ? AND alvo = ? ORDER BY data, fato_id`,
      person,
      id,
    )
    return {
      person,
      links: roles.flatMap(({ role }) => {
        const factor = factors.get(role) ?? 1
        return factor === 1 ? [] : [{ role, factor }]
      }),
      statements: statements.map((s) => ({
        text: text(s, 'texto'),
        date: text(s, 'data'),
        source: text(s, 'fonte'),
      })),
    }
  })

/** The page of name `id`. Fails `unknown_target` on an id out of the
 * Catálogo or one with no film in any of `NAME_ROLES` (a genre). */
const computeNamePage = (
  request: NamePageRequest,
): Effect.Effect<
  NamePage,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore | Tmdb | Run
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const factors =
      request.viewer === undefined
        ? new Map<string, number>()
        : yield* linkFactors(request.viewer)
    const page = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const entity = yield* db.get(
          'SELECT rotulo FROM entidades WHERE id = ?',
          request.id,
        )
        const rows = yield* db.all(FILMS_SQL, request.id, request.viewer ?? '')
        const roles = rolesOf(rows, request.viewer !== undefined)
        if (entity === undefined || roles.length === 0)
          return yield* engineError(
            'unknown_target',
            `${request.id} não está no Catálogo`,
          )
        const imdb = yield* db.get(
          'SELECT imdb FROM atores_imdb WHERE item = ? ORDER BY imdb LIMIT 1',
          request.id,
        )
        return {
          id: request.id,
          name: text(entity, 'rotulo'),
          roles,
          viewer:
            request.viewer === undefined
              ? null
              : yield* viewerOf(db, request.id, request.viewer, roles, factors),
          imdb: imdb === undefined ? null : text(imdb, 'imdb'),
        }
      }),
    )
    const { imdb, ...rest } = page
    const found = yield* (yield* Tmdb).person({ imdb, wikidata: request.id })
    const person =
      found === null ||
      (found.photo === null &&
        found.birthday === null &&
        found.placeOfBirth === null &&
        found.biography === null)
        ? null
        : found
    return {
      ...rest,
      person,
      attributions: person === null ? [] : [TMDB_ATTRIBUTION],
    }
  })

/** The page of a name, from the cache of results when the data did not
 * change (#890). The viewer is in the request. */
export const namePage = (request: NamePageRequest) =>
  cachedRead(
    'namePage',
    request,
    { perViewer: false },
    computeNamePage(request),
  )
