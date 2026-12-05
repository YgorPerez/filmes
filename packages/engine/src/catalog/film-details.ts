// The Ficha técnica of a film (#558): runtime, countries, original
// languages, studios, distributors, crew by role, cast and the ClassInd
// rating, read from the rebuilt SQLite only. Computed when a screen asks,
// never saved in a Session. Later tickets fill `tags`, `backdrop`, the
// cast's photos and characters, and the BR certification from TMDB.

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { sessionDuration } from '../sessions/file.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { CLASSIND, convertRating } from './age-rating.ts'

/** A Wikidata entity as the Ficha names it. */
export interface DetailEntity {
  /** The QID. */
  readonly id: string
  /** The label in `pt`, else `en`, else `mul`, else the entity's own. */
  readonly name: string
}

export interface CastMember extends DetailEntity {
  /** The actor's photo URL; null until TMDB fills it. */
  readonly photo: string | null
  /** The character's name; null until TMDB fills it. */
  readonly character: string | null
}

export interface FilmCrew {
  readonly director: ReadonlyArray<DetailEntity>
  readonly writer: ReadonlyArray<DetailEntity>
  readonly cinematography: ReadonlyArray<DetailEntity>
  readonly producer: ReadonlyArray<DetailEntity>
  readonly music: ReadonlyArray<DetailEntity>
}

/** ClassInd's badges. A "6" in Wikidata rounds up to 10, as every age
 * conversion does, so the badge never lets a younger child in. */
export type ClassIndRating = 'L' | '10' | '12' | '14' | '16' | '18'

/** One own tag of the film, in Portuguese (filled by a later ticket). */
export interface FilmTag {
  readonly label: string
}

export interface FilmDetails {
  readonly id: string
  /** "1h44", or null. */
  readonly runtime: string | null
  readonly countries: ReadonlyArray<DetailEntity>
  readonly originalLanguages: ReadonlyArray<DetailEntity>
  readonly studios: ReadonlyArray<DetailEntity>
  readonly distributors: ReadonlyArray<DetailEntity>
  readonly crew: FilmCrew
  /** The IMDb's top 3 in billing order, then the other cast edges by
   * name; at most `CAST_MAX`. */
  readonly cast: ReadonlyArray<CastMember>
  readonly ageRating: ClassIndRating | null
  readonly tags: ReadonlyArray<FilmTag>
  /** The backdrop's URL; null until TMDB fills it. */
  readonly backdrop: string | null
}

export interface FilmDetailsRequest {
  /** Catalog ids (tt...). */
  readonly films: ReadonlyArray<string>
}

const CAST_MAX = 10

const LABEL = `COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), e.rotulo)`

/** Edge predicate → where it goes in the Ficha. */
const ROLES = {
  pais: 'countries',
  estudio: 'studios',
  distribuidora: 'distributors',
  diretor: 'director',
  roteiro: 'writer',
  fotografia: 'cinematography',
  produtor: 'producer',
  musica: 'music',
  elenco: 'cast',
} as const
type Role = (typeof ROLES)[keyof typeof ROLES]

const entity = (row: Row): DetailEntity => ({
  id: text(row, 'id'),
  name: text(row, 'name'),
})

const edgesOf = (
  db: Connection,
  film: string,
): Effect.Effect<Map<Role, DetailEntity[]>, SqliteError> =>
  Effect.gen(function* () {
    const predicates = Object.keys(ROLES)
    const rows = yield* db.all(
      `SELECT DISTINCT a.predicado, e.id, ${LABEL} AS name
       FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE a.filme_id = ? AND a.predicado IN (${predicates.map(() => '?').join(', ')})
       ORDER BY name, e.id`,
      film,
      ...predicates,
    )
    const byRole = new Map<Role, DetailEntity[]>()
    for (const row of rows) {
      const role = ROLES[text(row, 'predicado') as keyof typeof ROLES]
      const list = byRole.get(role) ?? []
      list.push(entity(row))
      byRole.set(role, list)
    }
    return byRole
  })

/** The IMDb's top 3 that have a Wikidata item, then the other cast edges. */
const castOf = (
  db: Connection,
  film: string,
  edges: ReadonlyArray<DetailEntity>,
): Effect.Effect<ReadonlyArray<CastMember>, SqliteError> =>
  Effect.gen(function* () {
    const principals = yield* db.all(
      `SELECT e.id, ${LABEL} AS name
       FROM elenco_principal_imdb c
       JOIN atores_imdb a ON a.imdb = c.ator_imdb
       JOIN entidades e ON e.id = a.item
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE c.filme_id = ?
       ORDER BY c.ordem, e.id`,
      film,
    )
    const seen = new Set<string>()
    const cast: CastMember[] = []
    for (const member of [...principals.map(entity), ...edges]) {
      if (seen.has(member.id)) continue
      seen.add(member.id)
      cast.push({ ...member, photo: null, character: null })
    }
    return cast.slice(0, CAST_MAX)
  })

const languagesOf = (
  db: Connection,
  film: string,
): Effect.Effect<ReadonlyArray<DetailEntity>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT DISTINCT i.idioma_id AS id,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), i.rotulo) AS name
       FROM idiomas_originais i LEFT JOIN rotulos_wikidata r ON r.item = i.idioma_id
       WHERE i.filme_id = ?
       ORDER BY name, id`,
      film,
    ),
    (rows) => rows.map(entity),
  )

/** The strictest ClassInd label the table takes, on the badge's scale. */
const ageRatingOf = (
  db: Connection,
  film: string,
): Effect.Effect<ClassIndRating | null, SqliteError> =>
  Effect.map(
    db.all(
      'SELECT rotulo FROM classificacoes WHERE filme_id = ? AND propriedade = ?',
      film,
      CLASSIND,
    ),
    (rows) => {
      let best: ClassIndRating | null = null
      for (const row of rows) {
        const converted = convertRating(CLASSIND, text(row, 'rotulo'))
        if (converted === undefined) continue
        const rating: ClassIndRating =
          converted[1] === '6' ? '10' : converted[1]
        if (best === null || BADGES.indexOf(rating) > BADGES.indexOf(best))
          best = rating
      }
      return best
    },
  )

const BADGES: ReadonlyArray<ClassIndRating> = [
  'L',
  '10',
  '12',
  '14',
  '16',
  '18',
]

/** The Ficha técnica of each film, in the order asked. Fails
 * `unknown_target` on an id out of the Catalog. */
export const filmDetails = (
  request: FilmDetailsRequest,
): Effect.Effect<
  ReadonlyArray<FilmDetails>,
  EngineError | SqliteError,
  Sqlite
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.forEach(request.films, (film) =>
        Effect.gen(function* () {
          const row = yield* db.get(
            'SELECT duracao_min FROM filmes WHERE id = ?',
            film,
          )
          if (row === undefined)
            return yield* engineError(
              'unknown_target',
              `${film} não está no Catálogo`,
            )
          const minutes = numOrNull(row, 'duracao_min')
          const edges = yield* edgesOf(db, film)
          const role = (name: Role) => edges.get(name) ?? []
          return {
            id: film,
            runtime: minutes ? sessionDuration(minutes) : null,
            countries: role('countries'),
            originalLanguages: yield* languagesOf(db, film),
            studios: role('studios'),
            distributors: role('distributors'),
            crew: {
              director: role('director'),
              writer: role('writer'),
              cinematography: role('cinematography'),
              producer: role('producer'),
              music: role('music'),
            },
            cast: yield* castOf(db, film, role('cast')),
            ageRating: yield* ageRatingOf(db, film),
            tags: [],
            backdrop: null,
          }
        }),
      ),
    )
  })
